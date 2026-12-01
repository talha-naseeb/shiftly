import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import {
  calculateEosb,
  StatutoryCountry,
  TerminationType,
} from '../../common/utils/statutory.util';
import { requireWorkspaceId } from './payroll-shared';

/**
 * Phase E — end-of-service benefits, extracted from the former
 * PayrollService god class with no behaviour change. The accrual math
 * lives in statutory.util; its SA parameters are described (and drift-
 * guarded) by the versioned rule set in payroll-rules.ts.
 */
@Injectable()
export class PayrollEosbService {
  constructor(private prisma: PrismaService) {}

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
    const workspace = requireWorkspaceId(workspaceId);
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
}
