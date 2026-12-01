import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  MembershipRole,
  MembershipStatus,
  UserRole,
  WorkspacePlanCode,
  WorkspaceType,
} from '@prisma/client';
import {
  getEntitlementsForPlan,
  mapMembershipRoleToUserRole,
  mapUserRoleToMembershipRole,
  slugifyWorkspaceName,
} from './entitlements';
import { WorkspacesService } from './workspaces.service';

function buildService() {
  const prisma = {
    user: { findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn() },
    workspace: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
    membership: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      upsert: jest.fn(),
    },
    invite: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    ssoConnection: { findUnique: jest.fn(), upsert: jest.fn() },
    ssoGroupMapping: { findMany: jest.fn(), deleteMany: jest.fn(), createMany: jest.fn() },
    subscription: { upsert: jest.fn() },
    authSession: { updateMany: jest.fn() },
    $transaction: jest.fn(async (cb: (tx: unknown) => unknown) => cb(prisma)),
  };
  const audit = { record: jest.fn() };
  const queue = { enqueue: jest.fn() };
  const service = new WorkspacesService(prisma as any, audit as any, queue as any);
  return { prisma, audit, queue, service };
}

describe('Phase 13 entitlements & role mappings', () => {
  it('computes plan entitlements accurately and supports seat overrides for business/enterprise', () => {
    const free = getEntitlementsForPlan(WorkspacePlanCode.INDIVIDUAL_FREE);
    expect(free.maxSeats).toBe(1);
    expect(free.payroll).toBe(false);
    expect(free.sso).toBe(false);

    const growth = getEntitlementsForPlan(WorkspacePlanCode.BUSINESS_GROWTH);
    expect(growth.maxSeats).toBe(50);
    expect(growth.payroll).toBe(true);
    expect(growth.sso).toBe(true);
    expect(growth.directorySync).toBe(false);

    const entCustom = getEntitlementsForPlan(WorkspacePlanCode.ENTERPRISE, 500);
    expect(entCustom.maxSeats).toBe(500);
    expect(entCustom.directorySync).toBe(true);
  });

  it('maps UserRole <-> MembershipRole symmetrically', () => {
    expect(mapUserRoleToMembershipRole(UserRole.SUPER_ADMIN)).toBe(MembershipRole.OWNER);
    expect(mapUserRoleToMembershipRole(UserRole.HR_ADMIN)).toBe(MembershipRole.HR_ADMIN);
    expect(mapMembershipRoleToUserRole(MembershipRole.OWNER)).toBe(UserRole.SUPER_ADMIN);
    expect(slugifyWorkspaceName('  Macquires Saudi LLC! ')).toBe('macquires-saudi-llc');
  });
});

