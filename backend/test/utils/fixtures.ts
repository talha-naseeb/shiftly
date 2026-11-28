import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

export const TEST_PASSWORD = 'Password123!';

// Matches the shared default workspace that AuthService.ensureDefaultWorkspaceAndMembership
// binds sessions to, so fixture-seeded users are visible to tenant-scoped endpoints.
export const DEFAULT_WORKSPACE_SLUG = 'macquires';
export const DEFAULT_WORKSPACE_NAME = 'Macquires';

export async function ensureDefaultWorkspace(prisma: PrismaClient) {
  const existing = await prisma.workspace.findUnique({
    where: { slug: DEFAULT_WORKSPACE_SLUG },
  });
  if (existing) return existing;
  return prisma.workspace.create({
    data: {
      type: 'BUSINESS',
      name: DEFAULT_WORKSPACE_NAME,
      nameAr: 'ماكوايرز',
      slug: DEFAULT_WORKSPACE_SLUG,
      country: 'SA',
      timezone: 'Asia/Riyadh',
      currency: 'SAR',
      planCode: 'ENTERPRISE',
      status: 'ACTIVE',
      leaveApprovalPolicy: 'MANAGER_THEN_HR',
      subscription: {
        create: {
          provider: 'INTERNAL',
          seatsPurchased: 250,
          status: 'ACTIVE',
        },
      },
    },
  });
}

export const mapUserRoleToMembershipRole = (
  role: 'EMPLOYEE' | 'MANAGER' | 'HR_ADMIN' | 'SUPER_ADMIN',
) =>
  role === 'SUPER_ADMIN'
    ? 'OWNER'
    : role === 'HR_ADMIN'
      ? 'HR_ADMIN'
      : role === 'MANAGER'
        ? 'MANAGER'
        : 'EMPLOYEE';

export async function createBranch(prisma: PrismaClient, name = 'Riyadh HQ') {
  // Phase A: branches are tenant-scoped (@@unique([workspaceId, name]) and
  // workspace-filtered endpoints), so fixture branches live in the shared
  // default workspace that login sessions resolve to.
  const workspace = await ensureDefaultWorkspace(prisma);
  const existing = await prisma.branch.findFirst({
    where: { name, workspaceId: workspace.id },
  });
  if (existing) return existing;
  return prisma.branch.create({
    data: {
      workspaceId: workspace.id,
      name,
      nameAr: name,
      city: 'Riyadh',
      cityAr: 'الرياض',
      latitude: 24.7136,
      longitude: 46.6753,
    },
  });
}

export async function createUser(
  prisma: PrismaClient,
  overrides: Partial<{
    email: string;
    employeeId: string;
    role: 'EMPLOYEE' | 'MANAGER' | 'HR_ADMIN' | 'SUPER_ADMIN';
    isActive: boolean;
    mustChangePassword: boolean;
    isRemoteAllowed: boolean;
    isPlatformAdmin: boolean;
    branchId: string | null;
    managerId: string | null;
    isSaudi: boolean;
    nationalId: string | null;
    iqamaNumber: string | null;
    iban: string | null;
    basicSalarySar: number;
    housingAllowanceSar: number;
    transportAllowanceSar: number;
  }> = {},
) {
  const branch = overrides.branchId === undefined ? await createBranch(prisma) : null;
  const isSaudi = overrides.isSaudi ?? true;
  const user = await prisma.user.create({
    data: {
      employeeId: overrides.employeeId ?? `EMP-T${Math.floor(Math.random() * 900000 + 100000)}`,
      email: overrides.email ?? 'test.employee@macqhr.sa',
      passwordHash: await bcrypt.hash(TEST_PASSWORD, 10),
      role: overrides.role ?? 'EMPLOYEE',
      firstName: 'Test',
      lastName: 'Employee',
      fullName: 'Test Employee',
      fullNameAr: 'موظف اختبار',
      jobTitle: 'Engineer',
      department: 'Engineering',
      isSaudi,
      nationalId:
        overrides.nationalId !== undefined
          ? overrides.nationalId
          : isSaudi
            ? '1098765432'
            : null,
      iqamaNumber:
        overrides.iqamaNumber !== undefined
          ? overrides.iqamaNumber
          : !isSaudi
            ? '2098765432'
            : null,
      iban:
        overrides.iban !== undefined
          ? overrides.iban
          : 'SA0380000000608010167519',
      basicSalarySar: overrides.basicSalarySar ?? 10000,
      housingAllowanceSar: overrides.housingAllowanceSar ?? 2500,
      transportAllowanceSar: overrides.transportAllowanceSar ?? 1000,
      branchId: overrides.branchId === undefined ? branch!.id : overrides.branchId,
      managerId: overrides.managerId ?? null,
      isActive: overrides.isActive ?? true,
      isRemoteAllowed: overrides.isRemoteAllowed ?? false,
      isPlatformAdmin: overrides.isPlatformAdmin ?? false,
      mustChangePassword: overrides.mustChangePassword ?? false,
      canAccessWebAdmin:
        overrides.role === 'HR_ADMIN' || overrides.role === 'SUPER_ADMIN',
    },
  });

  // Phase A tenant isolation: tenant-scoped services only see users with an
  // ACTIVE membership in the caller's workspace. Bind fixture users to the
  // same shared default workspace that login sessions resolve to.
  const workspace = await ensureDefaultWorkspace(prisma);
  await prisma.membership.upsert({
    where: {
      workspaceId_userId: { workspaceId: workspace.id, userId: user.id },
    },
    update: {},
    create: {
      workspaceId: workspace.id,
      userId: user.id,
      role: mapUserRoleToMembershipRole(overrides.role ?? 'EMPLOYEE'),
      status: 'ACTIVE',
      employeeId: user.employeeId,
      jobTitle: user.jobTitle,
      department: user.department,
      branchId: user.branchId,
      basicSalarySar: user.basicSalarySar,
      housingAllowanceSar: user.housingAllowanceSar,
      transportAllowanceSar: user.transportAllowanceSar,
      isRemoteAllowed: user.isRemoteAllowed,
    },
  });

  return user;
}
