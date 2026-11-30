import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  LeaveApprovalPolicy,
  Membership,
  MembershipRole,
  MembershipStatus,
  Prisma,
  UserRole,
  Workspace,
  WorkspacePlanCode,
  WorkspaceStatus,
  WorkspaceType,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../../common/services/audit.service';
import { generateTemporaryPassword } from '../employees/credentials.util';
import { OutboxQueueService } from '../queue/outbox-queue.service';
import {
  getEntitlementsForPlan,
  mapMembershipRoleToUserRole,
  mapUserRoleToMembershipRole,
  slugifyWorkspaceName,
  WorkspaceEntitlements,
} from './entitlements';
import {
  ConvertToBusinessDto,
  CreateWorkspaceDto,
  PlatformCreateWorkspaceDto,
  UpdateWorkspaceDto,
} from './dto/workspaces.dto';
import { WorkspaceMembersService } from './workspace-members.service';

const DEFAULT_WORKSPACE_SLUG = 'macquires';
const DEFAULT_WORKSPACE_NAME = 'Macquires';

export interface WorkspaceSeatSummary {
  usedSeats: number;
  activeMembers: number;
  pendingInvites: number;
  seatsPurchased: number;
  remainingSeats: number;
  isAtLimit: boolean;
}

/**
 * Phase E — workspace lifecycle, extracted from the former
 * WorkspacesService god class with no behaviour change: default-workspace
 * provisioning and backfill, seat accounting, workspace creation
 * (including the Phase D platform onboarding path that creates a client
 * business WITHOUT an operator membership), personal-to-business
 * conversion, current-workspace context and settings updates, and the
 * plan/seat constraint check the platform service also composes.
 */
