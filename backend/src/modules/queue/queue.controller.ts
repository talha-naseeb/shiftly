import { Controller, Get, NotFoundException, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IntegrationEventStatus, IntegrationProvider } from '@prisma/client';
import { Roles, UserRole } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { OutboxHandlerRegistry } from './outbox-handler';
import { OutboxQueueService } from './outbox-queue.service';
import { OutboxWorkerService } from './outbox-worker.service';

@ApiTags('Operations — Outbox Queue')
@Controller('queue')
export class QueueController {
  constructor(
    private readonly queue: OutboxQueueService,
    private readonly worker: OutboxWorkerService,
    private readonly registry: OutboxHandlerRegistry,
  ) {}

  @Get('stats')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Queue depth, retry settings and registered providers' })
  async stats(@CurrentUser() user: AuthenticatedUser) {
    // Same scope as the jobs list: platform operator = global counts,
    // tenant = their workspace only, no workspace context = zeroes
    // (fail closed — a tenant must never see other tenants' totals).
    const scope = this.outboxScope(user);
    const counts =
      scope === null
        ? { pending: 0, running: 0, delivered: 0, failed: 0, dead: 0 }
        : await this.queue.stats(scope);
    return {
      ...counts,
      settings: this.queue.settings(),
      workerEnabled: this.worker.workerEnabled(),
      registeredProviders: this.registry.providers(),
    };
  }

  /**
   * Outbox visibility scope for the caller: the platform operator keeps the
   * platform-wide view; everyone else is scoped to their active workspace
   * (null = no workspace context, fail closed). Same semantics as the
   * integrations admin outbox — the scope always comes from the
   * authenticated session, never from a client-supplied parameter.
   */
  private outboxScope(user?: AuthenticatedUser): string | null | undefined {
    if (user?.isPlatformAdmin) return undefined;
    return user?.workspaceId ?? null;
  }

  @Get('jobs')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Failed / dead-lettered jobs (defaults to FAILED and DEAD, workspace-scoped)' })
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('status') status?: IntegrationEventStatus,
    @Query('provider') provider?: IntegrationProvider,
    @Query('resourceId') resourceId?: string,
  ) {
    const scope = this.outboxScope(user);
    if (scope === null) return [];
    const statuses: IntegrationEventStatus[] = status
      ? [status]
      : ['FAILED', 'DEAD'];
    const rows = await Promise.all(
      statuses.map((s) =>
        this.queue.list({ status: s, provider, resourceId, workspaceId: scope }),
      ),
    );
    return rows
      .flat()
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  }

  @Post('jobs/:id/replay')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Replay a dead-lettered job with a fresh attempt budget' })
  async replay(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    const scope = this.outboxScope(user);
    if (scope !== undefined) {
      // Tenant callers may only replay their own workspace's jobs; another
      // workspace's job id answers 404 so its existence is not leaked.
      const existing = await this.queue.reload(id);
      if (!existing || scope === null || existing.workspaceId !== scope) {
        throw new NotFoundException(`Outbox job ${id} not found.`);
      }
    }
    const row = await this.queue.requeue(id);
    if (!row) {
      throw new NotFoundException(`Outbox job ${id} not found.`);
    }
    return row;
  }

  @Post('drain')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Run one queue pass now (production and tests)' })
  async drain() {
    return this.worker.drainOnce();
  }
}
