import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  IntegrationOutboxEvent,
  IntegrationProvider,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../../common/services/audit.service';
import {
  OutboxDeliveryHandler,
  OutboxHandlerRegistry,
} from '../queue/outbox-handler';
import { OutboxQueueService } from '../queue/outbox-queue.service';
import { OutboxWorkerService } from '../queue/outbox-worker.service';
import {
  ListQueryOptions,
  resolveListPagination,
} from '../../common/utils/pagination.util';

const DEFAULT_PROVIDERS: IntegrationProvider[] = [
  'TEAMS',
  'OUTLOOK',
  'ENTRA_SSO',
];

/** Outbox providers this module owns. PUSH is handled by NotificationsModule. */
const DELIVERED_PROVIDERS: IntegrationProvider[] = [
  'TEAMS',
  'OUTLOOK',
  'EMAIL',
];

@Injectable()
export class IntegrationsService {
  private readonly logger = new Logger(IntegrationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: OutboxQueueService,
    private readonly worker: OutboxWorkerService,
    private readonly config: ConfigService,
    private readonly audit?: AuditService,
  ) {}

  /**
   * Tenant isolation (RC-4): IntegrationConfig gains a nullable workspaceId
   * with @@unique([workspaceId, provider]). Reads resolve the caller's
   * workspace config first and fall back to the global (workspaceId: null)
   * config. Callers without a workspace context (public status, outbox
   * dispatch) keep using the global config.
   */
  private async findConfig(
    provider: IntegrationProvider,
    workspaceId?: string | null,
  ) {
    if (workspaceId) {
      const tenantConfig = await this.prisma.integrationConfig.findFirst({
        where: { provider, workspaceId },
      });
      if (tenantConfig) return tenantConfig;
    }
    return this.prisma.integrationConfig.findFirst({
      where: { provider, workspaceId: null },
    });
  }

  async ensureProviderConfig(
    provider: IntegrationProvider,
    workspaceId?: string | null,
  ) {
    if (!DEFAULT_PROVIDERS.includes(provider)) {
      throw new BadRequestException(
        `Unsupported integration provider "${provider}". Expected one of: ${DEFAULT_PROVIDERS.join(', ')}`,
      );
    }
    const existing = await this.findConfig(provider, workspaceId);
    if (existing) return existing;
    return this.prisma.integrationConfig.create({
      data: {
        provider,
        workspaceId: workspaceId ?? null,
        enabled: provider !== 'ENTRA_SSO', // TEAMS & OUTLOOK enabled by default; ENTRA_SSO opt-in
        simulateFailure: false,
      },
    });
  }

  /**
   * Resolves the config row a write should mutate: the workspace's own row
   * when a workspace context exists (creating it, seeded from the global
   * fallback, on first write), otherwise the global row.
   */
  private async getWritableConfig(
    provider: IntegrationProvider,
    workspaceId?: string | null,
  ) {
    // Reject unsupported providers with 400 before any workspace-scoped
    // lookup/create could hit the IntegrationProvider enum constraint.
    if (!DEFAULT_PROVIDERS.includes(provider)) {
      throw new BadRequestException(
        `Unsupported integration provider "${provider}". Expected one of: ${DEFAULT_PROVIDERS.join(', ')}`,
      );
    }
    if (!workspaceId) {
      return this.ensureProviderConfig(provider);
    }
    const tenantConfig = await this.prisma.integrationConfig.findFirst({
      where: { provider, workspaceId },
    });
    if (tenantConfig) return tenantConfig;
    const globalConfig = await this.findConfig(provider, null);
    return this.prisma.integrationConfig.create({
      data: {
        provider,
        workspaceId,
        enabled: globalConfig?.enabled ?? provider !== 'ENTRA_SSO',
        webhookUrl: globalConfig?.webhookUrl ?? null,
        tenantId: globalConfig?.tenantId ?? null,
        simulateFailure: globalConfig?.simulateFailure ?? false,
      },
    });
  }

