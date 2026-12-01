import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

/**
 * Phase E — shift definitions and resolution, extracted from the former
 * AttendanceService god class with no behaviour change.
 */
@Injectable()
export class AttendanceShiftsService {
  constructor(private prisma: PrismaService) {}

  async resolveActiveShift(userId: string, workspaceId?: string | null) {
    if (!(this.prisma as any).shiftAssignment?.findFirst) return null;
    const now = new Date();
    const assignment = await (this.prisma as any).shiftAssignment.findFirst({
      where: {
        userId,
        effectiveFrom: { lte: now },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: now } }],
      },
      include: { shift: true },
      orderBy: { effectiveFrom: 'desc' },
    });
    if (assignment?.shift) return assignment.shift;
    if (!(this.prisma as any).shift?.findFirst) return null;
    return (this.prisma as any).shift.findFirst({
      // Never fail open: without a workspace context only the legacy
      // global (workspaceId = NULL) default shift may match.
      where: { workspaceId: workspaceId ?? null, isDefault: true },
    });
  }

  async listShifts(workspaceId?: string | null) {
    if (!workspaceId) {
      throw new ForbiddenException('A workspace context is required to list shifts.');
    }
    return this.prisma.shift.findMany({
      where: { workspaceId },
      include: { _count: { select: { assignments: true } } },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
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
    if (dto.isDefault && workspaceId) {
      await this.prisma.shift.updateMany({
        where: { workspaceId, isDefault: true },
        data: { isDefault: false },
      });
    }
    return this.prisma.shift.create({
      data: {
        workspaceId: workspaceId ?? null,
        name: dto.name.trim(),
        startTime: dto.startTime ?? '09:00',
        endTime: dto.endTime ?? '17:00',
        graceMinutes: dto.graceMinutes ?? 15,
        overtimeThresholdMinutes: dto.overtimeThresholdMinutes ?? 30,
        isDefault: dto.isDefault ?? false,
      },
    });
  }

  async assignShift(
    dto: { userId: string; shiftId: string; effectiveFrom?: string },
    workspaceId?: string | null,
  ) {
    if (!workspaceId) {
      throw new ForbiddenException('A workspace context is required to assign shifts.');
    }
    const shift = await this.prisma.shift.findUnique({ where: { id: dto.shiftId } });
    if (!shift || (shift.workspaceId && shift.workspaceId !== workspaceId)) {
      throw new NotFoundException('Shift not found.');
    }
    return this.prisma.shiftAssignment.create({
      data: {
        workspaceId: workspaceId ?? null,
        userId: dto.userId,
        shiftId: dto.shiftId,
        effectiveFrom: dto.effectiveFrom ? new Date(dto.effectiveFrom) : new Date(),
      },
      include: { shift: true },
    });
  }
}
