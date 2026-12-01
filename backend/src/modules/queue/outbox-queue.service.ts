import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import {
  IntegrationEventStatus,
  IntegrationOutboxEvent,
  IntegrationProvider,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

export interface EnqueueOutboxParams {
  idempotencyKey: string;
  provider: IntegrationProvider;
  eventType: string;
  resourceId: string;
  payloadJson: Record<string, unknown>;
  runAt?: Date;
  maxAttempts?: number;
  /** Set when a previously delivered event must fire again (e.g. a leave date changed). */
  requeueDelivered?: boolean;
}

export interface OutboxQueueStats {
  pending: number;
  running: number;
  delivered: number;
  failed: number;
  dead: number;
}

const CLAIMABLE_STATUSES: IntegrationEventStatus[] = ['PENDING', 'FAILED'];

/**
 * Durable outbound queue over `IntegrationOutboxEvent`.
 *
 * Every side effect that talks to another system is written as a row first, so a
 * crashed request cannot lose it, and only then handed to a provider handler. A
 * handler failure backs off and retries; past `queue.maxAttempts` the row goes to
 * DEAD so an operator sees it instead of it silently retrying forever.
 *
 * Claiming is a compare-and-swap rather than SELECT ... FOR UPDATE: the whole
 * backend already speaks Prisma, and the CAS is safe across instances without
 * dropping to raw SQL.
 */
@Injectable()
export class OutboxQueueService {
  private readonly logger = new Logger(OutboxQueueService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async enqueue(params: EnqueueOutboxParams): Promise<IntegrationOutboxEvent | null> {
    const settings = this.settings();
    const existing = await this.prisma.integrationOutboxEvent.findUnique({
      where: { idempotencyKey: params.idempotencyKey },
    });

    if (existing && existing.status !== 'CANCELLED') {
      const finished = existing.status === 'DELIVERED';
      if (finished && !params.requeueDelivered) {
        return existing;
      }
      return this.prisma.integrationOutboxEvent.update({
        where: { id: existing.id },
        data: {
          payloadJson: params.payloadJson as object,
          runAt: params.runAt ?? new Date(),
          lastError: null,
          ...(finished
            ? {
                status: 'PENDING' as IntegrationEventStatus,
                attempts: 0,
                externalMessageId: null,
                deliveredAt: null,
              }
            : {}),
        },
      });
    }

    try {
      return await this.prisma.integrationOutboxEvent.create({
        data: {
          idempotencyKey: params.idempotencyKey,
          provider: params.provider,
          eventType: params.eventType,
          resourceId: params.resourceId,
          payloadJson: params.payloadJson as object,
          status: 'PENDING',
          attempts: 0,
          runAt: params.runAt ?? new Date(),
          maxAttempts: params.maxAttempts ?? settings.maxAttempts,
        },
      });
    } catch (err) {
      // A concurrent enqueue of the same key won the unique index; that is success.
      this.logger.warn(`Duplicate enqueue for ${params.idempotencyKey}: ${(err as Error)?.message}`);
      return this.prisma.integrationOutboxEvent.findUnique({
        where: { idempotencyKey: params.idempotencyKey },
      });
    }
  }

  /**
   * Bulk enqueue for batch jobs (one round trip instead of N). Rows that already
   * exist under one of these keys keep their own attempt counter and retry clock,
   * so re-running a nightly batch cannot resend a message that is still backing off.
   */
  async enqueueMany(params: EnqueueOutboxParams[]): Promise<number> {
    if (params.length === 0) return 0;
    const settings = this.settings();
    const now = new Date();
    const created = await this.prisma.integrationOutboxEvent.createMany({
      data: params.map((p) => ({
        id: randomUUID(),
        idempotencyKey: p.idempotencyKey,
        provider: p.provider,
        eventType: p.eventType,
        resourceId: p.resourceId,
        payloadJson: p.payloadJson as object,
        status: 'PENDING' as IntegrationEventStatus,
        attempts: 0,
        runAt: p.runAt ?? now,
        maxAttempts: p.maxAttempts ?? settings.maxAttempts,
      })),
      skipDuplicates: true,
    });
    return created.count;
  }

  /** Claims up to `batchSize` due rows. Rows returned here are owned by this caller. */
  async claimDue(batchSize?: number): Promise<IntegrationOutboxEvent[]> {
    const settings = this.settings();
    const due = await this.prisma.integrationOutboxEvent.findMany({
      where: {
        status: { in: CLAIMABLE_STATUSES },
        runAt: { lte: new Date() },
      },
      orderBy: { runAt: 'asc' },
      take: batchSize ?? settings.batchSize,
      select: { id: true },
    });

    const claimed: IntegrationOutboxEvent[] = [];
    for (const { id } of due) {
      const row = await this.claimOne(id);
      if (row) claimed.push(row);
    }
    return claimed;
  }

  /** Claim one specific row (the inline in-request attempt). Null if another worker won. */
  async claimOne(id: string): Promise<IntegrationOutboxEvent | null> {
    const won = await this.prisma.integrationOutboxEvent.updateMany({
      where: { id, status: { in: CLAIMABLE_STATUSES } },
      data: { status: 'RUNNING', lockedAt: new Date(), attempts: { increment: 1 } },
    });
    if (won.count === 0) return null;
    return this.prisma.integrationOutboxEvent.findUnique({ where: { id } });
  }

  reload(id: string): Promise<IntegrationOutboxEvent | null> {
    return this.prisma.integrationOutboxEvent.findUnique({ where: { id } });
  }

  async markDelivered(id: string, externalMessageId: string | null): Promise<void> {
    await this.prisma.integrationOutboxEvent.update({
      where: { id },
      data: {
        status: 'DELIVERED',
        externalMessageId,
        lastError: null,
        lockedAt: null,
        deliveredAt: new Date(),
      },
    });
  }

  /** Records a failed attempt and either backs off for retry or dead-letters. */
  async markFailure(id: string, error: unknown): Promise<IntegrationOutboxEvent> {
    const settings = this.settings();
    const row = await this.prisma.integrationOutboxEvent.findUnique({ where: { id } });
    const attempts = row?.attempts ?? 1;
    const limit = row?.maxAttempts ?? settings.maxAttempts;
    const message =
      (error as Error)?.message ??
      (typeof error === 'string' ? error : 'Outbox delivery failed.');
    const exhausted = attempts >= limit;

    return this.prisma.integrationOutboxEvent.update({
      where: { id },
      data: {
        status: exhausted ? 'DEAD' : 'FAILED',
        lastError: message.slice(0, 500),
        lockedAt: null,
        runAt: new Date(Date.now() + this.backoffMs(attempts, settings.backoffBaseMs)),
      },
    });
  }

  /** Frees rows left RUNNING by a worker that died mid-delivery. */
  async releaseStaleLocks(): Promise<number> {
    const settings = this.settings();
    const cutoff = new Date(Date.now() - settings.staleLockMs);
    const released = await this.prisma.integrationOutboxEvent.updateMany({
      where: { status: 'RUNNING', lockedAt: { lt: cutoff } },
      data: { status: 'FAILED', lockedAt: null },
    });
    return released.count;
  }

  async stats(workspaceId?: string): Promise<OutboxQueueStats> {
    const rows = await this.prisma.integrationOutboxEvent.groupBy({
      by: ['status'],
      // Tenant scoping: when a workspaceId is supplied (the controller
      // derives it from the caller's session, never from a query param),
      // the counts cover that workspace only. No argument = platform-wide.
      where: workspaceId ? { workspaceId } : undefined,
      _count: { _all: true },
    });
    const counts: Record<string, number> = {};
    for (const row of rows) {
      counts[row.status] = row._count._all;
    }
    return {
      pending: counts.PENDING ?? 0,
      running: counts.RUNNING ?? 0,
      delivered: counts.DELIVERED ?? 0,
      failed: counts.FAILED ?? 0,
      dead: counts.DEAD ?? 0,
    };
  }

  /**
   * Operator or producer action: put a row back in the queue with a fresh attempt
   * budget. Used for dead-letter replay and for a delivered event that must fire
   * again (a leave whose dates changed), so `externalMessageId` is kept.
   */
  async requeue(id: string): Promise<IntegrationOutboxEvent | null> {
    const row = await this.prisma.integrationOutboxEvent.findUnique({
      where: { id },
    });
    if (!row || row.status === 'RUNNING') return row;
    return this.prisma.integrationOutboxEvent.update({
      where: { id },
      data: {
        status: 'PENDING',
        attempts: 0,
        lastError: null,
        lockedAt: null,
        deliveredAt: null,
        runAt: new Date(),
      },
    });
  }

  async list(filter: {
    provider?: IntegrationProvider;
    status?: IntegrationEventStatus;
    resourceId?: string;
    workspaceId?: string;
    take?: number;
  }): Promise<IntegrationOutboxEvent[]> {
    return this.prisma.integrationOutboxEvent.findMany({
      where: {
        ...(filter.provider ? { provider: filter.provider } : {}),
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.resourceId ? { resourceId: filter.resourceId } : {}),
        // Tenant scoping: only set by the controller from the caller's
        // authenticated session — never from a client-supplied parameter.
        ...(filter.workspaceId ? { workspaceId: filter.workspaceId } : {}),
      },
      orderBy: [{ runAt: 'asc' }, { createdAt: 'asc' }],
      take: filter.take ?? 100,
    });
  }

  /** Exponential retry delay, capped at six hours so a dead provider cannot spin. */
  backoffMs(attempts: number, baseMs: number): number {
    const exponent = Math.max(0, Math.min(attempts - 1, 10));
    return Math.min(baseMs * 2 ** exponent, 6 * 60 * 60 * 1000);
  }

  settings() {
    const queue = this.config.get<{
      pollIntervalMs: number;
      batchSize: number;
      maxAttempts: number;
      backoffBaseMs: number;
      staleLockMs: number;
    }>('queue');
    return {
      pollIntervalMs: queue?.pollIntervalMs ?? 5000,
      batchSize: queue?.batchSize ?? 25,
      maxAttempts: queue?.maxAttempts ?? 5,
      backoffBaseMs: queue?.backoffBaseMs ?? 30000,
      staleLockMs: queue?.staleLockMs ?? 300000,
    };
  }
}