  async getAllConfigs(workspaceId?: string | null) {
    const configs = await Promise.all(
      DEFAULT_PROVIDERS.map((p) => this.ensureProviderConfig(p, workspaceId)),
    );
    const outboxCounts = await this.prisma.integrationOutboxEvent.groupBy({
      by: ['provider', 'status'],
      _count: { _all: true },
    });

    return {
      configs,
      outboxSummary: outboxCounts.map((c) => ({
        provider: c.provider,
        status: c.status,
        count: c._count._all,
      })),
    };
  }

  async getPublicStatus() {
    const configs = await this.prisma.integrationConfig.findMany({
      where: { workspaceId: null },
    });
    return {
      teamsEnabled:
        configs.find((c) => c.provider === 'TEAMS')?.enabled ?? true,
      outlookEnabled:
        configs.find((c) => c.provider === 'OUTLOOK')?.enabled ?? true,
      entraSsoEnabled:
        configs.find((c) => c.provider === 'ENTRA_SSO')?.enabled ?? false,
    };
  }

  async updateConfig(
    provider: IntegrationProvider,
    patch: {
      enabled?: boolean;
      webhookUrl?: string | null;
      tenantId?: string | null;
      simulateFailure?: boolean;
    },
    actorUserId?: string,
    workspaceId?: string | null,
  ) {
    const target = await this.getWritableConfig(provider, workspaceId);
    const updated = await this.prisma.integrationConfig.update({
      where: { id: target.id },
      data: {
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        ...(patch.webhookUrl !== undefined
          ? { webhookUrl: patch.webhookUrl }
          : {}),
        ...(patch.tenantId !== undefined ? { tenantId: patch.tenantId } : {}),
        ...(patch.simulateFailure !== undefined
          ? { simulateFailure: patch.simulateFailure }
          : {}),
      },
    });

    await this.audit?.record({
      actorUserId: actorUserId ?? null,
      action: 'INTEGRATION_CONFIG_UPDATED',
      resource: 'IntegrationConfig',
      details: {
        provider,
        enabled: updated.enabled,
        simulateFailure: updated.simulateFailure,
      },
    });

    return updated;
  }

  async testConnection(
    provider: IntegrationProvider,
    actorUserId?: string,
    workspaceId?: string | null,
  ) {
    const config = await this.getWritableConfig(provider, workspaceId);
    if (!config.enabled) {
      return {
        provider,
        ok: false,
        status: 'DISABLED',
        message: `${provider} integration is currently disabled.`,
      };
    }

    if (config.simulateFailure) {
      const now = new Date();
      await this.prisma.integrationConfig.update({
        where: { id: config.id },
        data: {
          lastFailureAt: now,
          lastErrorMessage: `Simulated ${provider} sandbox outage (503 Service Unavailable)`,
        },
      });
      return {
        provider,
        ok: false,
        status: 'FAILED',
        message: `Connection test to ${provider} failed: sandbox unavailable.`,
      };
    }

    const now = new Date();
    await this.prisma.integrationConfig.update({
      where: { id: config.id },
      data: {
        lastSuccessAt: now,
        lastErrorMessage: null,
      },
    });

    await this.audit?.record({
      actorUserId: actorUserId ?? null,
      action: 'INTEGRATION_CONNECTION_TESTED',
      resource: 'IntegrationConfig',
      details: { provider, ok: true },
    });

    return {
      provider,
      ok: true,
      status: 'CONNECTED',
      testedAt: now.toISOString(),
      message: `${provider} connector verified and healthy.`,
    };
  }

