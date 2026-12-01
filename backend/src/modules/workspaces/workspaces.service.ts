import { Injectable } from '@nestjs/common';
import { Membership, Workspace, WorkspaceStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../../common/services/audit.service';
import { OutboxQueueService } from '../queue/outbox-queue.service';
import { WorkspaceEntitlements } from './entitlements';
import { ListQueryOptions } from '../../common/utils/pagination.util';
import {
  ConvertToBusinessDto,
  CreateInviteDto,
  CreateWorkspaceDto,
  PlatformCreateWorkspaceDto,
  PlatformUpdateWorkspaceDto,
  UpdateMemberDto,
  UpdateWorkspaceDto,
  UpsertSsoConnectionDto,
  UpsertSsoGroupMappingsDto,
} from './dto/workspaces.dto';
import {
  WorkspaceLifecycleService,
  WorkspaceSeatSummary,
} from './workspace-lifecycle.service';
import { WorkspaceMembersService } from './workspace-members.service';
import { WorkspaceInvitesService } from './workspace-invites.service';
import { WorkspaceSsoService } from './workspace-sso.service';
import { PlatformWorkspacesService } from './platform-workspaces.service';

export { WorkspaceSeatSummary } from './workspace-lifecycle.service';

/**
 * Phase E — WorkspacesService is now a thin facade over focused
 * sub-services (lifecycle, members, invites, SSO, platform), split from
 * the former ~58KB god class with NO behaviour change. The public method
 * signatures — and this constructor — are unchanged, so both controllers,
 * the auth module and every existing test (which constructs this class
 * directly with prisma/audit/queue mocks) keep working untouched.
 */
@Injectable()
export class WorkspacesService {
  private readonly lifecycle: WorkspaceLifecycleService;
  private readonly members: WorkspaceMembersService;
  private readonly invites: WorkspaceInvitesService;
  private readonly sso: WorkspaceSsoService;
  private readonly platform: PlatformWorkspacesService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly queue: OutboxQueueService,
  ) {
    this.members = new WorkspaceMembersService(prisma, audit);
    this.lifecycle = new WorkspaceLifecycleService(
      prisma,
      audit,
      queue,
      this.members,
    );
    this.invites = new WorkspaceInvitesService(
      prisma,
      audit,
      this.members,
      this.lifecycle,
    );
    this.sso = new WorkspaceSsoService(prisma, audit, this.members);
    this.platform = new PlatformWorkspacesService(
      prisma,
      audit,
      this.lifecycle,
    );
  }

  // ---- Lifecycle (workspace-lifecycle.service) ----

  async ensureDefaultWorkspaceAndMembership(userId: string): Promise<{
    workspace: Workspace;
    membership: Membership;
    entitlements: WorkspaceEntitlements;
  }> {
    return this.lifecycle.ensureDefaultWorkspaceAndMembership(userId);
  }

  async backfillDefaultWorkspace() {
    return this.lifecycle.backfillDefaultWorkspace();
  }

  async getSeatSummary(workspaceId: string): Promise<WorkspaceSeatSummary> {
    return this.lifecycle.getSeatSummary(workspaceId);
  }

  async listUserWorkspaces(userId: string) {
    return this.lifecycle.listUserWorkspaces(userId);
  }

  async createWorkspace(userId: string, dto: CreateWorkspaceDto) {
    return this.lifecycle.createWorkspace(userId, dto);
  }

  async createClientWorkspace(
    actorUserId: string,
    dto: PlatformCreateWorkspaceDto,
  ) {
    return this.lifecycle.createClientWorkspace(actorUserId, dto);
  }

  async convertPersonalToBusiness(
    workspaceId: string,
    actorUserId: string,
    dto: ConvertToBusinessDto,
  ) {
    return this.lifecycle.convertPersonalToBusiness(
      workspaceId,
      actorUserId,
      dto,
    );
  }

  async getCurrentWorkspaceContext(workspaceId: string, userId: string) {
    return this.lifecycle.getCurrentWorkspaceContext(workspaceId, userId);
  }

  async updateCurrentWorkspace(
    workspaceId: string,
    actorUserId: string,
    dto: UpdateWorkspaceDto,
  ) {
    return this.lifecycle.updateCurrentWorkspace(workspaceId, actorUserId, dto);
  }

  // ---- Members (workspace-members.service) ----

  async requireMembership(
    workspaceId: string,
    userId: string,
  ): Promise<Membership> {
    return this.members.requireMembership(workspaceId, userId);
  }

  async listMembers(
    workspaceId: string,
    actorUserId: string,
    options?: ListQueryOptions,
  ) {
    return this.members.listMembers(workspaceId, actorUserId, options);
  }

  async updateMember(
    workspaceId: string,
    targetMembershipId: string,
    actorUserId: string,
    dto: UpdateMemberDto,
  ) {
    return this.members.updateMember(
      workspaceId,
      targetMembershipId,
      actorUserId,
      dto,
    );
  }

  // ---- Invites (workspace-invites.service) ----

  async createInvite(
    workspaceId: string,
    actorUserId: string,
    dto: CreateInviteDto,
  ) {
    return this.invites.createInvite(workspaceId, actorUserId, dto);
  }

  async listInvites(workspaceId: string, actorUserId: string) {
    return this.invites.listInvites(workspaceId, actorUserId);
  }

  async revokeInvite(workspaceId: string, inviteId: string, actorUserId: string) {
    return this.invites.revokeInvite(workspaceId, inviteId, actorUserId);
  }

  async acceptInvite(userId: string, userEmail: string, rawToken: string) {
    return this.invites.acceptInvite(userId, userEmail, rawToken);
  }

  // ---- SSO (workspace-sso.service) ----

  async getSsoConfig(workspaceId: string, actorUserId: string) {
    return this.sso.getSsoConfig(workspaceId, actorUserId);
  }

  async upsertSsoConfig(
    workspaceId: string,
    actorUserId: string,
    dto: UpsertSsoConnectionDto,
  ) {
    return this.sso.upsertSsoConfig(workspaceId, actorUserId, dto);
  }

  async upsertGroupMappings(
    workspaceId: string,
    actorUserId: string,
    dto: UpsertSsoGroupMappingsDto,
  ) {
    return this.sso.upsertGroupMappings(workspaceId, actorUserId, dto);
  }

  // ---- Platform (platform-workspaces.service) ----

  async listPlatformWorkspaces(search?: string, status?: WorkspaceStatus) {
    return this.platform.listPlatformWorkspaces(search, status);
  }

  async updatePlatformWorkspace(
    workspaceId: string,
    actorUserId: string,
    dto: PlatformUpdateWorkspaceDto,
    actorWorkspaceId?: string | null,
  ) {
    return this.platform.updatePlatformWorkspace(
      workspaceId,
      actorUserId,
      dto,
      actorWorkspaceId,
    );
  }
}
