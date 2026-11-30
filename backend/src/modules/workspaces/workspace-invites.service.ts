import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MembershipRole,
  MembershipStatus,
  WorkspaceType,
} from '@prisma/client';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../../common/services/audit.service';
import { CreateInviteDto } from './dto/workspaces.dto';
import { WorkspaceMembersService } from './workspace-members.service';
import { WorkspaceLifecycleService } from './workspace-lifecycle.service';

const INVITE_TTL_DAYS = 14;

/**
 * Phase E — workspace invites, extracted from the former
 * WorkspacesService god class with no behaviour change: create / list /
 * revoke / accept, with seat checks delegated to the lifecycle service
 * and membership gating to the members service.
 */
@Injectable()
export class WorkspaceInvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly members: WorkspaceMembersService,
    private readonly lifecycle: WorkspaceLifecycleService,
  ) {}

  private hashInviteToken(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
  }

  async createInvite(workspaceId: string, actorUserId: string, dto: CreateInviteDto) {
    const actor = await this.members.requireMembership(workspaceId, actorUserId);
    if (actor.role !== MembershipRole.OWNER && actor.role !== MembershipRole.HR_ADMIN) {
      throw new ForbiddenException('Only Workspace Owners or HR Admins can invite teammates.');
    }

    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
    });
    if (!workspace) {
      throw new NotFoundException('Workspace not found.');
    }
    if (workspace.type === WorkspaceType.PERSONAL) {
      throw new ForbiddenException({
        code: 'PLAN_SEAT_LIMIT',
        message: 'Individual workspaces cannot invite teammates. Convert to a Business workspace first.',
      });
    }

    const proposedRole = dto.role ?? MembershipRole.EMPLOYEE;
    if (
      actor.role === MembershipRole.HR_ADMIN &&
      (proposedRole === MembershipRole.OWNER || proposedRole === MembershipRole.HR_ADMIN)
    ) {
      throw new ForbiddenException('HR Admins can only invite EMPLOYEE or MANAGER members.');
    }

    const seats = await this.lifecycle.getSeatSummary(workspaceId);
    if (seats.isAtLimit) {
      throw new ForbiddenException({
        code: 'PLAN_SEAT_LIMIT',
        message: `All ${seats.seatsPurchased} seats in this workspace are used. Upgrade or free a seat before inviting.`,
      });
    }

    const email = dto.email.trim().toLowerCase();
    const existingActiveMember = await this.prisma.membership.findFirst({
      where: {
        workspaceId,
        user: { email },
        status: { in: [MembershipStatus.ACTIVE, MembershipStatus.INVITED] },
      },
    });
    if (existingActiveMember) {
      throw new ConflictException(`${email} is already a member of this workspace.`);
    }

    const existingPendingInvite = await this.prisma.invite.findFirst({
      where: {
        workspaceId,
        email,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    if (existingPendingInvite) {
      throw new ConflictException(`An active invitation already exists for ${email}.`);
    }

    if (dto.reportsToMembershipId) {
      const manager = await this.prisma.membership.findFirst({
        where: { id: dto.reportsToMembershipId, workspaceId },
      });
      if (!manager) {
        throw new BadRequestException('Selected reporting manager does not belong to this workspace.');
      }
    }

    const rawToken = randomBytes(24).toString('hex');
    const tokenHash = this.hashInviteToken(rawToken);
    const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);

    const invite = await this.prisma.invite.create({
      data: {
        workspaceId,
        email,
        role: proposedRole,
        jobTitle: dto.jobTitle?.trim() || null,
        department: dto.department?.trim() || null,
        reportsToMembershipId: dto.reportsToMembershipId ?? null,
        tokenHash,
        expiresAt,
        invitedByMembershipId: actor.id,
      },
    });

    await this.audit.record({
      workspaceId,
      actorUserId,
      action: 'WORKSPACE_INVITE_CREATED',
      resource: 'Invite',
      details: { inviteId: invite.id, email, role: proposedRole },
    });

    return {
      invite: {
        id: invite.id,
        workspaceId: invite.workspaceId,
        email: invite.email,
        role: invite.role,
        jobTitle: invite.jobTitle,
        department: invite.department,
        expiresAt: invite.expiresAt,
        createdAt: invite.createdAt,
      },
      inviteToken: rawToken,
    };
  }

  async listInvites(workspaceId: string, actorUserId: string) {
    const actor = await this.members.requireMembership(workspaceId, actorUserId);
    if (actor.role !== MembershipRole.OWNER && actor.role !== MembershipRole.HR_ADMIN) {
      throw new ForbiddenException('Only Workspace Owners or HR Admins can view invitations.');
    }

    return this.prisma.invite.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        workspaceId: true,
        email: true,
        role: true,
        jobTitle: true,
        department: true,
        reportsToMembershipId: true,
        expiresAt: true,
        acceptedAt: true,
        revokedAt: true,
        createdAt: true,
      },
    });
  }

  async revokeInvite(workspaceId: string, inviteId: string, actorUserId: string) {
    const actor = await this.members.requireMembership(workspaceId, actorUserId);
    if (actor.role !== MembershipRole.OWNER && actor.role !== MembershipRole.HR_ADMIN) {
      throw new ForbiddenException('Only Workspace Owners or HR Admins can revoke invitations.');
    }

    const invite = await this.prisma.invite.findFirst({
      where: { id: inviteId, workspaceId },
    });
    if (!invite) {
      throw new NotFoundException('Invitation not found in this workspace.');
    }
    if (invite.acceptedAt) {
      throw new BadRequestException('Cannot revoke an invitation that has already been accepted.');
    }

    const updated = await this.prisma.invite.update({
      where: { id: invite.id },
      data: { revokedAt: new Date() },
    });

    await this.audit.record({
      workspaceId,
      actorUserId,
      action: 'WORKSPACE_INVITE_REVOKED',
      resource: 'Invite',
      details: { inviteId: invite.id, email: invite.email },
    });

    return updated;
  }

  async acceptInvite(userId: string, userEmail: string, rawToken: string) {
    const tokenHash = this.hashInviteToken(rawToken.trim());
    const invite = await this.prisma.invite.findUnique({
      where: { tokenHash },
      include: { workspace: true },
    });

    if (!invite) {
      throw new NotFoundException('Invitation token is invalid.');
    }
    if (invite.revokedAt) {
      throw new BadRequestException('This invitation has been revoked.');
    }
    if (invite.acceptedAt) {
      throw new ConflictException('This invitation has already been used.');
    }
    if (invite.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException('This invitation has expired. Ask your workspace admin for a new invite.');
    }
    if (invite.email.toLowerCase() !== userEmail.trim().toLowerCase()) {
      throw new ForbiddenException(
        'This invitation was issued for a different email address.',
      );
    }
    if (invite.workspace.type === WorkspaceType.BUSINESS) {
      // Design rule A2: platform operator identities hold no membership in
      // client businesses — not even by accepting an invite a client sent to
      // the operator's email by mistake.
      const acceptingUser = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { isPlatformAdmin: true },
      });
      if (acceptingUser?.isPlatformAdmin === true) {
        throw new ForbiddenException(
          'Platform operator accounts cannot join client workspaces.',
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.membership.findUnique({
        where: {
          workspaceId_userId: { workspaceId: invite.workspaceId, userId },
        },
      });

      const membership = existing
        ? await tx.membership.update({
            where: { id: existing.id },
            data: {
              role: invite.role,
              status: MembershipStatus.ACTIVE,
              reportsToMembershipId: invite.reportsToMembershipId,
              ...(invite.jobTitle ? { jobTitle: invite.jobTitle } : {}),
              ...(invite.department ? { department: invite.department } : {}),
            },
          })
        : await tx.membership.create({
            data: {
              workspaceId: invite.workspaceId,
              userId,
              role: invite.role,
              status: MembershipStatus.ACTIVE,
              employeeId: `EMP-${randomBytes(3).toString('hex').toUpperCase()}`,
              jobTitle: invite.jobTitle,
              department: invite.department,
              reportsToMembershipId: invite.reportsToMembershipId,
            },
          });

      await tx.invite.update({
        where: { id: invite.id },
        data: { acceptedAt: new Date() },
      });

      await this.audit.record(
        {
          workspaceId: invite.workspaceId,
          actorUserId: userId,
          action: 'WORKSPACE_INVITE_ACCEPTED',
          resource: 'Membership',
          details: { inviteId: invite.id, membershipId: membership.id, role: membership.role },
        },
        tx,
      );

      return { workspace: invite.workspace, membership };
    });
  }
}
