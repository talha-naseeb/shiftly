import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../../common/services/audit.service';
import {
  StatutoryCountry,
  TerminationType,
} from '../../common/utils/statutory.util';
import { normalizePeriod } from './payroll-shared';
import { ListQueryOptions } from '../../common/utils/pagination.util';
import { PayrollRunService } from './payroll-run.service';
import { PayslipService } from './payslip.service';
import { PayrollWpsService } from './payroll-wps.service';
import { PayrollEosbService } from './payroll-eosb.service';
import { PayrollAnomalyService } from './payroll-anomaly.service';

/**
 * Phase E — PayrollService is now a thin facade over focused sub-services
 * (runs, payslips, WPS export, EOSB, anomaly audit), split from the former
 * ~41KB god class with NO behaviour change. The public method signatures —
 * and this constructor — are unchanged, so the controller, other modules
 * and every existing test keep working untouched. The golden-file spec
 * (payroll-golden.spec.ts) pins the outputs across this split.
 */
@Injectable()
export class PayrollService {
  private readonly runs: PayrollRunService;
  private readonly payslips: PayslipService;
  private readonly wps: PayrollWpsService;
  private readonly eosb: PayrollEosbService;
  private readonly anomalies: PayrollAnomalyService;

  constructor(
    private prisma: PrismaService,
    private audit?: AuditService,
  ) {
    this.runs = new PayrollRunService(prisma, audit);
    this.payslips = new PayslipService(prisma);
    this.wps = new PayrollWpsService(prisma, this.runs);
    this.eosb = new PayrollEosbService(prisma);
    this.anomalies = new PayrollAnomalyService(prisma);
  }

  normalizePeriod(period?: string): string {
    return normalizePeriod(period);
  }

  async preparePayrollRun(
    periodInput?: string,
    actorUserId?: string,
    notes?: string,
    workspaceId?: string | null,
  ) {
    return this.runs.preparePayrollRun(
      periodInput,
      actorUserId,
      notes,
      workspaceId,
    );
  }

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
    return this.runs.addAdjustment(input, actorUserId, workspaceId);
  }

  async reviewPayrollRun(
    runId: string,
    actorUserId?: string,
    workspaceId?: string | null,
  ) {
    return this.runs.reviewPayrollRun(runId, actorUserId, workspaceId);
  }

  async lockPayrollRun(
    runId: string,
    actorUserId?: string,
    workspaceId?: string | null,
  ) {
    return this.runs.lockPayrollRun(runId, actorUserId, workspaceId);
  }

  async listPayrollRuns(
    workspaceId?: string | null,
    options?: ListQueryOptions,
  ) {
    return this.runs.listPayrollRuns(workspaceId, options);
  }

  async getPayrollRunById(runId: string, workspaceId?: string | null) {
    return this.runs.getPayrollRunById(runId, workspaceId);
  }

  async getCompanyPayrollSummary(
    periodInput?: string,
    workspaceId?: string | null,
  ) {
    return this.runs.getCompanyPayrollSummary(periodInput, workspaceId);
  }

  async getMyPayslip(userId: string, monthYear?: string) {
    return this.payslips.getMyPayslip(userId, monthYear);
  }

  async getMyPayslipsHistory(userId: string, options?: ListQueryOptions) {
    return this.payslips.getMyPayslipsHistory(userId, options);
  }

  async generateMudadWpsFile(
    periodMonthYear?: string,
    actorUserId?: string,
    workspaceId?: string | null,
  ): Promise<string> {
    return this.wps.generateMudadWpsFile(
      periodMonthYear,
      actorUserId,
      workspaceId,
    );
  }

  calculateEosbFromInput(dto: {
    country: StatutoryCountry;
    terminationType: TerminationType;
    basicSalary: number;
    totalMonthlyWage: number;
    yearsOfService: number;
  }) {
    return this.eosb.calculateEosbFromInput(dto);
  }

  async calculateEosbForEmployee(
    userId: string,
    country: StatutoryCountry = 'SA',
    terminationType: TerminationType = 'TERMINATION',
    yearsOverride?: number,
    workspaceId?: string | null,
  ) {
    return this.eosb.calculateEosbForEmployee(
      userId,
      country,
      terminationType,
      yearsOverride,
      workspaceId,
    );
  }

  async auditRunAnomalies(runId: string, workspaceId?: string | null) {
    return this.anomalies.auditRunAnomalies(runId, workspaceId);
  }
}
