import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MembershipRole, SsoConnectionStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../../common/services/audit.service';
import { getEntitlementsForPlan } from './entitlements';
import {
  UpsertSsoConnectionDto,
  UpsertSsoGroupMappingsDto,
} from './dto/workspaces.dto';
import { WorkspaceMembersService } from './workspace-members.service';

/**
 * Phase E — workspace SSO configuration, extracted from the former
 * WorkspacesService god class with no behaviour change: connection
 * read/upsert (secrets masked on the way out) and group mappings.
 */
@Injectable()
export class WorkspaceSsoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly members: WorkspaceMembersService,
  ) {}

  private maskSecret(secret?: string): string | undefined {
    if (!secret || !secret.trim()) return undefined;
    const trimmed = secret.trim();
    if (trimmed.length <= 4) return '****';
    return `${'*'.repeat(Math.min(12, trimmed.length - 4))}${trimmed.slice(-4)}`;
  }

  async getSsoConfig(workspaceId: string, actorUserId: string) {
    const actor = await this.members.requireMembership(workspaceId, actorUserId);
    if (actor.role !== MembershipRole.OWNER && actor.role !== MembershipRole.HR_ADMIN) {
      throw new ForbiddenException('Only Owners and HR Admins can view SSO settings.');
    }

    const [connection, groupMappings] = await Promise.all([
      this.prisma.ssoConnection.findUnique({ where: { workspaceId } }),
      this.prisma.ssoGroupMapping.findMany({
        where: { workspaceId },
        orderBy: { providerGroupName: 'asc' },
      }),
    ]);

    return {
      connection: connection ?? {
        workspaceId,
        provider: 'MICROSOFT',
        status: SsoConnectionStatus.NOT_CONFIGURED,
        enforced: false,
        autoProvision: false,
        allowHrGroupMapping: false,
        defaultRole: MembershipRole.EMPLOYEE,
      },
      groupMappings,
    };
  }

  async upsertSsoConfig(workspaceId: string, actorUserId: string, dto: UpsertSsoConnectionDto) {
    const actor = await this.members.requireMembership(workspaceId, actorUserId);
    if (actor.role !== MembershipRole.OWNER) {
      throw new ForbiddenException('Only a Workspace Owner can configure SSO connections.');
    }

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
    if (!entitlements.sso) {
      throw new ForbiddenException({
        code: 'PLAN_ENTITLEMENT_REQUIRED',
        message: 'Upgrade to BUSINESS_GROWTH or ENTERPRISE to enable SSO.',
      });
    }

    if (dto.defaultRole === MembershipRole.OWNER || dto.defaultRole === MembershipRole.HR_ADMIN) {
      throw new BadRequestException('SSO default role may only be EMPLOYEE or MANAGER.');
    }

    const maskedSecret = this.maskSecret(dto.clientSecret);
    const saved = await this.prisma.ssoConnection.upsert({
      where: { workspaceId },
      update: {
        provider: dto.provider,
        ...(dto.domain !== undefined ? { domain: dto.domain.trim().toLowerCase() } : {}),
        ...(dto.tenantId !== undefined ? { tenantId: dto.tenantId.trim() } : {}),
        ...(dto.clientId !== undefined ? { clientId: dto.clientId.trim() } : {}),
        ...(maskedSecret ? { clientSecretMasked: maskedSecret } : {}),
        ...(dto.enforced !== undefined ? { enforced: dto.enforced } : {}),
        ...(dto.autoProvision !== undefined ? { autoProvision: dto.autoProvision } : {}),
        ...(dto.allowHrGroupMapping !== undefined
          ? { allowHrGroupMapping: dto.allowHrGroupMapping }
          : {}),
        ...(dto.defaultRole !== undefined ? { defaultRole: dto.defaultRole } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
      },
      create: {
        workspaceId,
        provider: dto.provider,
        domain: dto.domain?.trim().toLowerCase() ?? null,
        tenantId: dto.tenantId?.trim() ?? null,
        clientId: dto.clientId?.trim() ?? null,
        clientSecretMasked: maskedSecret ?? null,
        enforced: dto.enforced ?? false,
        autoProvision: dto.autoProvision ?? false,
        allowHrGroupMapping: dto.allowHrGroupMapping ?? false,
        defaultRole: dto.defaultRole ?? MembershipRole.EMPLOYEE,
        status: dto.status ?? SsoConnectionStatus.DRAFT,
      },
    });

    await this.audit.record({
      workspaceId,
      actorUserId,
      action: 'WORKSPACE_SSO_UPDATED',
      resource: 'SsoConnection',
      details: {
        provider: saved.provider,
        enforced: saved.enforced,
        autoProvision: saved.autoProvision,
        status: saved.status,
      },
    });

    return saved;
  }

  async upsertGroupMappings(
    workspaceId: string,
    actorUserId: string,
    dto: UpsertSsoGroupMappingsDto,
  ) {
    const actor = await this.members.requireMembership(workspaceId, actorUserId);
    if (actor.role !== MembershipRole.OWNER) {
      throw new ForbiddenException('Only a Workspace Owner can manage SSO group mappings.');
    }

    const connection = await this.prisma.ssoConnection.findUnique({
      where: { workspaceId },
    });
    for (const item of dto.mappings) {
      if (item.role === MembershipRole.OWNER) {
        throw new BadRequestException('Automatic group mapping to OWNER is never permitted.');
      }
      if (item.role === MembershipRole.HR_ADMIN && !connection?.allowHrGroupMapping) {
        throw new BadRequestException(
          'Mapping a provider group to HR_ADMIN requires explicit allowHrGroupMapping opt-in on the SSO connection.',
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.ssoGroupMapping.deleteMany({ where: { workspaceId } });
      if (dto.mappings.length > 0) {
        await tx.ssoGroupMapping.createMany({
          data: dto.mappings.map((m) => ({
            workspaceId,
            providerGroupId: m.providerGroupId.trim(),
            providerGroupName: m.providerGroupName.trim(),
            role: m.role,
          })),
        });
      }
      return tx.ssoGroupMapping.findMany({
        where: { workspaceId },
        orderBy: { providerGroupName: 'asc' },
      });
    });
  }
}
