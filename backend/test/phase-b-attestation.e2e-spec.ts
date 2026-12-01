import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetDatabase, testPrisma } from './utils/test-db';
import { createUser, TEST_PASSWORD } from './utils/fixtures';
import { attestedPunch, enrollDevice, signPunchPayload } from './utils/device';

describe('Phase B: Device attestation & replay protection (e2e)', () => {
  let app: INestApplication;
  let branch: any;

  beforeAll(async () => {
    app = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase();
    branch = await testPrisma.branch.create({
      data: {
        name: 'Riyadh HQ',
        nameAr: 'المقر الرئيسي بالرياض',
        code: 'RUH-HQ',
        city: 'Riyadh',
        cityAr: 'الرياض',
        latitude: 24.7136,
        longitude: 46.6753,
        geofenceRadiusMeters: 150,
      },
    });
  });

  afterAll(async () => {
    await app.close();
    await testPrisma.$disconnect();
  });

  async function login(email: string) {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password: TEST_PASSWORD })
      .expect(201);
    return res.body.accessToken as string;
  }

  function basePunch(type: string, overrides: Record<string, any> = {}) {
    return {
      type,
      latitude: 24.7136,
      longitude: 46.6753,
      accuracyMeters: 10,
      isMockLocation: false,
      isDeviceRooted: false,
      biometricVerified: true,
      clientTimestamp: new Date().toISOString(),
      branchId: branch.id,
      workMode: 'OFFICE',
      ...overrides,
    };
  }

  async function employee(email: string) {
    const user = await createUser(testPrisma, { email, branchId: branch.id });
    const token = await login(user.email);
    return { user, token };
  }

  function sign(userId: string, deviceId: string, secret: string, body: Record<string, any>) {
    return signPunchPayload(secret, {
      userId,
      deviceId,
      type: body.type,
      clientTimestamp: body.clientTimestamp,
      latitude: body.latitude,
      longitude: body.longitude,
      accuracyMeters: body.accuracyMeters,
      branchId: body.branchId,
      clientEventId: body.clientEventId,
    });
  }

  it('registers a device and records the punch as VERIFIED only for a matching signature', async () => {
    const { user, token } = await employee('att.ok@macqhr.sa');
    const device = await enrollDevice(app.getHttpServer(), token);

    expect(device.deviceId).toMatch(/^dev_[0-9a-f]{16}$/);
    expect(device.secret).toMatch(/^[0-9a-f]{64}$/);

    const body = basePunch('CHECK_IN');
    const res = await request(app.getHttpServer())
      .post('/api/attendance/punch')
      .set('Authorization', `Bearer ${token}`)
      .send(attestedPunch(body, { ...device, userId: user.id }))
      .expect(201);

    expect(res.body.status).toBe('VERIFIED');
    expect(res.body.record.attestationStatus).toBe('VERIFIED');
    expect(res.body.record.securityFlags).toEqual([]);

    const stored = await testPrisma.deviceRegistration.findFirst({
      where: { userId: user.id },
    });
    expect(stored?.secretHash).toHaveLength(64);
    expect(stored?.secretEncrypted).not.toBe(device.secret);
    expect(stored?.lastSeenAt.getTime()).toBeGreaterThan(stored!.enrolledAt.getTime() - 1);

    expect(await testPrisma.attendanceException.count()).toBe(0);
  });

  it('flags a punch from an unenrolled handset instead of silently verifying it', async () => {
    const { user, token } = await employee('att.none@macqhr.sa');

    const res = await request(app.getHttpServer())
      .post('/api/attendance/punch')
      .set('Authorization', `Bearer ${token}`)
      .send(basePunch('CHECK_IN'))
      .expect(201);

    expect(res.body.status).toBe('FLAGGED');
    expect(res.body.record.attestationStatus).toBe('UNATTESTED');
    expect(res.body.record.securityFlags).toContain('ATTESTATION_UNATTESTED');

    const exception = await testPrisma.attendanceException.findFirst({
      where: { type: 'UNATTESTED_PUNCH' },
    });
    expect(exception?.severity).toBe('MEDIUM');
    expect(exception?.status).toBe('OPEN');
    expect((exception?.detailsJson as any)?.attestationStatus).toBe('UNATTESTED');
  });

  it('flags a signature that does not belong to the enrolled device', async () => {
    const { user, token } = await employee('att.forged@macqhr.sa');
    const device = await enrollDevice(app.getHttpServer(), token);

    const body = basePunch('CHECK_IN');
    const honest = sign(user.id, device.deviceId, device.secret, body);
    const corrupted = (honest.startsWith('f') ? '0' : 'f') + honest.slice(1);

    const res = await request(app.getHttpServer())
      .post('/api/attendance/punch')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...body, deviceId: device.deviceId, punchSignature: corrupted })
      .expect(201);

    expect(res.body.record.attestationStatus).toBe('FAILED');
    expect(res.body.record.securityFlags).toContain('ATTESTATION_FAILED');
    expect(
      await testPrisma.attendanceException.findFirst({ where: { type: 'ATTESTATION_FAILED' } }),
    ).toBeTruthy();
  });

  it('keeps a coordinate change after signing from producing a VERIFIED punch', async () => {
    const { user, token } = await employee('att.tamper@macqhr.sa');
    const device = await enrollDevice(app.getHttpServer(), token);

    const body = basePunch('CHECK_IN');
    const signature = sign(user.id, device.deviceId, device.secret, body);

    const res = await request(app.getHttpServer())
      .post('/api/attendance/punch')
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...body,
        latitude: 24.7137,
        deviceId: device.deviceId,
        punchSignature: signature,
      })
      .expect(201);

    expect(res.body.record.attestationStatus).toBe('FAILED');
  });

  it('rejects a replayed client event id with 409 and audits the attempt', async () => {
    const { user, token } = await employee('att.replay@macqhr.sa');
    const device = await enrollDevice(app.getHttpServer(), token);

    const body = basePunch('CHECK_IN', { clientEventId: 'evt-replay-1' });
    const attested = attestedPunch(body, { ...device, userId: user.id });

    await request(app.getHttpServer())
      .post('/api/attendance/punch')
      .set('Authorization', `Bearer ${token}`)
      .send(attested)
      .expect(201);

    const replay = await request(app.getHttpServer())
      .post('/api/attendance/punch')
      .set('Authorization', `Bearer ${token}`)
      .send(attested)
      .expect(409);

    expect(replay.body.message).toContain('already been recorded');
    expect(await testPrisma.attendanceRecord.count({ where: { userId: user.id } })).toBe(1);
    expect(
      await testPrisma.auditLog.findFirst({
        where: { action: 'ATTENDANCE_PUNCH_REPLAY_REJECTED' },
      }),
    ).toBeTruthy();
  });

  it('flags a rooted handset even when the signature is valid', async () => {
    const { user, token } = await employee('att.rooted@macqhr.sa');
    const device = await enrollDevice(app.getHttpServer(), token);

    const body = basePunch('CHECK_IN', { isDeviceRooted: true });
    const res = await request(app.getHttpServer())
      .post('/api/attendance/punch')
      .set('Authorization', `Bearer ${token}`)
      .send(attestedPunch(body, { ...device, userId: user.id }))
      .expect(201);

    expect(res.body.status).toBe('FLAGGED');
    expect(res.body.record.attestationStatus).toBe('VERIFIED');
    expect(res.body.record.securityFlags).toContain('ROOTED_DEVICE_SIGNAL');
    expect(
      await testPrisma.attendanceException.findFirst({ where: { type: 'CLIENT_TRUST_SIGNAL' } }),
    ).toBeTruthy();
  });

  it('revokes a device and stops trusting its punches', async () => {
    const { user, token } = await employee('att.revoke@macqhr.sa');
    const device = await enrollDevice(app.getHttpServer(), token);

    const mine = await request(app.getHttpServer())
      .get('/api/attendance/devices/mine')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(mine.body).toHaveLength(1);
    expect(mine.body[0].deviceId).toBe(device.deviceId);
    expect(mine.body[0].secret).toBeUndefined();

    await request(app.getHttpServer())
      .post('/api/attendance/devices/revoke')
      .set('Authorization', `Bearer ${token}`)
      .send({ deviceId: device.deviceId })
      .expect(201);

    const body = basePunch('CHECK_IN');
    const res = await request(app.getHttpServer())
      .post('/api/attendance/punch')
      .set('Authorization', `Bearer ${token}`)
      .send(attestedPunch(body, { ...device, userId: user.id }))
      .expect(201);

    expect(res.body.record.attestationStatus).toBe('FAILED');
    expect(res.body.record.attestationReason).toContain('revoked');
  });

  it('syncs a queued offline punch under the wider window and rejects an unsigned one', async () => {
    const { user, token } = await employee('att.offline@macqhr.sa');
    const device = await enrollDevice(app.getHttpServer(), token);
    const sixHoursAgo = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();

    const queued = basePunch('CHECK_IN', { clientTimestamp: sixHoursAgo });
    const attested = attestedPunch(queued, { ...device, userId: user.id });
    const unsigned = basePunch('BREAK_START');

    const sync = await request(app.getHttpServer())
      .post('/api/attendance/offline-sync')
      .set('Authorization', `Bearer ${token}`)
      .send({
        punches: [
          { queueId: 'q-1', ...attested },
          { queueId: 'q-2', ...unsigned },
        ],
      })
      .expect(201);

    expect(sync.body.accepted).toBe(2);
    expect(sync.body.results[0]).toMatchObject({ queueId: 'q-1', status: 'ACCEPTED' });
    expect(sync.body.results[1]).toMatchObject({ queueId: 'q-2', status: 'ACCEPTED' });

    const records = await testPrisma.attendanceRecord.findMany({
      where: { userId: user.id },
    });
    expect(records).toHaveLength(2);
    const syncedCheckIn = records.find((record) => record.type === 'CHECK_IN');
    const syncedBreak = records.find((record) => record.type === 'BREAK_START');
    expect(syncedCheckIn).toMatchObject({ attestationStatus: 'VERIFIED', wasOfflineSynced: true });
    expect(syncedBreak?.attestationStatus).toBe('UNATTESTED');

    // The same stale timestamp submitted live is still rejected by the drift check.
    await request(app.getHttpServer())
      .post('/api/attendance/punch')
      .set('Authorization', `Bearer ${token}`)
      .send(basePunch('BREAK_END', { clientTimestamp: sixHoursAgo }))
      .expect(400);
  });

  it('refuses to honour another employee device id on a punch', async () => {
    const a = await employee('att.ws-a@macqhr.sa');
    const b = await employee('att.ws-b@macqhr.sa');
    const deviceA = await enrollDevice(app.getHttpServer(), a.token);

    const bodyB = basePunch('CHECK_IN');
    const res = await request(app.getHttpServer())
      .post('/api/attendance/punch')
      .set('Authorization', `Bearer ${b.token}`)
      .send({
        ...bodyB,
        deviceId: deviceA.deviceId,
        punchSignature: sign(b.user.id, deviceA.deviceId, deviceA.secret, bodyB),
      })
      .expect(201);

    expect(res.body.record.attestationStatus).toBe('FAILED');
  });
});
