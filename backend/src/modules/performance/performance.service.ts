import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  NotificationType,
  PerformanceCycleStatus,
  PerformanceGoalLevel,
  Prisma,
  UserRole,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../../common/services/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  ListQueryOptions,
  resolveListPagination,
} from '../../common/utils/pagination.util';
import {
  AdvancePerformanceCycleDto,
  CalibrateEvaluationDto,
  CreatePerformanceCycleDto,
  CreatePerformanceGoalDto,
  RequestPerformanceFeedbackDto,
  SubmitManagerEvaluationDto,
  SubmitPerformanceFeedbackDto,
  SubmitSelfEvaluationDto,
  UpdatePerformanceGoalDto,
} from './dto/performance.dto';

/**
 * Phase G — Performance Management (PRD-next-phases.md §Phase G).
 *
 * Goals/OKRs (company -> team -> individual), review cycles, self + manager
 * evaluations, 360 feedback and HR calibration.
 *
 * VISIBILITY (the P0 rule of this module — every read is shaped per viewer):
 * - Tenant isolation: every query carries the caller's workspaceId; a row
 *   from another workspace is indistinguishable from a missing row (404).
 * - An employee sees ONLY their own goals, their own self-evaluation, and —
 *   once the cycle is RELEASED — their manager rating/comments and the
 *   calibrated final rating. Before release the manager/final fields are
 *   physically omitted from the payload, never just flagged.
 * - A manager sees their direct reports (User.managerId, the convention the
 *   claims/leaves modules use). Peers get 404 on each other's evaluations
 *   and cannot browse each other's 360 feedback under any endpoint.
 * - Submitted 360 feedback is visible to HR and the subject's manager only;
 *   the subject never sees raw peer feedback (the manager folds it into the
 *   manager evaluation). A reviewer sees their own requests/submissions.
 *
 * CYCLE STATE MACHINE (forward-only, one step at a time, enforced here):
 *   DRAFT -> SELF_REVIEW -> MANAGER_REVIEW -> CALIBRATION -> RELEASED -> CLOSED
 * Entering SELF_REVIEW snapshots the participants (one evaluation row per
 * ACTIVE workspace member). Stage changes enqueue notifications through
 * NotificationsService (persisted in-app + PUSH outbox) — never inline sends.
 */
