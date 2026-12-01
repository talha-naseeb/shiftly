import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';

export interface CopilotCard {
  title: string;
  value: string;
  detail?: string;
}

export interface CopilotResponse {
  intent: string;
  answer: string;
  cards: CopilotCard[];
  suggestedActions: string[];
}

@Injectable()
export class CopilotService {
  constructor(private readonly prisma: PrismaService) {}

  async ask(question: string, actor: AuthenticatedUser): Promise<CopilotResponse> {
    const q = (question || '').trim().toLowerCase();
    // Fail closed: without a workspace context the copilot must not answer
    // from unfiltered, cross-tenant data (audit F-11).
    const workspaceId = actor.workspaceId;
    if (!workspaceId) {
      throw new ForbiddenException('Workspace context is required.');
    }
    const workspaceFilter = { workspaceId };
    const isHrOrAdmin = actor.role === 'HR_ADMIN' || actor.role === 'SUPER_ADMIN';
    const isManagerOrUp = isHrOrAdmin || actor.role === 'MANAGER';

    if (q.includes('off') || q.includes('away') || q.includes('leave today')) {
      const now = new Date();
      const leaves = await this.prisma.leaveRequest.findMany({
        where: {
          ...workspaceFilter,
          status: 'APPROVED',
          startDate: { lte: now },
          endDate: { gte: now },
        },
        include: { user: { select: { fullName: true, department: true } } },
        take: 15,
      });
      return {
        intent: 'WHOS_OFF',
        answer:
          leaves.length === 0
            ? 'No one in your workspace is on approved leave today.'
            : `${leaves.length} teammate(s) are on approved leave today.`,
        cards: leaves.map((l) => ({
          title: l.user.fullName,
          value: l.type,
          detail: l.user.department,
        })),
        suggestedActions: ['View Who’s Off', 'Request Time Off'],
      };
    }

    if (q.includes('balance') || q.includes('my leave')) {
      const year = new Date().getFullYear();
      const balances = await this.prisma.leaveBalance.findMany({
        where: { userId: actor.id, year, workspaceId },
        orderBy: { leaveType: 'asc' },
      });
      return {
        intent: 'MY_LEAVE_BALANCE',
        answer:
          balances.length === 0
            ? `No leave balances found for ${year}.`
            : `Here are your ${year} leave balances.`,
        cards: balances.map((b) => ({
          title: b.leaveType,
          value: `${Math.max(0, b.totalDays - b.usedDays)} days left`,
          detail: `${b.usedDays} used of ${b.totalDays}`,
        })),
        suggestedActions: ['Request Time Off'],
      };
    }

    if (q.includes('pending') || q.includes('approval')) {
      if (!isManagerOrUp) {
        const myPending = await this.prisma.leaveRequest.count({
          where: { userId: actor.id, status: { in: ['PENDING', 'PENDING_HR'] } },
        });
        return {
          intent: 'MY_PENDING_REQUESTS',
          answer: `You have ${myPending} pending leave request(s).`,
          cards: [{ title: 'My Pending Leaves', value: String(myPending) }],
          suggestedActions: ['View My Leaves'],
        };
      }

      const [pendingLeaves, pendingClaims, pendingRemote] = await Promise.all([
        this.prisma.leaveRequest.count({
          where: {
            ...workspaceFilter,
            status: { in: ['PENDING', 'PENDING_HR'] },
            ...(isHrOrAdmin ? {} : { user: { managerId: actor.id } }),
          },
        }),
        this.prisma.reimbursementClaim.count({
          where: {
            ...workspaceFilter,
            status: { in: ['PENDING_MANAGER', 'PENDING_HR'] },
            ...(isHrOrAdmin ? {} : { user: { managerId: actor.id } }),
          },
        }),
        this.prisma.remoteWorkRequest.count({
          where: {
            status: 'PENDING',
            // RemoteWorkRequest has no workspaceId column: scope transitively
            // via the requester's workspace membership.
            ...(isHrOrAdmin
              ? { user: { memberships: { some: { workspaceId, status: 'ACTIVE' } } } }
              : { user: { managerId: actor.id } }),
          },
        }),
      ]);

      const total = pendingLeaves + pendingClaims + pendingRemote;
      return {
        intent: 'PENDING_APPROVALS',
        answer: `You have ${total} pending approval(s) across leaves, claims, and remote requests.`,
        cards: [
          { title: 'Leave Requests', value: String(pendingLeaves) },
          { title: 'Expense Claims', value: String(pendingClaims) },
          { title: 'Remote Work', value: String(pendingRemote) },
        ],
        suggestedActions: ['Open Approvals Queue'],
      };
    }

    if (q.includes('expir') || q.includes('document') || q.includes('iqama') || q.includes('passport')) {
      const horizonIso = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
      const docs = await this.prisma.employeeDocument.findMany({
        where: {
          ...workspaceFilter,
          ...(isHrOrAdmin ? {} : { userId: actor.id }),
          expiryDateIso: { lte: horizonIso },
        },
        include: { user: { select: { fullName: true } } },
        orderBy: { expiryDateIso: 'asc' },
        take: 10,
      });
      return {
        intent: 'EXPIRING_DOCUMENTS',
        answer:
          docs.length === 0
            ? 'No documents are expiring within the next 30 days.'
            : `Found ${docs.length} document(s) expired or expiring within 30 days.`,
        cards: docs.map((d) => ({
          title: `${d.user.fullName} — ${d.documentType}`,
          value: d.expiryDateIso ?? 'N/A',
          detail: d.title,
        })),
        suggestedActions: ['Review Document Vault'],
      };
    }

    if (q.includes('payroll') || q.includes('payslip') || q.includes('salary')) {
      if (isHrOrAdmin && q.includes('run')) {
        const latestRun = await this.prisma.payrollRun.findFirst({
          where: workspaceFilter,
          orderBy: { period: 'desc' },
          select: { id: true, period: true, status: true, totalEmployees: true, totalNetHalalas: true },
        });
        return {
          intent: 'LATEST_PAYROLL_RUN',
          answer: latestRun
            ? `Latest payroll run is ${latestRun.period} (${latestRun.status}) covering ${latestRun.totalEmployees} employees.`
            : 'No payroll runs exist yet for this workspace.',
          cards: latestRun
            ? [
                { title: 'Period', value: latestRun.period, detail: latestRun.status },
                { title: 'Total Net', value: `${(latestRun.totalNetHalalas / 100).toFixed(2)} SAR` },
              ]
            : [],
          suggestedActions: ['Run Payroll Anomaly Audit', 'Open Payroll'],
        };
      }

      const payslip = await this.prisma.payslip.findFirst({
        // Payslip has no workspaceId column: scope via its payroll run.
        where: { userId: actor.id, run: { workspaceId } },
        orderBy: { period: 'desc' },
        select: { period: true, grossSalaryHalalas: true, netSalaryHalalas: true, gosiEmployeeHalalas: true },
      });
      return {
        intent: 'MY_LATEST_PAYSLIP',
        answer: payslip
          ? `Your latest payslip (${payslip.period}) has net pay ${(payslip.netSalaryHalalas / 100).toFixed(2)}.`
          : 'No payslips are available for your account yet.',
        cards: payslip
          ? [
              { title: 'Gross', value: (payslip.grossSalaryHalalas / 100).toFixed(2) },
              { title: 'GOSI', value: (payslip.gosiEmployeeHalalas / 100).toFixed(2) },
              { title: 'Net Pay', value: (payslip.netSalaryHalalas / 100).toFixed(2) },
            ]
          : [],
        suggestedActions: ['View Payslips'],
      };
    }

    if (q.includes('shift') || q.includes('schedule')) {
      const assignment = await this.prisma.shiftAssignment.findFirst({
        where: { userId: actor.id, workspaceId, OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date() } }] },
        include: { shift: true },
        orderBy: { effectiveFrom: 'desc' },
      });
      const shift =
        assignment?.shift ??
        (await this.prisma.shift.findFirst({
          where: { ...workspaceFilter, isDefault: true },
        }));
      return {
        intent: 'MY_SHIFT',
        answer: shift
          ? `Your active shift is ${shift.name} (${shift.startTime}–${shift.endTime}, ${shift.graceMinutes}m grace).`
          : 'No custom shift assigned; standard workspace hours apply.',
        cards: shift
          ? [
              { title: shift.name, value: `${shift.startTime} – ${shift.endTime}` },
              { title: 'Grace / OT Threshold', value: `${shift.graceMinutes}m / ${shift.overtimeThresholdMinutes}m` },
            ]
          : [],
        suggestedActions: ['View Attendance'],
      };
    }

    return {
      intent: 'HELP',
      answer:
        'Ask me about: "Who is off today?", "My leave balance", "Pending approvals", "Expiring documents", "My latest payslip", or "My shift".',
      cards: [],
      suggestedActions: [
        'Who is off today?',
        'My leave balance',
        'Pending approvals',
        'Expiring documents',
      ],
    };
  }
}
