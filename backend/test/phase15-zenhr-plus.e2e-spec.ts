import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetDatabase, testPrisma } from './utils/test-db';
import { createBranch, createUser, TEST_PASSWORD } from './utils/fixtures';

describe('Phase 15: Enterprise Hardening, Shifts, EOSB, Checklists, Anomaly Guard & Copilot (e2e)', () => {
  let app: INestApplication;
  let hrAdmin: any;
  let branchRiyadh: any;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase();
    branchRiyadh = await createBranch(testPrisma, 'Riyadh HQ');
    hrAdmin = await createUser(testPrisma, {
      email: 'hr-p15@shiftly.sa',
      employeeId: 'EMP-P15-HR',
      role: 'HR_ADMIN',
      branchId: branchRiyadh.id,
    });
  });

  afterAll(async () => {
    await app.close();
    await testPrisma.$disconnect();
  });

  it('exercises seat limits, checklists, shifts, KSA/UAE EOSB, payroll anomalies, and Copilot', async () => {
    const regRes = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        workspaceType: 'BUSINESS',
        workspaceName: 'ZenHR Killer Co',
        email: 'owner-p15@shiftly.sa',
        password: TEST_PASSWORD,
        firstName: 'Owner',
        lastName: 'User',
      })
      .expect(201);
    const token = regRes.body.accessToken;
    const workspaceId = regRes.body.workspace.id;

    // 1. Set seat limit to 2 (HR + 1 new hire allowed, 2nd blocked)
    await testPrisma.subscription.update({
      where: { workspaceId },
      data: { seatsPurchased: 2 },
    });

    const emp1Res = await request(app.getHttpServer())
      .post('/api/employees')
      .set('Authorization', `Bearer ${token}`)
      .send({
        employeeId: 'EMP-P15-01',
        email: 'emp1-p15@shiftly.sa',
        firstName: 'Tariq',
        lastName: 'Ali',
        role: 'EMPLOYEE',
        jobTitle: 'Analyst',
        department: 'Finance',
        isSaudi: true,
        basicSalarySar: 8000,
        branchId: branchRiyadh.id,
      })
      .expect(201);
    const emp1Id = emp1Res.body.employee.id;

    // 2nd hire should hit PLAN_SEAT_LIMIT
    const blockedRes = await request(app.getHttpServer())
      .post('/api/employees')
      .set('Authorization', `Bearer ${token}`)
      .send({
        employeeId: 'EMP-P15-02',
        email: 'emp2-p15@shiftly.sa',
        firstName: 'Nadia',
        lastName: 'Omar',
        role: 'EMPLOYEE',
        jobTitle: 'Analyst',
        department: 'Finance',
        isSaudi: false,
        basicSalarySar: 7000,
        branchId: branchRiyadh.id,
      })
      .expect(403);
    expect(blockedRes.body.code).toBe('PLAN_SEAT_LIMIT');

    // 2. Onboarding checklist auto-seeded and toggleable
    const checklistRes = await request(app.getHttpServer())
      .get(`/api/employees/${emp1Id}/checklist`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(checklistRes.body.length).toBeGreaterThanOrEqual(3);
    const firstTaskId = checklistRes.body[0].id;

    const toggled = await request(app.getHttpServer())
      .patch(`/api/employees/${emp1Id}/checklist/${firstTaskId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'DONE' })
      .expect(200);
    expect(toggled.body.status).toBe('DONE');

    // 3. Shifts create & assign
    const shiftRes = await request(app.getHttpServer())
      .post('/api/attendance/shifts')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Morning Core', startTime: '08:30', endTime: '16:30', isDefault: true })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/attendance/shifts/assign')
      .set('Authorization', `Bearer ${token}`)
      .send({ userId: emp1Id, shiftId: shiftRes.body.id })
      .expect(201);

    const shiftsList = await request(app.getHttpServer())
      .get('/api/attendance/shifts')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(shiftsList.body.some((s: any) => s.name === 'Morning Core')).toBe(true);

    // 4. KSA & UAE EOSB calculation
    const ksaEosb = await request(app.getHttpServer())
      .post('/api/payroll/eosb/calculate')
      .set('Authorization', `Bearer ${token}`)
      .send({
        country: 'SA',
        terminationType: 'TERMINATION',
        basicSalary: 8000,
        totalMonthlyWage: 10000,
        yearsOfService: 7,
      })
      .expect(201);
    expect(ksaEosb.body.payableAward).toBe(45000);

    const uaeEosb = await request(app.getHttpServer())
      .post('/api/payroll/eosb/calculate')
      .set('Authorization', `Bearer ${token}`)
      .send({
        country: 'AE',
        terminationType: 'RESIGNATION',
        basicSalary: 9000,
        totalMonthlyWage: 12000,
        yearsOfService: 6,
      })
      .expect(201);
    expect(uaeEosb.body.payableAward).toBe(40500);

    // 5. Payroll run & anomaly audit
    const runRes = await request(app.getHttpServer())
      .post('/api/payroll/runs')
      .set('Authorization', `Bearer ${token}`)
      .send({ period: '2026-11' })
      .expect(201);

    const anomalyRes = await request(app.getHttpServer())
      .get(`/api/payroll/runs/${runRes.body.id}/anomalies`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(anomalyRes.body.period).toBe('2026-11');
    expect(Array.isArray(anomalyRes.body.anomalies)).toBe(true);

    // 6. Copilot
    const copilotRes = await request(app.getHttpServer())
      .post('/api/copilot/ask')
      .set('Authorization', `Bearer ${token}`)
      .send({ question: 'How many pending approvals do I have?' })
      .expect(201);
    expect(copilotRes.body.intent).toBe('PENDING_APPROVALS');

    // 7. DTO validation rejects malformed Shift & EOSB payloads with 400
    await request(app.getHttpServer())
      .post('/api/attendance/shifts')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: '', startTime: 'bad-time' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/payroll/eosb/calculate')
      .set('Authorization', `Bearer ${token}`)
      .send({
        country: 'US',
        terminationType: 'TERMINATION',
        basicSalary: -100,
        totalMonthlyWage: 1000,
        yearsOfService: 1,
      })
      .expect(400);
  });
});