@Injectable()
export class PerformanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit?: AuditService,
    private readonly notifications?: NotificationsService,
  ) {}

  private requireWorkspaceId(workspaceId?: string | null): string {
    if (!workspaceId) {
      throw new ForbiddenException(
        'Workspace context is required for performance access.',
      );
    }
    return workspaceId;
  }

  private isHr(role: string): boolean {
    return role === UserRole.HR_ADMIN || role === UserRole.SUPER_ADMIN;
  }

  private async getCycleOrThrow(cycleId: string, workspaceId: string) {
    const cycle = await this.prisma.performanceCycle.findFirst({
      where: { id: cycleId, workspaceId },
    });
    if (!cycle) {
      throw new NotFoundException('Performance cycle not found.');
    }
    return cycle;
  }

  /** Active workspace member or 404 — membership is the tenant boundary. */
  private async getMemberOrThrow(workspaceId: string, userId: string) {
    const membership = await this.prisma.membership.findFirst({
      where: { workspaceId, userId, status: 'ACTIVE' },
      include: { user: true },
    });
    if (!membership) {
      throw new NotFoundException('Employee not found in this workspace.');
    }
    return membership;
  }

  private async directReportIds(actorUserId: string): Promise<string[]> {
    const reports = await this.prisma.user.findMany({
      where: { managerId: actorUserId, isActive: true },
      select: { id: true },
    });
    return reports.map((r) => r.id);
  }

  // -------------------------------------------------------------------------
  // Cycles
  // -------------------------------------------------------------------------

  async createCycle(
    actorUserId: string,
    dto: CreatePerformanceCycleDto,
    workspaceId?: string | null,
  ) {
    const wsId = this.requireWorkspaceId(workspaceId);
    const periodStart = new Date(dto.periodStart);
    const periodEnd = new Date(dto.periodEnd);
    if (
      Number.isNaN(periodStart.getTime()) ||
      Number.isNaN(periodEnd.getTime()) ||
      periodEnd <= periodStart
    ) {
      throw new BadRequestException(
        'Cycle periodEnd must be after periodStart.',
      );
    }

    const cycle = await this.prisma.performanceCycle.create({
      data: {
        workspaceId: wsId,
        name: dto.name.trim(),
        periodStart,
        periodEnd,
        createdById: actorUserId,
      },
    });

    await this.audit?.record({
      workspaceId: wsId,
      actorUserId,
      action: 'PERFORMANCE_CYCLE_CREATED',
      resource: 'PerformanceCycle',
      details: { cycleId: cycle.id, name: cycle.name },
    });

    return cycle;
  }

  async listCycles(
    workspaceId?: string | null,
    options?: ListQueryOptions,
  ) {
    const wsId = this.requireWorkspaceId(workspaceId);
    const page = resolveListPagination(options, { defaultLimit: 100 });
    const cycles = await this.prisma.performanceCycle.findMany({
      where: { workspaceId: wsId },
      include: { _count: { select: { evaluations: true } } },
      orderBy: { createdAt: 'desc' },
      take: page.take,
      skip: page.skip,
    });
    return cycles.map(({ _count, ...cycle }) => ({
      ...cycle,
      participantCount: _count.evaluations,
    }));
  }

  async getCycle(cycleId: string, workspaceId?: string | null) {
    const wsId = this.requireWorkspaceId(workspaceId);
    const cycle = await this.prisma.performanceCycle.findFirst({
      where: { id: cycleId, workspaceId: wsId },
      include: { _count: { select: { evaluations: true } } },
    });
    if (!cycle) {
      throw new NotFoundException('Performance cycle not found.');
    }
    const { _count, ...rest } = cycle;
    return { ...rest, participantCount: _count.evaluations };
  }

  /** The one legal next stage per status; null means the cycle is finished. */
  private nextStatus(
    status: PerformanceCycleStatus,
  ): PerformanceCycleStatus | null {
    switch (status) {
      case PerformanceCycleStatus.DRAFT:
        return PerformanceCycleStatus.SELF_REVIEW;
      case PerformanceCycleStatus.SELF_REVIEW:
        return PerformanceCycleStatus.MANAGER_REVIEW;
      case PerformanceCycleStatus.MANAGER_REVIEW:
        return PerformanceCycleStatus.CALIBRATION;
      case PerformanceCycleStatus.CALIBRATION:
        return PerformanceCycleStatus.RELEASED;
      case PerformanceCycleStatus.RELEASED:
        return PerformanceCycleStatus.CLOSED;
      default:
        return null;
    }
  }

  async advanceCycle(
    actorUserId: string,
    actorRole: string,
    cycleId: string,
    dto: AdvancePerformanceCycleDto,
    workspaceId?: string | null,
  ) {
    const wsId = this.requireWorkspaceId(workspaceId);
    if (!this.isHr(actorRole)) {
      throw new ForbiddenException(
        'Only HR Admin can advance a performance cycle.',
      );
    }
    const cycle = await this.getCycleOrThrow(cycleId, wsId);
    const expected = this.nextStatus(cycle.status);
    if (!expected || dto.toStatus !== expected) {
      throw new BadRequestException(
        expected
          ? `Cycle in ${cycle.status} can only advance to ${expected}.`
          : `Cycle in ${cycle.status} cannot advance further.`,
      );
    }

    if (dto.toStatus === PerformanceCycleStatus.SELF_REVIEW) {
      await this.snapshotParticipants(cycle.id, wsId);
    }
    if (dto.toStatus === PerformanceCycleStatus.RELEASED) {
      // Any row HR did not explicitly calibrate falls back to the manager
      // rating, so a released result always has a final rating when a
      // manager evaluation exists.
      const unrated = await this.prisma.performanceEvaluation.findMany({
        where: {
          cycleId: cycle.id,
          finalRating: null,
          managerRating: { not: null },
        },
        select: { id: true, managerRating: true },
      });
      for (const row of unrated) {
        await this.prisma.performanceEvaluation.update({
          where: { id: row.id },
          data: { finalRating: row.managerRating },
        });
      }
    }

    const updated = await this.prisma.performanceCycle.update({
      where: { id: cycle.id },
      data: {
        status: dto.toStatus,
        ...(dto.toStatus === PerformanceCycleStatus.RELEASED
          ? { releasedAt: new Date() }
          : {}),
        ...(dto.toStatus === PerformanceCycleStatus.CLOSED
          ? { closedAt: new Date() }
          : {}),
      },
    });

    await this.audit?.record({
      workspaceId: wsId,
      actorUserId,
      action: 'PERFORMANCE_CYCLE_ADVANCED',
      resource: 'PerformanceCycle',
      details: { cycleId: cycle.id, from: cycle.status, to: dto.toStatus },
    });

    await this.notifyStageChange(updated, actorUserId, wsId);
    return updated;
  }

  /** One empty evaluation row per ACTIVE workspace member (idempotent). */
  private async snapshotParticipants(cycleId: string, workspaceId: string) {
    const memberships = await this.prisma.membership.findMany({
      where: { workspaceId, status: 'ACTIVE' },
      select: { userId: true },
    });
    if (memberships.length === 0) {
      return;
    }
    await this.prisma.performanceEvaluation.createMany({
      data: memberships.map((m) => ({
        workspaceId,
        cycleId,
        userId: m.userId,
      })),
      skipDuplicates: true,
    });
  }

  private async notifyStageChange(
    cycle: { id: string; name: string; status: PerformanceCycleStatus },
    actorUserId: string,
    workspaceId: string,
  ) {
    if (!this.notifications) {
      return;
    }

    if (
      cycle.status === PerformanceCycleStatus.SELF_REVIEW ||
      cycle.status === PerformanceCycleStatus.RELEASED
    ) {
      const evaluations = await this.prisma.performanceEvaluation.findMany({
        where: { cycleId: cycle.id },
        select: { userId: true },
      });
      if (evaluations.length === 0) {
        return;
      }
      const opened = cycle.status === PerformanceCycleStatus.SELF_REVIEW;
      await this.notifications.createNotifications(
        evaluations.map((row) => ({
          userId: row.userId,
          actorId: actorUserId,
          type: opened
            ? NotificationType.PERFORMANCE_CYCLE_OPENED
            : NotificationType.PERFORMANCE_RESULTS_RELEASED,
          title: opened
            ? `Self-review open: ${cycle.name}`
            : `Your performance results are ready: ${cycle.name}`,
          titleAr: opened
            ? `بدأ التقييم الذاتي: ${cycle.name}`
            : `نتائج الأداء جاهزة: ${cycle.name}`,
          body: opened
            ? 'A new performance cycle has opened. Please complete your self-review.'
            : 'Your manager review and final rating are now available in Performance.',
          bodyAr: opened
            ? 'بدأت دورة أداء جديدة. يرجى إكمال التقييم الذاتي.'
            : 'أصبح تقييم المدير والنتيجة النهائية متاحين الآن في قسم الأداء.',
          dataJson: { cycleId: cycle.id, route: 'performance' },
          workspaceId,
        })),
      );
      return;
    }

    if (cycle.status === PerformanceCycleStatus.MANAGER_REVIEW) {
      const evaluations = await this.prisma.performanceEvaluation.findMany({
        where: { cycleId: cycle.id },
        include: { user: { select: { managerId: true } } },
      });
      const managerIds = [
        ...new Set(
          evaluations
            .map((row) => row.user?.managerId)
            .filter((id): id is string => !!id),
        ),
      ];
      if (managerIds.length === 0) {
        return;
      }
      await this.notifications.createNotifications(
        managerIds.map((managerId) => ({
          userId: managerId,
          actorId: actorUserId,
          type: NotificationType.PERFORMANCE_MANAGER_REVIEW_DUE,
          title: `Manager reviews due: ${cycle.name}`,
          titleAr: `تقييمات المدير مستحقة: ${cycle.name}`,
          body: 'Self-reviews are complete. Please evaluate your direct reports.',
          bodyAr: 'اكتملت التقييمات الذاتية. يرجى تقييم مرؤوسيك المباشرين.',
          dataJson: { cycleId: cycle.id, route: 'performance' },
          workspaceId,
        })),
      );
    }
  }

  // -------------------------------------------------------------------------
  // Evaluations
  // -------------------------------------------------------------------------

  private evaluationInclude = {
    user: {
      select: {
        id: true,
        employeeId: true,
        fullName: true,
        department: true,
        jobTitle: true,
        managerId: true,
      },
    },
  } as const;

  /**
   * Shapes one evaluation row for a viewer class. 'SELF' before release
   * omits every manager/final field; 'SELF' after release adds them;
   * 'FULL' (HR, or the subject's own manager) returns everything.
   */
  private shapeEvaluation(
    row: any,
    cycleStatus: PerformanceCycleStatus,
    view: 'FULL' | 'SELF',
  ) {
    const released =
      cycleStatus === PerformanceCycleStatus.RELEASED ||
      cycleStatus === PerformanceCycleStatus.CLOSED;
    const base = {
      id: row.id,
      cycleId: row.cycleId,
      userId: row.userId,
      employee: row.user
        ? {
            id: row.user.id,
            employeeId: row.user.employeeId,
            fullName: row.user.fullName,
            department: row.user.department,
            jobTitle: row.user.jobTitle,
          }
        : undefined,
      selfRating: row.selfRating,
      selfComments: row.selfComments,
      selfSubmittedAt: row.selfSubmittedAt,
      resultsReleased: released,
    };
    if (view === 'SELF' && !released) {
      return base;
    }
    return {
      ...base,
      managerId: row.managerId,
      managerRating: row.managerRating,
      managerComments: row.managerComments,
      managerSubmittedAt: row.managerSubmittedAt,
      finalRating: row.finalRating,
      finalComments: row.finalComments,
      calibratedAt: row.calibratedAt,
    };
  }

  async listEvaluations(
    cycleId: string,
    actorUserId: string,
    actorRole: string,
    workspaceId?: string | null,
    options?: ListQueryOptions,
  ) {
    const wsId = this.requireWorkspaceId(workspaceId);
    const cycle = await this.getCycleOrThrow(cycleId, wsId);
    const page = resolveListPagination(options, { defaultLimit: 200 });

    if (this.isHr(actorRole)) {
      const rows = await this.prisma.performanceEvaluation.findMany({
        where: { cycleId: cycle.id },
        include: this.evaluationInclude,
        orderBy: { createdAt: 'asc' },
        take: page.take,
        skip: page.skip,
      });
      return rows.map((row) => this.shapeEvaluation(row, cycle.status, 'FULL'));
    }

    if (actorRole === UserRole.MANAGER) {
      const reportIds = await this.directReportIds(actorUserId);
      const rows = await this.prisma.performanceEvaluation.findMany({
        where: {
          cycleId: cycle.id,
          userId: { in: [...reportIds, actorUserId] },
        },
        include: this.evaluationInclude,
        orderBy: { createdAt: 'asc' },
        take: page.take,
        skip: page.skip,
      });
      return rows.map((row) =>
        this.shapeEvaluation(
          row,
          cycle.status,
          row.userId === actorUserId ? 'SELF' : 'FULL',
        ),
      );
    }

    // Employees only ever list their own row.
    const rows = await this.prisma.performanceEvaluation.findMany({
      where: { cycleId: cycle.id, userId: actorUserId },
      include: this.evaluationInclude,
      take: page.take,
      skip: page.skip,
    });
    return rows.map((row) => this.shapeEvaluation(row, cycle.status, 'SELF'));
  }

  async getEvaluation(
    cycleId: string,
    subjectUserId: string,
    actorUserId: string,
    actorRole: string,
    workspaceId?: string | null,
  ) {
    const wsId = this.requireWorkspaceId(workspaceId);
    const cycle = await this.getCycleOrThrow(cycleId, wsId);
    const row = await this.prisma.performanceEvaluation.findFirst({
      where: { cycleId: cycle.id, userId: subjectUserId },
      include: this.evaluationInclude,
    });
    if (!row) {
      throw new NotFoundException('Performance evaluation not found.');
    }
    if (this.isHr(actorRole)) {
      return this.shapeEvaluation(row, cycle.status, 'FULL');
    }
    if (subjectUserId === actorUserId) {
      return this.shapeEvaluation(row, cycle.status, 'SELF');
    }
    if (
      actorRole === UserRole.MANAGER &&
      row.user?.managerId === actorUserId
    ) {
      return this.shapeEvaluation(row, cycle.status, 'FULL');
    }
    // Peers and unrelated managers: the row does not exist for them.
    throw new NotFoundException('Performance evaluation not found.');
  }

  async submitSelfEvaluation(
    cycleId: string,
    actorUserId: string,
    dto: SubmitSelfEvaluationDto,
    workspaceId?: string | null,
  ) {
    const wsId = this.requireWorkspaceId(workspaceId);
    const cycle = await this.getCycleOrThrow(cycleId, wsId);
    if (cycle.status !== PerformanceCycleStatus.SELF_REVIEW) {
      throw new BadRequestException(
        `Self-review is not open (cycle is in ${cycle.status}).`,
      );
    }
    await this.getMemberOrThrow(wsId, actorUserId);

    const row = await this.prisma.performanceEvaluation.upsert({
      where: { cycleId_userId: { cycleId: cycle.id, userId: actorUserId } },
      create: { workspaceId: wsId, cycleId: cycle.id, userId: actorUserId },
      update: {},
      include: this.evaluationInclude,
    });
    const updated = await this.prisma.performanceEvaluation.update({
      where: { id: row.id },
      data: {
        selfRating: dto.rating,
        selfComments: dto.comments ?? null,
        selfSubmittedAt: new Date(),
      },
      include: this.evaluationInclude,
    });
    return this.shapeEvaluation(updated, cycle.status, 'SELF');
  }

  async submitManagerEvaluation(
    cycleId: string,
    subjectUserId: string,
    actorUserId: string,
    actorRole: string,
    dto: SubmitManagerEvaluationDto,
    workspaceId?: string | null,
  ) {
    const wsId = this.requireWorkspaceId(workspaceId);
    const cycle = await this.getCycleOrThrow(cycleId, wsId);
    if (cycle.status !== PerformanceCycleStatus.MANAGER_REVIEW) {
      throw new BadRequestException(
        `Manager review is not open (cycle is in ${cycle.status}).`,
      );
    }
    const subject = await this.getMemberOrThrow(wsId, subjectUserId);
    if (!this.isHr(actorRole) && subject.user.managerId !== actorUserId) {
      throw new ForbiddenException(
        'You can only evaluate your direct reports.',
      );
    }

    const row = await this.prisma.performanceEvaluation.upsert({
      where: { cycleId_userId: { cycleId: cycle.id, userId: subjectUserId } },
      create: { workspaceId: wsId, cycleId: cycle.id, userId: subjectUserId },
      update: {},
      include: this.evaluationInclude,
    });
    const updated = await this.prisma.performanceEvaluation.update({
      where: { id: row.id },
      data: {
        managerId: subject.user.managerId ?? actorUserId,
        managerRating: dto.rating,
        managerComments: dto.comments ?? null,
        managerSubmittedAt: new Date(),
      },
      include: this.evaluationInclude,
    });

    await this.audit?.record({
      workspaceId: wsId,
      actorUserId,
      action: 'PERFORMANCE_MANAGER_EVALUATION_SUBMITTED',
      resource: 'PerformanceEvaluation',
      details: { cycleId: cycle.id, subjectUserId, rating: dto.rating },
    });

    return this.shapeEvaluation(updated, cycle.status, 'FULL');
  }

  async calibrateEvaluation(
    cycleId: string,
    subjectUserId: string,
    actorUserId: string,
    actorRole: string,
    dto: CalibrateEvaluationDto,
    workspaceId?: string | null,
  ) {
    const wsId = this.requireWorkspaceId(workspaceId);
    if (!this.isHr(actorRole)) {
      throw new ForbiddenException(
        'Only HR Admin can calibrate final ratings.',
      );
    }
    const cycle = await this.getCycleOrThrow(cycleId, wsId);
    if (cycle.status !== PerformanceCycleStatus.CALIBRATION) {
      throw new BadRequestException(
        `Calibration is not open (cycle is in ${cycle.status}).`,
      );
    }
    const row = await this.prisma.performanceEvaluation.findFirst({
      where: { cycleId: cycle.id, userId: subjectUserId },
      include: this.evaluationInclude,
    });
    if (!row) {
      throw new NotFoundException('Performance evaluation not found.');
    }

    const updated = await this.prisma.performanceEvaluation.update({
      where: { id: row.id },
      data: {
        finalRating: dto.finalRating,
        finalComments: dto.finalComments ?? null,
        calibratedById: actorUserId,
        calibratedAt: new Date(),
      },
      include: this.evaluationInclude,
    });

    await this.audit?.record({
      workspaceId: wsId,
      actorUserId,
      action: 'PERFORMANCE_EVALUATION_CALIBRATED',
      resource: 'PerformanceEvaluation',
      details: {
        cycleId: cycle.id,
        subjectUserId,
        managerRating: row.managerRating,
        previousFinalRating: row.finalRating,
        finalRating: dto.finalRating,
      },
    });

    return this.shapeEvaluation(updated, cycle.status, 'FULL');
  }

  // -------------------------------------------------------------------------
  // Goals / OKRs
  // -------------------------------------------------------------------------

  private goalInclude = {
    owner: {
      select: { id: true, employeeId: true, fullName: true, department: true },
    },
    branch: { select: { id: true, name: true, nameAr: true } },
    cycle: { select: { id: true, name: true, status: true } },
  } as const;

  /** A goal belongs to the actor's team when department or branch matches. */
  private isOwnTeamGoal(
    goal: { department?: string | null; branchId?: string | null },
    actorDepartment?: string | null,
    actorBranchId?: string | null,
  ): boolean {
    return (
      (!!goal.department && goal.department === actorDepartment) ||
      (!!goal.branchId && goal.branchId === actorBranchId)
    );
  }

  private async canManageGoal(
    goal: any,
    actorUserId: string,
    actorRole: string,
    actorDepartment?: string | null,
    actorBranchId?: string | null,
  ): Promise<boolean> {
    if (this.isHr(actorRole) || goal.createdById === actorUserId) {
      return true;
    }
    if (actorRole !== UserRole.MANAGER) {
      return false;
    }
    if (goal.level === PerformanceGoalLevel.TEAM) {
      return this.isOwnTeamGoal(goal, actorDepartment, actorBranchId);
    }
    if (goal.level === PerformanceGoalLevel.INDIVIDUAL && goal.ownerUserId) {
      const owner = await this.prisma.user.findUnique({
        where: { id: goal.ownerUserId },
        select: { managerId: true },
      });
      return owner?.managerId === actorUserId;
    }
    return false;
  }

  private canViewGoal(
    goal: any,
    actorUserId: string,
    actorRole: string,
    reportIds: string[],
    actorDepartment?: string | null,
    actorBranchId?: string | null,
  ): boolean {
    if (this.isHr(actorRole)) {
      return true;
    }
    if (goal.level === PerformanceGoalLevel.COMPANY) {
      return true;
    }
    if (goal.level === PerformanceGoalLevel.TEAM) {
      return this.isOwnTeamGoal(goal, actorDepartment, actorBranchId);
    }
    // INDIVIDUAL: the owner, or their manager.
    return (
      goal.ownerUserId === actorUserId ||
      (goal.ownerUserId != null && reportIds.includes(goal.ownerUserId))
    );
  }

  async createGoal(
    actorUserId: string,
    actorRole: string,
    dto: CreatePerformanceGoalDto,
    workspaceId?: string | null,
    actorDepartment?: string | null,
    actorBranchId?: string | null,
  ) {
    const wsId = this.requireWorkspaceId(workspaceId);

    if (dto.cycleId) {
      await this.getCycleOrThrow(dto.cycleId, wsId);
    }
    if (dto.parentId) {
      const parent = await this.prisma.performanceGoal.findFirst({
        where: { id: dto.parentId, workspaceId: wsId },
      });
      if (!parent) {
        throw new NotFoundException('Parent goal not found.');
      }
    }
    if (dto.branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: dto.branchId, workspaceId: wsId },
      });
      if (!branch) {
        throw new NotFoundException('Branch not found in this workspace.');
      }
    }

    if (dto.level === PerformanceGoalLevel.COMPANY) {
      if (!this.isHr(actorRole)) {
        throw new ForbiddenException(
          'Only HR Admin can create company goals.',
        );
      }
    } else if (dto.level === PerformanceGoalLevel.TEAM) {
      if (!dto.department && !dto.branchId) {
        throw new BadRequestException(
          'A team goal needs a department or a branch.',
        );
      }
      if (
        !this.isHr(actorRole) &&
        !(
          actorRole === UserRole.MANAGER &&
          this.isOwnTeamGoal(dto, actorDepartment, actorBranchId)
        )
      ) {
        throw new ForbiddenException(
          'Managers can only create goals for their own team.',
        );
      }
    } else {
      // INDIVIDUAL
      if (!dto.ownerUserId) {
        throw new BadRequestException(
          'An individual goal needs an owner (ownerUserId).',
        );
      }
      await this.getMemberOrThrow(wsId, dto.ownerUserId);
      if (
        !this.isHr(actorRole) &&
        dto.ownerUserId !== actorUserId &&
        !(
          actorRole === UserRole.MANAGER &&
          (await this.directReportIds(actorUserId)).includes(dto.ownerUserId)
        )
      ) {
        throw new ForbiddenException(
          'You can only create individual goals for yourself or your direct reports.',
        );
      }
    }

    const goal = await this.prisma.performanceGoal.create({
      data: {
        workspaceId: wsId,
        cycleId: dto.cycleId ?? null,
        level: dto.level,
        title: dto.title.trim(),
        description: dto.description ?? null,
        target: dto.target ?? null,
        targetValue: dto.targetValue ?? null,
        currentValue: dto.currentValue ?? null,
        unit: dto.unit ?? null,
        weight: dto.weight ?? 100,
        period: dto.period.trim(),
        ownerUserId:
          dto.level === PerformanceGoalLevel.INDIVIDUAL
            ? dto.ownerUserId
            : null,
        branchId:
          dto.level === PerformanceGoalLevel.TEAM ? dto.branchId ?? null : null,
        department:
          dto.level === PerformanceGoalLevel.TEAM
            ? dto.department ?? null
            : null,
        parentId: dto.parentId ?? null,
        createdById: actorUserId,
      },
      include: this.goalInclude,
    });

    await this.audit?.record({
      workspaceId: wsId,
      actorUserId,
      action: 'PERFORMANCE_GOAL_CREATED',
      resource: 'PerformanceGoal',
      details: { goalId: goal.id, level: goal.level, title: goal.title },
    });

    return goal;
  }

  async listGoals(
    actorUserId: string,
    actorRole: string,
    workspaceId?: string | null,
    filters: { level?: PerformanceGoalLevel; cycleId?: string; period?: string } = {},
    options?: ListQueryOptions,
    actorDepartment?: string | null,
    actorBranchId?: string | null,
  ) {
    const wsId = this.requireWorkspaceId(workspaceId);
    const page = resolveListPagination(options, { defaultLimit: 200 });

    const baseWhere: Prisma.PerformanceGoalWhereInput = { workspaceId: wsId };
    if (filters.level) baseWhere.level = filters.level;
    if (filters.cycleId) baseWhere.cycleId = filters.cycleId;
    if (filters.period) baseWhere.period = filters.period;

    if (this.isHr(actorRole)) {
      return this.prisma.performanceGoal.findMany({
        where: baseWhere,
        include: this.goalInclude,
        orderBy: { createdAt: 'desc' },
        take: page.take,
        skip: page.skip,
      });
    }

    const reportIds =
      actorRole === UserRole.MANAGER
        ? await this.directReportIds(actorUserId)
        : [];
    const visibility: Prisma.PerformanceGoalWhereInput[] = [
      { level: PerformanceGoalLevel.COMPANY },
      {
        level: PerformanceGoalLevel.INDIVIDUAL,
        ownerUserId: { in: [actorUserId, ...reportIds] },
      },
    ];
    if (actorDepartment) {
      visibility.push({
        level: PerformanceGoalLevel.TEAM,
        department: actorDepartment,
      });
    }
    if (actorBranchId) {
      visibility.push({
        level: PerformanceGoalLevel.TEAM,
        branchId: actorBranchId,
      });
    }

    return this.prisma.performanceGoal.findMany({
      where: { ...baseWhere, OR: visibility },
      include: this.goalInclude,
      orderBy: { createdAt: 'desc' },
      take: page.take,
      skip: page.skip,
    });
  }

  private async getGoalOrThrow(goalId: string, workspaceId: string) {
    const goal = await this.prisma.performanceGoal.findFirst({
      where: { id: goalId, workspaceId },
      include: this.goalInclude,
    });
    if (!goal) {
      throw new NotFoundException('Performance goal not found.');
    }
    return goal;
  }

  async getGoal(
    goalId: string,
    actorUserId: string,
    actorRole: string,
    workspaceId?: string | null,
    actorDepartment?: string | null,
    actorBranchId?: string | null,
  ) {
    const wsId = this.requireWorkspaceId(workspaceId);
    const goal = await this.getGoalOrThrow(goalId, wsId);
    const reportIds =
      actorRole === UserRole.MANAGER
        ? await this.directReportIds(actorUserId)
        : [];
    if (
      !this.canViewGoal(
        goal,
        actorUserId,
        actorRole,
        reportIds,
        actorDepartment,
        actorBranchId,
      )
    ) {
      throw new NotFoundException('Performance goal not found.');
    }
    return goal;
  }

  async updateGoal(
    goalId: string,
    actorUserId: string,
    actorRole: string,
    dto: UpdatePerformanceGoalDto,
    workspaceId?: string | null,
    actorDepartment?: string | null,
    actorBranchId?: string | null,
  ) {
    const wsId = this.requireWorkspaceId(workspaceId);
    const goal = await this.getGoalOrThrow(goalId, wsId);
    const canManage = await this.canManageGoal(
      goal,
      actorUserId,
      actorRole,
      actorDepartment,
      actorBranchId,
    );

    const data: Prisma.PerformanceGoalUpdateInput = {};
    if (canManage) {
      if (dto.title !== undefined) data.title = dto.title.trim();
      if (dto.description !== undefined) data.description = dto.description;
      if (dto.target !== undefined) data.target = dto.target;
      if (dto.targetValue !== undefined) data.targetValue = dto.targetValue;
      if (dto.unit !== undefined) data.unit = dto.unit;
      if (dto.weight !== undefined) data.weight = dto.weight;
    } else if (goal.ownerUserId === actorUserId) {
      // The owner of a goal someone else created for them (HR/manager) may
      // only report progress on it; a goal you created yourself is fully
      // yours to manage (canManage above via createdById).
      const touchesDefinition =
        dto.title !== undefined ||
        dto.description !== undefined ||
        dto.target !== undefined ||
        dto.targetValue !== undefined ||
        dto.unit !== undefined ||
        dto.weight !== undefined;
      if (touchesDefinition) {
        throw new ForbiddenException(
          'You can only update progress on your own goals.',
        );
      }
    } else {
      throw new ForbiddenException(
        'You cannot edit this goal.',
      );
    }
    if (dto.currentValue !== undefined) data.currentValue = dto.currentValue;
    if (dto.status !== undefined) data.status = dto.status;

    const updated = await this.prisma.performanceGoal.update({
      where: { id: goal.id },
      data,
      include: this.goalInclude,
    });
    return updated;
  }

  async deleteGoal(
    goalId: string,
    actorUserId: string,
    actorRole: string,
    workspaceId?: string | null,
    actorDepartment?: string | null,
    actorBranchId?: string | null,
  ) {
    const wsId = this.requireWorkspaceId(workspaceId);
    const goal = await this.getGoalOrThrow(goalId, wsId);
    const canManage = await this.canManageGoal(
      goal,
      actorUserId,
      actorRole,
      actorDepartment,
      actorBranchId,
    );
    if (!canManage) {
      throw new ForbiddenException('You cannot delete this goal.');
    }
    await this.prisma.performanceGoal.delete({ where: { id: goal.id } });
    await this.audit?.record({
      workspaceId: wsId,
      actorUserId,
      action: 'PERFORMANCE_GOAL_DELETED',
      resource: 'PerformanceGoal',
      details: { goalId: goal.id, level: goal.level, title: goal.title },
    });
    return { deleted: true, id: goal.id };
  }

  // -------------------------------------------------------------------------
  // 360 feedback
  // -------------------------------------------------------------------------

  private feedbackInclude = {
    subject: {
      select: { id: true, employeeId: true, fullName: true, department: true },
    },
    reviewer: {
      select: { id: true, employeeId: true, fullName: true, department: true },
    },
    cycle: { select: { id: true, name: true, status: true } },
  } as const;

  async requestFeedback(
    cycleId: string,
    actorUserId: string,
    actorRole: string,
    dto: RequestPerformanceFeedbackDto,
    workspaceId?: string | null,
  ) {
    const wsId = this.requireWorkspaceId(workspaceId);
    const cycle = await this.getCycleOrThrow(cycleId, wsId);
    if (
      cycle.status === PerformanceCycleStatus.DRAFT ||
      cycle.status === PerformanceCycleStatus.RELEASED ||
      cycle.status === PerformanceCycleStatus.CLOSED
    ) {
      throw new BadRequestException(
        `Feedback cannot be requested while the cycle is in ${cycle.status}.`,
      );
    }
    if (dto.subjectUserId === dto.reviewerUserId) {
      throw new BadRequestException(
        'A reviewer cannot give feedback about themselves.',
      );
    }
    const subject = await this.getMemberOrThrow(wsId, dto.subjectUserId);
    await this.getMemberOrThrow(wsId, dto.reviewerUserId);
    if (!this.isHr(actorRole) && subject.user.managerId !== actorUserId) {
      throw new ForbiddenException(
        'You can only request feedback for your direct reports.',
      );
    }

    const existing = await this.prisma.performanceFeedback.findUnique({
      where: {
        cycleId_subjectUserId_reviewerUserId: {
          cycleId: cycle.id,
          subjectUserId: dto.subjectUserId,
          reviewerUserId: dto.reviewerUserId,
        },
      },
    });
    if (existing) {
      throw new ConflictException(
        'This reviewer has already been asked for feedback in this cycle.',
      );
    }

    const request = await this.prisma.performanceFeedback.create({
      data: {
        workspaceId: wsId,
        cycleId: cycle.id,
        subjectUserId: dto.subjectUserId,
        reviewerUserId: dto.reviewerUserId,
        requestedById: actorUserId,
      },
      include: this.feedbackInclude,
    });

    if (this.notifications) {
      await this.notifications.createNotification({
        userId: dto.reviewerUserId,
        actorId: actorUserId,
        type: NotificationType.PERFORMANCE_FEEDBACK_REQUESTED,
        title: `Feedback requested: ${subject.user.fullName}`,
        titleAr: `طلب تقييم: ${subject.user.fullName}`,
        body: `You have been asked to give 360 feedback for ${subject.user.fullName} in ${cycle.name}.`,
        bodyAr: `تمت مطالبتك بتقديم تقييم شامل عن ${subject.user.fullName} في ${cycle.name}.`,
        dataJson: { cycleId: cycle.id, feedbackId: request.id, route: 'performance' },
        workspaceId: wsId,
      });
    }

    return request;
  }

  /** Requests assigned TO the caller as reviewer (their own submissions included). */
  async listMyFeedbackRequests(
    actorUserId: string,
    workspaceId?: string | null,
    options?: ListQueryOptions,
  ) {
    const wsId = this.requireWorkspaceId(workspaceId);
    const page = resolveListPagination(options, { defaultLimit: 100 });
    return this.prisma.performanceFeedback.findMany({
      where: { workspaceId: wsId, reviewerUserId: actorUserId },
      include: this.feedbackInclude,
      orderBy: { createdAt: 'desc' },
      take: page.take,
      skip: page.skip,
    });
  }

  async submitFeedback(
    feedbackId: string,
    actorUserId: string,
    dto: SubmitPerformanceFeedbackDto,
    workspaceId?: string | null,
  ) {
    const wsId = this.requireWorkspaceId(workspaceId);
    const row = await this.prisma.performanceFeedback.findFirst({
      where: { id: feedbackId, workspaceId: wsId },
      include: { cycle: { select: { status: true } } },
    });
    // Only the assigned reviewer can see (and therefore submit) a request.
    if (!row || row.reviewerUserId !== actorUserId) {
      throw new NotFoundException('Feedback request not found.');
    }
    if (row.status === 'SUBMITTED') {
      throw new ConflictException('Feedback has already been submitted.');
    }
    const cycleStatus = row.cycle?.status;
    if (
      cycleStatus === PerformanceCycleStatus.RELEASED ||
      cycleStatus === PerformanceCycleStatus.CLOSED ||
      cycleStatus === PerformanceCycleStatus.DRAFT
    ) {
      throw new BadRequestException(
        `Feedback cannot be submitted while the cycle is in ${cycleStatus}.`,
      );
    }
    const updated = await this.prisma.performanceFeedback.update({
      where: { id: row.id },
      data: {
        rating: dto.rating,
        comments: dto.comments ?? null,
        status: 'SUBMITTED',
        submittedAt: new Date(),
      },
      include: this.feedbackInclude,
    });
    return updated;
  }

  /**
   * Feedback ABOUT employees, for HR (whole workspace) and managers (their
   * reports only). Employees never reach this list: peer feedback is not
   * browsable by the subject or by other peers.
   */
  async listCycleFeedback(
    cycleId: string,
    actorUserId: string,
    actorRole: string,
    workspaceId?: string | null,
    subjectUserId?: string,
    options?: ListQueryOptions,
  ) {
    const wsId = this.requireWorkspaceId(workspaceId);
    const cycle = await this.getCycleOrThrow(cycleId, wsId);
    const page = resolveListPagination(options, { defaultLimit: 200 });

    if (this.isHr(actorRole)) {
      return this.prisma.performanceFeedback.findMany({
        where: {
          cycleId: cycle.id,
          ...(subjectUserId ? { subjectUserId } : {}),
        },
        include: this.feedbackInclude,
        orderBy: { createdAt: 'desc' },
        take: page.take,
        skip: page.skip,
      });
    }

    const reportIds = await this.directReportIds(actorUserId);
    return this.prisma.performanceFeedback.findMany({
      where: {
        cycleId: cycle.id,
        subjectUserId: { in: reportIds },
        ...(subjectUserId ? { subjectUserId } : {}),
      },
      include: this.feedbackInclude,
      orderBy: { createdAt: 'desc' },
      take: page.take,
      skip: page.skip,
    });
  }
}
