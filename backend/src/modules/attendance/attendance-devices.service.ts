import { Injectable } from '@nestjs/common';
import { DeviceAttestationService } from './device-attestation.service';
import { EnrollDeviceDto, RevokeDeviceDto } from './dto/attendance.dto';

/**
 * Phase E — device enrolment surface, extracted from the former
 * AttendanceService god class with no behaviour change: thin delegations
 * to the Phase B DeviceAttestationService.
 */
@Injectable()
export class AttendanceDevicesService {
  constructor(private deviceAttestation: DeviceAttestationService) {}

  /** The signing secret is returned once; the server keeps only a hash and an encrypted copy. */
  async enrollDevice(
    userId: string,
    workspaceId: string | null | undefined,
    dto: EnrollDeviceDto,
  ) {
    return this.deviceAttestation.enroll({
      userId,
      workspaceId,
      platform: dto.platform,
      deviceId: dto.deviceId,
    });
  }

  async listMyDevices(userId: string) {
    return this.deviceAttestation.listForUser(userId);
  }

  async revokeDevice(userId: string, dto: RevokeDeviceDto) {
    return this.deviceAttestation.revoke({ userId, deviceId: dto.deviceId, actorId: userId });
  }
}
