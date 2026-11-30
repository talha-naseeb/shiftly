import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  CreateRemoteRequestDto,
  DecideRemoteRequestDto,
  RemoteRequestDecision,
} from './dto/remote-request.dto';

/**
 * Phase E — remote-work requests, extracted from the former
 * AttendanceService god class with no behaviour change.
 */
@Injectable()
export class AttendanceRemoteService {
  constructor(private prisma: PrismaService) {}

  async createRemoteRequest(userId: string, dto: CreateRemoteRequestDto) {
    if (dto.startDateIso > dto.endDateIso) {
      throw new BadRequestException('Start date cannot be after end date.');
    }

    if (!this.prisma.remoteWorkRequest) {
      throw new BadRequestException('Remote request feature is not enabled.');
    }

    // Check for existing pending or approved requests overlapping this range
    const overlapping = await this.prisma.remoteWorkRequest.findFirst({
      where: {
        userId,
        status: { in: ['PENDING', 'APPROVED'] },
        startDateIso: { lte: dto.endDateIso },
        endDateIso: { gte: dto.startDateIso },
      },
    });

    if (overlapping) {
      throw new BadRequestException(
        'A remote work request already exists for one or more dates in this range.',
      );
    }

    const request = await this.prisma.remoteWorkRequest.create({
      data: {
        userId,
        startDateIso: dto.startDateIso,
        endDateIso: dto.endDateIso,
        reason: dto.reason,
        status: 'PENDING',
      },
    });

    return {
      message: 'Remote work request submitted successfully. Awaiting manager approval.',
      request,
    };
  }

  async getMyRemoteRequests(userId: string) {
    if (!this.prisma.remoteWorkRequest) return [];
    return this.prisma.remoteWorkRequest.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        decidedBy: { select: { fullName: true, employeeId: true } },
      },
    });
  }

  async getPendingRemoteRequests(actorUserId: string, actorRole: string, workspaceId?: string | null) {
    if (!this.prisma.remoteWorkRequest) return [];

    if (actorRole === 'SUPER_ADMIN' || actorRole === 'HR_ADMIN') {
      if (!workspaceId) {
        throw new ForbiddenException('A workspace context is required to list pending remote work requests.');
      }
      // RemoteWorkRequest has no workspaceId column: scope transitively via
      // the requester's ACTIVE membership in the caller's workspace.
      return this.prisma.remoteWorkRequest.findMany({
        where: {
          status: 'PENDING',
          user: { memberships: { some: { workspaceId, status: 'ACTIVE' } } },
        },
        include: {
          user: { select: { fullName: true, employeeId: true, department: true } },
        },
        orderBy: { createdAt: 'asc' },
        take: 100,
      });
    }

    // Line manager: see direct reports only
    return this.prisma.remoteWorkRequest.findMany({
      where: {
        status: 'PENDING',
        user: { managerId: actorUserId },
      },
      include: {
        user: { select: { fullName: true, employeeId: true, department: true } },
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
  }

  async decideRemoteRequest(
    actorUserId: string,
    actorRole: string,
    requestId: string,
    dto: DecideRemoteRequestDto,
    workspaceId?: string | null,
  ) {
    if (!this.prisma.remoteWorkRequest) throw new NotFoundException('Not available.');

    const request = await this.prisma.remoteWorkRequest.findUnique({
      where: { id: requestId },
      include: { user: true },
    });

    if (!request) {
      throw new NotFoundException('Remote work request not found.');
    }

    if (request.status !== 'PENDING') {
      throw new BadRequestException(`Request has already been ${request.status.toLowerCase()}.`);
    }

    if (request.userId === actorUserId) {
      throw new ForbiddenException('You cannot decide your own remote work request.');
    }

    // Role check: HR/Super Admin may only decide requests from their own
    // workspace (checked transitively via the requester's membership);
    // managers can only decide for direct reports.
    if (actorRole === 'SUPER_ADMIN' || actorRole === 'HR_ADMIN') {
      if (!workspaceId) {
        throw new ForbiddenException('A workspace context is required to decide remote work requests.');
      }
      const membership = await this.prisma.membership.findFirst({
        where: { userId: request.userId, workspaceId, status: 'ACTIVE' },
      });
      if (!membership) {
        throw new NotFoundException('Remote work request not found.');
      }
    } else if (request.user.managerId !== actorUserId) {
      throw new ForbiddenException('You can only decide requests for your direct reports.');
    }

    const updated = await this.prisma.remoteWorkRequest.update({
      where: { id: requestId },
      data: {
        status: dto.decision,
        decidedById: actorUserId,
        decidedAt: new Date(),
        rejectionReason: dto.decision === RemoteRequestDecision.REJECTED ? dto.rejectionReason : null,
      },
    });

    // If approved, update existing days in that range to REMOTE
    if (dto.decision === RemoteRequestDecision.APPROVED && this.prisma.attendanceDay) {
      await this.prisma.attendanceDay.updateMany({
        where: {
          userId: request.userId,
          dateIso: { gte: request.startDateIso, lte: request.endDateIso },
        },
        data: {
          mode: 'REMOTE',
          remoteRequestId: request.id,
        },
      });
    }

    return {
      message: `Remote work request has been ${dto.decision.toLowerCase()}.`,
      request: updated,
    };
  }

  // --- Exceptions Management ---
}
