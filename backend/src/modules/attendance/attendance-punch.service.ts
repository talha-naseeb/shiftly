import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma.service';
import {
  PunchAttendanceDto,
  PunchType,
  SyncOfflinePunchesDto,
} from './dto/attendance.dto';
import { isWithinGeofence } from '../../common/utils/haversine.util';
import {
  calculateShiftLateMinutes,
  calculateShiftOvertimeMinutes,
} from '../../common/utils/shift.util';
import {
  getLocalDateIso,
  resolveUserTimezone,
  formatLocalClockTime,
} from '../../common/utils/timezone.util';
import { AttendanceShiftsService } from './attendance-shifts.service';
import { DeviceAttestationService } from './device-attestation.service';

/**
 * Phase E — the punch core, extracted from the former AttendanceService
 * god class with no behaviour change: anti-spoofing evaluation (Phase B
 * signals vs server-computed verdicts), day lifecycle, punch, today view
 * and the signed offline-sync replay path.
 */
@Injectable()
export class AttendancePunchService {
  private readonly logger = new Logger(AttendancePunchService.name);

  constructor(
    private prisma: PrismaService,
    private configService: ConfigService,
    private shifts: AttendanceShiftsService,
    private deviceAttestation: DeviceAttestationService,
  ) {}

  /**
   * Evaluates the anti-spoofing criteria against the incoming punch payload.
   *
   * Phase B: layers 1, 4 and 6 read client-declared booleans, so they can no longer
   * decide the verdict. They are collected as `signals` and surface as a FLAGGED
   * record plus an exception, while the layers the server can compute itself
   * (accuracy, clock drift, geofence) still reject the punch outright.
   */
  private validateAntiSpoofing(
    dto: PunchAttendanceDto,
    branch: { latitude: number; longitude: number; geofenceRadiusMeters: number; name: string },
    offlineWindowMinutes?: number,
  ) {
    const serverNow = Date.now();
    const clientTime = new Date(dto.clientTimestamp).getTime();
    const signals: string[] = [];

    if (!Number.isFinite(dto.latitude) || dto.latitude < -90 || dto.latitude > 90) {
      throw new BadRequestException('Latitude must be a valid value between -90 and 90 degrees.');
    }
    if (!Number.isFinite(dto.longitude) || dto.longitude < -180 || dto.longitude > 180) {
      throw new BadRequestException('Longitude must be a valid value between -180 and 180 degrees.');
    }
    if (!Number.isFinite(dto.accuracyMeters) || dto.accuracyMeters < 0) {
      throw new BadRequestException('GPS accuracy must be a non-negative number.');
    }
    if (!Number.isFinite(clientTime)) {
      throw new BadRequestException('Client timestamp is invalid.');
    }

    // Layer 1: Mock Location Detection (client signal)
    if (dto.isMockLocation) {
      signals.push('MOCK_LOCATION_SIGNAL');
    }

    // Layer 2: GPS Accuracy Radius <= 50m
    const maxAccuracy = this.configService.get<number>('security.maxAllowedGpsAccuracyMeters') || 50;
    if (dto.accuracyMeters > maxAccuracy) {
      throw new BadRequestException(
        `Anti-Spoofing Layer 2 Violation: GPS accuracy radius (${dto.accuracyMeters.toFixed(1)}m) exceeds maximum allowable ${maxAccuracy}m threshold. Please move to an open area.`,
      );
    }

    // Layer 3: NTP Server Time Synchronization (Drift <= 5 min).
    // Queued offline punches are legitimately stale, so they get the sync window instead.
    const maxDriftMinutes =
      offlineWindowMinutes ??
      (this.configService.get<number>('security.maxAllowedNtpDriftMinutes') || 5);
    const driftMs = Math.abs(serverNow - clientTime);
    if (driftMs > maxDriftMinutes * 60 * 1000) {
      const driftSeconds = Math.round(driftMs / 1000);
      throw new BadRequestException(
        `Anti-Spoofing Layer 3 Violation: Device clock is out of sync by ${driftSeconds}s (max allowed ${maxDriftMinutes * 60}s). Enable Automatic Date & Time.`,
      );
    }

    // Layer 4: Root / Jailbreak Integrity (client signal)
    if (dto.isDeviceRooted) {
      signals.push('ROOTED_DEVICE_SIGNAL');
    }

    // Layer 5: Branch Geofence Boundary Check (office check-in punches only).
    // Non-blocking checkout creates an exception rather than failing.
    const { isInside, distanceMeters } = isWithinGeofence(
      dto.latitude,
      dto.longitude,
      branch.latitude,
      branch.longitude,
      branch.geofenceRadiusMeters,
    );

    if (dto.workMode !== 'REMOTE' && !isInside && dto.type === PunchType.CHECK_IN) {
      throw new BadRequestException(
        `Anti-Spoofing Layer 5 Violation: You are ${distanceMeters}m away from ${branch.name}. Must be within ${branch.geofenceRadiusMeters}m geofence.`,
      );
    }

    // Layer 6: Biometric Authentication Check (client signal)
    if (dto.biometricVerified === false) {
      signals.push('BIOMETRIC_UNVERIFIED_SIGNAL');
    }

    return { isInside, distanceMeters, signals };
  }

