import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetDatabase, testPrisma } from './utils/test-db';
import { createUser, TEST_PASSWORD } from './utils/fixtures';

/**
 * Phase G — Performance Management e2e (PRD-next-phases.md §Phase G).
 *
 * Covers the phase's P0 rules over real HTTP:
 * - GG-01: the cycle state machine (HR-only, forward-only, one step).
 * - GG-02: self-review submission + pre-release hiding of manager/final data.
 * - GG-03: manager evaluations restricted to direct reports.
 * - GG-04: calibration, then release — the employee sees the final result
 *   only after RELEASED; peers get 404 throughout.
 * - GG-05: cross-tenant isolation — a cycle in another workspace is a 404.
 * - GG-06: 360 feedback — only the assigned reviewer can submit; the
 *   feedback list endpoint is closed to employees/peers entirely.
 */
describe('Phase G performance (e2e)', () => {
  let app: INestApplication;

  let hr: any;
  let manager: any;
  let employee: any;
  let peer: any;
  let lone: any;

  let hrToken: string;
  let managerToken: string;
  let employeeToken: string;
  let peerToken: string;

  async function login(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password: TEST_PASSWORD })
      .expect(201);
    return res.body.accessToken as string;
  }

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function createCycle(token: string) {
    const res = await request(app.getHttpServer())
      .post('/api/performance/cycles')
      .set(auth(token))
      .send({
        name: 'FY2026 Review',
        periodStart: '2026-01-01T00:00:00.000Z',
        periodEnd: '2026-12-31T00:00:00.000Z',
      })
      .expect(201);
    return res.body;
  }

  function advance(token: string, cycleId: string, toStatus: string) {
    return request(app.getHttpServer())
      .post(`/api/performance/cycles/${cycleId}/advance`)
      .set(auth(token))
      .send({ toStatus });
  }

  beforeAll(async () => {
    await resetDatabase();
    app = await createTestApp();

    hr = await createUser(testPrisma, {
      email: 'gg-hr@example.com',
      employeeId: 'GG-HR',
      role: 'HR_ADMIN',
    });
    manager = await createUser(testPrisma, {
      email: 'gg-manager@example.com',
      employeeId: 'GG-MGR',
      role: 'MANAGER',
    });
    employee = await createUser(testPrisma, {
      email: 'gg-employee@example.com',
      employeeId: 'GG-EMP',
      role: 'EMPLOYEE',
      managerId: manager.id,
    });
    peer = await createUser(testPrisma, {
      email: 'gg-peer@example.com',
      employeeId: 'GG-PEER',
      role: 'EMPLOYEE',
      managerId: manager.id,
    });
    lone = await createUser(testPrisma, {
      email: 'gg-lone@example.com',
      employeeId: 'GG-LONE',
      role: 'EMPLOYEE',
    });

    hrToken = await login(hr.email);
    managerToken = await login(manager.email);
    employeeToken = await login(employee.email);
    peerToken = await login(peer.email);
  });

  afterAll(async () => {
    await app.close();
  });

  it('GG-01: only HR creates cycles; stages advance forward one step at a time', async () => {
    await request(app.getHttpServer())
      .post('/api/performance/cycles')
      .set(auth(employeeToken))
      .send({
        name: 'Nope',
        periodStart: '2026-01-01T00:00:00.000Z',
        periodEnd: '2026-12-31T00:00:00.000Z',
      })
      .expect(403);

    const cycle = await createCycle(hrToken);
    expect(cycle.status).toBe('DRAFT');

    // Skipping a stage is rejected.
    await advance(hrToken, cycle.id, 'MANAGER_REVIEW').expect(400);
    // A manager cannot advance at all.
    await advance(managerToken, cycle.id, 'SELF_REVIEW').expect(403);
    // The legal step works and snapshots participants.
    const opened = await advance(hrToken, cycle.id, 'SELF_REVIEW').expect(201);
    expect(opened.body.status).toBe('SELF_REVIEW');

    const evaluations = await request(app.getHttpServer())
      .get(`/api/performance/cycles/${cycle.id}/evaluations`)
      .set(auth(hrToken))
      .expect(200);
    expect(evaluations.body.length).toBeGreaterThanOrEqual(5);
  });

  it('GG-02 + GG-03 + GG-04: full review flow with release-gated visibility', async () => {
    const cycle = await createCycle(hrToken);
    await advance(hrToken, cycle.id, 'SELF_REVIEW').expect(201);

    // Self-review: the employee submits; the response carries no manager data.
    const selfRes = await request(app.getHttpServer())
      .put(`/api/performance/cycles/${cycle.id}/evaluations/self`)
      .set(auth(employeeToken))
      .send({ rating: 5, comments: 'Delivered everything' })
      .expect(200);
    expect(selfRes.body.selfRating).toBe(5);
    expect(selfRes.body.managerRating).toBeUndefined();
    expect(selfRes.body.finalRating).toBeUndefined();

    // Peer cannot read the employee's evaluation.
    await request(app.getHttpServer())
      .get(`/api/performance/cycles/${cycle.id}/evaluations/${employee.id}`)
      .set(auth(peerToken))
      .expect(404);

    await advance(hrToken, cycle.id, 'MANAGER_REVIEW').expect(201);

    // The manager evaluates their report…
    const mgrRes = await request(app.getHttpServer())
      .put(`/api/performance/cycles/${cycle.id}/evaluations/${employee.id}/manager`)
      .set(auth(managerToken))
      .send({ rating: 4, comments: 'Strong year' })
      .expect(200);
    expect(mgrRes.body.managerRating).toBe(4);

    // …but not someone outside their team.
    await request(app.getHttpServer())
      .put(`/api/performance/cycles/${cycle.id}/evaluations/${lone.id}/manager`)
      .set(auth(managerToken))
      .send({ rating: 3 })
      .expect(403);

    // Pre-release: the employee still cannot see the manager rating.
    const preRelease = await request(app.getHttpServer())
      .get(`/api/performance/cycles/${cycle.id}/evaluations/${employee.id}`)
      .set(auth(employeeToken))
      .expect(200);
    expect(preRelease.body.managerRating).toBeUndefined();
    expect(preRelease.body.finalRating).toBeUndefined();
    expect(preRelease.body.resultsReleased).toBe(false);

    await advance(hrToken, cycle.id, 'CALIBRATION').expect(201);
    const calibrated = await request(app.getHttpServer())
      .patch(`/api/performance/cycles/${cycle.id}/evaluations/${employee.id}/calibrate`)
      .set(auth(hrToken))
      .send({ finalRating: 5, finalComments: 'Panel: top band' })
      .expect(200);
    expect(calibrated.body.finalRating).toBe(5);

    // Calibration alone does not release the result.
    const duringCalibration = await request(app.getHttpServer())
      .get(`/api/performance/cycles/${cycle.id}/evaluations/${employee.id}`)
      .set(auth(employeeToken))
      .expect(200);
    expect(duringCalibration.body.finalRating).toBeUndefined();

    await advance(hrToken, cycle.id, 'RELEASED').expect(201);
    const released = await request(app.getHttpServer())
      .get(`/api/performance/cycles/${cycle.id}/evaluations/${employee.id}`)
      .set(auth(employeeToken))
      .expect(200);
    expect(released.body.managerRating).toBe(4);
    expect(released.body.managerComments).toBe('Strong year');
    expect(released.body.finalRating).toBe(5);
    expect(released.body.resultsReleased).toBe(true);

    // Even after release, a peer gets 404.
    await request(app.getHttpServer())
      .get(`/api/performance/cycles/${cycle.id}/evaluations/${employee.id}`)
      .set(auth(peerToken))
      .expect(404);
  });

  it('GG-05: a cycle in another workspace is a 404 for this workspace’s HR', async () => {
    const otherWorkspace = await testPrisma.workspace.create({
      data: { name: 'Other Co', slug: 'gg-other-co' },
    });
    const foreignCycle = await testPrisma.performanceCycle.create({
      data: {
        workspaceId: otherWorkspace.id,
        name: 'Foreign cycle',
        periodStart: new Date('2026-01-01T00:00:00.000Z'),
        periodEnd: new Date('2026-12-31T00:00:00.000Z'),
        createdById: hr.id,
      },
    });

    await request(app.getHttpServer())
      .get(`/api/performance/cycles/${foreignCycle.id}`)
      .set(auth(hrToken))
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/performance/cycles/${foreignCycle.id}/evaluations`)
      .set(auth(hrToken))
      .expect(404);
    await advance(hrToken, foreignCycle.id, 'SELF_REVIEW').expect(404);
  });

  it('GG-06: 360 feedback — assigned reviewer only; list closed to employees', async () => {
    const cycle = await createCycle(hrToken);
    await advance(hrToken, cycle.id, 'SELF_REVIEW').expect(201);

    const reqRes = await request(app.getHttpServer())
      .post(`/api/performance/cycles/${cycle.id}/feedback-requests`)
      .set(auth(managerToken))
      .send({ subjectUserId: employee.id, reviewerUserId: peer.id })
      .expect(201);
    const feedbackId = reqRes.body.id;

    // The subject cannot browse the cycle's feedback list at all.
    await request(app.getHttpServer())
      .get(`/api/performance/cycles/${cycle.id}/feedback`)
      .set(auth(employeeToken))
      .expect(403);
    // Neither can the reviewer (they only see their own requests).
    await request(app.getHttpServer())
      .get(`/api/performance/cycles/${cycle.id}/feedback`)
      .set(auth(peerToken))
      .expect(403);

    const mine = await request(app.getHttpServer())
      .get('/api/performance/feedback/my-requests')
      .set(auth(peerToken))
      .expect(200);
    expect(mine.body.map((f: any) => f.id)).toContain(feedbackId);

    // The subject cannot submit feedback about themselves via the peer's request.
    await request(app.getHttpServer())
      .put(`/api/performance/feedback/${feedbackId}/submit`)
      .set(auth(employeeToken))
      .send({ rating: 5 })
      .expect(404);

    const submitted = await request(app.getHttpServer())
      .put(`/api/performance/feedback/${feedbackId}/submit`)
      .set(auth(peerToken))
      .send({ rating: 5, comments: 'Great collaborator' })
      .expect(200);
    expect(submitted.body.status).toBe('SUBMITTED');

    // HR and the subject's manager can read it.
    const hrList = await request(app.getHttpServer())
      .get(`/api/performance/cycles/${cycle.id}/feedback`)
      .set(auth(hrToken))
      .expect(200);
    expect(hrList.body).toHaveLength(1);
    expect(hrList.body[0].rating).toBe(5);
  });

  it('GG-07: goals — employees manage their own; peers cannot see them', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/performance/goals')
      .set(auth(employeeToken))
      .send({
        level: 'INDIVIDUAL',
        title: 'Ship the mobile release',
        period: '2026-Q1',
        ownerUserId: employee.id,
        targetValue: 1,
      })
      .expect(201);

    await request(app.getHttpServer())
      .get(`/api/performance/goals/${created.body.id}`)
      .set(auth(peerToken))
      .expect(404);

    const ownList = await request(app.getHttpServer())
      .get('/api/performance/goals')
      .set(auth(employeeToken))
      .expect(200);
    expect(ownList.body.map((g: any) => g.id)).toContain(created.body.id);

    const peerList = await request(app.getHttpServer())
      .get('/api/performance/goals')
      .set(auth(peerToken))
      .expect(200);
    expect(peerList.body.map((g: any) => g.id)).not.toContain(created.body.id);
  });
});
