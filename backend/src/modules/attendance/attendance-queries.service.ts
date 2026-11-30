import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { PunchType } from './dto/attendance.dto';
import { getLocalDateIso } from '../../common/utils/timezone.util';
import {
  ListQueryOptions,
  resolveIsoDateRange,
  resolveListPagination,
} from '../../common/utils/pagination.util';

/**
 * Phase E — attendance read models, extracted from the former
 * AttendanceService god class with no behaviour change: personal
 * history, admin lists/records and team views. Phase E WS4 added
 * offset paging and ?from=&to= date-range filtering (on the ISO
 * dateIso column) to the capped admin lists — defaults unchanged.
 */
@Injectable()
export class AttendanceQueriesService {
  constructor(private prisma: PrismaService) {}

  async getMyHistory(userId: string, limit: number = 30, offset: number = 0) {
    const page = resolveListPagination({ limit, offset }, { defaultLimit: 30 });
    return this.prisma.attendanceRecord.findMany({
      where: { userId },
      orderBy: { timestamp: 'desc' },
      take: page.take,
      skip: page.skip,
      include: {
        branch: { select: { name: true, nameAr: true, code: true } },
      },
    });
  }

  async getAllAttendance(
    limit: number = 50,
    workspaceId?: string | null,
    options?: ListQueryOptions,
  ) {
    if (!workspaceId) {
      throw new ForbiddenException('A workspace context is required to list company-wide attendance.');
    }
    const page = resolveListPagination(
      { limit, offset: options?.offset },
      { defaultLimit: 50 },
    );
    const dateRange = resolveIsoDateRange(options);
    return this.prisma.attendanceRecord.findMany({
      where: {
        workspaceId,
        ...(dateRange ? { dateIso: dateRange } : {}),
      },
      orderBy: { timestamp: 'desc' },
      take: page.take,
      skip: page.skip,
      include: {
        user: { select: { fullName: true, employeeId: true, role: true, department: true } },
        branch: { select: { name: true, nameAr: true, code: true } },
      },
    });
  }

  async getAllRecords(
    limit: number = 100,
    workspaceId?: string | null,
    options?: ListQueryOptions,
  ) {
    return this.getAllAttendance(limit, workspaceId, options);
  }

  async getTeamAttendance(_managerUserId: string, date?: string, workspaceId?: string | null) {
    return this.getTeamStatus(date, workspaceId);
  }

  async getTeamStatus(date?: string, workspaceId?: string | null) {
    if (!workspaceId) {
      throw new ForbiddenException('A workspace context is required to view team attendance.');
    }
    const targetDate = date || getLocalDateIso(new Date());

    if (this.prisma.attendanceDay) {
      const days = await this.prisma.attendanceDay.findMany({
        where: { dateIso: targetDate, workspaceId },
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              employeeId: true,
              role: true,
              department: true,
              branch: { select: { name: true } },
            },
          },
          events: { orderBy: { timestamp: 'asc' } },
          exceptions: true,
        },
      });

      return days.map((day) => {
        const lastEvent = day.events[day.events.length - 1];
        return {
          employeeId: day.user.employeeId,
          fullName: day.user.fullName,
          department: day.user.department,
          branchName: day.user.branch?.name || 'Unassigned',
          mode: day.mode,
          status: day.status,
          firstCheckInAt: day.firstCheckInAt,
          lastCheckOutAt: day.lastCheckOutAt,
          workingMinutes: day.workingMinutes,
          breakMinutes: day.breakMinutes,
          openExceptionCount: day.openExceptionCount,
          currentStatus:
            lastEvent?.type === PunchType.BREAK_START
              ? 'ON_BREAK'
              : lastEvent?.type === PunchType.CHECK_IN
                ? 'CHECKED_IN'
                : 'CHECKED_OUT',
        };
      });
    }

    const records = await this.prisma.attendanceRecord.findMany({
      where: { dateIso: targetDate, workspaceId },
      include: {
        user: { select: { fullName: true, employeeId: true, role: true, department: true } },
      },
    });
    return records;
  }
}
