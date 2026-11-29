import { DeviceAttestationService, PunchSignaturePayload } from './device-attestation.service';

function createService(rows: Record<string, any> = {}) {
  const store = { current: rows };
  const byDevice = (deviceId: string) => store.current[deviceId];
  const prisma = {
    deviceRegistration: {
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const deviceId = where.userId_deviceId.deviceId;
        const existing = byDevice(deviceId);
        const row = existing
          ? Object.assign(existing, update)
          : Object.assign({ id: `reg-${deviceId}`, lastSeenAt: new Date() }, create);
        store.current[deviceId] = row;
        return row;
      }),
      findUnique: jest.fn(async ({ where }: any) =>
        where.userId_deviceId ? byDevice(where.userId_deviceId.deviceId) : undefined,
      ),
      update: jest.fn(async ({ where, data }: any) => {
        const row = Object.values(store.current).find(
          (candidate: any) => candidate.id === where.id,
        ) as any;
        if (row) Object.assign(row, data);
        return row;
      }),
      findMany: jest.fn(async () => Object.values(store.current)),
    },
    attendanceRecord: {
      findFirst: jest.fn(async () => (store.current.__replayed ? { id: 'existing-record' } : null)),
    },
  } as any;
  const config = {
    get: jest.fn((key: string) => {
      if (key === 'attestation.keyEncryptionSecret') return 'unit-test-kek-value';
      if (key === 'attestation.signatureWindowSeconds') return 300;
      return undefined;
    }),
  } as any;

  return { service: new DeviceAttestationService(prisma, config), prisma, store };
}

const payload: PunchSignaturePayload = {
  userId: 'user-1',
  deviceId: 'dev-1',
  type: 'CHECK_IN',
  clientTimestamp: new Date().toISOString(),
  latitude: 24.7136,
  longitude: 46.6753,
  accuracyMeters: 12,
  branchId: 'branch-1',
  clientEventId: 'evt-1',
};

