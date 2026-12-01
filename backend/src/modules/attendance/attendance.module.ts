import { Module } from '@nestjs/common';
import { AttendanceService } from './attendance.service';
import { AttendanceController } from './attendance.controller';
import { DeviceAttestationService } from './device-attestation.service';
import { AttendancePunchService } from './attendance-punch.service';
import { AttendanceRemoteService } from './attendance-remote.service';
import { AttendanceExceptionsService } from './attendance-exceptions.service';
import { AttendanceDevicesService } from './attendance-devices.service';
import { AttendanceQueriesService } from './attendance-queries.service';
import { AttendanceShiftsService } from './attendance-shifts.service';

@Module({
  controllers: [AttendanceController],
  providers: [
    AttendanceService,
    DeviceAttestationService,
    AttendancePunchService,
    AttendanceRemoteService,
    AttendanceExceptionsService,
    AttendanceDevicesService,
    AttendanceQueriesService,
    AttendanceShiftsService,
  ],
  exports: [AttendanceService, DeviceAttestationService],
})
export class AttendanceModule {}
