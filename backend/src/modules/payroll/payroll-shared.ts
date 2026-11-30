import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { halalasToSar } from '../../common/utils/gosi.util';
import { calculateWorkingDays } from '../../common/utils/leave-calculator.util';

/**
 * Phase E — shared payroll helpers, extracted verbatim from the former
 * PayrollService god class. Pure/stateless: period handling, the tenant
 * fail-closed guard, the unpaid-leave summariser and the two response
 * formatters every payroll sub-service shares.
 */

export function normalizePeriod(period?: string): string {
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
export function requireWorkspaceId(workspaceId?: string | null): string {
  if (!workspaceId) {
    throw new ForbiddenException(
      'A workspace context is required for payroll operations.',
    );
  }
  return workspaceId;
}

export function getPeriodBounds(period: string): {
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
export function summarizeUnpaidLeaveRequests(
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

export function formatPayslipModel(payslip: any, runStatus?: string) {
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

export function formatPayrollRunResponse(run: any) {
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
    ruleVersion: (run.gosiPolicyJson as any)?.ruleVersion ?? null,
    preparedAt: run.preparedAt,
    reviewedAt: run.reviewedAt,
    lockedAt: run.lockedAt,
    payslips: (run.payslips ?? []).map((p: any) =>
      formatPayslipModel(p, run.status),
    ),
  };
}
