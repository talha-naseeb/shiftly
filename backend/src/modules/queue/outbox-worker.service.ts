import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IntegrationOutboxEvent } from '@prisma/client';
import { OutboxHandlerRegistry } from './outbox-handler';
import { OutboxQueueService } from './outbox-queue.service';

export interface DrainResult {
  released: number;
  claimed: number;
  delivered: number;
  failed: number;
}

/**
 * Drains the outbox table. In production this is a background interval; tests and
 * request handlers call `drainOnce()` (or `deliverNow()`) directly so no test has
 * to wait on a timer.
 */
@Injectable()
export class OutboxWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxWorkerService.name);
  private timer: NodeJS.Timeout | null = null;
  private draining = false;

  constructor(
    private readonly queue: OutboxQueueService,
    private readonly registry: OutboxHandlerRegistry,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    if (!this.workerEnabled()) return;
    const { pollIntervalMs } = this.queue.settings();
    this.timer = setInterval(() => {
      void this.drainOnce().catch((err) => {
        this.logger.error(`Outbox drain failed: ${(err as Error)?.message}`);
      });
    }, pollIntervalMs);
    // Never hold the process open for the poller alone.
    this.timer.unref();
    this.logger.log(`Outbox worker started (every ${pollIntervalMs}ms)`);
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  workerEnabled(): boolean {
    return this.config.get<{ workerEnabled?: boolean }>('queue')?.workerEnabled ?? true;
  }

  /** One pass: free rows abandoned by a dead worker, then deliver everything due. */
  async drainOnce(): Promise<DrainResult> {
    if (this.draining) {
      return { released: 0, claimed: 0, delivered: 0, failed: 0 };
    }
    this.draining = true;
    try {
      const released = await this.queue.releaseStaleLocks();
      const rows = await this.queue.claimDue();
      let delivered = 0;
      let failed = 0;
      for (const row of rows) {
        if (await this.run(row)) delivered += 1;
        else failed += 1;
      }
      return { released, claimed: rows.length, delivered, failed };
    } finally {
      this.draining = false;
    }
  }

  /**
   * Deliver a single row the caller just wrote, inside the request. Returns the row
   * in its terminal state, or null when no handler is registered for the provider.
   */
  async deliverNow(event: IntegrationOutboxEvent): Promise<IntegrationOutboxEvent | null> {
    const claimed = await this.queue.claimOne(event.id);
    if (!claimed) return null;
    await this.run(claimed);
    return this.queue.reload(claimed.id);
  }

  /** True when the row delivered cleanly. Never throws: the queue owns recovery. */
  private async run(row: IntegrationOutboxEvent): Promise<boolean> {
    const handler = this.registry.get(row.provider);
    if (!handler) {
      await this.queue.markFailure(
        row.id,
        new Error(`No outbox handler registered for ${row.provider}`),
      );
      return false;
    }
    try {
      const externalId = await handler.deliver(row);
      await this.queue.markDelivered(row.id, externalId ?? null);
      return true;
    } catch (err) {
      const dead = await this.queue.markFailure(row.id, err);
      this.logger.warn(
        `Outbox ${row.id} (${row.provider}/${row.eventType}) attempt ${dead.attempts} -> ${dead.status}`,
      );
      return false;
    }
  }
}