@Injectable()
export class WorkspaceLifecycleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly queue: OutboxQueueService,
    private readonly members: WorkspaceMembersService,
  ) {}

  private async ensureUniqueSlug(baseName: string, tx: Prisma.TransactionClient): Promise<string> {
    const base = slugifyWorkspaceName(baseName);
    let candidate = base;
    let attempt = 0;
    while (attempt < 50) {
      const existing = await tx.workspace.findUnique({
        where: { slug: candidate },
        select: { id: true },
      });
      if (!existing) return candidate;
      attempt += 1;
      candidate = `${base}-${randomBytes(2).toString('hex')}`;
    }
    return `${base}-${Date.now()}`;
  }

  async ensureDefaultWorkspaceAndMembership(userId: string): Promise<{
    workspace: Workspace;
    membership: Membership;
    entitlements: WorkspaceEntitlements;
  }> {
    const existingMembership = await this.prisma.membership.findFirst({
      where: {
        userId,
        status: MembershipStatus.ACTIVE,
        workspace: { status: WorkspaceStatus.ACTIVE },
      },
      include: { workspace: { include: { subscription: true } } },
      orderBy: { joinedAt: 'asc' },
    });

    if (existingMembership) {
      const entitlements = getEntitlementsForPlan(
        existingMembership.workspace.planCode,
        existingMembership.workspace.subscription?.seatsPurchased,
      );
      return {
        workspace: existingMembership.workspace,
        membership: existingMembership,
        entitlements,
      };
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found.');
    }

    const totalMemberships = await this.prisma.membership.count({ where: { userId } });
    if (totalMemberships > 0) {
      throw new ForbiddenException(
        'Your workspace access is currently suspended or inactive. Contact Shiftly support.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      let workspace = await tx.workspace.findUnique({
        where: { slug: DEFAULT_WORKSPACE_SLUG },
        include: { subscription: true },
      });

      if (!workspace) {
        workspace = await tx.workspace.create({
          data: {
            type: WorkspaceType.BUSINESS,
            name: DEFAULT_WORKSPACE_NAME,
            nameAr: 'ماكوايرز',
            slug: DEFAULT_WORKSPACE_SLUG,
            country: 'SA',
            timezone: 'Asia/Riyadh',
            currency: 'SAR',
            planCode: WorkspacePlanCode.ENTERPRISE,
            status: WorkspaceStatus.ACTIVE,
            leaveApprovalPolicy: LeaveApprovalPolicy.MANAGER_THEN_HR,
            subscription: {
              create: {
                provider: 'INTERNAL',
                seatsPurchased: 250,
                status: 'ACTIVE',
              },
            },
          },
          include: { subscription: true },
        });
      }

      const role = mapUserRoleToMembershipRole(user.role);
      const membership = await tx.membership.upsert({
        where: {
          workspaceId_userId: { workspaceId: workspace.id, userId: user.id },
        },
        update: {},
        create: {
          workspaceId: workspace.id,
          userId: user.id,
          role,
          status: user.isActive ? MembershipStatus.ACTIVE : MembershipStatus.SUSPENDED,
          employeeId: user.employeeId,
          jobTitle: user.jobTitle,
          titleAr: user.titleAr,
          department: user.department,
          departmentAr: user.departmentAr,
          branchId: user.branchId,
          basicSalarySar: user.basicSalarySar,
          housingAllowanceSar: user.housingAllowanceSar,
          transportAllowanceSar: user.transportAllowanceSar,
          isRemoteAllowed: user.isRemoteAllowed,
        },
      });

      if (!workspace.ownerMembershipId && role === MembershipRole.OWNER) {
        workspace = await tx.workspace.update({
          where: { id: workspace.id },
          data: { ownerMembershipId: membership.id },
          include: { subscription: true },
        });
      }

      const entitlements = getEntitlementsForPlan(
        workspace.planCode,
        workspace.subscription?.seatsPurchased,
      );
      return { workspace, membership, entitlements };
    }).catch((error: unknown) => {
      // Two simultaneous first sign-ins race on the same (workspaceId, userId) row.
      // The loser retries once and finds the membership the winner just created.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return this.ensureDefaultWorkspaceAndMembership(userId);
      }
      throw error;
    });
  }

  /**
   * Idempotent backfill from single-company Macquires tables into the
   * workspace/membership model (docs/account-model/README.md §9.3).
   */
  async backfillDefaultWorkspace() {
    return this.prisma.$transaction(async (tx) => {
      let workspace = await tx.workspace.findUnique({
        where: { slug: DEFAULT_WORKSPACE_SLUG },
        include: { subscription: true },
      });

      if (!workspace) {
        workspace = await tx.workspace.create({
          data: {
            type: WorkspaceType.BUSINESS,
            name: DEFAULT_WORKSPACE_NAME,
            nameAr: 'ماكوايرز',
            slug: DEFAULT_WORKSPACE_SLUG,
            country: 'SA',
            timezone: 'Asia/Riyadh',
            currency: 'SAR',
            planCode: WorkspacePlanCode.ENTERPRISE,
            status: WorkspaceStatus.ACTIVE,
            leaveApprovalPolicy: LeaveApprovalPolicy.MANAGER_THEN_HR,
            subscription: {
              create: {
                provider: 'INTERNAL',
                seatsPurchased: 250,
                status: 'ACTIVE',
              },
            },
          },
          include: { subscription: true },
        });
      }

      const users = await tx.user.findMany({ orderBy: { createdAt: 'asc' } });
      const userToMembershipId = new Map<string, string>();
      let firstOwnerMembershipId: string | null = workspace.ownerMembershipId;

      for (const user of users) {
        const role = mapUserRoleToMembershipRole(user.role);
        const m = await tx.membership.upsert({
          where: {
            workspaceId_userId: { workspaceId: workspace.id, userId: user.id },
          },
          update: {
            role,
            status: user.isActive ? MembershipStatus.ACTIVE : MembershipStatus.SUSPENDED,
          },
          create: {
            workspaceId: workspace.id,
            userId: user.id,
            role,
            status: user.isActive ? MembershipStatus.ACTIVE : MembershipStatus.SUSPENDED,
            employeeId: user.employeeId,
            jobTitle: user.jobTitle,
            titleAr: user.titleAr,
            department: user.department,
            departmentAr: user.departmentAr,
            branchId: user.branchId,
            basicSalarySar: user.basicSalarySar,
            housingAllowanceSar: user.housingAllowanceSar,
            transportAllowanceSar: user.transportAllowanceSar,
            isRemoteAllowed: user.isRemoteAllowed,
          },
        });
        userToMembershipId.set(user.id, m.id);
        if (!firstOwnerMembershipId && role === MembershipRole.OWNER) {
          firstOwnerMembershipId = m.id;
        }
      }

      for (const user of users) {
        if (user.managerId && userToMembershipId.has(user.managerId)) {
          const membershipId = userToMembershipId.get(user.id)!;
          const reportsToMembershipId = userToMembershipId.get(user.managerId)!;
          if (membershipId !== reportsToMembershipId) {
            await tx.membership.update({
              where: { id: membershipId },
              data: { reportsToMembershipId },
            });
          }
        }
      }

      if (firstOwnerMembershipId && !workspace.ownerMembershipId) {
        workspace = await tx.workspace.update({
          where: { id: workspace.id },
          data: { ownerMembershipId: firstOwnerMembershipId },
          include: { subscription: true },
        });
      }

      const [
        branchesUpdated,
        attendanceRecordsUpdated,
        attendanceDaysUpdated,
        leaveBalancesUpdated,
        leaveRequestsUpdated,
        payrollRunsUpdated,
        claimsUpdated,
        documentsUpdated,
        auditLogsUpdated,
      ] = await Promise.all([
        tx.branch.updateMany({ where: { workspaceId: null }, data: { workspaceId: workspace.id } }),
        tx.attendanceRecord.updateMany({
          where: { workspaceId: null },
          data: { workspaceId: workspace.id },
        }),
        tx.attendanceDay.updateMany({
          where: { workspaceId: null },
          data: { workspaceId: workspace.id },
        }),
        tx.leaveBalance.updateMany({
          where: { workspaceId: null },
          data: { workspaceId: workspace.id },
        }),
        tx.leaveRequest.updateMany({
          where: { workspaceId: null },
          data: { workspaceId: workspace.id },
        }),
        tx.payrollRun.updateMany({
          where: { workspaceId: null },
          data: { workspaceId: workspace.id },
        }),
        tx.reimbursementClaim.updateMany({
          where: { workspaceId: null },
          data: { workspaceId: workspace.id },
        }),
        tx.employeeDocument.updateMany({
          where: { workspaceId: null },
          data: { workspaceId: workspace.id },
        }),
        tx.auditLog.updateMany({
          where: { workspaceId: null },
          data: { workspaceId: workspace.id },
        }),
      ]);

      return {
        workspaceId: workspace.id,
        slug: workspace.slug,
        membershipsBackfilled: users.length,
        domainRecordsUpdated: {
          branches: branchesUpdated.count,
          attendanceRecords: attendanceRecordsUpdated.count,
          attendanceDays: attendanceDaysUpdated.count,
          leaveBalances: leaveBalancesUpdated.count,
          leaveRequests: leaveRequestsUpdated.count,
          payrollRuns: payrollRunsUpdated.count,
          reimbursementClaims: claimsUpdated.count,
          employeeDocuments: documentsUpdated.count,
          auditLogs: auditLogsUpdated.count,
        },
      };
    });
  }

  async getSeatSummary(workspaceId: string): Promise<WorkspaceSeatSummary> {
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: { subscription: true },
    });
    if (!workspace) {
      throw new NotFoundException('Workspace not found.');
    }

    const entitlements = getEntitlementsForPlan(
      workspace.planCode,
      workspace.subscription?.seatsPurchased,
    );
    const now = new Date();

    const [activeMembers, pendingInvites] = await Promise.all([
      this.prisma.membership.count({
        where: {
          workspaceId,
          status: { in: [MembershipStatus.ACTIVE, MembershipStatus.INVITED] },
        },
      }),
      this.prisma.invite.count({
        where: {
          workspaceId,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
        },
      }),
    ]);

    const seatsPurchased =
      workspace.type === WorkspaceType.PERSONAL ? 1 : entitlements.maxSeats;
    const usedSeats = activeMembers + pendingInvites;
    return {
      usedSeats,
      activeMembers,
      pendingInvites,
      seatsPurchased,
      remainingSeats: Math.max(0, seatsPurchased - usedSeats),
      isAtLimit: usedSeats >= seatsPurchased,
    };
  }

  async listUserWorkspaces(userId: string) {
    let memberships = await this.prisma.membership.findMany({
      where: { userId, status: MembershipStatus.ACTIVE },
      include: {
        workspace: {
          include: {
            subscription: true,
            ssoConnection: { select: { provider: true, enforced: true, status: true } },
          },
        },
      },
      orderBy: { joinedAt: 'asc' },
    });

    if (memberships.length === 0) {
      await this.ensureDefaultWorkspaceAndMembership(userId);
      memberships = await this.prisma.membership.findMany({
        where: { userId, status: MembershipStatus.ACTIVE },
        include: {
          workspace: {
            include: {
              subscription: true,
              ssoConnection: { select: { provider: true, enforced: true, status: true } },
            },
          },
        },
        orderBy: { joinedAt: 'asc' },
      });
    }

    return Promise.all(
      memberships.map(async (m) => {
        const seats = await this.getSeatSummary(m.workspaceId);
        const entitlements = getEntitlementsForPlan(
          m.workspace.planCode,
          m.workspace.subscription?.seatsPurchased,
        );
        return {
          workspace: {
            id: m.workspace.id,
            type: m.workspace.type,
            name: m.workspace.name,
            nameAr: m.workspace.nameAr,
            slug: m.workspace.slug,
            country: m.workspace.country,
            timezone: m.workspace.timezone,
            currency: m.workspace.currency,
            planCode: m.workspace.planCode,
            status: m.workspace.status,
            leaveApprovalPolicy: m.workspace.leaveApprovalPolicy,
          },
          membership: {
            id: m.id,
            role: m.role,
            legacyRole: mapMembershipRoleToUserRole(m.role),
            status: m.status,
            sessionVersion: m.sessionVersion,
            jobTitle: m.jobTitle,
            department: m.department,
          },
          entitlements,
          seats,
        };
      }),
    );
  }

  async createWorkspace(userId: string, dto: CreateWorkspaceDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found.');
    }

    // Platform onboarding (privacy design §5): a BUSINESS workspace created
    // with a client admin email belongs to that client from the first second.
    // The operator creates the business + the client's OWNER account and gets
    // NO membership of their own, so client employee/salary data stays
    // unreachable from the platform plane.
    if (dto.type === WorkspaceType.BUSINESS && dto.ownerEmail?.trim()) {
      return this.createClientWorkspace(userId, {
        name: dto.name,
        nameAr: dto.nameAr,
        country: dto.country,
        timezone: dto.timezone,
        currency: dto.currency,
        planCode: dto.planCode,
        leaveApprovalPolicy: dto.leaveApprovalPolicy,
        ownerEmail: dto.ownerEmail,
        ownerName: dto.ownerName,
      });
    }

    const planCode =
      dto.planCode ??
      (dto.type === WorkspaceType.PERSONAL
        ? WorkspacePlanCode.INDIVIDUAL_FREE
        : WorkspacePlanCode.BUSINESS_STARTER);

    if (
      dto.type === WorkspaceType.PERSONAL &&
      planCode !== WorkspacePlanCode.INDIVIDUAL_FREE &&
      planCode !== WorkspacePlanCode.INDIVIDUAL_PRO
    ) {
      throw new BadRequestException(
        'Personal workspaces only support INDIVIDUAL_FREE or INDIVIDUAL_PRO plans.',
      );
    }

    if (
      dto.type === WorkspaceType.BUSINESS &&
      (planCode === WorkspacePlanCode.INDIVIDUAL_FREE ||
        planCode === WorkspacePlanCode.INDIVIDUAL_PRO)
    ) {
      throw new BadRequestException(
        'Business workspaces require a BUSINESS_STARTER, BUSINESS_GROWTH, or ENTERPRISE plan.',
      );
    }

    const entitlements = getEntitlementsForPlan(planCode);

    return this.prisma.$transaction(async (tx) => {
      const slug = await this.ensureUniqueSlug(dto.name, tx);
      const workspace = await tx.workspace.create({
        data: {
          type: dto.type,
          name: dto.name.trim(),
          nameAr: dto.nameAr?.trim() || null,
          slug,
          country: dto.country?.trim() || 'SA',
          timezone: dto.timezone?.trim() || 'Asia/Riyadh',
          currency: dto.currency?.trim() || 'SAR',
          planCode,
          status: WorkspaceStatus.ACTIVE,
          leaveApprovalPolicy:
            dto.leaveApprovalPolicy ?? LeaveApprovalPolicy.MANAGER_ONLY,
          subscription: {
            create: {
              provider: 'INTERNAL',
              seatsPurchased: entitlements.maxSeats,
              status: 'ACTIVE',
            },
          },
        },
        include: { subscription: true },
      });

      const membership = await tx.membership.create({
        data: {
          workspaceId: workspace.id,
          userId: user.id,
          role: MembershipRole.OWNER,
          status: MembershipStatus.ACTIVE,
          employeeId: `EMP-${randomBytes(3).toString('hex').toUpperCase()}`,
          jobTitle: dto.type === WorkspaceType.PERSONAL ? 'Self' : 'Workspace Owner',
          department: dto.type === WorkspaceType.PERSONAL ? 'Personal' : 'Executive',
          isRemoteAllowed: dto.type === WorkspaceType.PERSONAL ? true : user.isRemoteAllowed,
        },
      });

      const updated = await tx.workspace.update({
        where: { id: workspace.id },
        data: { ownerMembershipId: membership.id },
      });

      await this.audit.record(
        {
          workspaceId: workspace.id,
          actorUserId: userId,
          action: 'WORKSPACE_CREATED',
          resource: 'Workspace',
          details: { type: dto.type, planCode, slug: workspace.slug },
        },
        tx,
      );

      return {
        workspace: updated,
        membership,
        entitlements,
      };
    });
  }

  /**
   * Platform onboarding (privacy design §5, Phase D D1): the Shiftly operator
   * creates a client BUSINESS workspace plus the client admin's account, and
   * is deliberately NOT made a member. The OWNER membership belongs to the
   * client's email from creation, so the operator can manage plan / seats /
   * status from the platform plane but can never enter the tenant plane.
   *
   * A brand-new client admin gets a one-time temporary password (returned
   * once, forced change on first login — the same pattern as employee
   * onboarding) and a queued welcome email. An email that already has a
   * Shiftly account simply gains the OWNER membership; no password is reset.
   */
  async createClientWorkspace(actorUserId: string, dto: PlatformCreateWorkspaceDto) {
    const actor = await this.prisma.user.findUnique({ where: { id: actorUserId } });
    if (!actor) {
      throw new NotFoundException('User not found.');
    }
    if (actor.isPlatformAdmin !== true) {
      throw new ForbiddenException(
        'Only the Shiftly platform operator can onboard a client business.',
      );
    }

    const ownerEmail = dto.ownerEmail.trim().toLowerCase();
    if (ownerEmail === actor.email.trim().toLowerCase()) {
      throw new BadRequestException(
        'The client admin email must belong to the client, not to the platform operator.',
      );
    }

    const existingOwner = await this.prisma.user.findUnique({
      where: { email: ownerEmail },
    });
    if (existingOwner?.isPlatformAdmin === true) {
      // Design rule A2: a platform operator identity can never own or join a
      // client business, or the two planes would mix again.
      throw new BadRequestException(
        'That email belongs to a Shiftly platform operator account and cannot own a client business.',
      );
    }

    const planCode = dto.planCode ?? WorkspacePlanCode.BUSINESS_STARTER;
    if (
      planCode === WorkspacePlanCode.INDIVIDUAL_FREE ||
      planCode === WorkspacePlanCode.INDIVIDUAL_PRO
    ) {
      throw new BadRequestException(
        'Client businesses require a BUSINESS_STARTER, BUSINESS_GROWTH, or ENTERPRISE plan.',
      );
    }

    const entitlements = getEntitlementsForPlan(planCode, dto.seatsPurchased);
    const seatsPurchased = entitlements.maxSeats;

    const result = await this.prisma.$transaction(async (tx) => {
      const slug = await this.ensureUniqueSlug(dto.name, tx);
      const workspace = await tx.workspace.create({
        data: {
          type: WorkspaceType.BUSINESS,
          name: dto.name.trim(),
          nameAr: dto.nameAr?.trim() || null,
          slug,
          country: dto.country?.trim() || 'SA',
          timezone: dto.timezone?.trim() || 'Asia/Riyadh',
          currency: dto.currency?.trim() || 'SAR',
          planCode,
          status: WorkspaceStatus.ACTIVE,
          leaveApprovalPolicy:
            dto.leaveApprovalPolicy ?? LeaveApprovalPolicy.MANAGER_ONLY,
          subscription: {
            create: {
              provider: 'INTERNAL',
              seatsPurchased,
              status: 'ACTIVE',
            },
          },
        },
        include: { subscription: true },
      });

      let owner = existingOwner;
      let temporaryPassword: string | null = null;
      if (!owner) {
        temporaryPassword = generateTemporaryPassword();
        const passwordHash = await bcrypt.hash(temporaryPassword, 10);
        const displayName =
          dto.ownerName?.trim() ||
          ownerEmail
            .split('@')[0]
            .replace(/[._-]+/g, ' ')
            .trim() ||
          'Workspace Owner';
        const nameParts = displayName.split(/\s+/).filter(Boolean);
        const firstName = nameParts[0] ?? 'Workspace';
        const lastName = nameParts.slice(1).join(' ') || firstName;
        owner = await tx.user.create({
          data: {
            employeeId: `EMP-${randomBytes(4).toString('hex').toUpperCase()}`,
            email: ownerEmail,
            passwordHash,
            // Legacy global role mirroring the OWNER membership (see
            // mapMembershipRoleToUserRole); tenant access itself is decided
            // by the membership, never by this column alone.
            role: UserRole.SUPER_ADMIN,
            firstName,
            lastName,
            fullName: displayName,
            fullNameAr: displayName,
            jobTitle: 'Workspace Owner',
            department: 'Executive',
            canAccessWebAdmin: true,
            mustChangePassword: true,
          },
        });
      }

      const membership = await tx.membership.create({
        data: {
          workspaceId: workspace.id,
          userId: owner.id,
          role: MembershipRole.OWNER,
          status: MembershipStatus.ACTIVE,
          employeeId: owner.employeeId,
          jobTitle: 'Workspace Owner',
          department: 'Executive',
          isRemoteAllowed: owner.isRemoteAllowed,
        },
      });

      const updated = await tx.workspace.update({
        where: { id: workspace.id },
        data: { ownerMembershipId: membership.id },
      });

      await this.audit.record(
        {
          workspaceId: workspace.id,
          actorUserId,
          action: 'PLATFORM_WORKSPACE_CREATED',
          resource: 'Workspace',
          details: {
            slug: workspace.slug,
            planCode,
            seatsPurchased,
            ownerEmail,
            accountCreated: temporaryPassword !== null,
          },
        },
        tx,
      );

      return { workspace: updated, owner, membership, temporaryPassword };
    });

    if (result.temporaryPassword) {
      try {
        await this.queue.enqueue({
          idempotencyKey: `EMAIL:CLIENT_ADMIN_WELCOME:${result.owner.id}`,
          provider: 'EMAIL',
          eventType: 'CLIENT_ADMIN_WELCOME_EMAIL',
          resourceId: result.owner.id,
          payloadJson: {
            to: result.owner.email,
            employeeId: result.owner.employeeId,
            fullName: result.owner.fullName,
            role: result.owner.role,
            workspaceId: result.workspace.id,
            workspaceSlug: result.workspace.slug,
            subject: 'Welcome to Shiftly — Your Business Workspace & Temporary Password',
            mustChangePassword: true,
          },
        });
      } catch {
        // Non-blocking: the operator still receives the one-time password in
        // the response and can relay it if the mail transport is not live.
      }
    }

    const seats = await this.getSeatSummary(result.workspace.id);
    const { passwordHash: _passwordHash, ...safeOwner } = result.owner as typeof result.owner & {
      passwordHash?: string;
    };
    return {
      workspace: result.workspace,
      owner: safeOwner,
      membership: result.membership,
      entitlements,
      seats,
      accountCreated: result.temporaryPassword !== null,
      ...(result.temporaryPassword
        ? { temporaryPassword: result.temporaryPassword }
        : {}),
    };
  }

  async convertPersonalToBusiness(
    workspaceId: string,
    actorUserId: string,
    dto: ConvertToBusinessDto,
  ) {
    const actor = await this.members.requireMembership(workspaceId, actorUserId);
    if (actor.role !== MembershipRole.OWNER) {
      throw new ForbiddenException('Only a workspace owner can convert a workspace to Business.');
    }

    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: { subscription: true },
    });
    if (!workspace) {
      throw new NotFoundException('Workspace not found.');
    }
    if (workspace.type === WorkspaceType.BUSINESS) {
      throw new BadRequestException('This workspace is already a Business workspace.');
    }

    const targetPlan = dto.planCode ?? WorkspacePlanCode.BUSINESS_STARTER;
    if (
      targetPlan === WorkspacePlanCode.INDIVIDUAL_FREE ||
      targetPlan === WorkspacePlanCode.INDIVIDUAL_PRO
    ) {
      throw new BadRequestException('Select a Business or Enterprise plan to convert.');
    }

    const baseEntitlements = getEntitlementsForPlan(targetPlan);
    const seatsPurchased = dto.seatsPurchased ?? baseEntitlements.maxSeats;
    const defaultStarterSeats = getEntitlementsForPlan(WorkspacePlanCode.BUSINESS_STARTER).maxSeats;

    if (
      targetPlan !== WorkspacePlanCode.BUSINESS_STARTER ||
      seatsPurchased > defaultStarterSeats
    ) {
      const actorUser = await this.prisma.user.findUnique({
        where: { id: actorUserId },
        select: { isPlatformAdmin: true },
      });
      if (actorUser?.isPlatformAdmin !== true) {
        throw new ForbiddenException(
          'Plan and seat allocations are managed by the Shiftly platform operator.',
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.workspace.update({
        where: { id: workspaceId },
        data: {
          type: WorkspaceType.BUSINESS,
          name: dto.name.trim(),
          planCode: targetPlan,
        },
      });

      await tx.subscription.upsert({
        where: { workspaceId },
        update: { seatsPurchased, status: 'ACTIVE' },
        create: {
          workspaceId,
          provider: 'INTERNAL',
          seatsPurchased,
          status: 'ACTIVE',
        },
      });

      await this.audit.record(
        {
          workspaceId,
          actorUserId,
          action: 'WORKSPACE_CONVERTED_TO_BUSINESS',
          resource: 'Workspace',
          details: { planCode: targetPlan, seatsPurchased },
        },
        tx,
      );

      return {
        workspace: updated,
        entitlements: getEntitlementsForPlan(targetPlan, seatsPurchased),
      };
    });
  }

  async getCurrentWorkspaceContext(workspaceId: string, userId: string) {
    const membership = await this.members.requireMembership(workspaceId, userId);
    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: { subscription: true },
    });
    if (!workspace) {
      throw new NotFoundException('Workspace not found.');
    }
    const seats = await this.getSeatSummary(workspaceId);
    const entitlements = getEntitlementsForPlan(
      workspace.planCode,
      workspace.subscription?.seatsPurchased,
    );
    return {
      workspace,
      membership,
      entitlements,
      seats,
    };
  }

  async validatePlanAndSeatConstraints(
    workspaceId: string,
    planCode?: WorkspacePlanCode,
    seatsPurchased?: number,
  ) {
    const seats = await this.getSeatSummary(workspaceId);
    if (seatsPurchased !== undefined && seatsPurchased < seats.usedSeats) {
      throw new BadRequestException(
        `Cannot reduce seats below currently used seats (${seats.usedSeats}).`,
      );
    }

    if (
      planCode &&
      (planCode === WorkspacePlanCode.INDIVIDUAL_FREE ||
        planCode === WorkspacePlanCode.INDIVIDUAL_PRO) &&
      seats.activeMembers > 1
    ) {
      throw new BadRequestException(
        'Cannot downgrade to an Individual plan while more than one member belongs to the workspace.',
      );
    }
  }

  async updateCurrentWorkspace(workspaceId: string, actorUserId: string, dto: UpdateWorkspaceDto) {
    const actor = await this.members.requireMembership(workspaceId, actorUserId);
    if (actor.role !== MembershipRole.OWNER && actor.role !== MembershipRole.HR_ADMIN) {
      throw new ForbiddenException('Only Workspace Owners or HR Admins can update workspace settings.');
    }
    if (dto.planCode !== undefined || dto.seatsPurchased !== undefined) {
      const actorUser = await this.prisma.user.findUnique({
        where: { id: actorUserId },
        select: { isPlatformAdmin: true },
      });
      if (actorUser?.isPlatformAdmin !== true || actor.role !== MembershipRole.OWNER) {
        throw new ForbiddenException(
          'Plan and seat allocations are managed by the Shiftly platform operator.',
        );
      }
    }

    const workspace = await this.prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: { subscription: true },
    });
    if (!workspace) {
      throw new NotFoundException('Workspace not found.');
    }

    await this.validatePlanAndSeatConstraints(workspaceId, dto.planCode, dto.seatsPurchased);

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.workspace.update({
        where: { id: workspaceId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.nameAr !== undefined ? { nameAr: dto.nameAr.trim() } : {}),
          ...(dto.country !== undefined ? { country: dto.country.trim() } : {}),
          ...(dto.timezone !== undefined ? { timezone: dto.timezone.trim() } : {}),
          ...(dto.currency !== undefined ? { currency: dto.currency.trim() } : {}),
          ...(dto.leaveApprovalPolicy !== undefined
            ? { leaveApprovalPolicy: dto.leaveApprovalPolicy }
            : {}),
          ...(dto.planCode !== undefined ? { planCode: dto.planCode } : {}),
        },
        include: { subscription: true },
      });

      const resolvedPlan = dto.planCode ?? updated.planCode;
      const defaultSeats = getEntitlementsForPlan(resolvedPlan).maxSeats;
      const targetSeats =
        dto.seatsPurchased ?? updated.subscription?.seatsPurchased ?? defaultSeats;

      if (dto.planCode !== undefined || dto.seatsPurchased !== undefined) {
        await tx.subscription.upsert({
          where: { workspaceId },
          update: { seatsPurchased: targetSeats },
          create: {
            workspaceId,
            provider: 'INTERNAL',
            seatsPurchased: targetSeats,
            status: 'ACTIVE',
          },
        });
      }

      await this.audit.record(
        {
          workspaceId,
          actorUserId,
          action: 'WORKSPACE_UPDATED',
          resource: 'Workspace',
          details: { ...dto },
        },
        tx,
      );

      return {
        workspace: updated,
        entitlements: getEntitlementsForPlan(resolvedPlan, targetSeats),
      };
    });
  }
}
