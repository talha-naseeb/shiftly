import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../../common/services/audit.service';
import {
  calculateSaudiGosi,
  GOSI_WAGE_CAP_SAR,
  halalasToSar,
  sanitizeCsvCell,
  sarToHalalas,
  validateNationalOrIqamaId,
  validateSaudiIban,
  WpsValidationError,
} from '../../common/utils/gosi.util';
import { calculateWorkingDays } from '../../common/utils/leave-calculator.util';
import {
  calculateEosb,
  StatutoryCountry,
  TerminationType,
} from '../../common/utils/statutory.util';

@Injectable()
export class PayrollService {
  private readonly logger = new Logger(PayrollService.name);

  constructor(
    private prisma: PrismaService,
    private audit?: AuditService,
  ) {}

  normalizePeriod(period?: string): string {
    const target =
      period?.trim() ||
      `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(target)) {
      throw new BadRequestException(
        `Invalid payroll period "${target}". Expected YYYY-MM format.`,
      );
    }
    return target;
  }

  /**
   * Tenant isolation (F-01): payroll operations are workspace-scoped and
   * fail closed when the caller has no workspace context.
   */
  private requireWorkspaceId(workspaceId?: string | null): string {
    if (!workspaceId) {
      throw new ForbiddenException(
        'A workspace context is required for payroll operations.',
      );
    }
    return workspaceId;
  }

  /** Fetches a run by id and hides it (404) when it belongs to another workspace. */
  private async getRunInWorkspace(runId: string, workspaceId: string) {
    const run = await this.prisma.payrollRun.findUnique({
      where: { id: runId },
    });
    if (!run || run.workspaceId !== workspaceId) {
      throw new NotFoundException('Payroll run not found.');
    }
    return run;
  }

  private getPeriodBounds(period: string): {
    startDate: Date;
    endDate: Date;
    startIso: string;
    endIso: string;
  } {
    const [yearStr, monthStr] = period.split('-');
    const year = Number(yearStr);
    const month = Number(monthStr);
    const startDate = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0, 0));
    const endDate = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));
    const startIso = startDate.toISOString().slice(0, 10);
    const endIso = endDate.toISOString().slice(0, 10);
    return { startDate, endDate, startIso, endIso };
  }

  /**
   * Computes approved unpaid leave days falling within the given YYYY-MM period
   * from pre-fetched leave requests without double-counting overlapping or re-prepared requests.
   */
  private summarizeUnpaidLeaveRequests(
    requests: Array<{
      id: string;
      startDate: Date;
      endDate: Date;
      isHalfDay: boolean;
    }>,
    startIso: string,
    endIso: string,
    country: 'SA' | 'PK',
    holidayIsos: string[],
  ): { unpaidDays: number; requestIds: string[] } {
    const seenIds = new Set<string>();
    let unpaidDays = 0;

    for (const req of requests) {
      if (seenIds.has(req.id)) continue;
      seenIds.add(req.id);

      const reqStartIso = req.startDate.toISOString().slice(0, 10);
      const reqEndIso = req.endDate.toISOString().slice(0, 10);
      const clippedStart = reqStartIso < startIso ? startIso : reqStartIso;
      const clippedEnd = reqEndIso > endIso ? endIso : reqEndIso;

      if (req.isHalfDay) {
        if (clippedStart >= startIso && clippedStart <= endIso) {
          unpaidDays += 0.5;
        }
      } else {
        const calc = calculateWorkingDays({
          startDate: new Date(`${clippedStart}T00:00:00.000Z`),
          endDate: new Date(`${clippedEnd}T00:00:00.000Z`),
          country,
          isHalfDay: false,
          extraHolidays: holidayIsos,
        });
        unpaidDays += calc.daysCount;
      }
    }

    return {
      unpaidDays,
      requestIds: Array.from(seenIds),
    };
  }

  private async computeApprovedUnpaidLeaveForPeriod(
    userId: string,
    period: string,
    holidayIsos: string[],
    country: 'SA' | 'PK' = 'SA',
  ): Promise<{ unpaidDays: number; requestIds: string[] }> {
    const { startDate, endDate, startIso, endIso } = this.getPeriodBounds(period);
    const requests = await this.prisma.leaveRequest.findMany({
      where: {
        userId,
        type: { in: ['UNPAID', 'UNPAID_LEAVE'] },
        status: 'APPROVED',
        startDate: { lte: endDate },
        endDate: { gte: startDate },
      },
      orderBy: { startDate: 'asc' },
    });

    return this.summarizeUnpaidLeaveRequests(
      requests,
      startIso,
      endIso,
      country,
      holidayIsos,
    );
  }

  private formatPayslipModel(payslip: any, runStatus?: string) {
    const breakdown = (payslip.breakdownJson as Record<string, any>) || {};
    return {
      id: payslip.id,
      runId: payslip.runId,
      runStatus: runStatus ?? payslip.run?.status ?? 'PREPARED',
      period: payslip.period,
      currency: 'SAR',
      employee: {
        id: payslip.userId,
        employeeId: payslip.employeeIdSnapshot,
        name: payslip.employeeNameSnapshot,
        department: payslip.departmentSnapshot,
        jobTitle: payslip.jobTitleSnapshot,
        isSaudi: payslip.isSaudiSnapshot,
        nationalId: payslip.isSaudiSnapshot ? payslip.nationalOrIqamaIdSnapshot : null,
        iqamaNumber: !payslip.isSaudiSnapshot ? payslip.nationalOrIqamaIdSnapshot : null,
        iban: payslip.ibanSnapshot,
      },
      earnings: {
        basicSalarySar: halalasToSar(payslip.basicSalaryHalalas),
        basicSalaryHalalas: payslip.basicSalaryHalalas,
        housingAllowanceSar: halalasToSar(payslip.housingAllowanceHalalas),
        housingAllowanceHalalas: payslip.housingAllowanceHalalas,
        transportAllowanceSar: halalasToSar(payslip.transportAllowanceHalalas),
        transportAllowanceHalalas: payslip.transportAllowanceHalalas,
        overtimeSar: halalasToSar(payslip.overtimeHalalas),
        overtimeHalalas: payslip.overtimeHalalas,
        adjustmentsSar: halalasToSar(payslip.adjustmentsHalalas),
        adjustmentsHalalas: payslip.adjustmentsHalalas,
        reimbursementsSar: halalasToSar(breakdown.reimbursementsHalalas ?? 0),
        reimbursementsHalalas: breakdown.reimbursementsHalalas ?? 0,
        grossSalarySar: halalasToSar(payslip.grossSalaryHalalas),
        grossSalaryHalalas: payslip.grossSalaryHalalas,
      },
      deductions: {
        gosiEmployeeShareSar: halalasToSar(payslip.gosiEmployeeHalalas),
        gosiEmployeeShareHalalas: payslip.gosiEmployeeHalalas,
        unpaidLeaveDays: payslip.unpaidLeaveDays,
        unpaidLeaveDeductionSar: halalasToSar(payslip.unpaidLeaveDeductionHalalas),
        unpaidLeaveDeductionHalalas: payslip.unpaidLeaveDeductionHalalas,
        otherDeductionsSar: halalasToSar(
          Math.max(0, -payslip.adjustmentsHalalas),
        ),
        totalDeductionsSar: halalasToSar(payslip.totalDeductionsHalalas),
        totalDeductionsHalalas: payslip.totalDeductionsHalalas,
      },
      netSalarySar: halalasToSar(payslip.netSalaryHalalas),
      netSalaryHalalas: payslip.netSalaryHalalas,
      employerContributions: {
        gosiEmployerShareSar: halalasToSar(payslip.gosiEmployerHalalas),
        gosiEmployerShareHalalas: payslip.gosiEmployerHalalas,
      },
      explanation: breakdown.unpaidLeaveExplanation ?? null,
      breakdown,
    };
  }

  /**
   * M8.1–M8.4: Prepares (or re-prepares an unlocked) period payroll run,
   * snapshotting salaries, GOSI, unpaid leave deductions, overtime, and adjustments.
   */
  async preparePayrollRun(
    periodInput?: string,
    actorUserId?: string,
    notes?: string,
    workspaceId?: string | null,
  ) {
    const workspace = this.requireWorkspaceId(workspaceId);
    const period = this.normalizePeriod(periodInput);

    const existing = await this.prisma.payrollRun.findUnique({
      where: { workspaceId_period: { workspaceId: workspace, period } },
    });

    if (existing && existing.status === 'LOCKED') {
      throw new ConflictException(
        `Payroll run for period ${period} is LOCKED and immutable.`,
      );
    }

    // User has no workspaceId column: scope via ACTIVE memberships.
    const employees = await this.prisma.user.findMany({
      where: {
        isActive: true,
        memberships: { some: { workspaceId: workspace, status: 'ACTIVE' } },
      },
      include: { branch: true },
      orderBy: { employeeId: 'asc' },
    });

    // CompanyHoliday gains a nullable workspaceId: workspace holidays plus
    // platform-global (null) holidays apply.
    const holidays = await this.prisma.companyHoliday.findMany({
      where: {
        isOffDay: true,
        OR: [{ workspaceId: workspace }, { workspaceId: null }],
      },
    });
    const holidayIsos = holidays.map((h) => h.dateIso);

    // PayrollAdjustment has no workspaceId column: scope via user memberships.
    const adjustments = await this.prisma.payrollAdjustment.findMany({
      where: {
        period,
        user: { memberships: { some: { workspaceId: workspace, status: 'ACTIVE' } } },
      },
    });

    const approvedClaims =
      (await this.prisma.reimbursementClaim?.findMany({
        where: { period, status: 'APPROVED', workspaceId: workspace },
      })) ?? [];

    const { startDate, endDate, startIso, endIso } = this.getPeriodBounds(period);
    const allUnpaidRequests = await this.prisma.leaveRequest.findMany({
      where: {
        workspaceId: workspace,
        type: { in: ['UNPAID', 'UNPAID_LEAVE'] },
        status: 'APPROVED',
        startDate: { lte: endDate },
        endDate: { gte: startDate },
      },
      orderBy: { startDate: 'asc' },
    });

    const unpaidByUser = new Map<string, typeof allUnpaidRequests>();
    for (const req of allUnpaidRequests) {
      const list = unpaidByUser.get(req.userId) ?? [];
      list.push(req);
      unpaidByUser.set(req.userId, list);
    }

    let totalBasicHalalas = 0;
    let totalHousingHalalas = 0;
    let totalTransportHalalas = 0;
    let totalOvertimeHalalas = 0;
    let totalAdjustmentsHalalas = 0;
    let totalGrossHalalas = 0;
    let totalUnpaidLeaveHalalas = 0;
    let totalGosiEmployeeHalalas = 0;
    let totalGosiEmployerHalalas = 0;
    let totalNetHalalas = 0;

    const payslipPayloads: Array<any> = [];

    for (const emp of employees) {
      const basicHalalas = sarToHalalas(emp.basicSalarySar);
      const housingHalalas = sarToHalalas(emp.housingAllowanceSar);
      const transportHalalas = sarToHalalas(emp.transportAllowanceSar);

      const gosi = calculateSaudiGosi(
        emp.basicSalarySar,
        emp.housingAllowanceSar,
        emp.isSaudi,
      );

      const empCountry: 'SA' | 'PK' = emp.remoteLocation?.includes('Pakistan')
        ? 'PK'
        : 'SA';
      const { unpaidDays, requestIds } = this.summarizeUnpaidLeaveRequests(
        unpaidByUser.get(emp.id) ?? [],
        startIso,
        endIso,
        empCountry,
        holidayIsos,
      );

      // Daily rate configured as Basic Salary / 30 days (exact halala precision)
      const dailyRateHalalas = Math.round(basicHalalas / 30);
      const unpaidLeaveDeductionHalalas = Math.round(
        dailyRateHalalas * unpaidDays,
      );

      const empAdjustments = adjustments.filter((a) => a.userId === emp.id);
      const empClaims = approvedClaims.filter((c) => c.userId === emp.id);
      let overtimeHalalas = 0;
      let manualAdjustmentsHalalas = 0;
      let reimbursementsHalalas = 0;

      for (const adj of empAdjustments) {
        if (adj.overtimeHours > 0) {
          // Saudi Labor Law Art. 107: Hourly basic (basic / 240) * 1.5
          const otCalc = Math.round((basicHalalas / 240) * 1.5 * adj.overtimeHours);
          overtimeHalalas += adj.amountHalalas > 0 ? adj.amountHalalas : otCalc;
        } else {
          manualAdjustmentsHalalas += adj.amountHalalas;
        }
      }

      for (const claim of empClaims) {
        reimbursementsHalalas += claim.amountHalalas;
        manualAdjustmentsHalalas += claim.amountHalalas;
      }

      const positiveAdjustmentsHalalas = Math.max(0, manualAdjustmentsHalalas);
      const negativeAdjustmentsHalalas = Math.max(0, -manualAdjustmentsHalalas);

      const grossSalaryHalalas =
        basicHalalas +
        housingHalalas +
        transportHalalas +
        overtimeHalalas +
        positiveAdjustmentsHalalas;

      const totalDeductionsHalalas =
        gosi.employeeShareHalalas +
        unpaidLeaveDeductionHalalas +
        negativeAdjustmentsHalalas;

      const netSalaryHalalas = Math.max(
        0,
        grossSalaryHalalas - totalDeductionsHalalas,
      );

      const idSnapshot = emp.isSaudi ? emp.nationalId : emp.iqamaNumber;
      const unpaidLeaveExplanation =
        unpaidDays > 0
          ? `Unpaid leave deduction: ${unpaidDays} day(s) × ${halalasToSar(dailyRateHalalas).toFixed(2)} SAR/day (Basic Salary / 30) = ${halalasToSar(unpaidLeaveDeductionHalalas).toFixed(2)} SAR`
          : null;

      payslipPayloads.push({
        userId: emp.id,
        period,
        employeeIdSnapshot: emp.employeeId,
        employeeNameSnapshot: `${emp.firstName} ${emp.lastName}`,
        departmentSnapshot: emp.department,
        jobTitleSnapshot: emp.jobTitle,
        isSaudiSnapshot: emp.isSaudi,
        nationalOrIqamaIdSnapshot: idSnapshot ?? null,
        ibanSnapshot: emp.iban ?? null,
        basicSalaryHalalas: basicHalalas,
        housingAllowanceHalalas: housingHalalas,
        transportAllowanceHalalas: transportHalalas,
        overtimeHalalas,
        adjustmentsHalalas: manualAdjustmentsHalalas,
        grossSalaryHalalas,
        unpaidLeaveDays: unpaidDays,
        unpaidLeaveDeductionHalalas,
        gosiContributoryHalalas: gosi.contributoryWageHalalas,
        gosiEmployeeHalalas: gosi.employeeShareHalalas,
        gosiEmployerHalalas: gosi.employerShareHalalas,
        totalDeductionsHalalas,
        netSalaryHalalas,
        breakdownJson: {
          dailyRateHalalas,
          dailyRateSar: halalasToSar(dailyRateHalalas),
          unpaidLeaveDays: unpaidDays,
          unpaidLeaveRequestIds: requestIds,
          unpaidLeaveExplanation,
          gosiRates: gosi.rates,
          gosiWageCapSar: GOSI_WAGE_CAP_SAR,
          adjustments: empAdjustments.map((a) => ({
            id: a.id,
            amountSar: halalasToSar(a.amountHalalas),
            overtimeHours: a.overtimeHours,
            reason: a.reason,
          })),
          reimbursementsHalalas,
          reimbursementsSar: halalasToSar(reimbursementsHalalas),
          reimbursementClaims: empClaims.map((c) => ({
            id: c.id,
            category: c.category,
            amountSar: halalasToSar(c.amountHalalas),
            amountHalalas: c.amountHalalas,
            description: c.description,
          })),
        },
      });

      totalBasicHalalas += basicHalalas;
      totalHousingHalalas += housingHalalas;
      totalTransportHalalas += transportHalalas;
      totalOvertimeHalalas += overtimeHalalas;
      totalAdjustmentsHalalas += manualAdjustmentsHalalas;
      totalGrossHalalas += grossSalaryHalalas;
      totalUnpaidLeaveHalalas += unpaidLeaveDeductionHalalas;
      totalGosiEmployeeHalalas += gosi.employeeShareHalalas;
      totalGosiEmployerHalalas += gosi.employerShareHalalas;
      totalNetHalalas += netSalaryHalalas;
    }

    const gosiPolicyJson = {
      saudiEmployeeRate: 0.0975,
      saudiEmployerRate: 0.1175,
      nonSaudiEmployerRate: 0.02,
      wageCapSar: GOSI_WAGE_CAP_SAR,
      roundingPolicy: 'HALF_UP_HALALA_INT',
      dailyRatePolicy: 'BASIC_DIV_30',
    };

    const run = await this.prisma.$transaction(async (tx) => {
      const upsertedRun = await tx.payrollRun.upsert({
        where: { workspaceId_period: { workspaceId: workspace, period } },
        create: {
          workspaceId: workspace,
          period,
          status: 'PREPARED',
          totalEmployees: employees.length,
          totalBasicHalalas,
          totalHousingHalalas,
          totalTransportHalalas,
          totalOvertimeHalalas,
          totalAdjustmentsHalalas,
          totalGrossHalalas,
          totalUnpaidLeaveHalalas,
          totalGosiEmployeeHalalas,
          totalGosiEmployerHalalas,
          totalNetHalalas,
          gosiPolicyJson,
          notes: notes ?? null,
          preparedById: actorUserId ?? null,
          preparedAt: new Date(),
        },
        update: {
          workspaceId: workspace,
          status: 'PREPARED',
          totalEmployees: employees.length,
          totalBasicHalalas,
          totalHousingHalalas,
          totalTransportHalalas,
          totalOvertimeHalalas,
          totalAdjustmentsHalalas,
          totalGrossHalalas,
          totalUnpaidLeaveHalalas,
          totalGosiEmployeeHalalas,
          totalGosiEmployerHalalas,
          totalNetHalalas,
          gosiPolicyJson,
          notes: notes ?? existing?.notes ?? null,
          preparedById: actorUserId ?? existing?.preparedById ?? null,
          preparedAt: new Date(),
          reviewedById: null,
          reviewedAt: null,
        },
      });

      await tx.payslip.deleteMany({ where: { runId: upsertedRun.id } });

      if (payslipPayloads.length > 0) {
        await tx.payslip.createMany({
          data: payslipPayloads.map((slip) => ({
            ...slip,
            runId: upsertedRun.id,
          })),
        });
      }

      await tx.payrollAdjustment.updateMany({
        where: {
          period,
          user: {
            memberships: { some: { workspaceId: workspace, status: 'ACTIVE' } },
          },
        },
        data: { runId: upsertedRun.id },
      });

      await tx.reimbursementClaim?.updateMany({
        where: { period, status: 'APPROVED', workspaceId: workspace },
        data: { payrollRunId: upsertedRun.id },
      });

      return tx.payrollRun.findUniqueOrThrow({
        where: { id: upsertedRun.id },
        include: { payslips: { orderBy: { employeeIdSnapshot: 'asc' } } },
      });
    });

    await this.audit?.record({
      actorUserId: actorUserId ?? null,
      action: 'PAYROLL_RUN_PREPARED',
      resource: 'PayrollRun',
      details: {
        runId: run.id,
        period: run.period,
        totalEmployees: run.totalEmployees,
        totalNetSar: halalasToSar(run.totalNetHalalas),
      },
    });

    return this.formatPayrollRunResponse(run);
  }

  /**
   * M8.4: Adds an audited adjustment or overtime entry for an employee in an unlocked period.
   */
  async addAdjustment(
    input: {
      userId: string;
      period?: string;
      amountSar?: number;
      overtimeHours?: number;
      reason: string;
    },
    actorUserId?: string,
    workspaceId?: string | null,
  ) {
    const workspace = this.requireWorkspaceId(workspaceId);
    const period = this.normalizePeriod(input.period);
    if (!input.reason || input.reason.trim().length < 3) {
      throw new BadRequestException('A valid adjustment reason is required.');
    }

    const existingRun = await this.prisma.payrollRun.findUnique({
      where: { workspaceId_period: { workspaceId: workspace, period } },
    });
    if (existingRun && existingRun.status === 'LOCKED') {
      throw new ConflictException(
        `Cannot add payroll adjustment to LOCKED period ${period}.`,
      );
    }

    const user = await this.prisma.user.findFirst({
      where: {
        id: input.userId,
        memberships: { some: { workspaceId: workspace, status: 'ACTIVE' } },
      },
    });
    if (!user) {
      throw new NotFoundException('Employee not found.');
    }

    const adjustment = await this.prisma.payrollAdjustment.create({
      data: {
        runId: existingRun?.id ?? null,
        userId: input.userId,
        period,
        amountHalalas: sarToHalalas(input.amountSar ?? 0),
        overtimeHours: input.overtimeHours ?? 0,
        reason: input.reason.trim(),
        createdById: actorUserId ?? null,
      },
    });

    await this.audit?.record({
      actorUserId: actorUserId ?? null,
      action: 'PAYROLL_ADJUSTMENT_CREATED',
      resource: 'PayrollAdjustment',
      details: {
        adjustmentId: adjustment.id,
        userId: input.userId,
        period,
        amountSar: halalasToSar(adjustment.amountHalalas),
        overtimeHours: adjustment.overtimeHours,
        reason: adjustment.reason,
      },
    });

    if (existingRun) {
      await this.preparePayrollRun(period, actorUserId, existingRun.notes ?? undefined, workspace);
    }

    return {
      ...adjustment,
      amountSar: halalasToSar(adjustment.amountHalalas),
    };
  }

  /**
   * M8.5: Transitions a payroll run from PREPARED -> REVIEWED.
   */
  async reviewPayrollRun(runId: string, actorUserId?: string, workspaceId?: string | null) {
    const workspace = this.requireWorkspaceId(workspaceId);
    const run = await this.getRunInWorkspace(runId, workspace);
    if (run.status === 'LOCKED') {
      throw new ConflictException('Payroll run is already LOCKED and immutable.');
    }

    const updated = await this.prisma.payrollRun.update({
      where: { id: runId },
      data: {
        status: 'REVIEWED',
        reviewedById: actorUserId ?? null,
        reviewedAt: new Date(),
      },
      include: { payslips: { orderBy: { employeeIdSnapshot: 'asc' } } },
    });

    await this.audit?.record({
      actorUserId: actorUserId ?? null,
      action: 'PAYROLL_RUN_REVIEWED',
      resource: 'PayrollRun',
      details: { runId: updated.id, period: updated.period },
    });

    return this.formatPayrollRunResponse(updated);
  }

  /**
   * M8.5: Transitions a payroll run from REVIEWED -> LOCKED (immutable).
   */
  async lockPayrollRun(runId: string, actorUserId?: string, workspaceId?: string | null) {
    const workspace = this.requireWorkspaceId(workspaceId);
    const run = await this.getRunInWorkspace(runId, workspace);
    if (run.status === 'LOCKED') {
      throw new ConflictException('Payroll run is already LOCKED.');
    }
    if (run.status !== 'REVIEWED') {
      throw new BadRequestException(
        'Payroll run must be REVIEWED before it can be LOCKED.',
      );
    }

    const updated = await this.prisma.payrollRun.update({
      where: { id: runId },
      data: {
        status: 'LOCKED',
        lockedById: actorUserId ?? null,
        lockedAt: new Date(),
      },
      include: { payslips: { orderBy: { employeeIdSnapshot: 'asc' } } },
    });

    await this.audit?.record({
      actorUserId: actorUserId ?? null,
      action: 'PAYROLL_RUN_LOCKED',
      resource: 'PayrollRun',
      details: {
        runId: updated.id,
        period: updated.period,
        totalNetSar: halalasToSar(updated.totalNetHalalas),
      },
    });

    return this.formatPayrollRunResponse(updated);
  }

  async listPayrollRuns(workspaceId?: string | null) {
    const workspace = this.requireWorkspaceId(workspaceId);
    const runs = await this.prisma.payrollRun.findMany({
      where: { workspaceId: workspace },
      orderBy: { period: 'desc' },
      include: { payslips: { orderBy: { employeeIdSnapshot: 'asc' } } },
    });
    return runs.map((r) => this.formatPayrollRunResponse(r));
  }

  async getPayrollRunById(runId: string, workspaceId?: string | null) {
    const workspace = this.requireWorkspaceId(workspaceId);
    const run = await this.prisma.payrollRun.findUnique({
      where: { id: runId },
      include: { payslips: { orderBy: { employeeIdSnapshot: 'asc' } } },
    });
    if (!run || run.workspaceId !== workspace) {
      throw new NotFoundException('Payroll run not found.');
    }
    return this.formatPayrollRunResponse(run);
  }

  private formatPayrollRunResponse(run: any) {
    return {
      id: run.id,
      period: run.period,
      status: run.status,
      currency: run.currency,
      totalEmployees: run.totalEmployees,
      totals: {
        totalBasicSar: halalasToSar(run.totalBasicHalalas),
        totalBasicHalalas: run.totalBasicHalalas,
        totalHousingSar: halalasToSar(run.totalHousingHalalas),
        totalHousingHalalas: run.totalHousingHalalas,
        totalTransportSar: halalasToSar(run.totalTransportHalalas),
        totalTransportHalalas: run.totalTransportHalalas,
        totalOvertimeSar: halalasToSar(run.totalOvertimeHalalas),
        totalAdjustmentsSar: halalasToSar(run.totalAdjustmentsHalalas),
        totalGrossSar: halalasToSar(run.totalGrossHalalas),
        totalGrossHalalas: run.totalGrossHalalas,
        totalUnpaidLeaveSar: halalasToSar(run.totalUnpaidLeaveHalalas),
        totalUnpaidLeaveHalalas: run.totalUnpaidLeaveHalalas,
        totalGosiEmployeeSar: halalasToSar(run.totalGosiEmployeeHalalas),
        totalGosiEmployeeHalalas: run.totalGosiEmployeeHalalas,
        totalGosiEmployerSar: halalasToSar(run.totalGosiEmployerHalalas),
        totalGosiEmployerHalalas: run.totalGosiEmployerHalalas,
        totalNetDisbursedSar: halalasToSar(run.totalNetHalalas),
        totalNetHalalas: run.totalNetHalalas,
      },
      gosiPolicy: run.gosiPolicyJson,
      preparedAt: run.preparedAt,
      reviewedAt: run.reviewedAt,
      lockedAt: run.lockedAt,
      payslips: (run.payslips ?? []).map((p: any) =>
        this.formatPayslipModel(p, run.status),
      ),
    };
  }

  /**
   * M8.2, M8.7, M8.8: Returns the employee's payslip for a given period.
   * If a PayrollRun snapshot exists for that period, returns the immutable snapshot;
   * otherwise calculates live values including approved unpaid leaves for the period.
   */
  async getMyPayslip(userId: string, monthYear?: string) {
    const period = this.normalizePeriod(monthYear);

    const existingSlip = await this.prisma.payslip.findFirst({
      where: { userId, period },
      include: { run: true },
    });

    if (existingSlip) {
      return this.formatPayslipModel(existingSlip, existingSlip.run.status);
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { branch: true },
    });

    if (!user) {
      throw new NotFoundException('Employee not found.');
    }

    const holidays = await this.prisma.companyHoliday.findMany({
      where: { isOffDay: true },
    });
    const empCountry: 'SA' | 'PK' = user.remoteLocation?.includes('Pakistan')
      ? 'PK'
      : 'SA';
    const { unpaidDays, requestIds } =
      await this.computeApprovedUnpaidLeaveForPeriod(
        user.id,
        period,
        holidays.map((h) => h.dateIso),
        empCountry,
      );

    const basicHalalas = sarToHalalas(user.basicSalarySar);
    const housingHalalas = sarToHalalas(user.housingAllowanceSar);
    const transportHalalas = sarToHalalas(user.transportAllowanceSar);
    const dailyRateHalalas = Math.round(basicHalalas / 30);
    const unpaidLeaveDeductionHalalas = Math.round(dailyRateHalalas * unpaidDays);

    const gosi = calculateSaudiGosi(
      user.basicSalarySar,
      user.housingAllowanceSar,
      user.isSaudi,
    );

    const empAdjustments =
      (await this.prisma.payrollAdjustment?.findMany({
        where: { userId: user.id, period },
      })) ?? [];

    const empClaims =
      (await this.prisma.reimbursementClaim?.findMany({
        where: { userId: user.id, period, status: 'APPROVED' },
      })) ?? [];

    let overtimeHalalas = 0;
    let manualAdjustmentsHalalas = 0;
    let reimbursementsHalalas = 0;

    for (const adj of empAdjustments) {
      if (adj.overtimeHours > 0) {
        const otCalc = Math.round((basicHalalas / 240) * 1.5 * adj.overtimeHours);
        overtimeHalalas += adj.amountHalalas > 0 ? adj.amountHalalas : otCalc;
      } else {
        manualAdjustmentsHalalas += adj.amountHalalas;
      }
    }

    for (const claim of empClaims) {
      reimbursementsHalalas += claim.amountHalalas;
      manualAdjustmentsHalalas += claim.amountHalalas;
    }

    const positiveAdjustmentsHalalas = Math.max(0, manualAdjustmentsHalalas);
    const negativeAdjustmentsHalalas = Math.max(0, -manualAdjustmentsHalalas);

    const grossHalalas =
      basicHalalas +
      housingHalalas +
      transportHalalas +
      overtimeHalalas +
      positiveAdjustmentsHalalas;
    const totalDeductionsHalalas =
      gosi.employeeShareHalalas +
      unpaidLeaveDeductionHalalas +
      negativeAdjustmentsHalalas;
    const netHalalas = Math.max(0, grossHalalas - totalDeductionsHalalas);

    return {
      period,
      runStatus: 'LIVE_PREVIEW',
      currency: 'SAR',
      employee: {
        id: user.id,
        employeeId: user.employeeId,
        name: `${user.firstName} ${user.lastName}`,
        department: user.department,
        jobTitle: user.jobTitle,
        isSaudi: user.isSaudi,
        nationalId: user.nationalId,
        iqamaNumber: user.iqamaNumber,
        iban: user.iban,
        branch: user.branch?.name,
      },
      earnings: {
        basicSalarySar: halalasToSar(basicHalalas),
        basicSalaryHalalas: basicHalalas,
        housingAllowanceSar: halalasToSar(housingHalalas),
        housingAllowanceHalalas: housingHalalas,
        transportAllowanceSar: halalasToSar(transportHalalas),
        transportAllowanceHalalas: transportHalalas,
        overtimeSar: halalasToSar(overtimeHalalas),
        overtimeHalalas,
        adjustmentsSar: halalasToSar(manualAdjustmentsHalalas),
        adjustmentsHalalas: manualAdjustmentsHalalas,
        reimbursementsSar: halalasToSar(reimbursementsHalalas),
        reimbursementsHalalas,
        grossSalarySar: halalasToSar(grossHalalas),
        grossSalaryHalalas: grossHalalas,
      },
      deductions: {
        gosiEmployeeShareSar: gosi.employeeShareSar,
        gosiEmployeeShareHalalas: gosi.employeeShareHalalas,
        unpaidLeaveDays: unpaidDays,
        unpaidLeaveDeductionSar: halalasToSar(unpaidLeaveDeductionHalalas),
        unpaidLeaveDeductionHalalas,
        otherDeductionsSar: halalasToSar(negativeAdjustmentsHalalas),
        totalDeductionsSar: halalasToSar(totalDeductionsHalalas),
        totalDeductionsHalalas,
      },
      netSalarySar: halalasToSar(netHalalas),
      netSalaryHalalas: netHalalas,
      employerContributions: {
        gosiEmployerShareSar: gosi.employerShareSar,
        gosiEmployerShareHalalas: gosi.employerShareHalalas,
      },
      explanation:
        unpaidDays > 0
          ? `Unpaid leave deduction: ${unpaidDays} day(s) × ${halalasToSar(dailyRateHalalas).toFixed(2)} SAR/day (Basic Salary / 30) = ${halalasToSar(unpaidLeaveDeductionHalalas).toFixed(2)} SAR`
          : null,
      gosiDetails: gosi,
      breakdown: {
        dailyRateHalalas,
        dailyRateSar: halalasToSar(dailyRateHalalas),
        unpaidLeaveDays: unpaidDays,
        unpaidLeaveRequestIds: requestIds,
        reimbursementsHalalas,
        reimbursementsSar: halalasToSar(reimbursementsHalalas),
        reimbursementClaims: empClaims.map((c) => ({
          id: c.id,
          category: c.category,
          amountSar: halalasToSar(c.amountHalalas),
          amountHalalas: c.amountHalalas,
          description: c.description,
        })),
      },
    };
  }

  /**
   * M8.8: Lists historical persisted payslips for the authenticated employee.
   */
  async getMyPayslipsHistory(userId: string) {
    const slips = await this.prisma.payslip.findMany({
      where: { userId },
      include: { run: true },
      orderBy: { period: 'desc' },
    });
    return slips.map((s) => this.formatPayslipModel(s, s.run.status));
  }

  async getCompanyPayrollSummary(periodInput?: string, workspaceId?: string | null) {
    const workspace = this.requireWorkspaceId(workspaceId);
    if (periodInput) {
      const period = this.normalizePeriod(periodInput);
      const existingRun = await this.prisma.payrollRun.findUnique({
        where: { workspaceId_period: { workspaceId: workspace, period } },
        include: { payslips: { orderBy: { employeeIdSnapshot: 'asc' } } },
      });
      if (existingRun) {
        return this.formatPayrollRunResponse(existingRun);
      }
    }

    const employees = await this.prisma.user.findMany({
      where: {
        isActive: true,
        memberships: { some: { workspaceId: workspace, status: 'ACTIVE' } },
      },
    });

    let totalBasicHalalas = 0;
    let totalHousingHalalas = 0;
    let totalTransportHalalas = 0;
    let totalGrossHalalas = 0;
    let totalGosiEmployeeHalalas = 0;
    let totalGosiEmployerHalalas = 0;
    let totalNetHalalas = 0;

    for (const emp of employees) {
      const basicHalalas = sarToHalalas(emp.basicSalarySar);
      const housingHalalas = sarToHalalas(emp.housingAllowanceSar);
      const transportHalalas = sarToHalalas(emp.transportAllowanceSar);

      const gosi = calculateSaudiGosi(
        emp.basicSalarySar,
        emp.housingAllowanceSar,
        emp.isSaudi,
      );

      const grossHalalas = basicHalalas + housingHalalas + transportHalalas;
      const netHalalas = grossHalalas - gosi.employeeShareHalalas;

      totalBasicHalalas += basicHalalas;
      totalHousingHalalas += housingHalalas;
      totalTransportHalalas += transportHalalas;
      totalGrossHalalas += grossHalalas;
      totalGosiEmployeeHalalas += gosi.employeeShareHalalas;
      totalGosiEmployerHalalas += gosi.employerShareHalalas;
      totalNetHalalas += netHalalas;
    }

    return {
      currency: 'SAR',
      totalEmployees: employees.length,
      totals: {
        totalBasicSar: halalasToSar(totalBasicHalalas),
        totalHousingSar: halalasToSar(totalHousingHalalas),
        totalTransportSar: halalasToSar(totalTransportHalalas),
        totalGrossSar: halalasToSar(totalGrossHalalas),
        totalGosiEmployeeSar: halalasToSar(totalGosiEmployeeHalalas),
        totalGosiEmployerSar: halalasToSar(totalGosiEmployerHalalas),
        totalNetDisbursedSar: halalasToSar(totalNetHalalas),
      },
    };
  }

  /**
   * M8.6: Generates Saudi Mudad / Wage Protection System (WPS) compliant CSV output.
   * Validates required National/Iqama IDs, Saudi IBAN format, formula-injection safety,
   * and reconciles exact totals with the period's payslips.
   */
  async generateMudadWpsFile(
    periodMonthYear?: string,
    actorUserId?: string,
    workspaceId?: string | null,
  ): Promise<string> {
    const workspace = this.requireWorkspaceId(workspaceId);
    const period = this.normalizePeriod(periodMonthYear);

    let run = await this.prisma.payrollRun.findUnique({
      where: { workspaceId_period: { workspaceId: workspace, period } },
      include: { payslips: { orderBy: { employeeIdSnapshot: 'asc' } } },
    });

    if (!run) {
      await this.preparePayrollRun(period, actorUserId, undefined, workspace);
      run = await this.prisma.payrollRun.findUniqueOrThrow({
        where: { workspaceId_period: { workspaceId: workspace, period } },
        include: { payslips: { orderBy: { employeeIdSnapshot: 'asc' } } },
      });
    }

    const validationErrors: WpsValidationError[] = [];

    for (const slip of run.payslips) {
      if (
        !validateNationalOrIqamaId(
          slip.nationalOrIqamaIdSnapshot,
          slip.isSaudiSnapshot,
        )
      ) {
        validationErrors.push({
          employeeId: slip.employeeIdSnapshot,
          field: 'nationalOrIqamaId',
          reason: slip.isSaudiSnapshot
            ? 'Missing or invalid 10-digit Saudi National ID (must start with 1)'
            : 'Missing or invalid 10-digit Iqama ID (must start with 2, 3, or 4)',
        });
      }

      if (!validateSaudiIban(slip.ibanSnapshot)) {
        validationErrors.push({
          employeeId: slip.employeeIdSnapshot,
          field: 'iban',
          reason:
            'Missing or invalid Saudi IBAN (must be 24 characters starting with SA)',
        });
      }

      if (slip.netSalaryHalalas <= 0) {
        validationErrors.push({
          employeeId: slip.employeeIdSnapshot,
          field: 'netSalary',
          reason: 'Net salary must be greater than zero for WPS disbursement',
        });
      }
    }

    if (validationErrors.length > 0) {
      throw new BadRequestException({
        message: `WPS export blocked: ${validationErrors.length} validation error(s) found.`,
        period,
        errors: validationErrors,
      });
    }

    const lines: string[] = [];
    lines.push(
      'RECORD_TYPE,EMPLOYEE_ID,NATIONAL_OR_IQAMA_ID,IBAN,NAME,BASIC_SALARY,HOUSING_ALLOWANCE,OTHER_ALLOWANCE,UNPAID_LEAVE_DEDUCTION,DEDUCTIONS_GOSI,NET_SALARY,CURRENCY',
    );

    let sumNetHalalas = 0;

    for (const slip of run.payslips) {
      sumNetHalalas += slip.netSalaryHalalas;
      const otherAllowanceHalalas =
        slip.transportAllowanceHalalas +
        slip.overtimeHalalas +
        Math.max(0, slip.adjustmentsHalalas);

      const safeEmpId = sanitizeCsvCell(slip.employeeIdSnapshot);
      const safeNationalId = sanitizeCsvCell(slip.nationalOrIqamaIdSnapshot);
      const safeIban = sanitizeCsvCell(slip.ibanSnapshot);
      const safeName = sanitizeCsvCell(slip.employeeNameSnapshot).replace(
        /"/g,
        '""',
      );

      lines.push(
        [
          'WPS',
          safeEmpId,
          safeNationalId,
          safeIban,
          `"${safeName}"`,
          halalasToSar(slip.basicSalaryHalalas).toFixed(2),
          halalasToSar(slip.housingAllowanceHalalas).toFixed(2),
          halalasToSar(otherAllowanceHalalas).toFixed(2),
          halalasToSar(slip.unpaidLeaveDeductionHalalas).toFixed(2),
          halalasToSar(slip.gosiEmployeeHalalas).toFixed(2),
          halalasToSar(slip.netSalaryHalalas).toFixed(2),
          'SAR',
        ].join(','),
      );
    }

    if (sumNetHalalas !== run.totalNetHalalas) {
      throw new ConflictException(
        `WPS export reconciliation mismatch: payslips sum (${sumNetHalalas}) != run total (${run.totalNetHalalas}).`,
      );
    }

    const csvContent = lines.join('\n');
    const csvSha256 = createHash('sha256').update(csvContent, 'utf8').digest('hex');

    await this.prisma.payrollWpsExport.create({
      data: {
        runId: run.id,
        period,
        rowCount: run.payslips.length,
        totalNetHalalas: sumNetHalalas,
        csvSha256,
        exportedById: actorUserId ?? null,
      },
    });

    return csvContent;
  }

  calculateEosbFromInput(dto: {
    country: StatutoryCountry;
    terminationType: TerminationType;
    basicSalary: number;
    totalMonthlyWage: number;
    yearsOfService: number;
  }) {
    return calculateEosb(dto);
  }

  async calculateEosbForEmployee(
    userId: string,
    country: StatutoryCountry = 'SA',
    terminationType: TerminationType = 'TERMINATION',
    yearsOverride?: number,
    workspaceId?: string | null,
  ) {
    const workspace = this.requireWorkspaceId(workspaceId);
    const user = await this.prisma.user.findFirst({
      where: {
        id: userId,
        memberships: { some: { workspaceId: workspace, status: 'ACTIVE' } },
      },
      select: {
        id: true,
        fullName: true,
        basicSalarySar: true,
        housingAllowanceSar: true,
        transportAllowanceSar: true,
        createdAt: true,
      },
    });
    if (!user) throw new NotFoundException('Employee not found.');

    const years =
      yearsOverride !== undefined
        ? yearsOverride
        : Math.max(0.1, (Date.now() - user.createdAt.getTime()) / (365.25 * 86_400_000));
    const totalMonthlyWage =
      user.basicSalarySar + user.housingAllowanceSar + user.transportAllowanceSar;

    return {
      employeeId: user.id,
      fullName: user.fullName,
      ...calculateEosb({
        country,
        terminationType,
        basicSalary: user.basicSalarySar,
        totalMonthlyWage,
        yearsOfService: years,
      }),
    };
  }

  async auditRunAnomalies(runId: string, workspaceId?: string | null) {
    const workspace = this.requireWorkspaceId(workspaceId);
    const run = await this.prisma.payrollRun.findUnique({
      where: { id: runId },
      include: {
        payslips: {
          include: { user: { select: { id: true, fullName: true, employeeId: true } } },
        },
      },
    });
    if (!run || run.workspaceId !== workspace) {
      throw new NotFoundException('Payroll run not found.');
    }

    const { startDate, endDate, startIso, endIso } = this.getPeriodBounds(run.period);
    const userIds = run.payslips.map((p) => p.userId);

    const anomalies: Array<{
      severity: 'HIGH' | 'MEDIUM' | 'LOW';
      code: string;
      userId?: string;
      employeeName?: string;
      message: string;
    }> = [];

    if (userIds.length > 0) {
      const [prevSlips, incompleteDays, expiringDocs, pendingClaims] = await Promise.all([
        this.prisma.payslip.findMany({
          where: { userId: { in: userIds }, period: { lt: run.period } },
          orderBy: { period: 'desc' },
          distinct: ['userId'],
          select: { userId: true, netSalaryHalalas: true },
          take: userIds.length,
        }),
        this.prisma.attendanceDay.findMany({
          where: {
            userId: { in: userIds },
            dateIso: { gte: startIso, lte: endIso },
            status: 'INCOMPLETE',
          },
          include: { user: { select: { fullName: true } } },
          take: 200,
        }),
        this.prisma.employeeDocument.findMany({
          where: {
            userId: { in: userIds },
            expiryDateIso: { lte: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10) },
          },
          include: { user: { select: { fullName: true } } },
          take: 200,
        }),
        this.prisma.reimbursementClaim.findMany({
          where: {
            userId: { in: userIds },
            status: { in: ['PENDING_MANAGER', 'PENDING_HR'] },
            createdAt: { gte: startDate, lte: endDate },
          },
          include: { user: { select: { fullName: true } } },
          take: 200,
        }),
      ]);

      const latestPrevByUser = new Map<string, number>();
      for (const s of prevSlips) {
        if (!latestPrevByUser.has(s.userId)) {
          latestPrevByUser.set(s.userId, s.netSalaryHalalas);
        }
      }

      for (const slip of run.payslips) {
        const prevNet = latestPrevByUser.get(slip.userId);
        if (prevNet && prevNet > 0) {
          const pctDiff = Math.abs(slip.netSalaryHalalas - prevNet) / prevNet;
          if (pctDiff > 0.15) {
            anomalies.push({
              severity: 'HIGH',
              code: 'NET_PAY_VARIANCE_GT_15PCT',
              userId: slip.userId,
              employeeName: slip.user.fullName,
              message: `Net pay changed by ${(pctDiff * 100).toFixed(1)}% vs previous payslip.`,
            });
          }
        }
      }

      for (const d of incompleteDays) {
        anomalies.push({
          severity: 'MEDIUM',
          code: 'INCOMPLETE_ATTENDANCE',
          userId: d.userId,
          employeeName: d.user.fullName,
          message: `Incomplete attendance on ${d.dateIso} (missing check-out).`,
        });
      }

      for (const doc of expiringDocs) {
        anomalies.push({
          severity: 'LOW',
          code: 'EXPIRING_DOCUMENT_30D',
          userId: doc.userId,
          employeeName: doc.user.fullName,
          message: `${doc.documentType} "${doc.title}" expires on ${doc.expiryDateIso ?? 'N/A'}.`,
        });
      }

      for (const c of pendingClaims) {
        anomalies.push({
          severity: 'MEDIUM',
          code: 'PENDING_CLAIM',
          userId: c.userId,
          employeeName: c.user.fullName,
          message: `Pending ${c.category} claim (${(c.amountHalalas / 100).toFixed(2)} SAR) not yet finalized.`,
        });
      }
    }

    return {
      runId: run.id,
      period: run.period,
      anomalyCount: anomalies.length,
      anomalies,
    };
  }
}
