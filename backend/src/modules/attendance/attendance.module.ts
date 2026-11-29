import { Module } from '@nestjs/common';
import { AttendanceService } from './attendance.service';
import { AttendanceController } from './attendance.controller';
import { DeviceAttestationService } from './device-attestation.service';

@Module({
  controllers: [AttendanceController],
  providers: [AttendanceService, DeviceAttestationService],
  exports: [AttendanceService, DeviceAttestationService],
})
export class AttendanceModule {}
