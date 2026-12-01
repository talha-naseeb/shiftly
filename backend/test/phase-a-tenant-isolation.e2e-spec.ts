import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetDatabase, testPrisma } from './utils/test-db';
import {
  createBranch,
  createUser,
  ensureDefaultWorkspace,
  TEST_PASSWORD,
} from './utils/fixtures';

const LIST_ROUTES = [
  '/api/attendance/today',
  '/api/attendance/remote-requests/mine',
  '/api/attendance/remote-requests/pending',
  '/api/attendance/exceptions',
  '/api/attendance/my-history',
  '/api/attendance/team',
  '/api/attendance/all',
  '/api/attendance/shifts',
  '/api/audit-logs',
  '/api/audit-logs/http',
  '/api/auth/me',
  '/api/auth/roles-info',
  '/api/branches',
  '/api/branches/admin',
  '/api/claims/policies',
  '/api/claims/my',
  '/api/claims/pending',
  '/api/claims/admin',
  '/api/directory/whos-off',
  '/api/documents/my',
  '/api/documents/admin',
  '/api/documents/expiring',
  '/api/employees',
  '/api/employees/admin',
  '/api/employees/checklist',
  '/api/integrations/status',
  '/api/integrations/admin/configs',
  '/api/integrations/admin/outbox',
  '/api/leaves/balances',
  '/api/leaves/ledger',
  '/api/leaves/my-requests',
  '/api/leaves/pending',
  '/api/leaves/admin',
  '/api/notifications',
  '/api/notifications/my',
  '/api/payroll/my-payslip',
  '/api/payroll/my-payslips',
  '/api/payroll/summary',
  '/api/payroll/runs',
  '/api/payroll/wps-export',
  '/api/workspaces/current',
  '/api/workspaces/current/members',
  '/api/workspaces/current/invites',
  '/api/workspaces/current/sso',
];

const DETAIL_ROUTES = [
  '/api/branches/$branchA',
  '/api/claims/$claimA',
  '/api/documents/$documentA',
  '/api/documents/user/$employeeA',
  '/api/employees/$employeeA',
  '/api/employees/$employeeA/changes',
  '/api/employees/$employeeA/pending-approvals',
  '/api/employees/$employeeA/checklist',
  '/api/payroll/runs/$payrollRunA',
  '/api/payroll/runs/$payrollRunA/anomalies',
  '/api/payroll/eosb/$employeeA',
];

// Tenant B attempting to mutate tenant-A rows. 400/422 counts as "not proven"
// rather than a pass, so a guard that stops firing cannot hide behind a DTO.
const WRITE_ROUTES: Array<{
  method: 'patch' | 'post' | 'delete';
  path: string;
  body?: Record<string, unknown>;
}> = [
  { method: 'patch', path: '/api/branches/$branchA', body: { name: 'hijacked' } },
  { method: 'delete', path: '/api/branches/$branchA' },
  { method: 'patch', path: '/api/employees/$employeeA', body: { department: 'Stolen' } },
  {
    method: 'post',
    path: '/api/employees/$employeeA/deactivate',
    body: { reason: 'cross-tenant-attempt' },
  },
  { method: 'post', path: '/api/employees/$employeeA/reset-password', body: {} },
  {
    method: 'patch',
    path: '/api/employees/$employeeA/checklist/$taskA',
    body: { status: 'DONE' },
  },
  { method: 'patch', path: '/api/claims/$claimA/cancel', body: { reason: 'stolen' } },
  { method: 'patch', path: '/api/claims/$claimA/decision', body: { decision: 'APPROVED' } },
  { method: 'patch', path: '/api/documents/$documentA/verify', body: { status: 'VERIFIED' } },
  { method: 'patch', path: '/api/leaves/$leaveA/cancel', body: { reason: 'stolen' } },
  { method: 'patch', path: '/api/leaves/$leaveA/decision', body: { decision: 'APPROVED' } },
  {
    method: 'patch',
    path: '/api/leaves/$leaveA/dates',
    body: { startDate: '2027-01-01', endDate: '2027-01-02' },
  },
  { method: 'post', path: '/api/payroll/runs/$payrollRunA/lock', body: {} },
  { method: 'post', path: '/api/payroll/runs/$payrollRunA/review', body: {} },
  { method: 'post', path: '/api/workspaces/$workspaceA/switch', body: {} },
  {
    method: 'post',
    path: '/api/workspaces/$workspaceA/convert-business',
    body: { name: 'Stolen', planCode: 'BUSINESS_GROWTH', seatsPurchased: 5 },
  },
  { method: 'patch', path: '/api/platform/workspaces/$workspaceA', body: { status: 'SUSPENDED' } },
];

