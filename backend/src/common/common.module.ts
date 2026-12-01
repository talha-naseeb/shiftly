import { Global, Module } from '@nestjs/common';
import { AuditService } from './services/audit.service';
import { ErrorTrackingService } from './services/error-tracking.service';

@Global()
@Module({
  providers: [AuditService, ErrorTrackingService],
  exports: [AuditService, ErrorTrackingService],
})
export class CommonModule {}