  /**
   * M7.3, M7.6 (INT-02, INT-06): Queues a Teams Adaptive Card with idempotency and
   * retry support, then attempts it once inline so the caller sees the outcome.
   * Never throws on failure so core leave transactions are never blocked.
   */
  async dispatchTeamsAdaptiveCard(
    leaveId: string,
    payload: Record<string, any>,
    workspaceId?: string | null,
  ) {
    try {
      // RC-4: resolve the tenant's config (simulateFailure lives there) with
      // fallback to the global config.
      const config = await this.ensureProviderConfig('TEAMS', workspaceId);
      if (!config.enabled) {
        return {
          status: 'DISABLED' as const,
          externalMessageId: null,
          event: null,
        };
      }

      const event = await this.queue.enqueue({
        idempotencyKey: `TEAMS:LEAVE_CARD:${leaveId}`,
        provider: 'TEAMS',
        eventType: 'ADAPTIVE_CARD_DISPATCH',
        resourceId: leaveId,
        payloadJson: { ...payload, workspaceId: workspaceId ?? null },
      });
      if (!event) throw new Error(`Unable to queue Teams card for leave ${leaveId}`);

      if (event.status === 'DELIVERED' && event.externalMessageId) {
        return {
          status: 'DELIVERED' as const,
          externalMessageId: event.externalMessageId,
          event,
          idempotent: true,
        };
      }

      return await this.executeOutboxDelivery(event.id, false);
    } catch (err: any) {
      this.logger.warn(
        `Non-blocking Teams dispatch error for leave ${leaveId}: ${err?.message}`,
      );
      return {
        status: 'FAILED' as const,
        externalMessageId: null,
        event: null,
      };
    }
  }

  /**
   * M7.4, M7.6 (INT-03, INT-06): Creates, updates, or deletes an Outlook Out-Of-Office calendar event.
   * Uses a stable idempotency key per leave request so date changes update the same event
   * and cancellations remove it cleanly.
   */
  async syncOutlookCalendarEvent(
    leave: {
      id: string;
      userId: string;
      type: string;
      startDate: Date;
      endDate: Date;
    },
    action: 'UPSERT' | 'DELETE',
    workspaceId?: string | null,
  ) {
    try {
      const config = await this.ensureProviderConfig('OUTLOOK', workspaceId);
      if (!config.enabled) {
        return {
          status: 'DISABLED' as const,
          externalMessageId: null,
          event: null,
        };
      }

      const idempotencyKey = `OUTLOOK:LEAVE_OOO:${leave.id}`;
      const existing = await this.prisma.integrationOutboxEvent.findUnique({
        where: { idempotencyKey },
      });

      if (action === 'DELETE') {
        if (!existing) {
          return {
            status: 'CANCELLED' as const,
            externalMessageId: null,
            event: null,
          };
        }

        const cancelledEvent = await this.prisma.integrationOutboxEvent.update({
          where: { id: existing.id },
          data: {
            eventType: 'CALENDAR_OOO_DELETE',
            status: 'CANCELLED',
            lastError: null,
            payloadJson: {
              ...(existing.payloadJson as Record<string, any>),
              cancelledAt: new Date().toISOString(),
            },
          },
        });

        await this.prisma.leaveRequest.update({
          where: { id: leave.id },
          data: { outlookCalendarEventId: null },
        });

        await this.prisma.integrationConfig.update({
          where: { id: config.id },
          data: { lastSuccessAt: new Date(), lastErrorMessage: null },
        });

        return {
          status: 'CANCELLED' as const,
          externalMessageId: null,
          event: cancelledEvent,
        };
      }

      const payload = {
        leaveId: leave.id,
        userId: leave.userId,
        subject: `Out of Office (${leave.type})`,
        startDate: leave.startDate.toISOString(),
        endDate: leave.endDate.toISOString(),
        showAs: 'oof',
        workspaceId: workspaceId ?? null,
      };

      const event = await this.queue.enqueue({
        idempotencyKey: `OUTLOOK:LEAVE_OOO:${leave.id}`,
        provider: 'OUTLOOK',
        eventType: 'CALENDAR_OOO_UPSERT',
        resourceId: leave.id,
        payloadJson: payload,
        // A date change on an approved leave must fire the calendar update again.
        requeueDelivered: true,
      });
      if (!event) throw new Error(`Unable to queue Outlook OOO sync for leave ${leave.id}`);

      return await this.executeOutboxDelivery(event.id, true);
    } catch (err: any) {
      this.logger.warn(
        `Non-blocking Outlook sync error for leave ${leave.id}: ${err?.message}`,
      );
      return {
        status: 'FAILED' as const,
        externalMessageId: null,
        event: null,
      };
    }
  }

