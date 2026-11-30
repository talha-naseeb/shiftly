import {
  Injectable,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../../database/prisma.service';
import {
  halalasToSar,
  sanitizeCsvCell,
  validateNationalOrIqamaId,
  validateSaudiIban,
  WpsValidationError,
} from '../../common/utils/gosi.util';
import { normalizePeriod, requireWorkspaceId } from './payroll-shared';
import { PayrollRunService } from './payroll-run.service';

/**
 * Phase E — Mudad / WPS export, extracted from the former PayrollService
 * god class with no behaviour change.
 */
@Injectable()
export class PayrollWpsService {
  constructor(
    private prisma: PrismaService,
    private runs: PayrollRunService,
  ) {}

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
    const workspace = requireWorkspaceId(workspaceId);
    const period = normalizePeriod(periodMonthYear);

    let run = await this.prisma.payrollRun.findUnique({
      where: { workspaceId_period: { workspaceId: workspace, period } },
      include: { payslips: { orderBy: { employeeIdSnapshot: 'asc' } } },
    });

    if (!run) {
      await this.runs.preparePayrollRun(period, actorUserId, undefined, workspace);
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
}
