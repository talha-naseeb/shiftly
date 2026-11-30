import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  ReviewExceptionDto,
  ExceptionReviewDecision,
} from './dto/exception-review.dto';

/**
 * Phase E — attendance exception review, extracted from the former
 * AttendanceService god class with no behaviour change.
 */
@Injectable()
export class AttendanceExceptionsService {
  constructor(private prisma: PrismaService) {}

  async getExceptions(status?: string, fromDate?: string, toDate?: string, workspaceId?: string | null) {
    if (!workspaceId) {
      throw new ForbiddenException('A workspace context is required to list attendance exceptions.');
    }
    if (!this.prisma.attendanceException) return [];

    // AttendanceException has no workspaceId column: scope via its day.
    const where: any = { day: { workspaceId } };
    if (status) where.status = status;
    if (fromDate || toDate) {
      where.day.dateIso = {
        gte: fromDate || undefined,
        lte: toDate || undefined,
      };
    }

    return this.prisma.attendanceException.findMany({
      where,
      include: {
        day: {
          include: {
            user: { select: { fullName: true, employeeId: true, department: true } },
          },
        },
        record: true,
        reviewedBy: { select: { fullName: true, employeeId: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async reviewException(
    actorUserId: string,
    exceptionId: string,
    dto: ReviewExceptionDto,
    workspaceId?: string | null,
  ) {
    if (!workspaceId) {
      throw new ForbiddenException('A workspace context is required to review attendance exceptions.');
    }
    if (!this.prisma.attendanceException) throw new NotFoundException('Not available.');

    const exception = await this.prisma.attendanceException.findUnique({
      where: { id: exceptionId },
      include: { day: true },
    });

    if (!exception || exception.day?.workspaceId !== workspaceId) {
      throw new NotFoundException('Attendance exception not found.');
    }

    const updated = await this.prisma.attendanceException.update({
      where: { id: exceptionId },
      data: {
        status: dto.decision,
        reviewedById: actorUserId,
        reviewedAt: new Date(),
        reviewNote: dto.reviewNote,
      },
    });

    // If accepted, update day's open exception count
    if (this.prisma.attendanceDay) {
      const remainingOpen = await this.prisma.attendanceException.count({
        where: { dayId: exception.dayId, status: 'OPEN' },
      });
      await this.prisma.attendanceDay.update({
        where: { id: exception.dayId },
        data: {
          openExceptionCount: remainingOpen,
          status: remainingOpen === 0 ? 'VERIFIED' : 'FLAGGED',
        },
      });
    }

    return {
      message: `Exception marked as ${dto.decision.toLowerCase()}.`,
      exception: updated,
    };
  }

  // --- Offline & Device Attestation ---
}
