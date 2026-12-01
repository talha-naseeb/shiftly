import { Module } from '@nestjs/common';
import { NotificationsService, PushOutboxHandler } from './notifications.service';
import { NotificationsController } from './notifications.controller';
import { DatabaseModule } from '../../database/database.module';

@Module({
  imports: [DatabaseModule],
  controllers: [NotificationsController],
  providers: [NotificationsService, PushOutboxHandler],
  exports: [NotificationsService],
})
export class NotificationsModule {}
