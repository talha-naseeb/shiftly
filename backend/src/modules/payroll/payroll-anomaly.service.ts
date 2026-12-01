import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { getPeriodBounds, requireWorkspaceId } from './payroll-shared';
import { resolvePayrollRuleSet } from './payroll-rules';

/**
 * Phase E — payroll run anomaly audit, extracted from the former
 * PayrollService god class. Thresholds and expected statutory rates now
 * come from the versioned rule set for the run's period: a payslip whose
 * recorded GOSI rates differ from the pinned rules is flagged
 * GOSI_RATE_MISMATCH (HIGH).
 */
@Injectable()
export class PayrollAnomalyService {
  constructor(private prisma: PrismaService) {}

  async auditRunAnomalies(runId: string, workspaceId?: string | null) {
    const workspace = requireWorkspaceId(workspaceId);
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

    const rules = resolvePayrollRuleSet(run.period);
    const { startDate, endDate, startIso, endIso } = getPeriodBounds(run.period);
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
          if (pctDiff > rules.anomalyNetPayVarianceThreshold) {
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

      for (const slip of run.payslips) {
        const recorded = (slip.breakdownJson as any)?.gosiRates;
        if (recorded) {
          const expectedEmployeeRate = slip.isSaudiSnapshot
            ? rules.gosi.saudiEmployeeRate
            : 0;
          const expectedEmployerRate = slip.isSaudiSnapshot
            ? rules.gosi.saudiEmployerRate
            : rules.gosi.nonSaudiEmployerRate;
          if (
            recorded.employeeRate !== expectedEmployeeRate ||
            recorded.employerRate !== expectedEmployerRate
          ) {
            anomalies.push({
              severity: 'HIGH',
              code: 'GOSI_RATE_MISMATCH',
              userId: slip.userId,
              employeeName: slip.user.fullName,
              message: `Payslip GOSI rates (employee ${recorded.employeeRate}, employer ${recorded.employerRate}) do not match rule set ${rules.version} for period ${run.period} (employee ${expectedEmployeeRate}, employer ${expectedEmployerRate}).`,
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