describe('Phase A: cross-tenant isolation probe (e2e)', () => {
  let app: INestApplication;
  let rivalToken: string;
  let ownedIds: string[];
  let idsByName: Record<string, string>;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
    await testPrisma.$disconnect();
  });

  beforeEach(async () => {
    await resetDatabase();

    // Tenant A is the shared default workspace that fixture users join.
    const workspaceA = await ensureDefaultWorkspace(testPrisma);
    const branchA = await createBranch(testPrisma, 'Riyadh HQ');
    const adminA = await createUser(testPrisma, {
      email: 'hr@macquires.sa',
      employeeId: 'EMP-A-ADMIN',
      role: 'HR_ADMIN',
      branchId: branchA.id,
    });
    const employeeA = await createUser(testPrisma, {
      email: 'dev@macquires.sa',
      employeeId: 'EMP-A-DEV',
      role: 'EMPLOYEE',
      branchId: branchA.id,
    });

    const dayA = await testPrisma.attendanceDay.create({
      data: { workspaceId: workspaceA.id, userId: employeeA.id, dateIso: '2026-11-27' },
    });
    const recordA = await testPrisma.attendanceRecord.create({
      data: {
        workspaceId: workspaceA.id,
        userId: employeeA.id,
        dayId: dayA.id,
        branchId: branchA.id,
        dateIso: '2026-11-27',
        latitude: 24.7136,
        longitude: 46.6753,
        accuracyMeters: 12,
      },
    });
    const leaveA = await testPrisma.leaveRequest.create({
      data: {
        workspaceId: workspaceA.id,
        userId: employeeA.id,
        startDate: new Date('2026-12-01T00:00:00Z'),
        endDate: new Date('2026-12-03T00:00:00Z'),
        reason: 'family-trip',
      },
    });
    await testPrisma.leaveBalance.create({
      data: {
        workspaceId: workspaceA.id,
        userId: employeeA.id,
        leaveType: 'ANNUAL',
        totalDays: 21,
      },
    });
    const payrollRunA = await testPrisma.payrollRun.create({
      data: { workspaceId: workspaceA.id, period: '2026-11' },
    });
    await testPrisma.reimbursementPolicy.create({
      data: {
        workspaceId: workspaceA.id,
        category: 'MEDICAL',
        monthlyCapHalalas: 50000,
        annualCapHalalas: 400000,
      },
    });
    const claimA = await testPrisma.reimbursementClaim.create({
      data: {
        workspaceId: workspaceA.id,
        userId: employeeA.id,
        category: 'PETROL',
        period: '2026-11',
        amountHalalas: 15000,
        description: 'fuel-october',
        receiptUrl: 'https://files.macquires.sa/receipt-a.pdf',
        payrollRunId: payrollRunA.id,
      },
    });
    const documentA = await testPrisma.employeeDocument.create({
      data: {
        workspaceId: workspaceA.id,
        userId: employeeA.id,
        documentType: 'PASSPORT',
        title: 'passport-a',
        fileUrl: 'https://files.macquires.sa/passport-a.pdf',
        expiryDateIso: '2027-04-01',
      },
    });
    await testPrisma.companyHoliday.create({
      data: { workspaceId: workspaceA.id, name: 'found-day-a', dateIso: '2026-09-23' },
    });
    await testPrisma.auditLog.create({
      data: {
        workspaceId: workspaceA.id,
        actorUserId: adminA.id,
        action: 'GEOFENCE_BREACH_DETECTED',
        resource: 'AttendanceRecord',
      },
    });
    const shiftA = await testPrisma.shift.create({
      data: { workspaceId: workspaceA.id, name: 'morning-a' },
    });
    await testPrisma.shiftAssignment.create({
      data: { workspaceId: workspaceA.id, userId: employeeA.id, shiftId: shiftA.id },
    });
    const taskA = await testPrisma.onboardingTask.create({
      data: { workspaceId: workspaceA.id, userId: employeeA.id, title: 'badge-a' },
    });
    await testPrisma.integrationConfig.create({
      data: { workspaceId: workspaceA.id, provider: 'TEAMS', webhookUrl: 'https://a.invalid/hook' },
    });
    await testPrisma.invite.create({
      data: {
        workspaceId: workspaceA.id,
        email: 'pending@macquires.sa',
        tokenHash: 'invite-hash-a',
        expiresAt: new Date('2026-12-31T00:00:00Z'),
      },
    });

    idsByName = {
      workspaceA: workspaceA.id,
      branchA: branchA.id,
      adminA: adminA.id,
      employeeA: employeeA.id,
      attendanceDayA: dayA.id,
      attendanceRecordA: recordA.id,
      leaveA: leaveA.id,
      payrollRunA: payrollRunA.id,
      claimA: claimA.id,
      documentA: documentA.id,
      shiftA: shiftA.id,
      taskA: taskA.id,
    };

    const membershipsA = await testPrisma.membership.findMany({
      where: { workspaceId: workspaceA.id },
      select: { id: true },
    });
    const invitesA = await testPrisma.invite.findMany({
      where: { workspaceId: workspaceA.id },
      select: { id: true },
    });
    ownedIds = [
      ...Object.values(idsByName),
      ...membershipsA.map((row) => row.id),
      ...invitesA.map((row) => row.id),
    ];

    // Tenant B is a separate BUSINESS workspace created through registration.
    const registerRes = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        email: 'owner@rival.sa',
        password: TEST_PASSWORD,
        firstName: 'Rival',
        lastName: 'Owner',
        workspaceType: 'BUSINESS',
        workspaceName: 'Rival Co',
      })
      .expect(201);

    expect(registerRes.body.workspace.id).not.toBe(workspaceA.id);
    rivalToken = registerRes.body.accessToken as string;
  });

  it('never exposes a tenant-A identifier on any list endpoint when read as tenant B', async () => {
    let readable = 0;
    const leaks: string[] = [];

    for (const path of LIST_ROUTES) {
      const res = await request(app.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${rivalToken}`);

      expect([200, 201, 204, 400, 403, 404]).toContain(res.status);
      if (res.status === 200 || res.status === 201) readable += 1;

      const payload = `${res.text ?? ''}`;
      const hit = ownedIds.filter((id) => payload.includes(id));
      if (hit.length > 0) leaks.push(`${path} -> ${hit.join(', ')}`);
    }

    // Guard against a vacuous pass where every probe is rejected before reading.
    expect(readable).toBeGreaterThanOrEqual(25);
    expect(leaks).toEqual([]);
  });

  it('denies tenant B direct access to every tenant-A resource by id', async () => {
    const failures: string[] = [];

    for (const template of DETAIL_ROUTES) {
      const path = template.replace(/\$(\w+)/g, (_, key) => idsByName[key]);
      const res = await request(app.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${rivalToken}`);

      if (![403, 404].includes(res.status)) {
        const body = res.text ?? '';
        const leaked = ownedIds.filter((id) => body.includes(id)).length;
        failures.push(
          `${path} -> HTTP ${res.status}${leaked ? ` (${leaked} tenant-A ids in body)` : ''}`,
        );
      }
    }

    expect(failures).toEqual([]);
  });

  it('refuses every tenant-B mutation against a tenant-A resource', async () => {
    const notBlocked: string[] = [];
    const unproven: string[] = [];

    for (const route of WRITE_ROUTES) {
      const path = route.path.replace(/\$(\w+)/g, (_, key) => idsByName[key]);
      const call = request(app.getHttpServer())
        [route.method](path)
        .set('Authorization', `Bearer ${rivalToken}`);
      const res = route.body ? await call.send(route.body) : await call;

      if (![403, 404].includes(res.status)) {
        const bucket = res.status < 500 && res.status >= 400 ? unproven : notBlocked;
        bucket.push(`${route.method.toUpperCase()} ${path} -> ${res.status}`);
      }
    }

    expect(notBlocked).toEqual([]);

    const [branch, employee, claim] = await Promise.all([
      testPrisma.branch.findUnique({ where: { id: idsByName.branchA } }),
      testPrisma.user.findUnique({ where: { id: idsByName.employeeA } }),
      testPrisma.reimbursementClaim.findUnique({ where: { id: idsByName.claimA } }),
    ]);
    expect(branch?.name).toBe('Riyadh HQ');
    expect(employee?.department).toBe('Engineering');
    expect(employee?.isActive).toBe(true);
    expect(claim?.status).toBe('PENDING_MANAGER');

    // Most probes must reach the tenant guard, not just fail DTO validation.
    expect(WRITE_ROUTES.length - unproven.length).toBeGreaterThanOrEqual(10);
  });

  it('keeps the same endpoints readable for tenant A', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'hr@macquires.sa', password: TEST_PASSWORD })
      .expect(201);
    const token = loginRes.body.accessToken as string;
    expect(loginRes.body.workspace.id).toBe(idsByName.workspaceA);

    const [employees, branches, runs, invites] = await Promise.all([
      request(app.getHttpServer())
        .get('/api/employees/admin')
        .set('Authorization', `Bearer ${token}`),
      request(app.getHttpServer())
        .get('/api/branches/admin')
        .set('Authorization', `Bearer ${token}`),
      request(app.getHttpServer())
        .get('/api/payroll/runs')
        .set('Authorization', `Bearer ${token}`),
      request(app.getHttpServer())
        .get('/api/workspaces/current/invites')
        .set('Authorization', `Bearer ${token}`),
    ]);

    expect(employees.status).toBe(200);
    expect(JSON.stringify(employees.body)).toContain(idsByName.employeeA);
    expect(JSON.stringify(branches.body)).toContain(idsByName.branchA);
    expect(JSON.stringify(runs.body)).toContain(idsByName.payrollRunA);
    expect(JSON.stringify(invites.body)).toContain('pending@macquires.sa');
  });
});
