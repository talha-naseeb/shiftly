import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetDatabase, testPrisma } from './utils/test-db';
import { createBranch, createUser, TEST_PASSWORD } from './utils/fixtures';

describe('Phase 14: Platform Super Admin Control Plane (e2e)', () => {
  let app: INestApplication;
  let platformAdmin: any;
  let branchRiyadh: any;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase();
    branchRiyadh = await createBranch(testPrisma, 'Riyadh HQ');
    platformAdmin = await createUser(testPrisma, {
      email: 'operator@shiftly.sa',
      employeeId: 'EMP-PLT1',
      role: 'SUPER_ADMIN',
      isPlatformAdmin: true,
      branchId: branchRiyadh.id,
    });
  });

  afterAll(async () => {
    await app.close();
    await testPrisma.$disconnect();
  });

  it('separates Platform Super Admin privileges from client workspace Owners and enforces suspension', async () => {
    const platformLogin = await request(app.getHttpServer())
      .post('/api/auth/admin/login')
      .send({ email: platformAdmin.email, password: TEST_PASSWORD })
      .expect(201);

    expect(platformLogin.body.user.isPlatformAdmin).toBe(true);
    const platformToken = platformLogin.body.accessToken as string;
    const operatorWorkspaceId = platformLogin.body.workspace.id as string;

    // Self-service business registration creates a tenant OWNER (UserRole.SUPER_ADMIN) with isPlatformAdmin=false.
    const clientReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        email: 'ceo@clientco.sa',
        password: TEST_PASSWORD,
        firstName: 'Nadia',
        lastName: 'Salem',
        workspaceType: 'BUSINESS',
        workspaceName: 'Client Co',
      })
      .expect(201);

    expect(clientReg.body.user.isPlatformAdmin).toBe(false);
    const clientToken = clientReg.body.accessToken as string;
    const clientWorkspaceId = clientReg.body.workspace.id as string;

    // Client OWNER cannot access platform control-plane endpoints or self-upgrade plan/seats.
    await request(app.getHttpServer())
      .get('/api/platform/workspaces')
      .set('Authorization', `Bearer ${clientToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/platform/workspaces/${clientWorkspaceId}`)
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ planCode: 'ENTERPRISE', seatsPurchased: 500 })
      .expect(403);

    await request(app.getHttpServer())
      .patch('/api/workspaces/current')
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ planCode: 'ENTERPRISE' })
      .expect(403);

    // Client OWNER can still update their own company profile settings.
    await request(app.getHttpServer())
      .patch('/api/workspaces/current')
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ name: 'Client Co Arabia' })
      .expect(200);

    // Platform operator lists all tenants and upgrades Client Co to BUSINESS_GROWTH (40 seats).
    const listRes = await request(app.getHttpServer())
      .get('/api/platform/workspaces')
      .query({ search: 'Client Co' })
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);

    expect(listRes.body).toHaveLength(1);
    expect(listRes.body[0].id).toBe(clientWorkspaceId);

    const upgradeRes = await request(app.getHttpServer())
      .patch(`/api/platform/workspaces/${clientWorkspaceId}`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({ planCode: 'BUSINESS_GROWTH', seatsPurchased: 40 })
      .expect(200);

    expect(upgradeRes.body.workspace.planCode).toBe('BUSINESS_GROWTH');
    expect(upgradeRes.body.seats.seatsPurchased).toBe(40);
    expect(upgradeRes.body.entitlements.payroll).toBe(true);

    // Operator cannot suspend their own currently active session workspace.
    await request(app.getHttpServer())
      .patch(`/api/platform/workspaces/${operatorWorkspaceId}`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({ status: 'SUSPENDED' })
      .expect(400);

    // Suspending Client Co immediately invalidates client's existing token and blocks fresh login.
    await request(app.getHttpServer())
      .patch(`/api/platform/workspaces/${clientWorkspaceId}`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({ status: 'SUSPENDED' })
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/workspaces/current')
      .set('Authorization', `Bearer ${clientToken}`)
      .expect(401);

    await request(app.getHttpServer())
      .post('/api/auth/admin/login')
      .send({ email: 'ceo@clientco.sa', password: TEST_PASSWORD })
      .expect(403);

    // Reactivating restores access.
    await request(app.getHttpServer())
      .patch(`/api/platform/workspaces/${clientWorkspaceId}`)
      .set('Authorization', `Bearer ${platformToken}`)
      .send({ status: 'ACTIVE' })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/auth/admin/login')
      .send({ email: 'ceo@clientco.sa', password: TEST_PASSWORD })
      .expect(201);
  });
});