  /**
   * Lazily finds or creates the day container for the user's local date.
   */
  private async getOrCreateDay(userId: string, user: any, dateIso: string, workspaceId?: string | null) {
    if (!this.prisma.attendanceDay) {
      return null;
    }

    let day = await this.prisma.attendanceDay.findUnique({
      where: { userId_dateIso: { userId, dateIso } },
      include: {
        events: { orderBy: { timestamp: 'asc' } },
        exceptions: true,
      },
    });

    if (!day) {
      // Determine initial day mode
      let mode: 'OFFICE' | 'REMOTE' = user.isRemoteAllowed ? 'REMOTE' : 'OFFICE';
      let remoteRequestId: string | null = null;

      if (!user.isRemoteAllowed && this.prisma.remoteWorkRequest) {
        const approvedReq = await this.prisma.remoteWorkRequest.findFirst({
          where: {
            userId,
            status: 'APPROVED',
            startDateIso: { lte: dateIso },
            endDateIso: { gte: dateIso },
          },
        });
        if (approvedReq) {
          mode = 'REMOTE';
          remoteRequestId = approvedReq.id;
        }
      }

      day = await this.prisma.attendanceDay.create({
        data: {
          userId,
          workspaceId: workspaceId ?? null,
          dateIso,
          mode,
          remoteRequestId,
          status: 'INCOMPLETE',
        },
        include: {
          events: { orderBy: { timestamp: 'asc' } },
          exceptions: true,
        },
      });
    }

    return day;
  }

