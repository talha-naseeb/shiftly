import { INestApplication } from '@nestjs/common';
import { IntegrationProvider } from '@prisma/client';
import request from 'supertest';
import { OutboxHandlerRegistry } from '../src/modules/queue/outbox-handler';
import { OutboxQueueService } from '../src/modules/queue/outbox-queue.service';
import { OutboxWorkerService } from '../src/modules/queue/outbox-worker.service';
import { createTestApp } from './utils/test-app';
import { resetDatabase, testPrisma } from './utils/test-db';
import { createUser, ensureDefaultWorkspace, TEST_PASSWORD } from './utils/fixtures';

describe('Phase C — durable outbox queue (GC-01..04)', () => {
  let app: INestApplication;
  let queue: OutboxQueueService;
  let worker: OutboxWorkerService;
  let hrToken: string;
  let employeeToken: string;
  let deliver: jest.Mock;

  beforeAll(async () => {
    app = await createTestApp();
    queue = app.get(OutboxQueueService);
    worker = app.get(OutboxWorkerService);
    deliver = jest.fn().mockResolvedValue('fake-message-id');

    // Override the real EMAIL handler for this suite: the GC checks the queue's
    // transport-independent contract, not a real SMTP provider.
    app.get(OutboxHandlerRegistry).register({
      providers: ['EMAIL'],
      deliver,
    } as any);
  });

  beforeEach(async () => {
    await resetDatabase();
    deliver.mockReset();
    deliver.mockResolvedValue('fake-message-id');

    const hr = await createUser(testPrisma, {
      email: 'hr.queue@shiftly.app',
      employeeId: 'EMP-QHR',
      role: 'HR_ADMIN',
    });
    const employee = await createUser(testPrisma, {
      email: 'emp.queue@shiftly.app',
      employeeId: 'EMP-Q01',
      role: 'EMPLOYEE',
    });
    const login = (email: string) =>
      request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email, password: TEST_PASSWORD })
        .expect(201);
    hrToken = (await login(hr.email)).body.accessToken;
    employeeToken = (await login(employee.email)).body.accessToken;
  });

  afterAll(async () => {
    await app.close();
    await testPrisma.$disconnect();
  });

  const enqueue = (idempotencyKey: string, maxAttempts = 5) =>
    queue.enqueue({
      idempotencyKey,
      provider: 'EMAIL',
      eventType: 'GC_TEST',
      resourceId: 'resource-1',
      payloadJson: { test: true },
      maxAttempts,
    });

  it('GC-01: idempotent enqueue + compare-and-swap claim prevent duplicate sends', async () => {
    const first = await enqueue('EMAIL:GC:dedupe');
    const second = await enqueue('EMAIL:GC:dedupe');
    expect(second?.id).toBe(first?.id);

    const settled = await worker.deliverNow(first!);
    expect(settled?.status).toBe('DELIVERED');
    expect(settled?.externalMessageId).toBe('fake-message-id');
    expect(deliver).toHaveBeenCalledTimes(1);

    // Replaying an already-delivered row must not claim it or send it again.
    expect(await worker.deliverNow(first!)).toBeNull();
    expect(deliver).toHaveBeenCalledTimes(1);
    expect((await queue.reload(first!.id))?.attempts).toBe(1);

    const claimRow = await enqueue('EMAIL:GC:cas');
    expect((await queue.claimOne(claimRow!.id))?.status).toBe('RUNNING');
    expect(await queue.claimOne(claimRow!.id)).toBeNull();
  });

  it('GC-02: a failed delivery backs off, dead-letters at maxAttempts, and an admin can replay it', async () => {
    // Tenant isolation (Phase A/D rule, upheld 2026-12-01): an outbox row is
    // visible to a workspace admin only when attributed to their workspace —
    // attribution comes from payloadJson.workspaceId, which the DB trigger
    // stamps onto the row. The original version of this test enqueued an
    // UNATTRIBUTED job and expected the tenant HR token to list/replay it;
    // unattributed rows are platform-operator-only, so the job is now
    // enqueued into the HR admin's own (default) workspace. The queue
    // contract under test (backoff → DEAD → replay → delivered) is unchanged.
    const workspace = await ensureDefaultWorkspace(testPrisma);
    const row = await queue.enqueue({
      idempotencyKey: 'EMAIL:GC:dlq',
      provider: 'EMAIL',
      eventType: 'GC_TEST',
      resourceId: 'resource-1',
      payloadJson: { test: true, workspaceId: workspace.id },
      maxAttempts: 2,
    });
    deliver.mockRejectedValue(new Error('provider down'));
    const beforeRetryAt = Date.now();

    const failed = await worker.deliverNow(row!);
    expect(failed?.status).toBe('FAILED');
    expect(failed?.attempts).toBe(1);
    expect(failed?.runAt.getTime()).toBeGreaterThan(beforeRetryAt);
    expect(failed?.lastError).toContain('provider down');

    // A second attempt (operator or worker, once runAt has passed) exhausts the
    // budget and must land in DEAD rather than retrying forever.
    const dead = await worker.deliverNow(failed!);
    expect(dead?.status).toBe('DEAD');
    expect(dead?.attempts).toBe(2);
    expect(deliver).toHaveBeenCalledTimes(2);

    const deadView = await request(app.getHttpServer())
      .get('/api/queue/jobs?status=DEAD')
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);
    expect(deadView.body.map((r: any) => r.id)).toContain(row!.id);

    const replay = await request(app.getHttpServer())
      .post(`/api/queue/jobs/${row!.id}/replay`)
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(201);
    expect(replay.body.status).toBe('PENDING');
    expect(replay.body.attempts).toBe(0);

    deliver.mockResolvedValue('recovered-message-id');
    const drained = await worker.drainOnce();
    expect(drained.delivered).toBe(1);
    expect((await queue.reload(row!.id))?.status).toBe('DELIVERED');
  });

  it('GC-03: a worker killed mid-job leaves a stale lock that a new worker recovers', async () => {
    const row = await enqueue('EMAIL:GC:stale');
    await queue.claimOne(row!.id); // simulate a worker dying before its send completes
    await testPrisma.integrationOutboxEvent.update({
      where: { id: row!.id },
      data: { lockedAt: new Date(Date.now() - 10 * 60 * 1000) },
    });

    const drained = await worker.drainOnce();
    expect(drained.released).toBe(1);
    expect(drained.delivered).toBe(1);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect((await queue.reload(row!.id))?.attempts).toBe(2);
    expect((await queue.reload(row!.id))?.lockedAt).toBeNull();
  });

  it('GC-04: drains 500 queued events with zero loss', async () => {
    await queue.enqueueMany(
      Array.from({ length: 500 }, (_, index) => ({
        idempotencyKey: `EMAIL:GC:soak:${index}`,
        provider: 'EMAIL' as IntegrationProvider,
        eventType: 'SOAK_TEST',
        resourceId: `soak-${index}`,
        payloadJson: { index },
      })),
    );

    let delivered = 0;
    for (let pass = 0; pass < 50 && delivered < 500; pass += 1) {
      delivered += (await worker.drainOnce()).delivered;
    }

    expect(delivered).toBe(500);
    expect(deliver).toHaveBeenCalledTimes(500);
    const stats = await queue.stats();
    expect(stats).toEqual({
      pending: 0,
      running: 0,
      delivered: 500,
      failed: 0,
      dead: 0,
    });
  });

  it('GC-05: queue operations are admin-only', async () => {
    await request(app.getHttpServer())
      .get('/api/queue/stats')
      .set('Authorization', `Bearer ${employeeToken}`)
      .expect(403);

    const stats = await request(app.getHttpServer())
      .get('/api/queue/stats')
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);
    expect(stats.body.registeredProviders).toContain('EMAIL');
    expect(stats.body.workerEnabled).toBe(false); // NODE_ENV=test
  });
});
