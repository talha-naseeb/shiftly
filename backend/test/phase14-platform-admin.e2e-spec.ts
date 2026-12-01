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

  it('enforces PlatformAdminGuard on workspace creation, SSO, and backfill while keeping Client Admin Company & Team endpoints accessible', async () => {
    const platformLogin = await request(app.getHttpServer())
      .post('/api/auth/admin/login')
      .send({ email: platformAdmin.email, password: TEST_PASSWORD })
      .expect(201);
    const platformToken = platformLogin.body.accessToken as string;

    // Non-platform-admin Client OWNER via self-service business signup
    const clientReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        email: 'owner@clientco.sa',
        password: TEST_PASSWORD,
        firstName: 'Nadia',
        lastName: 'Salem',
        workspaceType: 'BUSINESS',
        workspaceName: 'Client Co',
      })
      .expect(201);
    expect(clientReg.body.user.isPlatformAdmin).toBe(false);
    const clientOwnerToken = clientReg.body.accessToken as string;
    const clientWorkspaceId = clientReg.body.workspace.id as string;

    // Non-platform-admin Client HR_ADMIN attached directly to Client Co
    const hrUser = await createUser(testPrisma, {
      email: 'hr@clientco.sa',
      employeeId: 'EMP-HR1',
      role: 'HR_ADMIN',
      isPlatformAdmin: false,
      branchId: branchRiyadh.id,
    });
    const hrMembership = await testPrisma.membership.create({
      data: {
        workspaceId: clientWorkspaceId,
        userId: hrUser.id,
        role: 'HR_ADMIN',
        status: 'ACTIVE',
        employeeId: hrUser.employeeId,
        jobTitle: 'HR Manager',
        department: 'People',
      },
    });
    const hrLogin = await request(app.getHttpServer())
      .post('/api/auth/admin/login')
      .send({ email: hrUser.email, password: TEST_PASSWORD })
      .expect(201);
    expect(hrLogin.body.user.isPlatformAdmin).toBe(false);
    expect(hrLogin.body.membership.role).toBe('HR_ADMIN');
    const clientHrToken = hrLogin.body.accessToken as string;

    // Both Client OWNER and Client HR_ADMIN receive 403 on all 5 platform-restricted workspace endpoints
    for (const nonPlatformToken of [clientOwnerToken, clientHrToken]) {
      const createRes = await request(app.getHttpServer())
        .post('/api/workspaces')
        .set('Authorization', `Bearer ${nonPlatformToken}`)
        .send({ type: 'BUSINESS', name: 'Blocked Workspace' })
        .expect(403);
      expect(createRes.body.message).toBe('Platform operator privileges are required.');

      const getSsoRes = await request(app.getHttpServer())
        .get('/api/workspaces/current/sso')
        .set('Authorization', `Bearer ${nonPlatformToken}`)
        .expect(403);
      expect(getSsoRes.body.message).toBe('Platform operator privileges are required.');

      const putSsoRes = await request(app.getHttpServer())
        .put('/api/workspaces/current/sso')
        .set('Authorization', `Bearer ${nonPlatformToken}`)
        .send({
          provider: 'MICROSOFT',
          domain: 'clientco.sa',
          status: 'VERIFIED',
        })
        .expect(403);
      expect(putSsoRes.body.message).toBe('Platform operator privileges are required.');

      const mappingsRes = await request(app.getHttpServer())
        .put('/api/workspaces/current/sso/group-mappings')
        .set('Authorization', `Bearer ${nonPlatformToken}`)
        .send({
          mappings: [
            {
              providerGroupId: 'grp-mgr',
              providerGroupName: 'Managers',
              role: 'MANAGER',
            },
          ],
        })
        .expect(403);
      expect(mappingsRes.body.message).toBe('Platform operator privileges are required.');

      const backfillRes = await request(app.getHttpServer())
        .post('/api/workspaces/backfill')
        .set('Authorization', `Bearer ${nonPlatformToken}`)
        .expect(403);
      expect(backfillRes.body.message).toBe('Platform operator privileges are required.');
    }

    // Platform Admin (isPlatformAdmin: true) succeeds on all 5 platform-restricted workspace endpoints
    const backfillRes = await request(app.getHttpServer())
      .post('/api/workspaces/backfill')
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(201);
    expect(backfillRes.body.slug).toBe('macquires');

    const createWorkspaceRes = await request(app.getHttpServer())
      .post('/api/workspaces')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        type: 'BUSINESS',
        name: 'Provisioned Tenant',
        planCode: 'BUSINESS_GROWTH',
      })
      .expect(201);
    expect(createWorkspaceRes.body.workspace.type).toBe('BUSINESS');

    const putSsoRes = await request(app.getHttpServer())
      .put('/api/workspaces/current/sso')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        provider: 'MICROSOFT',
        domain: 'macquires.sa',
        tenantId: 'tenant-macq-1',
        clientId: 'client-macq-1',
        clientSecret: 'platform-secret-4321',
        enforced: false,
        autoProvision: true,
        defaultRole: 'EMPLOYEE',
        status: 'VERIFIED',
      })
      .expect(200);
    expect(putSsoRes.body.provider).toBe('MICROSOFT');

    const getSsoRes = await request(app.getHttpServer())
      .get('/api/workspaces/current/sso')
      .set('Authorization', `Bearer ${platformToken}`)
      .expect(200);
    expect(getSsoRes.body.connection.clientSecretMasked).toContain('4321');
    expect(getSsoRes.body.connection.clientSecretMasked).not.toContain('platform-secret');

    const mappingsRes = await request(app.getHttpServer())
      .put('/api/workspaces/current/sso/group-mappings')
      .set('Authorization', `Bearer ${platformToken}`)
      .send({
        mappings: [
          {
            providerGroupId: 'grp-mgr',
            providerGroupName: 'Managers',
            role: 'MANAGER',
          },
        ],
      })
      .expect(200);
    expect(mappingsRes.body).toHaveLength(1);
    expect(mappingsRes.body[0].role).toBe('MANAGER');

    // Client Admin (OWNER & HR_ADMIN) retain access to Company & Team endpoints
    for (const clientToken of [clientOwnerToken, clientHrToken]) {
      await request(app.getHttpServer())
        .get('/api/workspaces')
        .set('Authorization', `Bearer ${clientToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .get('/api/workspaces/current')
        .set('Authorization', `Bearer ${clientToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .get('/api/workspaces/current/members')
        .set('Authorization', `Bearer ${clientToken}`)
        .expect(200);

      await request(app.getHttpServer())
        .get('/api/workspaces/current/invites')
        .set('Authorization', `Bearer ${clientToken}`)
        .expect(200);
    }

    await request(app.getHttpServer())
      .patch('/api/workspaces/current')
      .set('Authorization', `Bearer ${clientOwnerToken}`)
      .send({ name: 'Client Co Ltd' })
      .expect(200);

    await request(app.getHttpServer())
      .patch('/api/workspaces/current')
      .set('Authorization', `Bearer ${clientHrToken}`)
      .send({ timezone: 'Asia/Riyadh' })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/workspaces/current/members/${hrMembership.id}`)
      .set('Authorization', `Bearer ${clientOwnerToken}`)
      .send({ jobTitle: 'HR Director' })
      .expect(200);

    const ownerInviteRes = await request(app.getHttpServer())
      .post('/api/workspaces/current/invites')
      .set('Authorization', `Bearer ${clientOwnerToken}`)
      .send({ email: 'hire@clientco.sa', role: 'EMPLOYEE' })
      .expect(201);

    await request(app.getHttpServer())
      .post('/api/workspaces/current/invites')
      .set('Authorization', `Bearer ${clientHrToken}`)
      .send({ email: 'mgr@clientco.sa', role: 'MANAGER' })
      .expect(201);

    await request(app.getHttpServer())
      .delete(`/api/workspaces/current/invites/${ownerInviteRes.body.invite.id}`)
      .set('Authorization', `Bearer ${clientOwnerToken}`)
      .expect(200);
  });

  it('prevents non-platform PERSONAL owners from self-allocating Growth/Enterprise plans or >10 seats via convert-business', async () => {
    const personalReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        email: 'founder@personal.sa',
        password: TEST_PASSWORD,
        firstName: 'Tariq',
        lastName: 'Zaid',
        workspaceType: 'PERSONAL',
      })
      .expect(201);

    expect(personalReg.body.user.isPlatformAdmin).toBe(false);
    const personalToken = personalReg.body.accessToken as string;
    const personalWorkspaceId = personalReg.body.workspace.id as string;

    const entRes = await request(app.getHttpServer())
      .post(`/api/workspaces/${personalWorkspaceId}/convert-business`)
      .set('Authorization', `Bearer ${personalToken}`)
      .send({ name: 'Blocked Ent', planCode: 'ENTERPRISE', seatsPurchased: 10000 })
      .expect(403);
    expect(entRes.body.message).toBe(
      'Plan and seat allocations are managed by the Shiftly platform operator.',
    );

    const growthRes = await request(app.getHttpServer())
      .post(`/api/workspaces/${personalWorkspaceId}/convert-business`)
      .set('Authorization', `Bearer ${personalToken}`)
      .send({ name: 'Blocked Growth', planCode: 'BUSINESS_GROWTH' })
      .expect(403);
    expect(growthRes.body.message).toBe(
      'Plan and seat allocations are managed by the Shiftly platform operator.',
    );

    const seatsRes = await request(app.getHttpServer())
      .post(`/api/workspaces/${personalWorkspaceId}/convert-business`)
      .set('Authorization', `Bearer ${personalToken}`)
      .send({ name: 'Blocked Seats', planCode: 'BUSINESS_STARTER', seatsPurchased: 11 })
      .expect(403);
    expect(seatsRes.body.message).toBe(
      'Plan and seat allocations are managed by the Shiftly platform operator.',
    );

    const allowedRes = await request(app.getHttpServer())
      .post(`/api/workspaces/${personalWorkspaceId}/convert-business`)
      .set('Authorization', `Bearer ${personalToken}`)
      .send({ name: 'Self Serve Biz', planCode: 'BUSINESS_STARTER', seatsPurchased: 5 })
      .expect(201);
    expect(allowedRes.body.workspace.planCode).toBe('BUSINESS_STARTER');
    expect(allowedRes.body.entitlements.maxSeats).toBe(5);
  });
});
