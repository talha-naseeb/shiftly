import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from '../../database/database.module';
import { OutboxHandlerRegistry } from './outbox-handler';
import { OutboxQueueService } from './outbox-queue.service';
import { OutboxWorkerService } from './outbox-worker.service';
import { QueueController } from './queue.controller';

/**
 * `@Global()` so any module can enqueue without importing this one back: the
 * provider handlers live in IntegrationsModule and NotificationsModule, which
 * import the registry from here.
 */
@Global()
@Module({
  imports: [ConfigModule, DatabaseModule],
  controllers: [QueueController],
  providers: [OutboxQueueService, OutboxHandlerRegistry, OutboxWorkerService],
  exports: [OutboxQueueService, OutboxHandlerRegistry, OutboxWorkerService],
})
export class QueueModule {}