describe('DeviceAttestationService', () => {
  describe('canonicalization and signing', () => {
    it('sorts keys so field order cannot change the signature', () => {
      const forward = DeviceAttestationService.canonicalize(payload);
      const shuffled = DeviceAttestationService.canonicalize({
        branchId: payload.branchId,
        accuracyMeters: payload.accuracyMeters,
        clientEventId: payload.clientEventId,
        longitude: payload.longitude,
        latitude: payload.latitude,
        clientTimestamp: payload.clientTimestamp,
        type: payload.type,
        deviceId: payload.deviceId,
        userId: payload.userId,
      });

      expect(shuffled).toBe(forward);
      expect(forward).toBe(
        [
          'accuracyMeters=12',
          'branchId=branch-1',
          'clientEventId=evt-1',
          'clientTimestamp=' + payload.clientTimestamp,
          'deviceId=dev-1',
          'latitude=24.7136',
          'longitude=46.6753',
          'type=CHECK_IN',
          'userId=user-1',
        ].join('&'),
      );
    });

    it('omits an absent client event id instead of writing "undefined"', () => {
      const { clientEventId, ...withoutEvent } = payload;

      expect(DeviceAttestationService.canonicalize(withoutEvent)).not.toContain('clientEventId');
    });

    it('produces a different signature when a coordinate is tampered with', () => {
      const honest = DeviceAttestationService.sign('secret', payload);
      const spoofed = DeviceAttestationService.sign('secret', {
        ...payload,
        latitude: 24.9,
      });

      expect(spoofed).not.toBe(honest);
      expect(honest).toMatch(/^[0-9a-f]{64}$/);
    });
  });

  describe('enrolment', () => {
    it('stores only a hash and an encrypted copy of the secret', async () => {
      const { service, prisma } = createService();

      const enrolled = await service.enroll({ userId: 'user-1', platform: 'IOS' });

      expect(enrolled.deviceId).toMatch(/^dev_[0-9a-f]{16}$/);
      expect(enrolled.secret).toMatch(/^[0-9a-f]{64}$/);

      const stored = (prisma.deviceRegistration.upsert as jest.Mock).mock.calls[0][0];
      expect(stored.create.secretHash).toHaveLength(64);
      expect(stored.create.secretEncrypted).not.toBe(enrolled.secret);
      expect(stored.create.secretEncrypted).toContain(':');
      expect(stored.create).not.toHaveProperty('secret');
    });

    it('rotates the secret and clears a revocation when the same device re-enrols', async () => {
      const { service, prisma } = createService();

      await service.enroll({ userId: 'user-1', platform: 'IOS', deviceId: 'dev-fixed' });
      const second = await service.enroll({ userId: 'user-1', platform: 'IOS', deviceId: 'dev-fixed' });

      expect(second.deviceId).toBe('dev-fixed');
      expect((prisma.deviceRegistration.upsert as jest.Mock).mock.calls[1][0].update.revokedAt).toBeNull();
    });
  });

  describe('verify', () => {
    async function enrolled() {
      const ctx = createService();
      const secret = await ctx.service.enroll({ userId: 'user-1', platform: 'ANDROID', deviceId: 'dev-1' });
      return { ...ctx, secret: secret.secret };
    }

    it('returns UNATTESTED when the punch carries no device evidence', async () => {
      const { service } = createService();

      const result = await service.verify({ userId: 'user-1', payload });

      expect(result.status).toBe('UNATTESTED');
      expect(result.deviceRegistrationId).toBeNull();
    });

    it('returns VERIFIED for a signature produced by the enrolled device key', async () => {
      const { service, secret, store } = await enrolled();
      const signature = DeviceAttestationService.sign(secret, payload);

      const result = await service.verify({
        userId: 'user-1',
        deviceId: 'dev-1',
        signature,
        payload,
      });

      expect(result).toMatchObject({
        status: 'VERIFIED',
        provider: 'DEVICE_KEY_HMAC',
        deviceRegistrationId: 'reg-dev-1',
      });
      expect(store.current['dev-1'].lastSeenAt).toBeInstanceOf(Date);
    });

    it('returns FAILED when the coordinates were changed after signing', async () => {
      const { service, secret } = await enrolled();
      const signature = DeviceAttestationService.sign(secret, payload);

      const result = await service.verify({
        userId: 'user-1',
        deviceId: 'dev-1',
        signature,
        payload: { ...payload, longitude: 100.5 },
      });

      expect(result.status).toBe('FAILED');
      expect(result.reason).toContain('does not match');
    });

    it('returns FAILED for an unknown or revoked device', async () => {
      const unknown = createService();
      expect(
        (
          await unknown.service.verify({
            userId: 'user-1',
            deviceId: 'dev-nope',
            signature: 'beef',
            payload,
          })
        ).status,
      ).toBe('FAILED');

      const { service, secret, store } = await enrolled();
      store.current['dev-1'].revokedAt = new Date();
      const signature = DeviceAttestationService.sign(secret, payload);

      const revoked = await service.verify({
        userId: 'user-1',
        deviceId: 'dev-1',
        signature,
        payload,
      });
      expect(revoked.reason).toContain('revoked');
    });

    it('returns FAILED for a signature replayed outside the accepted window', async () => {
      const { service, secret } = await enrolled();
      const stale = { ...payload, clientTimestamp: new Date(Date.now() - 10 * 60 * 1000).toISOString() };

      const result = await service.verify({
        userId: 'user-1',
        deviceId: 'dev-1',
        signature: DeviceAttestationService.sign(secret, stale),
        payload: stale,
      });

      expect(result.status).toBe('FAILED');
      expect(result.reason).toContain('time window');
    });

    it('accepts a stale signature when the caller widens the window for offline sync', async () => {
      const { service, secret } = await enrolled();
      const stale = { ...payload, clientTimestamp: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString() };

      const result = await service.verify({
        userId: 'user-1',
        deviceId: 'dev-1',
        signature: DeviceAttestationService.sign(secret, stale),
        payload: stale,
        windowSeconds: 72 * 60 * 60,
      });

      expect(result.status).toBe('VERIFIED');
    });

    it('returns REPLAYED when the client event id was already recorded', async () => {
      const { service, store } = createService({ __replayed: true });
      const enrolledRow = await service.enroll({
        userId: 'user-1',
        platform: 'IOS',
        deviceId: 'dev-1',
      });
      store.current.__replayed = true;

      const result = await service.verify({
        userId: 'user-1',
        deviceId: 'dev-1',
        signature: DeviceAttestationService.sign(enrolledRow.secret, payload),
        payload,
      });

      expect(result.status).toBe('REPLAYED');
    });
  });

  describe('revocation', () => {
    it('marks the device revoked and reports an unknown device without throwing', async () => {
      const { service, store } = createService();
      await service.enroll({ userId: 'user-1', platform: 'IOS', deviceId: 'dev-1' });

      await expect(
        service.revoke({ userId: 'user-1', deviceId: 'dev-1', actorId: 'hr-1' })
      ).resolves.toEqual({ revoked: true, reason: 'revoked' });
      expect(store.current['dev-1'].revokedAt).toBeInstanceOf(Date);

      await expect(
        service.revoke({ userId: 'user-1', deviceId: 'dev-missing' })
      ).resolves.toEqual({ revoked: false, reason: 'unknown_device' });
    });
  });
});