  /**
   * Executes or retries delivery of an outbox event with idempotency protection.
   * The queue owns the attempt counter, the retry clock and the dead-letter
   * transition, so an operator retry and a worker retry follow the same path.
   */
  async executeOutboxDelivery(
    eventId: string,
    allowUpdateIfDelivered = false,
  ) {
    const event = await this.prisma.integrationOutboxEvent.findUnique({
      where: { id: eventId },
    });
    if (!event) {
      throw new NotFoundException(`Outbox event ${eventId} not found.`);
    }

    if (
      event.status === 'DELIVERED' &&
      event.externalMessageId &&
      !allowUpdateIfDelivered
    ) {
      return {
        status: 'DELIVERED' as const,
        externalMessageId: event.externalMessageId,
        event,
        idempotent: true,
      };
    }

    const start =
      allowUpdateIfDelivered && event.status === 'DELIVERED'
        ? await this.queue.requeue(event.id)
        : event;

    const settled = await this.worker.deliverNow(start);
    if (!settled) {
      // Another worker holds the claim; report the persisted state unchanged.
      const current = await this.queue.reload(event.id);
      return {
        status: current?.status ?? start.status,
        externalMessageId: current?.externalMessageId ?? null,
        event: current ?? start,
        idempotent: true,
      };
    }

    return {
      status: settled.status,
      externalMessageId: settled.externalMessageId,
      event: settled,
      idempotent: false,
    };
  }

  /**
   * The provider side effect for one row. Throws on any upstream failure so the
   * queue can back off and retry; the row's own status is never touched here.
   */
  async performDelivery(event: IntegrationOutboxEvent): Promise<string> {
    const payload = (event.payloadJson ?? {}) as Record<string, unknown>;
    const workspaceId = (payload.workspaceId as string | null | undefined) ?? null;

    if (event.provider === 'EMAIL') {
      return this.sendEmail(event, payload);
    }

    const config = await this.ensureProviderConfig(event.provider, workspaceId);
    const now = new Date();

    if (config.simulateFailure) {
      const errorMessage = `${event.provider} sandbox unavailable (503 Service Unavailable)`;
      await this.prisma.integrationConfig.update({
        where: { id: config.id },
        data: { lastFailureAt: now, lastErrorMessage: errorMessage },
      });
      throw new Error(errorMessage);
    }

    const externalMessageId =
      event.externalMessageId ||
      (event.provider === 'TEAMS'
        ? `teams-card-${event.resourceId}`
        : `outlook-ooo-${event.resourceId}`);

    await this.prisma.integrationConfig.update({
      where: { id: config.id },
      data: { lastSuccessAt: now, lastErrorMessage: null },
    });

    if (event.provider === 'TEAMS') {
      await this.prisma.leaveRequest
        .update({
          where: { id: event.resourceId },
          data: { teamsAdaptiveCardMessageId: externalMessageId },
        })
        .catch(() => undefined);
    } else if (event.provider === 'OUTLOOK') {
      await this.prisma.leaveRequest
        .update({
          where: { id: event.resourceId },
          data: { outlookCalendarEventId: externalMessageId },
        })
        .catch(() => undefined);
    }

    return externalMessageId;
  }

