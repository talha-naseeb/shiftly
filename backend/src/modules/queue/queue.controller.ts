import { Controller, Get, NotFoundException, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IntegrationEventStatus, IntegrationProvider } from '@prisma/client';
import { Roles, UserRole } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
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
  async stats() {
    return {
      ...(await this.queue.stats()),
      settings: this.queue.settings(),
      workerEnabled: this.worker.workerEnabled(),
      registeredProviders: this.registry.providers(),
    };
  }

  @Get('jobs')
  @ApiBearerAuth()
  @UseGuards(RolesGuard)
  @Roles(UserRole.HR_ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Failed / dead-lettered jobs (defaults to FAILED and DEAD)' })
  async list(
    @Query('status') status?: IntegrationEventStatus,
    @Query('provider') provider?: IntegrationProvider,
    @Query('resourceId') resourceId?: string,
  ) {
    const statuses: IntegrationEventStatus[] = status
      ? [status]
      : ['FAILED', 'DEAD'];
    const rows = await Promise.all(
      statuses.map((s) => this.queue.list({ status: s, provider, resourceId })),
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
  async replay(@Param('id') id: string) {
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