describe('WorkspacesService', () => {
  it('blocks invites on PERSONAL workspaces with PLAN_SEAT_LIMIT', async () => {
    const { prisma, service } = buildService();
    prisma.membership.findUnique.mockResolvedValue({
      id: 'mem-owner',
      workspaceId: 'ws-1',
      userId: 'user-1',
      role: MembershipRole.OWNER,
      status: MembershipStatus.ACTIVE,
    });
    prisma.workspace.findUnique.mockResolvedValue({
      id: 'ws-1',
      type: WorkspaceType.PERSONAL,
      planCode: WorkspacePlanCode.INDIVIDUAL_FREE,
    });

    await expect(
      service.createInvite('ws-1', 'user-1', { email: 'friend@example.com' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('blocks invites when seats are at the plan limit', async () => {
    const { prisma, service } = buildService();
    prisma.membership.findUnique.mockResolvedValue({
      id: 'mem-owner',
      workspaceId: 'ws-1',
      userId: 'user-1',
      role: MembershipRole.OWNER,
      status: MembershipStatus.ACTIVE,
    });
    prisma.workspace.findUnique.mockResolvedValue({
      id: 'ws-1',
      type: WorkspaceType.BUSINESS,
      planCode: WorkspacePlanCode.BUSINESS_STARTER,
      subscription: { seatsPurchased: 10 },
    });
    prisma.membership.count.mockResolvedValue(9);
    prisma.invite.count.mockResolvedValue(1);

    await expect(
      service.createInvite('ws-1', 'user-1', { email: 'eleventh@company.com' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('prevents HR_ADMIN from granting OWNER or HR_ADMIN roles', async () => {
    const { prisma, service } = buildService();
    prisma.membership.findUnique.mockResolvedValue({
      id: 'mem-hr',
      workspaceId: 'ws-1',
      userId: 'user-hr',
      role: MembershipRole.HR_ADMIN,
      status: MembershipStatus.ACTIVE,
    });
    prisma.membership.findFirst.mockResolvedValue({
      id: 'mem-emp',
      workspaceId: 'ws-1',
      userId: 'user-emp',
      role: MembershipRole.EMPLOYEE,
      status: MembershipStatus.ACTIVE,
    });

    await expect(
      service.updateMember('ws-1', 'mem-emp', 'user-hr', { role: MembershipRole.OWNER }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('protects the last active OWNER from demotion or suspension', async () => {
    const { prisma, service } = buildService();
    prisma.membership.findUnique.mockResolvedValue({
      id: 'mem-owner',
      workspaceId: 'ws-1',
      userId: 'user-owner',
      role: MembershipRole.OWNER,
      status: MembershipStatus.ACTIVE,
    });
    prisma.membership.findFirst.mockResolvedValue({
      id: 'mem-owner',
      workspaceId: 'ws-1',
      userId: 'user-owner',
      role: MembershipRole.OWNER,
      status: MembershipStatus.ACTIVE,
    });
    prisma.membership.count.mockResolvedValue(0);

    await expect(
      service.updateMember('ws-1', 'mem-owner', 'user-owner', { role: MembershipRole.EMPLOYEE }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects SSO group mapping to OWNER and requires opt-in for HR_ADMIN', async () => {
    const { prisma, service } = buildService();
    prisma.membership.findUnique.mockResolvedValue({
      id: 'mem-owner',
      workspaceId: 'ws-1',
      userId: 'user-owner',
      role: MembershipRole.OWNER,
      status: MembershipStatus.ACTIVE,
    });
    prisma.ssoConnection.findUnique.mockResolvedValue({
      id: 'sso-1',
      workspaceId: 'ws-1',
      allowHrGroupMapping: false,
    });

    await expect(
      service.upsertGroupMappings('ws-1', 'user-owner', {
        mappings: [
          {
            providerGroupId: 'grp-1',
            providerGroupName: 'Owners',
            role: MembershipRole.OWNER,
          },
        ],
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.upsertGroupMappings('ws-1', 'user-owner', {
        mappings: [
          {
            providerGroupId: 'grp-2',
            providerGroupName: 'HR',
            role: MembershipRole.HR_ADMIN,
          },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks non-platform owners from self-upgrading plan or seats via updateCurrentWorkspace', async () => {
    const { prisma, service } = buildService();
    prisma.membership.findUnique.mockResolvedValue({
      id: 'mem-owner',
      workspaceId: 'ws-1',
      userId: 'user-owner',
      role: MembershipRole.OWNER,
      status: MembershipStatus.ACTIVE,
    });
    prisma.user.findUnique.mockResolvedValue({ isPlatformAdmin: false });

    await expect(
      service.updateCurrentWorkspace('ws-1', 'user-owner', { planCode: WorkspacePlanCode.ENTERPRISE }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('blocks non-platform owners from self-allocating ENTERPRISE or BUSINESS_GROWTH via convertPersonalToBusiness', async () => {
    for (const planCode of [WorkspacePlanCode.ENTERPRISE, WorkspacePlanCode.BUSINESS_GROWTH]) {
      const { prisma, service } = buildService();
      prisma.membership.findUnique.mockResolvedValue({
        id: 'mem-owner',
        workspaceId: 'ws-personal',
        userId: 'user-owner',
        role: MembershipRole.OWNER,
        status: MembershipStatus.ACTIVE,
      });
      prisma.workspace.findUnique.mockResolvedValue({
        id: 'ws-personal',
        type: WorkspaceType.PERSONAL,
        planCode: WorkspacePlanCode.INDIVIDUAL_FREE,
      });
      prisma.user.findUnique.mockResolvedValue({ isPlatformAdmin: false });

      await expect(
        service.convertPersonalToBusiness('ws-personal', 'user-owner', {
          name: 'Blocked Plan',
          planCode,
        }),
      ).rejects.toThrow('Plan and seat allocations are managed by the Shiftly platform operator.');
    }
  });

  it('blocks non-platform owners from exceeding default BUSINESS_STARTER seats via convertPersonalToBusiness', async () => {
    for (const dto of [
      { name: 'Blocked Starter Seats', planCode: WorkspacePlanCode.BUSINESS_STARTER, seatsPurchased: 11 },
      { name: 'Blocked Omitted Plan Seats', seatsPurchased: 50 },
    ]) {
      const { prisma, service } = buildService();
      prisma.membership.findUnique.mockResolvedValue({
        id: 'mem-owner',
        workspaceId: 'ws-personal',
        userId: 'user-owner',
        role: MembershipRole.OWNER,
        status: MembershipStatus.ACTIVE,
      });
      prisma.workspace.findUnique.mockResolvedValue({
        id: 'ws-personal',
        type: WorkspaceType.PERSONAL,
        planCode: WorkspacePlanCode.INDIVIDUAL_FREE,
      });
      prisma.user.findUnique.mockResolvedValue({ isPlatformAdmin: false });

      await expect(
        service.convertPersonalToBusiness('ws-personal', 'user-owner', dto),
      ).rejects.toThrow('Plan and seat allocations are managed by the Shiftly platform operator.');
    }
  });

  it('allows non-platform owners to convert personal workspace to BUSINESS_STARTER with <= 10 seats or omitted fields', async () => {
    for (const [dto, expectedSeats] of [
      [{ name: 'Self Serve Five', planCode: WorkspacePlanCode.BUSINESS_STARTER, seatsPurchased: 5 }, 5],
      [{ name: 'Self Serve Default' }, 10],
    ] as const) {
      const { prisma, service } = buildService();
      prisma.membership.findUnique.mockResolvedValue({
        id: 'mem-owner',
        workspaceId: 'ws-personal',
        userId: 'user-owner',
        role: MembershipRole.OWNER,
        status: MembershipStatus.ACTIVE,
      });
      prisma.workspace.findUnique.mockResolvedValue({
        id: 'ws-personal',
        type: WorkspaceType.PERSONAL,
        planCode: WorkspacePlanCode.INDIVIDUAL_FREE,
      });
      prisma.workspace.update.mockResolvedValue({
        id: 'ws-personal',
        type: WorkspaceType.BUSINESS,
        name: dto.name,
        planCode: WorkspacePlanCode.BUSINESS_STARTER,
      });

      const result = await service.convertPersonalToBusiness('ws-personal', 'user-owner', { ...dto });
      expect(result.workspace.planCode).toBe(WorkspacePlanCode.BUSINESS_STARTER);
      expect(result.entitlements.maxSeats).toBe(expectedSeats);
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    }
  });

  it('allows platform admin owners to convert personal workspace to ENTERPRISE with custom seats', async () => {
    const { prisma, service } = buildService();
    prisma.membership.findUnique.mockResolvedValue({
      id: 'mem-owner',
      workspaceId: 'ws-personal',
      userId: 'user-platform',
      role: MembershipRole.OWNER,
      status: MembershipStatus.ACTIVE,
    });
    prisma.workspace.findUnique.mockResolvedValue({
      id: 'ws-personal',
      type: WorkspaceType.PERSONAL,
      planCode: WorkspacePlanCode.INDIVIDUAL_FREE,
    });
    prisma.user.findUnique.mockResolvedValue({ isPlatformAdmin: true });
    prisma.workspace.update.mockResolvedValue({
      id: 'ws-personal',
      type: WorkspaceType.BUSINESS,
      name: 'Platform Enterprise',
      planCode: WorkspacePlanCode.ENTERPRISE,
    });

    const result = await service.convertPersonalToBusiness('ws-personal', 'user-platform', {
      name: 'Platform Enterprise',
      planCode: WorkspacePlanCode.ENTERPRISE,
      seatsPurchased: 500,
    });
    expect(result.workspace.planCode).toBe(WorkspacePlanCode.ENTERPRISE);
    expect(result.entitlements.maxSeats).toBe(500);
  });
});

describe('Phase D platform onboarding (createClientWorkspace)', () => {
  const actor = {
    id: 'user-operator',
    email: 'operator@shiftly.app',
    isPlatformAdmin: true,
  };

  function mockOnboarding(
    prisma: any,
    existingOwner: Record<string, unknown> | null,
  ) {
    prisma.user.findUnique.mockImplementation(async (args: any) => {
      if (args?.where?.id === 'user-operator') return actor;
      if (args?.where?.email === 'owner@acme.test') return existingOwner;
      return null;
    });
    prisma.workspace.findUnique.mockImplementation(async (args: any) => {
      if (args?.where?.slug) return null;
      if (args?.where?.id === 'ws-new') {
        return {
          id: 'ws-new',
          type: WorkspaceType.BUSINESS,
          planCode: WorkspacePlanCode.BUSINESS_STARTER,
          subscription: { seatsPurchased: 10 },
        };
      }
      return null;
    });
    prisma.workspace.create.mockResolvedValue({
      id: 'ws-new',
      slug: 'acme-trading',
      name: 'Acme Trading',
      subscription: { seatsPurchased: 10 },
    });
    prisma.workspace.update.mockResolvedValue({
      id: 'ws-new',
      slug: 'acme-trading',
      name: 'Acme Trading',
      ownerMembershipId: 'mem-owner',
    });
    prisma.membership.create.mockResolvedValue({ id: 'mem-owner' });
    prisma.membership.count.mockResolvedValue(1);
    prisma.invite.count.mockResolvedValue(0);
  }

  it('creates the business and the client OWNER account, never a membership for the operator', async () => {
    const { prisma, queue, service } = buildService();
    mockOnboarding(prisma, null);
    prisma.user.create.mockResolvedValue({
      id: 'user-client',
      email: 'owner@acme.test',
      employeeId: 'EMP-CLIENT1',
      fullName: 'Sara Owner',
      role: 'SUPER_ADMIN',
      isRemoteAllowed: false,
    });

    const result = await service.createClientWorkspace('user-operator', {
      name: 'Acme Trading',
      ownerEmail: 'Owner@Acme.test',
      ownerName: 'Sara Owner',
    });

    expect(prisma.user.create).toHaveBeenCalledTimes(1);
    const createdUser = prisma.user.create.mock.calls[0][0].data;
    expect(createdUser.email).toBe('owner@acme.test');
    expect(createdUser.mustChangePassword).toBe(true);
    expect(createdUser.canAccessWebAdmin).toBe(true);

    expect(prisma.membership.create).toHaveBeenCalledTimes(1);
    const membershipData = prisma.membership.create.mock.calls[0][0].data;
    expect(membershipData.workspaceId).toBe('ws-new');
    expect(membershipData.userId).toBe('user-client');
    expect(membershipData.role).toBe(MembershipRole.OWNER);
    expect(membershipData.userId).not.toBe('user-operator');

    expect(result.accountCreated).toBe(true);
    expect(typeof result.temporaryPassword).toBe('string');
    expect(queue.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        idempotencyKey: 'EMAIL:CLIENT_ADMIN_WELCOME:user-client',
        provider: 'EMAIL',
      }),
    );
  });

  it('reuses an existing client account without resetting its password', async () => {
    const { prisma, queue, service } = buildService();
    mockOnboarding(prisma, {
      id: 'user-existing',
      email: 'owner@acme.test',
      employeeId: 'EMP-EXIST1',
      fullName: 'Existing Owner',
      isPlatformAdmin: false,
      isRemoteAllowed: false,
    });

    const result = await service.createClientWorkspace('user-operator', {
      name: 'Acme Trading',
      ownerEmail: 'owner@acme.test',
    });

    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(prisma.membership.create.mock.calls[0][0].data.userId).toBe('user-existing');
    expect(result.accountCreated).toBe(false);
    expect(result.temporaryPassword).toBeUndefined();
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it('rejects a non-platform actor', async () => {
    const { prisma, service } = buildService();
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-plain',
      email: 'plain@acme.test',
      isPlatformAdmin: false,
    });

    await expect(
      service.createClientWorkspace('user-plain', {
        name: 'Acme Trading',
        ownerEmail: 'owner@acme.test',
      }),
    ).rejects.toThrow('Only the Shiftly platform operator');
    expect(prisma.workspace.create).not.toHaveBeenCalled();
  });

  it('rejects a platform operator email as the client owner (design rule A2)', async () => {
    const { prisma, service } = buildService();
    prisma.user.findUnique.mockImplementation(async (args: any) => {
      if (args?.where?.id === 'user-operator') return actor;
      if (args?.where?.email === 'second-op@shiftly.app') {
        return { id: 'user-op2', email: 'second-op@shiftly.app', isPlatformAdmin: true };
      }
      return null;
    });

    await expect(
      service.createClientWorkspace('user-operator', {
        name: 'Acme Trading',
        ownerEmail: 'second-op@shiftly.app',
      }),
    ).rejects.toThrow('platform operator account');
    expect(prisma.workspace.create).not.toHaveBeenCalled();
  });

  it('routes BUSINESS createWorkspace calls with ownerEmail through client onboarding', async () => {
    const { prisma, service } = buildService();
    mockOnboarding(prisma, null);
    prisma.user.create.mockResolvedValue({
      id: 'user-client',
      email: 'owner@acme.test',
      employeeId: 'EMP-CLIENT1',
      fullName: 'Owner',
      role: 'SUPER_ADMIN',
      isRemoteAllowed: false,
    });

    const result = (await service.createWorkspace('user-operator', {
      type: WorkspaceType.BUSINESS,
      name: 'Acme Trading',
      ownerEmail: 'owner@acme.test',
    })) as any;

    expect(result.accountCreated).toBe(true);
    expect(prisma.membership.create.mock.calls[0][0].data.userId).toBe('user-client');
  });
});