  /**
   * Email transport seam. Without EMAIL_WEBHOOK_URL there is no mailer wired into
   * this deployment, so this throws rather than marking the row delivered: the
   * message retries, dead-letters, and shows up in the failed-jobs view.
   */
  private async sendEmail(
    event: IntegrationOutboxEvent,
    payload: Record<string, unknown>,
  ): Promise<string> {
    const email = this.config.get<{ webhookUrl?: string; from?: string }>('email');
    const webhookUrl = email?.webhookUrl ?? '';
    if (!webhookUrl) {
      throw new Error(
        'Email transport not configured (set EMAIL_WEBHOOK_URL); message not sent.',
      );
    }

    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: email?.from,
        to: payload.to ?? null,
        subject: payload.subject ?? event.eventType,
        employeeId: payload.employeeId ?? null,
        message: payload.message ?? '',
        data: payload,
      }),
    });
    if (!res.ok) {
      throw new Error(`Email transport returned HTTP ${res.status}`);
    }
    const body = (await res.json().catch(() => null)) as { id?: string } | null;
    return body?.id ?? `mail-${event.eventType.toLowerCase()}-${event.resourceId}`;
  }

  /**
   * Admin outbox list, workspace-scoped (Phase D). `workspaceId` semantics:
   * `undefined` = platform operator, sees every row including unattributed
   * (NULL) legacy rows; a string = only that workspace's rows; `null` = the
   * caller has no workspace context, so fail closed and return nothing.
   */
  async listOutboxEvents(
    filter?: {
      provider?: IntegrationProvider;
      status?: string;
      resourceId?: string;
      workspaceId?: string | null;
    } & ListQueryOptions,
  ) {
    if (filter?.workspaceId === null) {
      return [];
    }
    // Phase E (WS4): was hard-capped at 100 — now the default page, with
    // ?limit=&offset= paging.
    const page = resolveListPagination(filter, { defaultLimit: 100 });
    return this.prisma.integrationOutboxEvent.findMany({
      where: {
        ...(filter?.provider ? { provider: filter.provider } : {}),
        ...(filter?.status ? { status: filter.status as any } : {}),
        ...(filter?.resourceId ? { resourceId: filter.resourceId } : {}),
        ...(filter?.workspaceId ? { workspaceId: filter.workspaceId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: page.take,
      skip: page.skip,
    });
  }

  /**
   * Phase C: queue health for the admin failed-jobs view — counts by status,
   * including the DEAD (dead-lettered) rows an operator must act on.
   * Phase D: scoped with the same semantics as `listOutboxEvents` — the
   * platform operator gets platform-wide counts from the queue service;
   * workspace admins get counts for their workspace only.
   */
  async getOutboxStats(workspaceId?: string | null) {
    if (workspaceId === undefined) {
      return this.queue.stats();
    }
    if (workspaceId === null) {
      return { pending: 0, running: 0, delivered: 0, failed: 0, dead: 0 };
    }
    // Per-status count() calls instead of groupBy: Prisma 5's groupBy
    // typing for this model circularly references itself (TS2615) since
    // the workspace relation was added in Phase D.
    const countFor = (status: string) =>
      this.prisma.integrationOutboxEvent.count({
        where: { workspaceId, status: status as any },
      });
    const [pending, running, delivered, failed, dead] = await Promise.all([
      countFor('PENDING'),
      countFor('RUNNING'),
      countFor('DELIVERED'),
      countFor('FAILED'),
      countFor('DEAD'),
    ]);
    return { pending, running, delivered, failed, dead };
  }

  async retryFailedOutboxEvents() {
    const failedEvents = await this.prisma.integrationOutboxEvent.findMany({
      where: { status: { in: ['FAILED', 'PENDING', 'DEAD'] } },
      orderBy: { runAt: 'asc' },
    });

    const results = [];
    for (const ev of failedEvents) {
      // A dead-lettered row has exhausted its budget; grant a fresh one.
      const start =
        ev.status === 'DEAD' ? await this.queue.requeue(ev.id) : ev;
      if (!start) continue;
      const res = await this.executeOutboxDelivery(start.id, false);
      results.push(res);
    }

    return {
      retriedCount: results.length,
      deliveredCount: results.filter((r) => r.status === 'DELIVERED').length,
      results,
    };
  }
}

/**
 * Hands the TEAMS / OUTLOOK / EMAIL rows to IntegrationsService and registers
 * itself so the worker can drain them without importing this module (which would
 * close a cycle back through QueueModule).
 */
@Injectable()
export class IntegrationsOutboxHandler
  implements OutboxDeliveryHandler, OnModuleInit
{
  readonly providers: IntegrationProvider[] = DELIVERED_PROVIDERS;

  constructor(
    private readonly integrations: IntegrationsService,
    private readonly registry: OutboxHandlerRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  async deliver(event: IntegrationOutboxEvent): Promise<string> {
    return this.integrations.performDelivery(event);
  }
}
