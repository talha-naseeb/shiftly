import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Membership,
  MembershipRole,
  MembershipStatus,
  SessionRevokeReason,
} from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../../common/services/audit.service';
import { UpdateMemberDto } from './dto/workspaces.dto';
import {
  ListQueryOptions,
  resolveListPagination,
} from '../../common/utils/pagination.util';

/**
 * Phase E — workspace membership administration, extracted from the
 * former WorkspacesService god class with no behaviour change:
 * membership lookup (the requireMembership gate every other workspace
 * sub-service composes), member listing/updates and the reporting-cycle
 * guard.
 */
@Injectable()
export class WorkspaceMembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async requireMembership(workspaceId: string, userId: string): Promise<Membership> {
    const membership = await this.prisma.membership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
    });
    if (!membership || membership.status !== MembershipStatus.ACTIVE) {
      throw new ForbiddenException('You do not have an active membership in this workspace.');
    }
    return membership;
  }

  private async assertNoReportingCycle(
    workspaceId: string,
    targetMembershipId: string,
    proposedManagerMembershipId: string,
  ): Promise<void> {
    let cursor: string | null = proposedManagerMembershipId;
    const visited = new Set<string>([targetMembershipId]);
    while (cursor) {
      if (visited.has(cursor)) {
        throw new BadRequestException('Reporting line update would introduce a hierarchy cycle.');
      }
      visited.add(cursor);
      const row = await this.prisma.membership.findFirst({
        where: { id: cursor, workspaceId },
        select: { reportsToMembershipId: true },
      });
      cursor = row?.reportsToMembershipId ?? null;
    }
  }

  async listMembers(
    workspaceId: string,
    actorUserId: string,
    options?: ListQueryOptions,
  ) {
    await this.requireMembership(workspaceId, actorUserId);
    // Phase E (WS4): member lists are seat-bounded, but gain ?limit=&offset=
    // paging for consistency (uncapped by default, as before).
    const page = resolveListPagination(options);
    const members = await this.prisma.membership.findMany({
      where: { workspaceId },
      take: page.take,
      skip: page.skip,
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            fullName: true,
            fullNameAr: true,
            avatarUrl: true,
            avatarInitials: true,
            avatarColor: true,
            updatedAt: true,
          },
        },
        reportsTo: {
          select: {
            id: true,
            role: true,
            user: { select: { firstName: true, lastName: true, fullName: true } },
          },
        },
      },
      orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
    });
    return members;
  }

  async updateMember(
    workspaceId: string,
    targetMembershipId: string,
    actorUserId: string,
    dto: UpdateMemberDto,
  ) {
    const actor = await this.requireMembership(workspaceId, actorUserId);
    if (actor.role !== MembershipRole.OWNER && actor.role !== MembershipRole.HR_ADMIN) {
      throw new ForbiddenException('Only Workspace Owners or HR Admins can manage members.');
    }

    const target = await this.prisma.membership.findFirst({
      where: { id: targetMembershipId, workspaceId },
    });
    if (!target) {
      throw new NotFoundException('Membership not found in this workspace.');
    }

    if (actor.role === MembershipRole.HR_ADMIN) {
      if (target.role === MembershipRole.OWNER || target.role === MembershipRole.HR_ADMIN) {
        throw new ForbiddenException('HR Admins cannot modify Owners or other HR Admins.');
      }
      if (dto.role === MembershipRole.OWNER || dto.role === MembershipRole.HR_ADMIN) {
        throw new ForbiddenException('Only a Workspace Owner can grant OWNER or HR_ADMIN roles.');
      }
    }

    const isDemotingOwner =
      target.role === MembershipRole.OWNER &&
      ((dto.role && dto.role !== MembershipRole.OWNER) ||
        dto.status === MembershipStatus.SUSPENDED);
    if (isDemotingOwner) {
      const otherOwners = await this.prisma.membership.count({
        where: {
          workspaceId,
          role: MembershipRole.OWNER,
          status: MembershipStatus.ACTIVE,
          id: { not: target.id },
        },
      });
      if (otherOwners === 0) {
        throw new BadRequestException(
          'Cannot demote or suspend the last active Owner of this workspace. Transfer ownership first.',
        );
      }
    }

    if (dto.reportsToMembershipId !== undefined && dto.reportsToMembershipId !== null) {
      if (dto.reportsToMembershipId === target.id) {
        throw new BadRequestException('A member cannot report to themselves.');
      }
      const manager = await this.prisma.membership.findFirst({
        where: { id: dto.reportsToMembershipId, workspaceId },
      });
      if (!manager) {
        throw new BadRequestException('Selected reporting manager does not belong to this workspace.');
      }
      await this.assertNoReportingCycle(workspaceId, target.id, dto.reportsToMembershipId);
    }

    const roleOrStatusChanged =
      (dto.role !== undefined && dto.role !== target.role) ||
      (dto.status !== undefined && dto.status !== target.status);

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.membership.update({
        where: { id: target.id },
        data: {
          ...(dto.role !== undefined ? { role: dto.role, managedBySsoGroup: null } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.reportsToMembershipId !== undefined
            ? { reportsToMembershipId: dto.reportsToMembershipId }
            : {}),
          ...(dto.jobTitle !== undefined ? { jobTitle: dto.jobTitle } : {}),
          ...(dto.department !== undefined ? { department: dto.department } : {}),
          ...(dto.isRemoteAllowed !== undefined
            ? { isRemoteAllowed: dto.isRemoteAllowed }
            : {}),
          ...(roleOrStatusChanged ? { sessionVersion: { increment: 1 } } : {}),
        },
      });

      if (roleOrStatusChanged) {
        const reason =
          dto.status === MembershipStatus.SUSPENDED
            ? SessionRevokeReason.DEACTIVATED
            : SessionRevokeReason.ROLE_CHANGE;
        await tx.authSession.updateMany({
          where: { membershipId: target.id, revokedAt: null },
          data: { revokedAt: new Date(), revokeReason: reason },
        });
      }

      await this.audit.record(
        {
          workspaceId,
          actorUserId,
          action: 'MEMBERSHIP_UPDATED',
          resource: 'Membership',
          details: {
            targetMembershipId: target.id,
            previousRole: target.role,
            newRole: updated.role,
            previousStatus: target.status,
            newStatus: updated.status,
          },
        },
        tx,
      );

      return updated;
    });
  }
}