  async punch(
    userId: string,
    dto: PunchAttendanceDto,
    workspaceId?: string | null,
    options?: { offlineWindowMinutes?: number },
  ) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { branch: true },
    });

    if (!user) {
      throw new NotFoundException('Employee record not found.');
    }

    // Super Admin is exempt from punches
    if (user.role === 'SUPER_ADMIN') {
      return {
        message: 'Super Administrator accounts are exempt from daily attendance punches.',
        status: 'EXEMPT',
      };
    }

    const branch = await this.prisma.branch.findUnique({
      where: { id: dto.branchId },
    });

    if (!branch) {
      throw new NotFoundException(`Branch with ID ${dto.branchId} does not exist.`);
    }

    if (user.branchId !== branch.id) {
      throw new ForbiddenException('Attendance can only be recorded against your assigned branch.');
    }

    // Tenant isolation: a branch that belongs to a workspace can only be
    // punched against by callers acting in that same workspace.
    if (branch.workspaceId && branch.workspaceId !== (workspaceId ?? null)) {
      throw new ForbiddenException('Attendance can only be recorded against a branch in your workspace.');
    }

    const userTimezone = resolveUserTimezone(user);
    const todayIso = getLocalDateIso(new Date(), userTimezone);

    // Validate Remote Mode: (1) standing remote OR (2) approved remote request
    if (dto.workMode === 'REMOTE') {
      if (!user.isRemoteAllowed) {
        const approvedRemote = this.prisma.remoteWorkRequest
          ? await this.prisma.remoteWorkRequest.findFirst({
              where: {
                userId,
                status: 'APPROVED',
                startDateIso: { lte: todayIso },
                endDateIso: { gte: todayIso },
              },
            })
          : null;

        if (!approvedRemote) {
          throw new ForbiddenException('Remote attendance is not enabled for this account.');
        }
      }
    }

    // Phase B: the device verdict is resolved before any day/record state is touched, so a
    // replayed event id cannot advance the check-in state machine.
    const attestation = await this.deviceAttestation.verify({
      userId,
      deviceId: dto.deviceId,
      signature: dto.punchSignature,
      windowSeconds: options?.offlineWindowMinutes
        ? options.offlineWindowMinutes * 60
        : undefined,
      payload: {
        userId,
        deviceId: dto.deviceId || '',
        type: dto.type,
        clientTimestamp: dto.clientTimestamp,
        latitude: dto.latitude,
        longitude: dto.longitude,
        accuracyMeters: dto.accuracyMeters,
        branchId: dto.branchId,
        clientEventId: dto.clientEventId,
      },
    });

    if (attestation.status === 'REPLAYED') {
      await this.prisma.auditLog.create({
        data: {
          actorUserId: userId,
          workspaceId: workspaceId ?? null,
          action: 'ATTENDANCE_PUNCH_REPLAY_REJECTED',
          resource: 'AttendanceRecord',
          detailsJson: { type: dto.type, clientEventId: dto.clientEventId, reason: attestation.reason },
        },
      });
      throw new ConflictException(attestation.reason);
    }

    const todayDay = await this.getOrCreateDay(userId, user, todayIso, workspaceId);

    // Query today's existing punches
    const todayPunches = await this.prisma.attendanceRecord.findMany({
      where: { userId, dateIso: todayIso },
      orderBy: { timestamp: 'asc' },
    });
    const lastPunch = todayPunches[todayPunches.length - 1];

    // State machine transitions
    if (dto.type === PunchType.CHECK_IN) {
      if (lastPunch && lastPunch.type !== PunchType.CHECK_OUT) {
        throw new BadRequestException('You are already checked in. Submit a check-out first.');
      }
    } else if (dto.type === PunchType.BREAK_START) {
      if (!lastPunch || lastPunch.type === PunchType.CHECK_OUT) {
        throw new BadRequestException('You must check in before taking a break.');
      }
      if (lastPunch.type === PunchType.BREAK_START) {
        throw new BadRequestException('You are already on break.');
      }
    } else if (dto.type === PunchType.BREAK_END) {
      if (!lastPunch || lastPunch.type !== PunchType.BREAK_START) {
        throw new BadRequestException('You are not currently on a break.');
      }
    } else if (dto.type === PunchType.CHECK_OUT) {
      if (!lastPunch || lastPunch.type === PunchType.CHECK_OUT) {
        throw new BadRequestException('You must check in before submitting a check-out.');
      }
    }

    // Run the anti-spoofing engine
    let isInside = true;
    let distanceMeters = 0;
    let clientSignals: string[] = [];
    try {
      ({ isInside, distanceMeters, signals: clientSignals } = this.validateAntiSpoofing(
        dto,
        branch,
        options?.offlineWindowMinutes,
      ));
    } catch (error) {
      try {
        await this.prisma.auditLog.create({
          data: {
            actorUserId: userId,
            workspaceId: workspaceId ?? null,
            action: 'ATTENDANCE_PUNCH_REJECTED',
            resource: 'AttendanceRecord',
            detailsJson: {
              type: dto.type,
              branchId: dto.branchId,
              workMode: dto.workMode || 'OFFICE',
              reason: error instanceof Error ? error.message : 'Unknown validation failure',
            },
          },
        });
      } catch (auditError) {
        this.logger.error('Failed to write attendance rejection audit log.', auditError);
      }
      throw error;
    }

    const isGeofenceException =
      dto.workMode !== 'REMOTE' && !isInside && dto.type === PunchType.CHECK_OUT;

    const recordStatus =
      attestation.status === 'VERIFIED' && clientSignals.length === 0 && !isGeofenceException
        ? 'VERIFIED'
        : 'FLAGGED';
    const securityFlags: string[] = [];
    if (dto.workMode === 'REMOTE') securityFlags.push('AUTHORIZED_REMOTE_HUB');
    if (isGeofenceException) securityFlags.push('OUTSIDE_GEOFENCE_CHECKOUT');
    securityFlags.push(...clientSignals);
    if (attestation.status !== 'VERIFIED') securityFlags.push(`ATTESTATION_${attestation.status}`);

    const now = new Date();
    const clockTime = formatLocalClockTime(now, userTimezone);

    const record = await this.prisma.attendanceRecord.create({
      data: {
        userId,
        workspaceId: workspaceId ?? null,
        dayId: todayDay?.id,
        branchId: branch.id,
        type: dto.type,
        timestamp: now,
        dateIso: todayIso,
        clockInTime: dto.type === PunchType.CHECK_IN ? clockTime : null,
        clockOutTime: dto.type === PunchType.CHECK_OUT ? clockTime : null,
        latitude: dto.latitude,
        longitude: dto.longitude,
        accuracyMeters: dto.accuracyMeters,
        distanceToBranch: distanceMeters,
        isMockLocation: dto.isMockLocation ?? false,
        isDeviceRooted: dto.isDeviceRooted ?? false,
        biometricVerified: dto.biometricVerified ?? false,
        attestationStatus: attestation.status,
        attestationReason: attestation.reason,
        attestationProvider: attestation.provider,
        deviceRegistrationId: attestation.deviceRegistrationId,
        workMode: dto.workMode === 'REMOTE' ? 'REMOTE' : 'OFFICE',
        wifiBssid: dto.wifiBssid,
        wasOfflineSynced: options?.offlineWindowMinutes !== undefined,
        securityFlags,
        status: recordStatus,
        notes: dto.notes,
        clientEventId: dto.clientEventId,
        reasonCode: dto.reasonCode,
      },
      include: {
        branch: {
          select: { name: true, nameAr: true, code: true },
        },
      },
    });

    // Update AttendanceDay and handle duration / exceptions
    if (todayDay && this.prisma.attendanceDay) {
      const updateData: any = {};

      if (dto.type === PunchType.CHECK_IN && !todayDay.firstCheckInAt) {
        updateData.firstCheckInAt = now;
        const shift = await this.shifts.resolveActiveShift(userId, workspaceId);
        if (shift) {
          const tz = resolveUserTimezone(user);
          updateData.lateMinutes = calculateShiftLateMinutes(now, tz, shift);
        }
      }

      // Handle break elapsed time on BREAK_END
      if (dto.type === PunchType.BREAK_END && lastPunch?.type === PunchType.BREAK_START) {
        const breakDurationMin = Math.max(
          1,
          Math.round((now.getTime() - new Date(lastPunch.timestamp).getTime()) / 60000),
        );
        updateData.breakMinutes = (todayDay.breakMinutes || 0) + breakDurationMin;
      }

      // Handle checkout: auto-close open break if any, update working time
      if (dto.type === PunchType.CHECK_OUT) {
        updateData.lastCheckOutAt = now;
        let additionalBreakMinutes = 0;

        if (lastPunch?.type === PunchType.BREAK_START) {
          additionalBreakMinutes = Math.max(
            1,
            Math.round((now.getTime() - new Date(lastPunch.timestamp).getTime()) / 60000),
          );
          updateData.breakMinutes = (todayDay.breakMinutes || 0) + additionalBreakMinutes;
        }

        const firstIn = todayDay.firstCheckInAt || now;
        const totalElapsedMin = Math.max(
          0,
          Math.round((now.getTime() - new Date(firstIn).getTime()) / 60000),
        );
        const finalBreakMin = (todayDay.breakMinutes || 0) + additionalBreakMinutes;
        updateData.workingMinutes = Math.max(0, totalElapsedMin - finalBreakMin);
        const shift = await this.shifts.resolveActiveShift(userId, workspaceId);
        if (shift) {
          const tz = resolveUserTimezone(user);
          updateData.overtimeMinutes = calculateShiftOvertimeMinutes(now, tz, shift);
        }
        updateData.status =
          todayDay.openExceptionCount > 0 || recordStatus === 'FLAGGED' ? 'FLAGGED' : 'VERIFIED';
      }

      // Record non-blocking geofence exception
      if (isGeofenceException && this.prisma.attendanceException) {
        await this.prisma.attendanceException.create({
          data: {
            dayId: todayDay.id,
            recordId: record.id,
            type: 'OUTSIDE_OFFICE_GEOFENCE',
            severity: 'MEDIUM',
            status: 'OPEN',
            detailsJson: {
              distanceMeters: Math.round(distanceMeters),
              geofenceRadiusMeters: branch.geofenceRadiusMeters,
              branchName: branch.name,
            },
          },
        });
        updateData.openExceptionCount = (todayDay.openExceptionCount || 0) + 1;
      }

      // Phase B: device evidence exceptions, so a reviewer sees why a punch is flagged
      if (this.prisma.attendanceException) {
        const evidenceExceptions: Array<{ type: 'UNATTESTED_PUNCH' | 'ATTESTATION_FAILED' | 'CLIENT_TRUST_SIGNAL'; severity: 'MEDIUM' | 'HIGH' }> = [];

        if (attestation.status === 'UNATTESTED') {
          evidenceExceptions.push({ type: 'UNATTESTED_PUNCH', severity: 'MEDIUM' });
        } else if (attestation.status === 'FAILED') {
          evidenceExceptions.push({ type: 'ATTESTATION_FAILED', severity: 'HIGH' });
        }
        if (clientSignals.length > 0) {
          evidenceExceptions.push({ type: 'CLIENT_TRUST_SIGNAL', severity: 'HIGH' });
        }

        for (const evidenceException of evidenceExceptions) {
          await this.prisma.attendanceException.create({
            data: {
              dayId: todayDay.id,
              recordId: record.id,
              type: evidenceException.type,
              severity: evidenceException.severity,
              status: 'OPEN',
              detailsJson: {
                attestationStatus: attestation.status,
                attestationReason: attestation.reason,
                attestationProvider: attestation.provider,
                clientSignals,
                deviceId: dto.deviceId ?? null,
              },
            },
          });
          updateData.openExceptionCount =
            (updateData.openExceptionCount ?? todayDay.openExceptionCount ?? 0) + 1;
          updateData.status = 'FLAGGED';
        }
      }

      if (Object.keys(updateData).length > 0) {
        await this.prisma.attendanceDay.update({
          where: { id: todayDay.id },
          data: updateData,
        });
      }
    }

    this.logger.log(
      `Attendance punch [${dto.type}] recorded for user ${user.employeeId} at ${branch.name} (${distanceMeters}m)`,
    );

    try {
      await this.prisma.auditLog.create({
        data: {
          actorUserId: userId,
          workspaceId: workspaceId ?? null,
          action: 'ATTENDANCE_PUNCH_ACCEPTED',
          resource: 'AttendanceRecord',
          detailsJson: {
            recordId: record.id,
            type: dto.type,
            branchId: branch.id,
            branchName: branch.name,
            workMode: dto.workMode === 'REMOTE' ? 'REMOTE' : 'OFFICE',
            distanceMeters: Math.round(distanceMeters),
            isException: isGeofenceException,
          },
        },
      });
    } catch (auditError) {
      this.logger.error('Failed to write attendance acceptance audit log.', auditError);
    }

    const actionText =
      dto.type === PunchType.CHECK_IN
        ? 'Check-in'
        : dto.type === PunchType.CHECK_OUT
          ? 'Check-out'
          : dto.type === PunchType.BREAK_START
            ? 'Break started'
            : 'Break ended';

    return {
      message: `${actionText} recorded successfully.${recordStatus === 'FLAGGED' ? ' Flagged for HR review.' : ''}`,
      status: recordStatus,
      attestationStatus: attestation.status,
      record,
    };
  }

  /**
   * Returns today's AttendanceDay summary with active break and check-in state.
   */
  async getToday(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { branch: true },
    });
    if (!user) throw new NotFoundException('Employee not found.');

    const userTimezone = resolveUserTimezone(user);
    const todayIso = getLocalDateIso(new Date(), userTimezone);

    const day = this.prisma.attendanceDay
      ? await this.prisma.attendanceDay.findUnique({
          where: { userId_dateIso: { userId, dateIso: todayIso } },
          include: {
            events: { orderBy: { timestamp: 'asc' } },
            exceptions: true,
          },
        })
      : null;

    const lastEvent = day?.events?.[day.events.length - 1];
    const isCheckedIn = !!lastEvent && lastEvent.type !== PunchType.CHECK_OUT;
    const isOnBreak = !!lastEvent && lastEvent.type === PunchType.BREAK_START;

    return {
      dateIso: todayIso,
      timezone: userTimezone,
      day: day || null,
      isCheckedIn,
      isOnBreak,
      firstCheckInAt: day?.firstCheckInAt || null,
      lastCheckOutAt: day?.lastCheckOutAt || null,
      workingMinutes: day?.workingMinutes || 0,
      breakMinutes: day?.breakMinutes || 0,
      openExceptionCount: day?.openExceptionCount || 0,
    };
  }

  // --- Remote Work Requests ---

  /**
   * Phase B: queued offline punches are accepted only through the same signature
   * verifier as live punches, with a wider staleness window. Each item is reported
   * back individually so the client can drop accepted events and retry rejected ones.
   */
  async syncOfflinePunches(
    userId: string,
    workspaceId: string | null | undefined,
    dto: SyncOfflinePunchesDto,
  ) {
    if (!dto.punches?.length) {
      return { accepted: 0, rejected: 0, results: [] };
    }

    const windowHours =
      this.configService.get<number>('attestation.offlineSyncWindowHours') || 72;

    const results: Array<{
      queueId: string;
      status: 'ACCEPTED' | 'REJECTED';
      reason?: string;
      recordId?: string;
    }> = [];

    for (const item of dto.punches) {
      const payload: PunchAttendanceDto = {
        ...new PunchAttendanceDto(),
        type: item.type,
        latitude: item.latitude,
        longitude: item.longitude,
        accuracyMeters: item.accuracyMeters,
        clientTimestamp: item.clientTimestamp,
        branchId: item.branchId,
        deviceId: item.deviceId,
        punchSignature: item.punchSignature,
        clientEventId: item.clientEventId,
        isMockLocation: item.isMockLocation,
        isDeviceRooted: item.isDeviceRooted,
        biometricVerified: item.biometricVerified,
        workMode: item.workMode,
      };

      try {
        const result = await this.punch(userId, payload, workspaceId, {
          offlineWindowMinutes: windowHours * 60,
        });
        results.push({
          queueId: item.queueId,
          status: 'ACCEPTED',
          recordId: (result as { record?: { id: string } })?.record?.id,
        });
      } catch (error) {
        results.push({
          queueId: item.queueId,
          status: 'REJECTED',
          reason: error instanceof Error ? error.message : 'Unknown sync failure',
        });
      }
    }

    return {
      accepted: results.filter((result) => result.status === 'ACCEPTED').length,
      rejected: results.filter((result) => result.status === 'REJECTED').length,
      results,
    };
  }
}
