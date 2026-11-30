import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MembershipRole,
  MembershipStatus,
  SessionRevokeReason,
  WorkspaceStatus,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../../common/services/audit.service';
import { getEntitlementsForPlan } from './entitlements';
import { PlatformUpdateWorkspaceDto } from './dto/workspaces.dto';
import { WorkspaceLifecycleService } from './workspace-lifecycle.service';

/**
 * Phase E — platform-operator tenant administration, extracted from the
 * former WorkspacesService god class with no behaviour change: the
 * cross-tenant workspace list and plan/status/seat updates behind
 * PlatformAdminGuard. Per the platform privacy design, this surface
 * exposes business-level data only (name, owner, plan, seats, status) —
 * never client employees or salaries.
 */
@Injectable()
export class PlatformWorkspacesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly lifecycle: WorkspaceLifecycleService,
  ) {}

  async listPlatformWorkspaces(search?: string, status?: WorkspaceStatus) {
    const trimmed = search?.trim();
    const workspaces = await this.prisma.workspace.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(trimmed
          ? {
              OR: [
                { name: { contains: trimmed, mode: 'insensitive' } },
                { slug: { contains: trimmed, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        subscription: true,
        memberships: {
          where: { role: MembershipRole.OWNER, status: MembershipStatus.ACTIVE },
          take: 1,
          include: {
            user: { select: { id: true, email: true, fullName: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return Promise.all(
      workspaces.map(async (w) => {
        const seats = await this.lifecycle.getSeatSummary(w.id);
        const entitlements = getEntitlementsForPlan(w.planCode, w.subscription?.seatsPurchased);
        const owner = w.memberships[0]?.user ?? null;
        return {
          id: w.id,
          type: w.type,
          name: w.name,
          nameAr: w.nameAr,
          slug: w.slug,
          country: w.country,
          timezone: w.timezone,
          currency: w.currency,
          planCode: w.planCode,
          status: w.status,
          createdAt: w.createdAt,
          owner,
          entitlements,
          seats,
        };
      }),
    );
  }

  async updatePlatformWorkspace(
    workspaceId: string,
    actorUserId: string,
    dto: PlatformUpdateWorkspaceDto,
    actorWorkspaceId?: string | null,
  ) {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: { subscription: true },
    });
    if (!workspace) {
      throw new NotFoundException('Workspace not found.');
    }

    if (
      actorWorkspaceId &&
      actorWorkspaceId === workspaceId &&
      dto.status &&
      dto.status !== WorkspaceStatus.ACTIVE
    ) {
      throw new BadRequestException(
        'Switch to another workspace before suspending your active session workspace.',
      );
    }

    await this.lifecycle.validatePlanAndSeatConstraints(workspaceId, dto.planCode, dto.seatsPurchased);

    const result = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.workspace.update({
        where: { id: workspaceId },
        data: {
          ...(dto.planCode !== undefined ? { planCode: dto.planCode } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
        },
        include: { subscription: true },
      });

      const resolvedPlan = dto.planCode ?? updated.planCode;
      const defaultSeats = getEntitlementsForPlan(resolvedPlan).maxSeats;
      // Align seat cap with new plan on plan change unless an explicit override was provided.
      const targetSeats =
        dto.seatsPurchased ??
        (dto.planCode !== undefined ? defaultSeats : updated.subscription?.seatsPurchased ?? defaultSeats);

      if (dto.planCode !== undefined || dto.seatsPurchased !== undefined || dto.status !== undefined) {
        await tx.subscription.upsert({
          where: { workspaceId },
          update: {
            seatsPurchased: targetSeats,
            ...(dto.status !== undefined ? { status: dto.status } : {}),
          },
          create: {
            workspaceId,
            provider: 'INTERNAL',
            seatsPurchased: targetSeats,
            status: dto.status ?? WorkspaceStatus.ACTIVE,
          },
        });
      }

      if (dto.status !== undefined && dto.status !== WorkspaceStatus.ACTIVE) {
        await tx.membership.updateMany({
          where: { workspaceId },
          data: { sessionVersion: { increment: 1 } },
        });
        await tx.authSession.updateMany({
          where: { workspaceId, revokedAt: null },
          data: { revokedAt: new Date(), revokeReason: SessionRevokeReason.DEACTIVATED },
        });
      }

      await this.audit.record(
        {
          workspaceId,
          actorUserId,
          action: 'PLATFORM_WORKSPACE_UPDATED',
          resource: 'Workspace',
          details: {
            previousPlan: workspace.planCode,
            newPlan: updated.planCode,
            previousStatus: workspace.status,
            newStatus: updated.status,
            seatsPurchased: targetSeats,
          },
        },
        tx,
      );

      return {
        workspace: updated,
        entitlements: getEntitlementsForPlan(resolvedPlan, targetSeats),
      };
    });

    const seats = await this.lifecycle.getSeatSummary(workspaceId);
    return { ...result, seats };
  }
}
