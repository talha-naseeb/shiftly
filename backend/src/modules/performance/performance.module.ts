import { Module } from '@nestjs/common';
import { PerformanceController } from './performance.controller';
import { PerformanceService } from './performance.service';
import { NotificationsModule } from '../notifications/notifications.module';

/**
 * Phase G — Performance Management.
 * PrismaService + AuditService come from the global modules (DatabaseModule /
 * CommonModule); NotificationsModule supplies the outbox-backed notifier used
 * for cycle stage-change and feedback-request notifications.
 */
@Module({
  imports: [NotificationsModule],
  controllers: [PerformanceController],
  providers: [PerformanceService],
  exports: [PerformanceService],
})
export class PerformanceModule {}
