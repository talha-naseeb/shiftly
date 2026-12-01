import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  calculateSaudiGosi,
  halalasToSar,
  sarToHalalas,
} from '../../common/utils/gosi.util';
import {
  formatPayslipModel,
  getPeriodBounds,
  normalizePeriod,
  summarizeUnpaidLeaveRequests,
} from './payroll-shared';
import { resolvePayrollRuleSet } from './payroll-rules';
import {
  ListQueryOptions,
  resolveListPagination,
} from '../../common/utils/pagination.util';

/**
 * Phase E — employee payslip reads, extracted from the former
 * PayrollService god class with no behaviour change: the persisted
 * snapshot when a run exists, otherwise the live preview calculated with
 * the period's versioned rule set.
 */
@Injectable()
export class PayslipService {
  constructor(private prisma: PrismaService) {}

  private async computeApprovedUnpaidLeaveForPeriod(
    userId: string,
    period: string,
    holidayIsos: string[],
    country: 'SA' | 'PK' = 'SA',
  ): Promise<{ unpaidDays: number; requestIds: string[] }> {
    const { startDate, endDate, startIso, endIso } = getPeriodBounds(period);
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

    return summarizeUnpaidLeaveRequests(
      requests,
      startIso,
      endIso,
      country,
      holidayIsos,
    );
  }

  /**
   * M8.2, M8.7, M8.8: Returns the employee's payslip for a given period.
   * If a PayrollRun snapshot exists for that period, returns the immutable snapshot;
   * otherwise calculates live values including approved unpaid leaves for the period.
   */
  async getMyPayslip(userId: string, monthYear?: string) {
    const period = normalizePeriod(monthYear);
    const rules = resolvePayrollRuleSet(period);

    const existingSlip = await this.prisma.payslip.findFirst({
      where: { userId, period },
      include: { run: true },
    });

    if (existingSlip) {
      return formatPayslipModel(existingSlip, existingSlip.run.status);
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
    const dailyRateHalalas = Math.round(
      basicHalalas / rules.unpaidLeaveDailyRateDivisor,
    );
    const unpaidLeaveDeductionHalalas = Math.round(dailyRateHalalas * unpaidDays);

    const gosi = calculateSaudiGosi(
      user.basicSalarySar,
      user.housingAllowanceSar,
      user.isSaudi,
      rules.gosi,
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
  async getMyPayslipsHistory(userId: string, options?: ListQueryOptions) {
    // Phase E (WS4): ?limit=&offset= paging (uncapped by default).
    const page = resolveListPagination(options);
    const slips = await this.prisma.payslip.findMany({
      where: { userId },
      include: { run: true },
      orderBy: { period: 'desc' },
      take: page.take,
      skip: page.skip,
    });
    return slips.map((s) => formatPayslipModel(s, s.run.status));
  }
}
