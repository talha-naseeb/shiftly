import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma.service';
import { ListQueryOptions } from '../../common/utils/pagination.util';
import { DeviceAttestationService } from './device-attestation.service';
import {
  EnrollDeviceDto,
  PunchAttendanceDto,
  RevokeDeviceDto,
  SyncOfflinePunchesDto,
} from './dto/attendance.dto';
import {
  CreateRemoteRequestDto,
  DecideRemoteRequestDto,
} from './dto/remote-request.dto';
import { ReviewExceptionDto } from './dto/exception-review.dto';
import { AttendancePunchService } from './attendance-punch.service';
import { AttendanceRemoteService } from './attendance-remote.service';
import { AttendanceExceptionsService } from './attendance-exceptions.service';
import { AttendanceDevicesService } from './attendance-devices.service';
import { AttendanceQueriesService } from './attendance-queries.service';
import { AttendanceShiftsService } from './attendance-shifts.service';

/**
 * Phase E — AttendanceService is now a thin facade over focused
 * sub-services (punch core, remote requests, exceptions, devices,
 * queries, shifts), split from the former ~38KB god class with NO
 * behaviour change. The public method signatures — and this constructor —
 * are unchanged, so the controller and every existing test (which
 * constructs this class directly with prisma/config/attestation mocks)
 * keep working untouched.
 */
@Injectable()
export class AttendanceService {
  /**
   * The composed sub-services are public so unit specs can spy on the
   * exact service that owns a behaviour (e.g. the offline-sync spec spies
   * on the punch core it replays through) and so a future DI migration
   * has a named surface to lift. All other access should go through this
   * facade's methods.
   */
  readonly punchService: AttendancePunchService;
  private readonly remote: AttendanceRemoteService;
  private readonly exceptions: AttendanceExceptionsService;
  private readonly devices: AttendanceDevicesService;
  private readonly queries: AttendanceQueriesService;
  private readonly shifts: AttendanceShiftsService;

  constructor(
    private prisma: PrismaService,
    private configService: ConfigService,
    private deviceAttestation: DeviceAttestationService,
  ) {
    this.shifts = new AttendanceShiftsService(prisma);
    this.punchService = new AttendancePunchService(
      prisma,
      configService,
      this.shifts,
      deviceAttestation,
    );
    this.remote = new AttendanceRemoteService(prisma);
    this.exceptions = new AttendanceExceptionsService(prisma);
    this.devices = new AttendanceDevicesService(deviceAttestation);
    this.queries = new AttendanceQueriesService(prisma);
  }

  // ---- Punch core (attendance-punch.service) ----

  async punch(
    userId: string,
    dto: PunchAttendanceDto,
    workspaceId?: string | null,
    options?: { offlineWindowMinutes?: number },
  ) {
    return this.punchService.punch(userId, dto, workspaceId, options);
  }

  async getToday(userId: string) {
    return this.punchService.getToday(userId);
  }

  async syncOfflinePunches(
    userId: string,
    workspaceId: string | null | undefined,
    dto: SyncOfflinePunchesDto,
  ) {
    return this.punchService.syncOfflinePunches(userId, workspaceId, dto);
  }

  // ---- Remote requests (attendance-remote.service) ----

  async createRemoteRequest(userId: string, dto: CreateRemoteRequestDto) {
    return this.remote.createRemoteRequest(userId, dto);
  }

  async getMyRemoteRequests(userId: string) {
    return this.remote.getMyRemoteRequests(userId);
  }

  async getPendingRemoteRequests(
    actorUserId: string,
    actorRole: string,
    workspaceId?: string | null,
  ) {
    return this.remote.getPendingRemoteRequests(
      actorUserId,
      actorRole,
      workspaceId,
    );
  }

  async decideRemoteRequest(
    actorUserId: string,
    actorRole: string,
    requestId: string,
    dto: DecideRemoteRequestDto,
    workspaceId?: string | null,
  ) {
    return this.remote.decideRemoteRequest(
      actorUserId,
      actorRole,
      requestId,
      dto,
      workspaceId,
    );
  }

  // ---- Exceptions (attendance-exceptions.service) ----

  async getExceptions(
    status?: string,
    fromDate?: string,
    toDate?: string,
    workspaceId?: string | null,
  ) {
    return this.exceptions.getExceptions(status, fromDate, toDate, workspaceId);
  }

  async reviewException(
    actorUserId: string,
    exceptionId: string,
    dto: ReviewExceptionDto,
    workspaceId?: string | null,
  ) {
    return this.exceptions.reviewException(
      actorUserId,
      exceptionId,
      dto,
      workspaceId,
    );
  }

  // ---- Devices (attendance-devices.service) ----

  async enrollDevice(
    userId: string,
    workspaceId: string | null | undefined,
    dto: EnrollDeviceDto,
  ) {
    return this.devices.enrollDevice(userId, workspaceId, dto);
  }

  async listMyDevices(userId: string) {
    return this.devices.listMyDevices(userId);
  }

  async revokeDevice(userId: string, dto: RevokeDeviceDto) {
    return this.devices.revokeDevice(userId, dto);
  }

  // ---- Queries (attendance-queries.service) ----

  async getMyHistory(userId: string, limit: number = 30, offset: number = 0) {
    return this.queries.getMyHistory(userId, limit, offset);
  }

  async getAllAttendance(
    limit: number = 50,
    workspaceId?: string | null,
    options?: ListQueryOptions,
  ) {
    return this.queries.getAllAttendance(limit, workspaceId, options);
  }

  async getAllRecords(
    limit: number = 100,
    workspaceId?: string | null,
    options?: ListQueryOptions,
  ) {
    return this.queries.getAllRecords(limit, workspaceId, options);
  }

  async getTeamAttendance(
    _managerUserId: string,
    date?: string,
    workspaceId?: string | null,
  ) {
    return this.queries.getTeamAttendance(_managerUserId, date, workspaceId);
  }

  async getTeamStatus(date?: string, workspaceId?: string | null) {
    return this.queries.getTeamStatus(date, workspaceId);
  }

  // ---- Shifts (attendance-shifts.service) ----

  async listShifts(workspaceId?: string | null) {
    return this.shifts.listShifts(workspaceId);
  }

  async createShift(
    dto: {
      name: string;
      startTime?: string;
      endTime?: string;
      graceMinutes?: number;
      overtimeThresholdMinutes?: number;
      isDefault?: boolean;
    },
    workspaceId?: string,
  ) {
    return this.shifts.createShift(dto, workspaceId);
  }

  async assignShift(
    dto: { userId: string; shiftId: string; effectiveFrom?: string },
    workspaceId?: string | null,
  ) {
    return this.shifts.assignShift(dto, workspaceId);
  }
}
