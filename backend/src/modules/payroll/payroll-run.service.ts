import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../../common/services/audit.service';
import {
  calculateSaudiGosi,
  halalasToSar,
  sarToHalalas,
} from '../../common/utils/gosi.util';
import {
  formatPayrollRunResponse,
  getPeriodBounds,
  normalizePeriod,
  requireWorkspaceId,
  summarizeUnpaidLeaveRequests,
} from './payroll-shared';
import { resolvePayrollRuleSet } from './payroll-rules';
import {
  ListQueryOptions,
  resolveListPagination,
} from '../../common/utils/pagination.util';

/**
 * Phase E — payroll run lifecycle, extracted from the former PayrollService
 * god class with no behaviour change: prepare/re-prepare, adjustments,
 * review, lock, run queries and the company summary. Statutory values come
 * from the versioned rule set (payroll-rules.ts) resolved per period.
 */
@Injectable()
export class PayrollRunService {
  private readonly logger = new Logger(PayrollRunService.name);

  constructor(
    private prisma: PrismaService,
    private audit?: AuditService,
  ) {}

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
    const workspace = requireWorkspaceId(workspaceId);
    const period = normalizePeriod(periodInput);
    const rules = resolvePayrollRuleSet(period);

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

    const { startDate, endDate, startIso, endIso } = getPeriodBounds(period);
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
        rules.gosi,
      );

      const empCountry: 'SA' | 'PK' = emp.remoteLocation?.includes('Pakistan')
        ? 'PK'
        : 'SA';
      const { unpaidDays, requestIds } = summarizeUnpaidLeaveRequests(
        unpaidByUser.get(emp.id) ?? [],
        startIso,
        endIso,
        empCountry,
        holidayIsos,
      );

      // Daily rate configured as Basic Salary / 30 days (exact halala precision)
      const dailyRateHalalas = Math.round(
        basicHalalas / rules.unpaidLeaveDailyRateDivisor,
      );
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
          const otCalc = Math.round(
            (basicHalalas / rules.overtimeHourlyDivisor) *
              rules.overtimeMultiplier *
              adj.overtimeHours,
          );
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
          ruleVersion: rules.version,
          gosiWageCapSar: rules.gosi.wageCapSar,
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
      ruleVersion: rules.version,
      saudiEmployeeRate: rules.gosi.saudiEmployeeRate,
      saudiEmployerRate: rules.gosi.saudiEmployerRate,
      nonSaudiEmployerRate: rules.gosi.nonSaudiEmployerRate,
      wageCapSar: rules.gosi.wageCapSar,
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

    return formatPayrollRunResponse(run);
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
    const workspace = requireWorkspaceId(workspaceId);
    const period = normalizePeriod(input.period);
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
    const workspace = requireWorkspaceId(workspaceId);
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

    return formatPayrollRunResponse(updated);
  }

  /**
   * M8.5: Transitions a payroll run from REVIEWED -> LOCKED (immutable).
   */
  async lockPayrollRun(runId: string, actorUserId?: string, workspaceId?: string | null) {
    const workspace = requireWorkspaceId(workspaceId);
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

    return formatPayrollRunResponse(updated);
  }

  async listPayrollRuns(
    workspaceId?: string | null,
    options?: ListQueryOptions,
  ) {
    const workspace = requireWorkspaceId(workspaceId);
    // Phase E (WS4): runs are monthly so the list is naturally small; it
    // gains ?limit=&offset= paging for consistency (uncapped by default).
    const page = resolveListPagination(options);
    const runs = await this.prisma.payrollRun.findMany({
      where: { workspaceId: workspace },
      orderBy: { period: 'desc' },
      include: { payslips: { orderBy: { employeeIdSnapshot: 'asc' } } },
      take: page.take,
      skip: page.skip,
    });
    return runs.map((r) => formatPayrollRunResponse(r));
  }

  async getPayrollRunById(runId: string, workspaceId?: string | null) {
    const workspace = requireWorkspaceId(workspaceId);
    const run = await this.prisma.payrollRun.findUnique({
      where: { id: runId },
      include: { payslips: { orderBy: { employeeIdSnapshot: 'asc' } } },
    });
    if (!run || run.workspaceId !== workspace) {
      throw new NotFoundException('Payroll run not found.');
    }
    return formatPayrollRunResponse(run);
  }

  async getCompanyPayrollSummary(periodInput?: string, workspaceId?: string | null) {
    const workspace = requireWorkspaceId(workspaceId);
    // Always resolve the period (defaults to the current month) and read the
    // period's run in ANY state (PREPARED / REVIEWED / LOCKED), returning the
    // exact snapshotted totals the Payroll page shows. Previously the run was
    // only consulted when a period was explicitly passed, and the dashboard
    // (which passes none) got a live projection from current salaries that
    // disagreed with the Payroll page — or nothing at all.
    const period = normalizePeriod(periodInput);
    const existingRun = await this.prisma.payrollRun.findUnique({
      where: { workspaceId_period: { workspaceId: workspace, period } },
      include: { payslips: { orderBy: { employeeIdSnapshot: 'asc' } } },
    });
    if (existingRun) {
      return formatPayrollRunResponse(existingRun);
    }

    // No run exists for the period yet: fall back to the live salary
    // projection — the same figures the Payroll page previews before a run
    // is prepared. Run-or-projection keeps the dashboard and the Payroll
    // page in agreement in both worlds: a stored run (any state) wins when
    // one exists; otherwise the summary projects from current salaries
    // instead of reporting zeroes for a workspace full of salaried staff.
    const rules = resolvePayrollRuleSet(period);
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
        rules.gosi,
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
}
