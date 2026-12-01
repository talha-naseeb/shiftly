/**
 * Shiftly — DEMO SEED (standalone, does NOT replace prisma/seed.ts)
 * =================================================================
 * Seeds two complete demo businesses ("Demo Retail Co" and
 * "Demo Logistics Co") with realistic data in EVERY module — branches,
 * employees, attendance, leaves, claims, payroll + WPS, documents,
 * notifications, performance, shifts, holidays, integrations/outbox,
 * audit logs — so the whole application can be clicked through and
 * tested end-to-end.
 *
 * Run (from backend/):
 *   npx ts-node prisma/seed-demo.ts
 *
 * SAFETY
 * - LOCAL DATABASE ONLY: refuses to run unless DATABASE_URL points at
 *   localhost / 127.0.0.1 (guard below). Never point this at Neon/prod.
 * - IDEMPOTENT + NON-DESTRUCTIVE: every row is keyed by a stable demo
 *   marker (demo slugs, *.test emails, DRE-/DLG- employeeIds,
 *   deterministic clientEventIds / idempotency keys) and written with
 *   upserts or find-then-create guards. Re-run it any number of times.
 *   It NEVER deletes and NEVER touches the platform seed data
 *   (admin@shiftly.app, workspace slug "shiftly") or any other data.
 * - Every demo user shares the password: Password123!
 */

import 'dotenv/config';
import { createHash } from 'crypto';
import * as bcrypt from 'bcryptjs';
import {
  AttendanceStatus,
  AttestationStatus,
  ClaimCategory,
  ClaimStage,
  ClaimStatus,
  DevicePlatform,
  DocumentType,
  DocumentVerificationStatus,
  EmploymentChangeType,
  ExceptionSeverity,
  ExceptionStatus,
  ExceptionType,
  IntegrationEventStatus,
  IntegrationProvider,
  LeaveApprovalPolicy,
  LeaveLedgerEntryType,
  LeaveStage,
  LocationVerdict,
  MembershipRole,
  MembershipStatus,
  NotificationType,
  PayrollRunStatus,
  PerformanceCycleStatus,
  PerformanceFeedbackStatus,
  PerformanceGoalLevel,
  PerformanceGoalStatus,
  PrismaClient,
  RemoteRequestStatus,
  UserRole,
  WorkMode,
  WorkspacePlanCode,
  WorkspaceStatus,
  WorkspaceType,
} from '@prisma/client';

// ---------------------------------------------------------------------------
// LOCAL-ONLY GUARD — refuse anything that is not a local database.
// ---------------------------------------------------------------------------
const DATABASE_URL = process.env.DATABASE_URL ?? '';
if (!/localhost|127\.0\.0\.1/.test(DATABASE_URL)) {
  throw new Error(
    'seed-demo: REFUSING TO RUN — DATABASE_URL does not point at localhost/127.0.0.1. ' +
      'This demo seed is for the LOCAL development database only.',
  );
}
if (process.env.NODE_ENV === 'production') {
  throw new Error('seed-demo: REFUSING TO RUN with NODE_ENV=production.');
}

const prisma = new PrismaClient();

export const DEMO_PASSWORD = 'Password123!';

// ---------------------------------------------------------------------------
// Small deterministic helpers (stable across runs → idempotent demo data).
// ---------------------------------------------------------------------------
function mulberry32(seed: number) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const sarToHalalas = (sar: number) => Math.round(sar * 100);
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const atTime = (dayIso: string, hh: number, mm: number) =>
  new Date(`${dayIso}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00.000Z`);
