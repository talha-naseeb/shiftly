import {
  LeaveApprovalPolicy,
  MembershipRole,
  MembershipStatus,
  PrismaClient,
  UserRole,
  WorkspacePlanCode,
  WorkspaceStatus,
  WorkspaceType,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed development fixtures in production.');
  }

  console.log('🌱 Seeding clean Shiftly Platform Admin...');

  const email = (process.env.SHIFTLY_ADMIN_EMAIL || 'admin@shiftly.app').trim().toLowerCase();
  const password = process.env.SHIFTLY_ADMIN_PASSWORD || 'ShiftlyAdmin123!';
  const passwordHash = await bcrypt.hash(password, 10);

  const adminUser = await prisma.user.upsert({
    where: { email },
    update: {
      passwordHash,
      role: UserRole.SUPER_ADMIN,
      canAccessWebAdmin: true,
      isPlatformAdmin: true,
      isActive: true,
      basicSalarySar: 0,
      housingAllowanceSar: 0,
      transportAllowanceSar: 0,
    },
    create: {
      employeeId: 'SHF-001',
      email,
      passwordHash,
      mustChangePassword: false,
      role: UserRole.SUPER_ADMIN,
      canAccessWebAdmin: true,
      isPlatformAdmin: true,
      isAttendanceExempt: true,
      isRemoteAllowed: true,
      basicSalarySar: 0,
      housingAllowanceSar: 0,
      transportAllowanceSar: 0,
      firstName: 'Shiftly',
      lastName: 'Admin',
      fullName: 'Shiftly Admin',
      fullNameAr: 'مدير Shiftly',
      jobTitle: 'Platform Owner',
      titleAr: 'مالك المنصة',
      department: 'Platform Administration',
      departmentAr: 'إدارة المنصة',
      avatarInitials: 'SA',
      avatarPresetId: 'dark',
      avatarColor: '#0B1F24',
    },
  });

  const workspace = await prisma.workspace.upsert({
    where: { slug: 'shiftly' },
    update: {
      name: 'Shiftly',
      status: WorkspaceStatus.ACTIVE,
      planCode: WorkspacePlanCode.ENTERPRISE,
    },
    create: {
      type: WorkspaceType.BUSINESS,
      name: 'Shiftly',
      nameAr: 'شفتلي',
      slug: 'shiftly',
      country: 'SA',
      timezone: 'Asia/Riyadh',
      currency: 'SAR',
      planCode: WorkspacePlanCode.ENTERPRISE,
      status: WorkspaceStatus.ACTIVE,
      leaveApprovalPolicy: LeaveApprovalPolicy.MANAGER_ONLY,
      subscription: {
        create: {
          provider: 'INTERNAL',
          seatsPurchased: 1000,
          status: 'ACTIVE',
        },
      },
    },
  });

  const membership = await prisma.membership.upsert({
    where: {
      workspaceId_userId: {
        workspaceId: workspace.id,
        userId: adminUser.id,
      },
    },
    update: {
      role: MembershipRole.OWNER,
      status: MembershipStatus.ACTIVE,
      basicSalarySar: 0,
      housingAllowanceSar: 0,
      transportAllowanceSar: 0,
    },
    create: {
      workspaceId: workspace.id,
      userId: adminUser.id,
      role: MembershipRole.OWNER,
      status: MembershipStatus.ACTIVE,
      employeeId: adminUser.employeeId,
      jobTitle: adminUser.jobTitle,
      department: adminUser.department,
      isRemoteAllowed: true,
      basicSalarySar: 0,
      housingAllowanceSar: 0,
      transportAllowanceSar: 0,
    },
  });

  await prisma.workspace.update({
    where: { id: workspace.id },
    data: { ownerMembershipId: membership.id },
  });

  console.log(`✅ Clean seed complete: ${email} (workspace: ${workspace.slug})`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