const clockStr = (hh: number, mm: number) => {
  const suffix = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${String(h12).padStart(2, '0')}:${String(mm).padStart(2, '0')} ${suffix}`;
};
/** SA IBAN: "SA" + 22 digits (24 chars) — passes the app's format validator. */
const demoIban = (n: number) => `SA03${String(80000000000000000000n + BigInt(n))}`;
/** 10-digit Saudi national id (starts 1) / iqama (starts 2). */
const demoNationalId = (n: number) => `1${String(100000000 + n)}`;
const demoIqama = (n: number) => `2${String(200000000 + n)}`;

/** Last `count` Saudi working days (Sun–Thu; Fri/Sat weekend), most recent first, excluding today. */
function lastWorkingDays(count: number): string[] {
  const days: string[] = [];
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 1);
  while (days.length < count) {
    const dow = d.getUTCDay(); // 5 = Fri, 6 = Sat
    if (dow !== 5 && dow !== 6) days.push(isoDay(d));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return days;
}

function previousPeriod(): string {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
function currentPeriod(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Demo business blueprints
// ---------------------------------------------------------------------------
interface DemoPerson {
  key: string;
  firstName: string;
  lastName: string;
  nameAr: string;
  role: UserRole;
  department: string;
  jobTitle: string;
  isSaudi: boolean;
  basic: number;
  housing: number;
  transport: number;
  branchIdx: number; // index into the business's branches
  managerKey?: string; // key of the person they report to
  emailOverride?: string;
}

interface DemoBusiness {
  slug: string;
  name: string;
  nameAr: string;
  prefix: string; // employeeId prefix, e.g. DRE
  domain: string; // email domain, e.g. demo-retail.test
  plan: WorkspacePlanCode;
  branches: Array<{ name: string; nameAr: string; code: string; city: string; cityAr: string; lat: number; lng: number }>;
  people: DemoPerson[];
}

const RETAIL: DemoBusiness = {
  slug: 'demo-retail',
  name: 'Demo Retail Co',
  nameAr: 'شركة التجزئة التجريبية',
  prefix: 'DRE',
  domain: 'demo-retail.test',
  plan: WorkspacePlanCode.BUSINESS_GROWTH,
  branches: [
    { name: 'Riyadh HQ', nameAr: 'المقر الرئيسي الرياض', code: 'DRE-RUH', city: 'Riyadh', cityAr: 'الرياض', lat: 24.7136, lng: 46.6753 },
    { name: 'Jeddah Branch', nameAr: 'فرع جدة', code: 'DRE-JED', city: 'Jeddah', cityAr: 'جدة', lat: 21.4858, lng: 39.1925 },
  ],
  people: [
    { key: 'admin', firstName: 'Sara', lastName: 'Alotaibi', nameAr: 'سارة العتيبي', role: UserRole.HR_ADMIN, department: 'HR', jobTitle: 'HR Director', isSaudi: true, basic: 28000, housing: 7000, transport: 1500, branchIdx: 0, emailOverride: 'admin@demo-retail.test' },
    { key: 'mgr-ops', firstName: 'Khalid', lastName: 'Alharbi', nameAr: 'خالد الحربي', role: UserRole.MANAGER, department: 'Operations', jobTitle: 'Operations Manager', isSaudi: true, basic: 22000, housing: 5500, transport: 1200, branchIdx: 0, managerKey: 'admin' },
    { key: 'mgr-sales', firstName: 'Omar', lastName: 'Farouk', nameAr: 'عمر فاروق', role: UserRole.MANAGER, department: 'Sales', jobTitle: 'Sales Manager', isSaudi: false, basic: 18000, housing: 4500, transport: 1000, branchIdx: 1, managerKey: 'admin' },
    { key: 'emp-01', firstName: 'Noura', lastName: 'Alqahtani', nameAr: 'نورة القحطاني', role: UserRole.EMPLOYEE, department: 'Operations', jobTitle: 'Store Supervisor', isSaudi: true, basic: 12000, housing: 3000, transport: 800, branchIdx: 0, managerKey: 'mgr-ops' },
    { key: 'emp-02', firstName: 'Fahad', lastName: 'Alshammari', nameAr: 'فهد الشمري', role: UserRole.EMPLOYEE, department: 'Operations', jobTitle: 'Inventory Specialist', isSaudi: true, basic: 9500, housing: 2375, transport: 700, branchIdx: 0, managerKey: 'mgr-ops' },
    { key: 'emp-03', firstName: 'Priya', lastName: 'Nair', nameAr: 'بريا ناير', role: UserRole.EMPLOYEE, department: 'Operations', jobTitle: 'Operations Coordinator', isSaudi: false, basic: 8500, housing: 2125, transport: 600, branchIdx: 0, managerKey: 'mgr-ops' },
    { key: 'emp-04', firstName: 'Ahmed', lastName: 'Hassan', nameAr: 'أحمد حسن', role: UserRole.EMPLOYEE, department: 'Sales', jobTitle: 'Sales Executive', isSaudi: false, basic: 9000, housing: 2250, transport: 600, branchIdx: 1, managerKey: 'mgr-sales' },
    { key: 'emp-05', firstName: 'Lama', lastName: 'Almutairi', nameAr: 'لمى المطيري', role: UserRole.EMPLOYEE, department: 'Sales', jobTitle: 'Sales Executive', isSaudi: true, basic: 11000, housing: 2750, transport: 800, branchIdx: 1, managerKey: 'mgr-sales' },
    { key: 'emp-06', firstName: 'Yusuf', lastName: 'Khan', nameAr: 'يوسف خان', role: UserRole.EMPLOYEE, department: 'Sales', jobTitle: 'Sales Associate', isSaudi: false, basic: 7800, housing: 1950, transport: 550, branchIdx: 1, managerKey: 'mgr-sales' },
    { key: 'emp-07', firstName: 'Huda', lastName: 'Alrashid', nameAr: 'هدى الراشد', role: UserRole.EMPLOYEE, department: 'HR', jobTitle: 'HR Officer', isSaudi: true, basic: 10500, housing: 2625, transport: 750, branchIdx: 0, managerKey: 'admin' },
    { key: 'emp-08', firstName: 'Tariq', lastName: 'Aziz', nameAr: 'طارق عزيز', role: UserRole.EMPLOYEE, department: 'Operations', jobTitle: 'Warehouse Associate', isSaudi: false, basic: 8200, housing: 2050, transport: 600, branchIdx: 0, managerKey: 'mgr-ops' },
    { key: 'emp-09', firstName: 'Reem', lastName: 'Alotaibi', nameAr: 'ريم العتيبي', role: UserRole.EMPLOYEE, department: 'Sales', jobTitle: 'Sales Associate', isSaudi: true, basic: 9800, housing: 2450, transport: 700, branchIdx: 1, managerKey: 'mgr-sales' },
  ],
};

const LOGISTICS: DemoBusiness = {
  slug: 'demo-logistics',
  name: 'Demo Logistics Co',
  nameAr: 'شركة اللوجستيات التجريبية',
  prefix: 'DLG',
  domain: 'demo-logistics.test',
  plan: WorkspacePlanCode.ENTERPRISE,
  branches: [
    { name: 'Riyadh HQ', nameAr: 'المقر الرئيسي الرياض', code: 'DLG-RUH', city: 'Riyadh', cityAr: 'الرياض', lat: 24.7136, lng: 46.6753 },
    { name: 'Dammam Branch', nameAr: 'فرع الدمام', code: 'DLG-DMM', city: 'Dammam', cityAr: 'الدمام', lat: 26.4207, lng: 50.0888 },
  ],
  people: [
    { key: 'admin', firstName: 'Mohammed', lastName: 'Alsaud', nameAr: 'محمد السعود', role: UserRole.HR_ADMIN, department: 'HR', jobTitle: 'HR Director', isSaudi: true, basic: 26000, housing: 6500, transport: 1400, branchIdx: 0, emailOverride: 'admin@demo-logistics.test' },
    { key: 'mgr-ops', firstName: 'Ali', lastName: 'Rehman', nameAr: 'علي رحمان', role: UserRole.MANAGER, department: 'Operations', jobTitle: 'Logistics Manager', isSaudi: false, basic: 19000, housing: 4750, transport: 1100, branchIdx: 0, managerKey: 'admin' },
    { key: 'mgr-eng', firstName: 'Fatima', lastName: 'Alnuaimi', nameAr: 'فاطمة النعيمي', role: UserRole.MANAGER, department: 'Engineering', jobTitle: 'Engineering Manager', isSaudi: true, basic: 21000, housing: 5250, transport: 1200, branchIdx: 1, managerKey: 'admin' },
    { key: 'emp-01', firstName: 'Imran', lastName: 'Sheikh', nameAr: 'عمران شيخ', role: UserRole.EMPLOYEE, department: 'Operations', jobTitle: 'Fleet Coordinator', isSaudi: false, basic: 8800, housing: 2200, transport: 600, branchIdx: 0, managerKey: 'mgr-ops' },
    { key: 'emp-02', firstName: 'Abdullah', lastName: 'Almalki', nameAr: 'عبدالله المالكي', role: UserRole.EMPLOYEE, department: 'Operations', jobTitle: 'Dispatch Officer', isSaudi: true, basic: 10200, housing: 2550, transport: 700, branchIdx: 0, managerKey: 'mgr-ops' },
    { key: 'emp-03', firstName: 'Sara', lastName: 'Thomas', nameAr: 'سارة توماس', role: UserRole.EMPLOYEE, department: 'Operations', jobTitle: 'Operations Coordinator', isSaudi: false, basic: 8600, housing: 2150, transport: 600, branchIdx: 0, managerKey: 'mgr-ops' },
    { key: 'emp-04', firstName: 'Hassan', lastName: 'Alibrahim', nameAr: 'حسن الإبراهيم', role: UserRole.EMPLOYEE, department: 'Engineering', jobTitle: 'Maintenance Engineer', isSaudi: true, basic: 13500, housing: 3375, transport: 900, branchIdx: 1, managerKey: 'mgr-eng' },
    { key: 'emp-05', firstName: 'Divya', lastName: 'Menon', nameAr: 'ديفيا مينون', role: UserRole.EMPLOYEE, department: 'Engineering', jobTitle: 'Systems Engineer', isSaudi: false, basic: 11800, housing: 2950, transport: 800, branchIdx: 1, managerKey: 'mgr-eng' },
    { key: 'emp-06', firstName: 'Waleed', lastName: 'Alqarni', nameAr: 'وليد القرني', role: UserRole.EMPLOYEE, department: 'Engineering', jobTitle: 'QA Engineer', isSaudi: true, basic: 12400, housing: 3100, transport: 850, branchIdx: 1, managerKey: 'mgr-eng' },
    { key: 'emp-07', firstName: 'Mona', lastName: 'Khalil', nameAr: 'منى خليل', role: UserRole.EMPLOYEE, department: 'HR', jobTitle: 'HR Officer', isSaudi: false, basic: 9900, housing: 2475, transport: 700, branchIdx: 0, managerKey: 'admin' },
    { key: 'emp-08', firstName: 'Saad', lastName: 'Alotaibi', nameAr: 'سعد العتيبي', role: UserRole.EMPLOYEE, department: 'Operations', jobTitle: 'Warehouse Associate', isSaudi: true, basic: 9100, housing: 2275, transport: 650, branchIdx: 0, managerKey: 'mgr-ops' },
    { key: 'emp-09', firstName: 'John', lastName: 'Mathew', nameAr: 'جون ماثيو', role: UserRole.EMPLOYEE, department: 'Operations', jobTitle: 'Logistics Coordinator', isSaudi: false, basic: 8400, housing: 2100, transport: 600, branchIdx: 0, managerKey: 'mgr-ops' },
  ],
};

const mapUserRoleToMembershipRole = (role: UserRole): MembershipRole =>
  role === UserRole.HR_ADMIN
    ? MembershipRole.OWNER
    : role === UserRole.MANAGER
      ? MembershipRole.MANAGER
      : MembershipRole.EMPLOYEE;

// ---------------------------------------------------------------------------
// Per-business seeded context, passed between section seeders.
// ---------------------------------------------------------------------------
interface BizCtx {
  biz: DemoBusiness;
  workspaceId: string;
  branchIds: string[];
  users: Map<string, { id: string; person: DemoPerson; employeeId: string; email: string; membershipId: string }>;
  adminId: string;
}

async function seedCore(biz: DemoBusiness, passwordHash: string): Promise<BizCtx> {
  const workspace = await prisma.workspace.upsert({
    where: { slug: biz.slug },
    update: { name: biz.name, status: WorkspaceStatus.ACTIVE, planCode: biz.plan },
    create: {
      type: WorkspaceType.BUSINESS,
      name: biz.name,
      nameAr: biz.nameAr,
      slug: biz.slug,
      country: 'SA',
      timezone: 'Asia/Riyadh',
      currency: 'SAR',
      planCode: biz.plan,
      status: WorkspaceStatus.ACTIVE,
      leaveApprovalPolicy: LeaveApprovalPolicy.MANAGER_THEN_HR,
      subscription: {
        create: { provider: 'INTERNAL', seatsPurchased: 50, status: 'ACTIVE' },
      },
    },
  });
  await prisma.subscription.upsert({
    where: { workspaceId: workspace.id },
    update: { status: 'ACTIVE', seatsPurchased: 50 },
    create: { workspaceId: workspace.id, provider: 'INTERNAL', seatsPurchased: 50, status: 'ACTIVE' },
  });

  const branchIds: string[] = [];
  for (const b of biz.branches) {
    const branch = await prisma.branch.upsert({
      where: { workspaceId_name: { workspaceId: workspace.id, name: b.name } },
      update: { code: b.code, latitude: b.lat, longitude: b.lng, isActive: true },
      create: {
        workspaceId: workspace.id,
        name: b.name,
        nameAr: b.nameAr,
        code: b.code,
        city: b.city,
        cityAr: b.cityAr,
        address: `${b.name}, ${b.city}, Saudi Arabia`,
        latitude: b.lat,
        longitude: b.lng,
        geofenceRadiusMeters: 150,
        radiusMeters: 150,
        isActive: true,
      },
    });
    branchIds.push(branch.id);
  }

  const users: BizCtx['users'] = new Map();
  let seq = 0;
  for (const person of biz.people) {
    seq += 1;
    const employeeId = `${biz.prefix}-${String(seq).padStart(3, '0')}`;
    const email =
      person.emailOverride ??
      `${person.firstName.toLowerCase()}.${person.lastName.toLowerCase()}@${biz.domain}`;
    const fullName = `${person.firstName} ${person.lastName}`;
    const idNumber = seq * 7 + (biz.prefix === 'DRE' ? 11 : 23);

    const user = await prisma.user.upsert({
      where: { email },
      update: {
        role: person.role,
        isActive: true,
        branchId: branchIds[person.branchIdx],
        basicSalarySar: person.basic,
        housingAllowanceSar: person.housing,
        transportAllowanceSar: person.transport,
      },
      create: {
        employeeId,
        email,
        passwordHash,
        role: person.role,
        firstName: person.firstName,
        lastName: person.lastName,
        fullName,
        fullNameAr: person.nameAr,
        jobTitle: person.jobTitle,
        department: person.department,
        phone: `+9665${String(10000000 + seq * 137).slice(0, 8)}`,
        avatarInitials: `${person.firstName[0]}${person.lastName[0]}`,
        isSaudi: person.isSaudi,
        nationalId: person.isSaudi ? demoNationalId(idNumber) : null,
        iqamaNumber: person.isSaudi ? null : demoIqama(idNumber),
        iban: demoIban(idNumber),
        basicSalarySar: person.basic,
        housingAllowanceSar: person.housing,
        transportAllowanceSar: person.transport,
        isRemoteAllowed: person.role !== UserRole.EMPLOYEE,
        canAccessWebAdmin: person.role === UserRole.HR_ADMIN,
        branchId: branchIds[person.branchIdx],
      },
    });

    const membershipRole =
      person.key === 'admin' ? MembershipRole.OWNER : mapUserRoleToMembershipRole(person.role);
    const membership = await prisma.membership.upsert({
      where: { workspaceId_userId: { workspaceId: workspace.id, userId: user.id } },
      update: { role: membershipRole, status: MembershipStatus.ACTIVE },
      create: {
        workspaceId: workspace.id,
        userId: user.id,
        role: membershipRole,
        status: MembershipStatus.ACTIVE,
        employeeId,
        jobTitle: person.jobTitle,
        department: person.department,
        branchId: branchIds[person.branchIdx],
        basicSalarySar: person.basic,
        housingAllowanceSar: person.housing,
        transportAllowanceSar: person.transport,
        isRemoteAllowed: person.role !== UserRole.EMPLOYEE,
      },
    });

    users.set(person.key, { id: user.id, person, employeeId, email, membershipId: membership.id });
  }

  // Reporting lines (User.managerId + Membership.reportsToMembershipId).
  for (const person of biz.people) {
    if (!person.managerKey) continue;
    const me = users.get(person.key)!;
    const mgr = users.get(person.managerKey)!;
    await prisma.user.update({ where: { id: me.id }, data: { managerId: mgr.id, reportsToId: mgr.id } });
    await prisma.membership.update({
      where: { id: me.membershipId },
      data: { reportsToMembershipId: mgr.membershipId },
    });
  }

  const admin = users.get('admin')!;
  await prisma.workspace.update({
    where: { id: workspace.id },
    data: { ownerMembershipId: admin.membershipId },
  });

  // Salary history: one current record per person (effective 2026-01-01).
  for (const person of biz.people) {
    const u = users.get(person.key)!;
    const existing = await prisma.employeeSalaryRecord.findFirst({
      where: { userId: u.id, effectiveFrom: '2026-01-01' },
    });
    if (!existing) {
      await prisma.employeeSalaryRecord.create({
        data: {
          userId: u.id,
          basicSalarySar: person.basic,
          housingAllowanceSar: person.housing,
          transportAllowanceSar: person.transport,
          effectiveFrom: '2026-01-01',
        },
      });
    }
  }

  // One salary-change story per business (emp-02 got a raise on 2026-11-01).
  const raised = users.get('emp-02')!;
  const changeExists = await prisma.employmentChange.findFirst({
    where: { userId: raised.id, type: EmploymentChangeType.SALARY, effectiveDate: '2026-11-01' },
  });
  if (!changeExists) {
    const before = {
      basicSalarySar: raised.person.basic - 1000,
      housingAllowanceSar: raised.person.housing - 250,
      transportAllowanceSar: raised.person.transport,
    };
    const change = await prisma.employmentChange.create({
      data: {
        userId: raised.id,
        type: EmploymentChangeType.SALARY,
        effectiveDate: '2026-11-01',
        reason: 'Annual increment (demo)',
        beforeJson: before,
        afterJson: {
          basicSalarySar: raised.person.basic,
          housingAllowanceSar: raised.person.housing,
          transportAllowanceSar: raised.person.transport,
        },
        actorUserId: admin.id,
      },
    });
    await prisma.employeeSalaryRecord.create({
      data: {
        userId: raised.id,
        basicSalarySar: raised.person.basic,
        housingAllowanceSar: raised.person.housing,
        transportAllowanceSar: raised.person.transport,
        effectiveFrom: '2026-11-01',
        changeId: change.id,
      },
    });
  }

  // Shifts: one default day shift per business + assignment for everyone.
  let shift = await prisma.shift.findFirst({
    where: { workspaceId: workspace.id, name: 'Standard Day Shift' },
  });
  if (!shift) {
    shift = await prisma.shift.create({
      data: {
        workspaceId: workspace.id,
        name: 'Standard Day Shift',
        startTime: '09:00',
        endTime: '17:00',
        graceMinutes: 15,
        overtimeThresholdMinutes: 30,
        isDefault: true,
      },
    });
  }
  for (const person of biz.people) {
    const u = users.get(person.key)!;
    const existing = await prisma.shiftAssignment.findFirst({
      where: { userId: u.id, shiftId: shift.id },
    });
    if (!existing) {
      await prisma.shiftAssignment.create({
        data: { workspaceId: workspace.id, userId: u.id, shiftId: shift.id },
      });
    }
  }

  // Company holidays (unique per workspace + date).
  const holidays = [
    { name: 'Saudi National Day', nameAr: 'اليوم الوطني', dateIso: '2026-09-23' },
    { name: 'Founding Day', nameAr: 'يوم التأسيس', dateIso: '2027-02-22' },
    { name: 'Eid Al-Fitr (expected)', nameAr: 'عيد الفطر', dateIso: '2027-03-20' },
  ];
  for (const h of holidays) {
    await prisma.companyHoliday.upsert({
      where: { workspaceId_dateIso: { workspaceId: workspace.id, dateIso: h.dateIso } },
      update: { name: h.name },
      create: { workspaceId: workspace.id, name: h.name, nameAr: h.nameAr, dateIso: h.dateIso, isOffDay: true, country: 'SA' },
    });
  }

  // Reimbursement policies (one per category) so the claims screens have caps.
  const caps: Array<{ category: ClaimCategory; monthly: number; annual: number }> = [
    { category: ClaimCategory.MEDICAL, monthly: 100000, annual: 600000 },
    { category: ClaimCategory.INSURANCE, monthly: 150000, annual: 900000 },
    { category: ClaimCategory.PETROL, monthly: 50000, annual: 600000 },
    { category: ClaimCategory.WIFI, monthly: 25000, annual: 300000 },
  ];
  for (const c of caps) {
    await prisma.reimbursementPolicy.upsert({
      where: { workspaceId_category: { workspaceId: workspace.id, category: c.category } },
      update: { monthlyCapHalalas: c.monthly, annualCapHalalas: c.annual, isActive: true },
      create: {
        workspaceId: workspace.id,
        category: c.category,
        monthlyCapHalalas: c.monthly,
        annualCapHalalas: c.annual,
        requiresReceipt: true,
        isActive: true,
      },
    });
  }

  // Integration configs (EMAIL + PUSH channels enabled) for the admin views.
  for (const provider of [IntegrationProvider.EMAIL, IntegrationProvider.PUSH]) {
    await prisma.integrationConfig.upsert({
      where: { workspaceId_provider: { workspaceId: workspace.id, provider } },
      update: { enabled: true },
      create: { workspaceId: workspace.id, provider, enabled: true, simulateFailure: false },
    });
  }

  return { biz, workspaceId: workspace.id, branchIds, users, adminId: admin.id };
}

// ---------------------------------------------------------------------------
// Phase B devices: one registered device per branch (carried by the manager
// based at that branch). NOTE: secretEncrypted is a demo placeholder — these
// rows make the device screens non-empty; they cannot mint real punch
// signatures (that needs the platform DEVICE_KEY_ENCRYPTION_SECRET).
// ---------------------------------------------------------------------------
async function seedDevices(ctx: BizCtx) {
  const carriers = ['mgr-ops', ctx.biz.slug === 'demo-retail' ? 'mgr-sales' : 'mgr-eng'];
  for (let i = 0; i < carriers.length; i++) {
    const carrier = ctx.users.get(carriers[i])!;
    const deviceId = `demo-device-${ctx.biz.slug}-${i + 1}`;
    await prisma.deviceRegistration.upsert({
      where: { userId_deviceId: { userId: carrier.id, deviceId } },
      update: { revokedAt: null },
      create: {
        workspaceId: ctx.workspaceId,
        userId: carrier.id,
        deviceId,
        platform: i === 0 ? DevicePlatform.ANDROID : DevicePlatform.IOS,
        secretHash: sha256(`demo-secret-${deviceId}`),
        secretEncrypted: Buffer.from(`demo-placeholder-${deviceId}`).toString('base64'),
      },
    });
  }
}

// ---------------------------------------------------------------------------
// Attendance: last 10 Saudi working days per non-admin person.
// Mix: mostly on-time, ~1 in 4 late, ~1 absent (no-show) day each, plus one
// FLAGGED geofence day per business with an OPEN exception.
// ---------------------------------------------------------------------------
async function seedAttendance(ctx: BizCtx) {
  const days = lastWorkingDays(10);
  const rand = mulberry32(ctx.biz.slug === 'demo-retail' ? 42 : 77);
  const people = ctx.biz.people.filter((p) => p.key !== 'admin');
  let flaggedDone = false;

  for (let pi = 0; pi < people.length; pi++) {
    const person = people[pi];
    const u = ctx.users.get(person.key)!;
    const branch = ctx.biz.branches[person.branchIdx];
    const device = await prisma.deviceRegistration.findFirst({
      where: { userId: u.id },
      select: { id: true },
    });

    for (let di = 0; di < days.length; di++) {
      const dateIso = days[di];
      const absent = (pi + di) % 11 === 5;
      const late = !absent && (pi + di) % 4 === 2;
      const flagged = !flaggedDone && !absent && person.key === 'emp-01' && di === 1;

      if (absent) {
        await prisma.attendanceDay.upsert({
          where: { userId_dateIso: { userId: u.id, dateIso } },
          update: { status: AttendanceStatus.INCOMPLETE, workingMinutes: 0 },
          create: {
            workspaceId: ctx.workspaceId,
            userId: u.id,
            dateIso,
            mode: WorkMode.OFFICE,
            status: AttendanceStatus.INCOMPLETE,
            workingMinutes: 0,
          },
        });
        continue;
      }

      const inH = late ? 9 : 8;
      const inM = late ? 31 : 52 + Math.floor(rand() * 7);
      const outH = 17;
      const outM = 2 + Math.floor(rand() * 9);
      const workingMinutes = outH * 60 + outM - (inH * 60 + inM);
      const status = flagged ? AttendanceStatus.FLAGGED : AttendanceStatus.VERIFIED;
      const lat = flagged ? branch.lat + 0.02 : branch.lat + rand() * 0.0004;
      const lng = flagged ? branch.lng + 0.02 : branch.lng + rand() * 0.0004;

      const day = await prisma.attendanceDay.upsert({
        where: { userId_dateIso: { userId: u.id, dateIso } },
        update: {
          status,
          firstCheckInAt: atTime(dateIso, inH, inM),
          lastCheckOutAt: atTime(dateIso, outH, outM),
          workingMinutes,
          lateMinutes: late ? 31 : 0,
          openExceptionCount: flagged ? 1 : 0,
        },
        create: {
          workspaceId: ctx.workspaceId,
          userId: u.id,
          dateIso,
          mode: WorkMode.OFFICE,
          status,
          firstCheckInAt: atTime(dateIso, inH, inM),
          lastCheckOutAt: atTime(dateIso, outH, outM),
          workingMinutes,
          lateMinutes: late ? 31 : 0,
          openExceptionCount: flagged ? 1 : 0,
        },
      });

      const punch = async (
        kind: 'CHECK_IN' | 'CHECK_OUT',
        hh: number,
        mm: number,
      ) => {
        const clientEventId = `demo-${u.employeeId}-${dateIso}-${kind === 'CHECK_IN' ? 'in' : 'out'}`;
        await prisma.attendanceRecord.upsert({
          where: { userId_clientEventId: { userId: u.id, clientEventId } },
          update: { status },
          create: {
            workspaceId: ctx.workspaceId,
            userId: u.id,
            dayId: day.id,
            branchId: ctx.branchIds[person.branchIdx],
            type: kind,
            timestamp: atTime(dateIso, hh, mm),
            dateIso,
            clockInTime: kind === 'CHECK_IN' ? clockStr(hh, mm) : null,
            clockOutTime: kind === 'CHECK_OUT' ? clockStr(hh, mm) : null,
            status,
            workMode: WorkMode.OFFICE,
            latitude: lat,
            longitude: lng,
            accuracyMeters: 12,
            distanceToBranch: flagged ? 2840 : 24,
            biometricVerified: true,
            attestationStatus: device ? AttestationStatus.VERIFIED : AttestationStatus.UNATTESTED,
            attestationProvider: device ? 'DEVICE_KEY_HMAC' : null,
            deviceRegistrationId: device?.id ?? null,
            clientEventId,
            verdict: flagged ? LocationVerdict.OUTSIDE_OFFICE : LocationVerdict.INSIDE_OFFICE,
            workingMinutes: kind === 'CHECK_OUT' ? workingMinutes : 0,
          },
        });
      };
      await punch('CHECK_IN', inH, inM);
      await punch('CHECK_OUT', outH, outM);

      if (flagged) {
        flaggedDone = true;
        const existing = await prisma.attendanceException.findFirst({
          where: { dayId: day.id, type: ExceptionType.OUTSIDE_OFFICE_GEOFENCE },
        });
        if (!existing) {
          await prisma.attendanceException.create({
            data: {
              dayId: day.id,
              type: ExceptionType.OUTSIDE_OFFICE_GEOFENCE,
              severity: ExceptionSeverity.HIGH,
              status: ExceptionStatus.OPEN,
              detailsJson: { demo: true, distanceMeters: 2840, note: 'Demo flagged punch outside the branch geofence' },
            },
          });
        }
      }
    }
  }

  // Remote work: one APPROVED request (last week) + one PENDING (next week).
  const remoteFan = ctx.users.get('emp-03')!;
  const remotePending = ctx.users.get('emp-06')!;
  const mgrOf = (key: string) => ctx.users.get(ctx.biz.people.find((p) => p.key === key)!.managerKey!)!;
  const approvedStart = days[2];
  const pendingStart = isoDay(new Date(Date.now() + 3 * 86400000));
  const pendingEnd = isoDay(new Date(Date.now() + 4 * 86400000));

  const existingApproved = await prisma.remoteWorkRequest.findFirst({
    where: { userId: remoteFan.id, startDateIso: approvedStart },
  });
  if (!existingApproved) {
    await prisma.remoteWorkRequest.create({
      data: {
        userId: remoteFan.id,
        startDateIso: approvedStart,
        endDateIso: approvedStart,
        reason: 'Working from home — focus day (demo)',
        status: RemoteRequestStatus.APPROVED,
        decidedById: mgrOf('emp-03').id,
        decidedAt: new Date(Date.now() - 5 * 86400000),
      },
    });
  }
  const existingPending = await prisma.remoteWorkRequest.findFirst({
    where: { userId: remotePending.id, startDateIso: pendingStart },
  });
  if (!existingPending) {
    await prisma.remoteWorkRequest.create({
      data: {
        userId: remotePending.id,
        startDateIso: pendingStart,
        endDateIso: pendingEnd,
        reason: 'Family commitment — requesting remote work (demo)',
        status: RemoteRequestStatus.PENDING,
      },
    });
  }

  // A saved location for the remote fan.
  const locExists = await prisma.savedLocation.findFirst({
    where: { userId: remoteFan.id, label: 'Home Office' },
  });
  if (!locExists) {
    await prisma.savedLocation.create({
      data: { userId: remoteFan.id, label: 'Home Office', latitude: 24.72, longitude: 46.69, radiusMeters: 500, isDefault: true },
    });
  }
}

// ---------------------------------------------------------------------------
// Leaves: balances (ANNUAL 30 / SICK 30, mirroring LeavesService defaults)
// + ledger, and requests in every approval state so approvals are testable.
// LeaveRequest.type / LeaveBalance.leaveType use the DTO string codes
// ("ANNUAL", "SICK") exactly as leaves.service.ts does.
// ---------------------------------------------------------------------------
async function seedLeaves(ctx: BizCtx) {
  const year = new Date().getUTCFullYear();
  const dayMs = 86400000;
  const inDays = (n: number) => new Date(Date.now() + n * dayMs);
  const mgrOf = (key: string) =>
    ctx.users.get(ctx.biz.people.find((p) => p.key === key)!.managerKey!)!;
  const admin = ctx.users.get('admin')!;

  interface LeaveSpec {
    userKey: string;
    type: 'ANNUAL' | 'SICK';
    startIn: number; // days from today (negative = past)
    days: number;
    state: 'PENDING_MANAGER' | 'PENDING_HR' | 'APPROVED' | 'REJECTED';
    reason: string;
  }
  const specs: LeaveSpec[] = [
    { userKey: 'emp-01', type: 'ANNUAL', startIn: 10, days: 5, state: 'PENDING_MANAGER', reason: 'Family vacation (demo)' },
    { userKey: 'emp-04', type: 'SICK', startIn: 5, days: 2, state: 'PENDING_MANAGER', reason: 'Medical appointment and recovery (demo)' },
    { userKey: 'emp-02', type: 'ANNUAL', startIn: 14, days: 3, state: 'PENDING_HR', reason: 'Short family trip (demo)' },
    { userKey: 'emp-03', type: 'ANNUAL', startIn: -30, days: 4, state: 'APPROVED', reason: 'Annual vacation (demo)' },
    { userKey: 'emp-05', type: 'SICK', startIn: -7, days: 1, state: 'APPROVED', reason: 'Flu (demo)' },
    { userKey: 'emp-06', type: 'ANNUAL', startIn: 21, days: 6, state: 'REJECTED', reason: 'Long trip (demo)' },
  ];

  const usedAnnual = new Map<string, number>();
  const pendingAnnual = new Map<string, number>();
  const createdRequests = new Map<string, string>(); // spec index -> request id

  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    const u = ctx.users.get(s.userKey)!;
    const mgr = mgrOf(s.userKey);
    const startDate = inDays(s.startIn);
    startDate.setUTCHours(0, 0, 0, 0);
    const endDate = new Date(startDate.getTime() + (Math.ceil(s.days) - 1) * dayMs);

    if (s.type === 'ANNUAL') {
      if (s.state === 'APPROVED') usedAnnual.set(s.userKey, (usedAnnual.get(s.userKey) ?? 0) + s.days);
      if (s.state === 'PENDING_MANAGER' || s.state === 'PENDING_HR')
        pendingAnnual.set(s.userKey, (pendingAnnual.get(s.userKey) ?? 0) + s.days);
    }

    let req = await prisma.leaveRequest.findFirst({
      where: { userId: u.id, type: s.type, startDate },
    });
    if (!req) {
      const base = {
        workspaceId: ctx.workspaceId,
        userId: u.id,
        type: s.type,
        startDate,
        endDate,
        daysCount: s.days,
        reason: s.reason,
      };
      if (s.state === 'PENDING_MANAGER') {
        req = await prisma.leaveRequest.create({
          data: { ...base, status: 'PENDING_MANAGER', stage: LeaveStage.STAGE_1_MANAGER },
        });
      } else if (s.state === 'PENDING_HR') {
        req = await prisma.leaveRequest.create({
          data: {
            ...base,
            status: 'PENDING_HR',
            stage: LeaveStage.STAGE_2_HR,
            managerReviewedById: mgr.id,
            managerReviewedAt: inDays(-1),
            managerComments: 'Approved by manager — forwarding to HR (demo)',
          },
        });
      } else if (s.state === 'APPROVED') {
        req = await prisma.leaveRequest.create({
          data: {
            ...base,
            status: 'APPROVED',
            stage: LeaveStage.COMPLETED,
            managerReviewedById: mgr.id,
            managerReviewedAt: inDays(Math.min(s.startIn + 1, -2)),
            managerComments: 'Approved (demo)',
            hrReviewedById: admin.id,
            hrReviewedAt: inDays(Math.min(s.startIn + 2, -1)),
            hrComments: 'Approved (demo)',
            decidedById: admin.id,
            decidedAt: inDays(Math.min(s.startIn + 2, -1)),
          },
        });
      } else {
        req = await prisma.leaveRequest.create({
          data: {
            ...base,
            status: 'REJECTED',
            stage: LeaveStage.STAGE_1_MANAGER,
            managerReviewedById: mgr.id,
            managerReviewedAt: inDays(-1),
            managerComments: 'Rejected (demo)',
            rejectionReason: 'Peak-season coverage — please reschedule (demo)',
            decidedById: mgr.id,
            decidedAt: inDays(-1),
          },
        });
      }
    }
    createdRequests.set(String(i), req.id);
  }

  // Balances + accrual/usage ledger for every non-admin person.
  for (const person of ctx.biz.people) {
    if (person.key === 'admin') continue;
    const u = ctx.users.get(person.key)!;
    for (const quota of [
      { leaveType: 'ANNUAL', totalDays: 30 },
      { leaveType: 'SICK', totalDays: 30 },
    ]) {
      const used = quota.leaveType === 'ANNUAL' ? (usedAnnual.get(person.key) ?? 0) : 0;
      const pending = quota.leaveType === 'ANNUAL' ? (pendingAnnual.get(person.key) ?? 0) : 0;
      const balance = await prisma.leaveBalance.upsert({
        where: { userId_leaveType_year: { userId: u.id, leaveType: quota.leaveType, year } },
        update: { usedDays: used, pendingDays: pending, remainingDays: quota.totalDays - used },
        create: {
          workspaceId: ctx.workspaceId,
          userId: u.id,
          leaveType: quota.leaveType,
          totalDays: quota.totalDays,
          usedDays: used,
          pendingDays: pending,
          remainingDays: quota.totalDays - used,
          year,
        },
      });
      const accrual = await prisma.leaveBalanceLedger.findFirst({
        where: { balanceId: balance.id, entryType: LeaveLedgerEntryType.ACCRUAL },
      });
      if (!accrual) {
        await prisma.leaveBalanceLedger.create({
          data: {
            balanceId: balance.id,
            userId: u.id,
            leaveType: quota.leaveType,
            entryType: LeaveLedgerEntryType.ACCRUAL,
            amount: quota.totalDays,
            balanceBefore: 0,
            balanceAfter: quota.totalDays,
            reason: `${year} policy accrual grant (demo seed)`,
            createdById: admin.id,
          },
        });
      }
    }
  }

  // USAGE ledger rows for the approved ANNUAL request (emp-03, spec index 3).
  const approvedReqId = createdRequests.get('3');
  const emp03 = ctx.users.get('emp-03')!;
  if (approvedReqId) {
    const balance = await prisma.leaveBalance.findFirst({
      where: { userId: emp03.id, leaveType: 'ANNUAL', year },
    });
    if (balance) {
      const usage = await prisma.leaveBalanceLedger.findFirst({
        where: { requestId: approvedReqId, entryType: LeaveLedgerEntryType.USAGE },
      });
      if (!usage) {
        await prisma.leaveBalanceLedger.create({
          data: {
            balanceId: balance.id,
            userId: emp03.id,
            leaveType: 'ANNUAL',
            entryType: LeaveLedgerEntryType.USAGE,
            amount: -4,
            balanceBefore: 30,
            balanceAfter: 26,
            requestId: approvedReqId,
            reason: 'Approved annual leave (demo seed)',
            createdById: admin.id,
          },
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Payroll: ONE locked run for the previous month, payslip per person, WPS
// export row. Money math mirrors common/utils/gosi.util.ts (SA-2026.1):
// contributory = min(basic + housing, SAR 45,000); Saudi employee 9.75%,
// Saudi employer 11.75%, non-Saudi employer 2%. All amounts in halalas and
// internally consistent (gross − GOSI employee share = net).
// ---------------------------------------------------------------------------
async function seedPayroll(ctx: BizCtx): Promise<{ runId: string; period: string }> {
  const period = previousPeriod();
  const admin = ctx.users.get('admin')!;

  const payslipMath = (person: DemoPerson) => {
    const basicH = sarToHalalas(person.basic);
    const housingH = sarToHalalas(person.housing);
    const transportH = sarToHalalas(person.transport);
    const overtimeH =
      person.key === 'emp-03' ? Math.round((basicH / 240) * 1.5 * 4) : 0; // 4 overtime hours
    const grossH = basicH + housingH + transportH + overtimeH;
    const contributoryH = Math.min(basicH + housingH, 45000 * 100);
    const gosiEmpH = person.isSaudi ? Math.round(contributoryH * 0.0975) : 0;
    const gosiErH = Math.round(contributoryH * (person.isSaudi ? 0.1175 : 0.02));
    const deductionsH = gosiEmpH;
    return {
      basicH, housingH, transportH, overtimeH, grossH, contributoryH,
      gosiEmpH, gosiErH, deductionsH, netH: grossH - deductionsH,
    };
  };

  const totals = { basic: 0, housing: 0, transport: 0, overtime: 0, gross: 0, gosiEmp: 0, gosiEr: 0, net: 0 };
  for (const person of ctx.biz.people) {
    const m = payslipMath(person);
    totals.basic += m.basicH; totals.housing += m.housingH; totals.transport += m.transportH;
    totals.overtime += m.overtimeH; totals.gross += m.grossH;
    totals.gosiEmp += m.gosiEmpH; totals.gosiEr += m.gosiErH; totals.net += m.netH;
  }

  const runData = {
    status: PayrollRunStatus.LOCKED,
    currency: 'SAR',
    totalEmployees: ctx.biz.people.length,
    totalBasicHalalas: totals.basic,
    totalHousingHalalas: totals.housing,
    totalTransportHalalas: totals.transport,
    totalOvertimeHalalas: totals.overtime,
    totalAdjustmentsHalalas: 0,
    totalGrossHalalas: totals.gross,
    totalUnpaidLeaveHalalas: 0,
    totalGosiEmployeeHalalas: totals.gosiEmp,
    totalGosiEmployerHalalas: totals.gosiEr,
    totalNetHalalas: totals.net,
    gosiPolicyJson: {
      ruleVersion: 'SA-2026.1',
      gosi: { saudiEmployeeRate: 0.0975, saudiEmployerRate: 0.1175, nonSaudiEmployerRate: 0.02, wageCapSar: 45000 },
    },
    notes: 'Demo payroll run (seeded)',
    preparedById: admin.id,
    reviewedById: admin.id,
    reviewedAt: new Date(Date.now() - 20 * 86400000),
    lockedById: admin.id,
    lockedAt: new Date(Date.now() - 19 * 86400000),
  };
  const run = await prisma.payrollRun.upsert({
    where: { workspaceId_period: { workspaceId: ctx.workspaceId, period } },
    update: runData,
    create: { workspaceId: ctx.workspaceId, period, ...runData },
  });

  for (const person of ctx.biz.people) {
    const u = ctx.users.get(person.key)!;
    const m = payslipMath(person);
    const dbUser = await prisma.user.findUnique({
      where: { id: u.id },
      select: { nationalId: true, iqamaNumber: true, iban: true },
    });
    const idNumber = person.isSaudi ? dbUser?.nationalId : dbUser?.iqamaNumber;
    await prisma.payslip.upsert({
      where: { runId_userId: { runId: run.id, userId: u.id } },
      update: {},
      create: {
        runId: run.id,
        userId: u.id,
        period,
        employeeIdSnapshot: u.employeeId,
        employeeNameSnapshot: `${person.firstName} ${person.lastName}`,
        departmentSnapshot: person.department,
        jobTitleSnapshot: person.jobTitle,
        isSaudiSnapshot: person.isSaudi,
        nationalOrIqamaIdSnapshot: idNumber ?? null,
        ibanSnapshot: dbUser?.iban ?? null,
        basicSalaryHalalas: m.basicH,
        housingAllowanceHalalas: m.housingH,
        transportAllowanceHalalas: m.transportH,
        overtimeHalalas: m.overtimeH,
        adjustmentsHalalas: 0,
        grossSalaryHalalas: m.grossH,
        unpaidLeaveDays: 0,
        unpaidLeaveDeductionHalalas: 0,
        gosiContributoryHalalas: m.contributoryH,
        gosiEmployeeHalalas: m.gosiEmpH,
        gosiEmployerHalalas: m.gosiErH,
        totalDeductionsHalalas: m.deductionsH,
        netSalaryHalalas: m.netH,
        breakdownJson: { ruleVersion: 'SA-2026.1', reimbursementsHalalas: 0, demo: true },
      },
    });

    if (person.key === 'emp-03') {
      const adj = await prisma.payrollAdjustment.findFirst({
        where: { runId: run.id, userId: u.id },
      });
      if (!adj) {
        await prisma.payrollAdjustment.create({
          data: {
            runId: run.id,
            userId: u.id,
            period,
            amountHalalas: m.overtimeH,
            overtimeHours: 4,
            reason: 'Overtime — weekend stock count (demo)',
            createdById: admin.id,
          },
        });
      }
    }
  }

  // WPS export row with a real sha256 of a synthetic CSV body.
  const csvLines = ctx.biz.people.map((person) => {
    const u = ctx.users.get(person.key)!;
    const m = payslipMath(person);
    return `${u.employeeId},${m.netH}`;
  });
  const existingExport = await prisma.payrollWpsExport.findFirst({ where: { runId: run.id } });
  if (!existingExport) {
    await prisma.payrollWpsExport.create({
      data: {
        runId: run.id,
        period,
        rowCount: ctx.biz.people.length,
        totalNetHalalas: totals.net,
        csvSha256: sha256(csvLines.join('\n')),
        exportedById: admin.id,
      },
    });
  }

  return { runId: run.id, period };
}

// ---------------------------------------------------------------------------
// Claims in every state; the APPROVED one is linked to the locked run.
// ---------------------------------------------------------------------------
async function seedClaims(ctx: BizCtx, runId: string, runPeriod: string) {
  const admin = ctx.users.get('admin')!;
  const mgrOf = (key: string) =>
    ctx.users.get(ctx.biz.people.find((p) => p.key === key)!.managerKey!)!;
  const period = currentPeriod();

  interface ClaimSpec {
    userKey: string;
    category: ClaimCategory;
    amount: number; // halalas
    period: string;
    state: 'PENDING_MANAGER' | 'PENDING_HR' | 'APPROVED' | 'REJECTED';
    description: string;
    runId?: string;
  }
  const specs: ClaimSpec[] = [
    { userKey: 'emp-01', category: ClaimCategory.MEDICAL, amount: 45000, period, state: 'PENDING_MANAGER', description: 'Clinic visit and medication (demo)' },
    { userKey: 'emp-02', category: ClaimCategory.PETROL, amount: 30000, period, state: 'PENDING_HR', description: 'Fuel for client-site trips (demo)' },
    { userKey: 'emp-03', category: ClaimCategory.WIFI, amount: 19900, period: runPeriod, state: 'APPROVED', description: 'Home internet for remote work (demo)', runId },
    { userKey: 'emp-04', category: ClaimCategory.INSURANCE, amount: 120000, period, state: 'REJECTED', description: 'Vehicle insurance premium (demo)' },
  ];

  for (const s of specs) {
    const u = ctx.users.get(s.userKey)!;
    const mgr = mgrOf(s.userKey);
    const existing = await prisma.reimbursementClaim.findFirst({
      where: { userId: u.id, category: s.category, period: s.period, amountHalalas: s.amount },
    });
    if (existing) continue;
    const base = {
      workspaceId: ctx.workspaceId,
      userId: u.id,
      category: s.category,
      period: s.period,
      amountHalalas: s.amount,
      currency: 'SAR',
      description: s.description,
      receiptUrl: `https://demo.shiftly.test/receipts/${ctx.biz.slug}-${s.userKey}-${s.category.toLowerCase()}.pdf`,
      receiptFileName: `${s.category.toLowerCase()}-receipt.pdf`,
    };
    if (s.state === 'PENDING_MANAGER') {
      await prisma.reimbursementClaim.create({
        data: { ...base, status: ClaimStatus.PENDING_MANAGER, stage: ClaimStage.STAGE_1_MANAGER },
      });
    } else if (s.state === 'PENDING_HR') {
      await prisma.reimbursementClaim.create({
        data: {
          ...base,
          status: ClaimStatus.PENDING_HR,
          stage: ClaimStage.STAGE_2_HR,
          managerReviewedById: mgr.id,
          managerReviewedAt: new Date(Date.now() - 86400000),
          managerComments: 'Approved by manager (demo)',
        },
      });
    } else if (s.state === 'APPROVED') {
      await prisma.reimbursementClaim.create({
        data: {
          ...base,
          status: ClaimStatus.APPROVED,
          stage: ClaimStage.COMPLETED,
          managerReviewedById: mgr.id,
          managerReviewedAt: new Date(Date.now() - 10 * 86400000),
          managerComments: 'Approved (demo)',
          hrReviewedById: admin.id,
          hrReviewedAt: new Date(Date.now() - 9 * 86400000),
          hrComments: 'Approved — paid with payroll (demo)',
          payrollRunId: s.runId ?? null,
        },
      });
    } else {
      await prisma.reimbursementClaim.create({
        data: {
          ...base,
          status: ClaimStatus.REJECTED,
          stage: ClaimStage.STAGE_1_MANAGER,
          managerReviewedById: mgr.id,
          managerReviewedAt: new Date(Date.now() - 2 * 86400000),
          managerComments: 'Rejected — receipt does not match the claim period (demo)',
        },
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Documents: verified contract, an EXPIRED id (drives Phase C expiry
// alerts), a future-expiry id, a pending passport, medical insurance.
// ---------------------------------------------------------------------------
async function seedDocuments(ctx: BizCtx) {
  const admin = ctx.users.get('admin')!;
  interface DocSpec {
    userKey: string;
    type: DocumentType;
    title: string;
    status: DocumentVerificationStatus;
    expiry?: string;
    issued?: string;
  }
  const specs: DocSpec[] = [
    { userKey: 'emp-01', type: DocumentType.EMPLOYMENT_CONTRACT, title: 'Employment Contract', status: DocumentVerificationStatus.VERIFIED, issued: '2026-01-01' },
    { userKey: 'emp-01', type: DocumentType.NATIONAL_ID_IQAMA, title: 'National ID / Iqama', status: DocumentVerificationStatus.VERIFIED, issued: '2023-05-02', expiry: '2028-05-01' },
    { userKey: 'emp-02', type: DocumentType.PASSPORT, title: 'Passport', status: DocumentVerificationStatus.PENDING_VERIFICATION, issued: '2024-01-16', expiry: '2029-01-15' },
    { userKey: 'emp-03', type: DocumentType.NATIONAL_ID_IQAMA, title: 'National ID / Iqama', status: DocumentVerificationStatus.EXPIRED, issued: '2020-08-02', expiry: '2025-08-01' },
    { userKey: 'emp-03', type: DocumentType.MEDICAL_INSURANCE, title: 'Medical Insurance Card', status: DocumentVerificationStatus.VERIFIED, issued: '2026-01-01', expiry: '2026-12-31' },
    { userKey: 'admin', type: DocumentType.EMPLOYMENT_CONTRACT, title: 'Employment Contract', status: DocumentVerificationStatus.VERIFIED, issued: '2025-06-01' },
  ];
  for (const s of specs) {
    const u = ctx.users.get(s.userKey)!;
    const existing = await prisma.employeeDocument.findFirst({
      where: { userId: u.id, documentType: s.type },
    });
    if (existing) continue;
    const dbUser = await prisma.user.findUnique({
      where: { id: u.id },
      select: { nationalId: true, iqamaNumber: true },
    });
    await prisma.employeeDocument.create({
      data: {
        workspaceId: ctx.workspaceId,
        userId: u.id,
        documentType: s.type,
        title: s.title,
        documentNumber:
          s.type === DocumentType.NATIONAL_ID_IQAMA
            ? (dbUser?.nationalId ?? dbUser?.iqamaNumber ?? null)
            : null,
        fileUrl: `https://demo.shiftly.test/documents/${ctx.biz.slug}-${s.userKey}-${s.type.toLowerCase()}.pdf`,
        fileName: `${s.type.toLowerCase()}.pdf`,
        issuedDateIso: s.issued ?? null,
        expiryDateIso: s.expiry ?? null,
        status: s.status,
        verifiedById: s.status === DocumentVerificationStatus.VERIFIED ? admin.id : null,
        verifiedAt: s.status === DocumentVerificationStatus.VERIFIED ? new Date(Date.now() - 3 * 86400000) : null,
        uploadedById: admin.id,
      },
    });
  }
}

// ---------------------------------------------------------------------------
// Performance (Phase G): retail cycle sits in SELF_REVIEW with a couple of
// submitted self-reviews; logistics cycle is RELEASED with manager + final
// ratings so employees can see released results. Goals at all three levels
// and 360 feedback in REQUESTED + SUBMITTED states.
// ---------------------------------------------------------------------------
async function seedPerformance(ctx: BizCtx) {
  const admin = ctx.users.get('admin')!;
  const isRetail = ctx.biz.slug === 'demo-retail';
  const mgrOf = (key: string) =>
    ctx.users.get(ctx.biz.people.find((p) => p.key === key)!.managerKey!)!;

  let cycle = await prisma.performanceCycle.findFirst({
    where: { workspaceId: ctx.workspaceId, name: 'FY2026 Annual Review' },
  });
  if (!cycle) {
    cycle = await prisma.performanceCycle.create({
      data: {
        workspaceId: ctx.workspaceId,
        name: 'FY2026 Annual Review',
        periodStart: new Date(isRetail ? '2026-11-01T00:00:00.000Z' : '2026-01-01T00:00:00.000Z'),
        periodEnd: new Date(isRetail ? '2026-12-31T00:00:00.000Z' : '2026-06-30T00:00:00.000Z'),
        status: isRetail ? PerformanceCycleStatus.SELF_REVIEW : PerformanceCycleStatus.RELEASED,
        createdById: admin.id,
        releasedAt: isRetail ? null : new Date(Date.now() - 12 * 86400000),
      },
    });
  }

  // Snapshot-style evaluations for every non-admin member.
  const ratingFor = (idx: number, base: number) => 3 + ((idx + base) % 3); // 3..5
  let idx = 0;
  for (const person of ctx.biz.people) {
    if (person.key === 'admin') continue;
    idx += 1;
    const u = ctx.users.get(person.key)!;
    const mgr = mgrOf(person.key);
    const data = isRetail
      ? person.key === 'emp-01' || person.key === 'emp-02'
        ? {
            selfRating: person.key === 'emp-01' ? 4 : 5,
            selfComments: 'Self-review submitted (demo)',
            selfSubmittedAt: new Date(Date.now() - 86400000),
            managerId: mgr.id,
          }
        : { managerId: mgr.id }
      : {
          selfRating: ratingFor(idx, 0),
          selfComments: 'Self-review (demo)',
          selfSubmittedAt: new Date(Date.now() - 30 * 86400000),
          managerId: mgr.id,
          managerRating: ratingFor(idx, 1),
          managerComments: 'Manager review (demo)',
          managerSubmittedAt: new Date(Date.now() - 20 * 86400000),
          finalRating: ratingFor(idx, 1),
          finalComments: 'Calibrated final rating (demo)',
          calibratedById: admin.id,
          calibratedAt: new Date(Date.now() - 13 * 86400000),
        };
    await prisma.performanceEvaluation.upsert({
      where: { cycleId_userId: { cycleId: cycle.id, userId: u.id } },
      update: {},
      create: { workspaceId: ctx.workspaceId, cycleId: cycle.id, userId: u.id, ...data },
    });
  }

  // Goals: COMPANY → TEAM → INDIVIDUAL chain.
  const goalGuard = async (title: string) =>
    prisma.performanceGoal.findFirst({ where: { workspaceId: ctx.workspaceId, title } });
  let companyGoal = await goalGuard('Grow revenue 20% in FY2026');
  if (!companyGoal) {
    companyGoal = await prisma.performanceGoal.create({
      data: {
        workspaceId: ctx.workspaceId,
        cycleId: cycle.id,
        level: PerformanceGoalLevel.COMPANY,
        title: 'Grow revenue 20% in FY2026',
        description: 'Company-wide OKR (demo)',
        target: '20% revenue growth',
        targetValue: 20,
        currentValue: 12,
        unit: '%',
        period: '2026',
        status: PerformanceGoalStatus.ACTIVE,
        ownerUserId: admin.id,
        createdById: admin.id,
      },
    });
  }
  const teamTitle = isRetail ? 'Lift on-shelf availability to 98%' : 'Improve on-time delivery to 98%';
  let teamGoal = await goalGuard(teamTitle);
  if (!teamGoal) {
    teamGoal = await prisma.performanceGoal.create({
      data: {
        workspaceId: ctx.workspaceId,
        cycleId: cycle.id,
        level: PerformanceGoalLevel.TEAM,
        title: teamTitle,
        description: 'Operations team goal (demo)',
        target: '98%',
        targetValue: 98,
        currentValue: 91,
        unit: '%',
        period: '2026',
        status: PerformanceGoalStatus.ACTIVE,
        ownerUserId: ctx.users.get('mgr-ops')!.id,
        department: 'Operations',
        parentId: companyGoal.id,
        createdById: admin.id,
      },
    });
  }
  const emp01 = ctx.users.get('emp-01')!;
  if (!(await goalGuard('Complete advanced product training'))) {
    await prisma.performanceGoal.create({
      data: {
        workspaceId: ctx.workspaceId,
        cycleId: cycle.id,
        level: PerformanceGoalLevel.INDIVIDUAL,
        title: 'Complete advanced product training',
        description: 'Individual development goal (demo)',
        target: '4 modules',
        targetValue: 4,
        currentValue: 3,
        unit: 'modules',
        period: '2026',
        status: PerformanceGoalStatus.ACTIVE,
        ownerUserId: emp01.id,
        parentId: teamGoal.id,
        createdById: ctx.users.get('mgr-ops')!.id,
      },
    });
  }

  // 360 feedback: one REQUESTED, one SUBMITTED.
  const fbSpecs = isRetail
    ? [
        { subject: 'emp-01', reviewer: 'emp-02', requester: 'mgr-ops', status: PerformanceFeedbackStatus.REQUESTED, rating: null as number | null, comments: null as string | null },
        { subject: 'emp-01', reviewer: 'emp-03', requester: 'mgr-ops', status: PerformanceFeedbackStatus.SUBMITTED, rating: 5, comments: 'Great team player (demo 360)' },
      ]
    : [
        { subject: 'emp-04', reviewer: 'emp-05', requester: 'mgr-eng', status: PerformanceFeedbackStatus.SUBMITTED, rating: 4, comments: 'Strong technical delivery (demo 360)' },
        { subject: 'emp-04', reviewer: 'emp-06', requester: 'mgr-eng', status: PerformanceFeedbackStatus.REQUESTED, rating: null, comments: null },
      ];
  for (const f of fbSpecs) {
    const subject = ctx.users.get(f.subject)!;
    const reviewer = ctx.users.get(f.reviewer)!;
    await prisma.performanceFeedback.upsert({
      where: {
        cycleId_subjectUserId_reviewerUserId: {
          cycleId: cycle.id,
          subjectUserId: subject.id,
          reviewerUserId: reviewer.id,
        },
      },
      update: {},
      create: {
        workspaceId: ctx.workspaceId,
        cycleId: cycle.id,
        subjectUserId: subject.id,
        reviewerUserId: reviewer.id,
        requestedById: ctx.users.get(f.requester)!.id,
        status: f.status,
        rating: f.rating,
        comments: f.comments,
        submittedAt: f.status === PerformanceFeedbackStatus.SUBMITTED ? new Date(Date.now() - 2 * 86400000) : null,
      },
    });
  }
}

// ---------------------------------------------------------------------------
// Notifications so every inbox is non-empty (guarded by user + title).
// ---------------------------------------------------------------------------
async function seedNotifications(ctx: BizCtx) {
  const admin = ctx.users.get('admin')!;
  const isRetail = ctx.biz.slug === 'demo-retail';
  const notify = async (
    userKey: string,
    type: NotificationType,
    title: string,
    body: string,
    actorId?: string,
  ) => {
    const u = ctx.users.get(userKey)!;
    const existing = await prisma.notification.findFirst({ where: { userId: u.id, title } });
    if (existing) return;
    await prisma.notification.create({
      data: { userId: u.id, actorId: actorId ?? null, type, title, body, dataJson: { demo: true } },
    });
  };

  for (const person of ctx.biz.people) {
    await notify(person.key, NotificationType.SYSTEM, 'Welcome to your demo workspace', 'This workspace was seeded with demo data so every screen can be tested end-to-end.');
  }
  await notify('admin', NotificationType.LEAVE_REQUEST, 'New leave request awaiting HR', 'A leave request has passed manager review and is waiting for HR.', ctx.users.get('emp-02')!.id);
  await notify('mgr-ops', NotificationType.LEAVE_REQUEST, 'New leave request from your team', 'A direct report submitted a leave request for your review.', ctx.users.get('emp-01')!.id);
  await notify('emp-03', NotificationType.LEAVE_APPROVAL, 'Your leave was approved', 'Your annual leave request was approved. Enjoy your break!', admin.id);
  await notify('emp-06', NotificationType.LEAVE_REJECTION, 'Your leave request was rejected', 'Please check the reason and reschedule with your manager.', ctx.users.get(ctx.biz.people.find((p) => p.key === 'emp-06')!.managerKey!)!.id);
  if (isRetail) {
    await notify('emp-01', NotificationType.PERFORMANCE_CYCLE_OPENED, 'Self-review is open', 'The FY2026 Annual Review cycle is open — please submit your self-review.', admin.id);
  } else {
    await notify('emp-01', NotificationType.PERFORMANCE_RESULTS_RELEASED, 'Your review results are released', 'The FY2026 Annual Review results are now visible in Performance.', admin.id);
  }
}

// ---------------------------------------------------------------------------
// Misc: onboarding tasks for the newest joiner, one pending invite, a few
// outbox events (integrations admin view) and audit-log rows.
// ---------------------------------------------------------------------------
async function seedMisc(ctx: BizCtx) {
  const admin = ctx.users.get('admin')!;
  const joiner = ctx.users.get('emp-09')!;

  const tasks = [
    { title: 'Submit signed employment contract', status: 'COMPLETED' },
    { title: 'Collect ID / iqama copy', status: 'PENDING' },
    { title: 'IT equipment handover', status: 'PENDING' },
  ];
  for (const t of tasks) {
    const existing = await prisma.onboardingTask.findFirst({
      where: { userId: joiner.id, title: t.title },
    });
    if (!existing) {
      await prisma.onboardingTask.create({
        data: {
          workspaceId: ctx.workspaceId,
          userId: joiner.id,
          flow: 'ONBOARDING',
          title: t.title,
          category: 'HR',
          status: t.status,
          dueDate: new Date(Date.now() + 7 * 86400000),
          completedAt: t.status === 'COMPLETED' ? new Date(Date.now() - 2 * 86400000) : null,
          completedById: t.status === 'COMPLETED' ? admin.id : null,
        },
      });
    }
  }

  const tokenHash = sha256(`demo-invite-${ctx.biz.slug}`);
  await prisma.invite.upsert({
    where: { tokenHash },
    update: {},
    create: {
      workspaceId: ctx.workspaceId,
      email: `new.joiner@${ctx.biz.domain}`,
      role: MembershipRole.EMPLOYEE,
      jobTitle: 'Sales Associate',
      department: 'Sales',
      tokenHash,
      expiresAt: new Date(Date.now() + 30 * 86400000),
      invitedByMembershipId: ctx.users.get('admin')!.membershipId,
    },
  });

  const events: Array<{ provider: IntegrationProvider; type: string; status: IntegrationEventStatus }> = [
    { provider: IntegrationProvider.EMAIL, type: 'LEAVE_REQUEST', status: IntegrationEventStatus.DELIVERED },
    { provider: IntegrationProvider.PUSH, type: 'PERFORMANCE_CYCLE_OPENED', status: IntegrationEventStatus.DELIVERED },
    { provider: IntegrationProvider.EMAIL, type: 'PAYROLL_RUN_LOCKED', status: IntegrationEventStatus.PENDING },
  ];
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    await prisma.integrationOutboxEvent.upsert({
      where: { idempotencyKey: `demo-${ctx.biz.slug}-evt-${i + 1}` },
      update: {},
      create: {
        idempotencyKey: `demo-${ctx.biz.slug}-evt-${i + 1}`,
        provider: e.provider,
        eventType: e.type,
        resourceId: ctx.workspaceId,
        workspaceId: ctx.workspaceId,
        payloadJson: { workspaceId: ctx.workspaceId, demo: true, kind: e.type },
        status: e.status,
        attempts: e.status === IntegrationEventStatus.DELIVERED ? 1 : 0,
        deliveredAt: e.status === IntegrationEventStatus.DELIVERED ? new Date(Date.now() - 86400000) : null,
      },
    });
  }

  const auditRows: Array<{ action: string; resource: string; daysAgo: number }> = [
    { action: 'EMPLOYEE_CREATED', resource: 'User', daysAgo: 6 },
    { action: 'LEAVE_APPROVED', resource: 'LeaveRequest', daysAgo: 5 },
    { action: 'DOCUMENT_VERIFIED', resource: 'EmployeeDocument', daysAgo: 4 },
    { action: 'PAYROLL_LOCKED', resource: 'PayrollRun', daysAgo: 3 },
    { action: ctx.biz.slug === 'demo-retail' ? 'PERFORMANCE_CYCLE_ADVANCED' : 'PERFORMANCE_RESULTS_RELEASED', resource: 'PerformanceCycle', daysAgo: 2 },
  ];
  for (const row of auditRows) {
    const createdAt = new Date(Date.now() - row.daysAgo * 86400000);
    createdAt.setUTCHours(10, 15, 0, 0);
    const existing = await prisma.auditLog.findFirst({
      where: { workspaceId: ctx.workspaceId, action: row.action, createdAt },
    });
    if (!existing) {
      await prisma.auditLog.create({
        data: {
          workspaceId: ctx.workspaceId,
          actorUserId: admin.id,
          action: row.action,
          resource: row.resource,
          detailsJson: { demo: true, note: `Demo audit row — ${row.action}` },
          ipAddress: '127.0.0.1',
          createdAt,
        },
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  console.log('🌱 Shiftly DEMO seed — local database only');
  console.log(`   Database: ${DATABASE_URL.replace(/:[^:@/]+@/, ':****@')}`);
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);

  for (const biz of [RETAIL, LOGISTICS]) {
    console.log(`\n🏢 ${biz.name} (${biz.slug})`);
    const ctx = await seedCore(biz, passwordHash);
    await seedDevices(ctx);
    await seedAttendance(ctx);
    await seedLeaves(ctx);
    const { runId, period } = await seedPayroll(ctx);
    await seedClaims(ctx, runId, period);
    await seedDocuments(ctx);
    await seedPerformance(ctx);
    await seedNotifications(ctx);
    await seedMisc(ctx);
    console.log(`   ✓ core, devices, attendance, leaves, payroll (${period}), claims, documents, performance, notifications, misc`);
  }

  console.log('\n================ DEMO LOGINS (password for ALL: Password123!) ================');
  for (const biz of [RETAIL, LOGISTICS]) {
    console.log(`\n${biz.name} — workspace slug: ${biz.slug}`);
    for (const p of biz.people) {
      const email = p.emailOverride ?? `${p.firstName.toLowerCase()}.${p.lastName.toLowerCase()}@${biz.domain}`;
      console.log(`  ${p.role.padEnd(9)} ${`${p.firstName} ${p.lastName}`.padEnd(22)} ${email}`);
    }
  }
  console.log('\n✅ Demo seed complete. Platform admin (untouched): admin@shiftly.app');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
