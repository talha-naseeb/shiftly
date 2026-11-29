import request from 'supertest';
import { createHmac } from 'crypto';

/**
 * Mirrors DeviceAttestationService.canonicalize/sign so an e2e test can behave
 * exactly like an enrolled mobile device.
 */
export function signPunchPayload(secret: string, payload: Record<string, unknown>): string {
  const canonical = Object.keys(payload)
    .sort()
    .filter((key) => payload[key] !== undefined)
    .map((key) => `${key}=${String(payload[key])}`)
    .join('&');
  return createHmac('sha256', secret).update(canonical).digest('hex');
}

export async function enrollDevice(
  server: any,
  token: string,
  platform: 'IOS' | 'ANDROID' | 'WEB' = 'IOS',
): Promise<{ deviceId: string; secret: string }> {
  const res = await request(server)
    .post('/api/attendance/devices/register')
    .set('Authorization', `Bearer ${token}`)
    .send({ platform })
    .expect(201);

  return { deviceId: res.body.deviceId, secret: res.body.secret };
}

/**
 * Adds the Phase B device evidence to a punch body. Pass an empty deviceId to
 * model an unenrolled handset.
 */
export function attestedPunch(
  body: Record<string, unknown>,
  device: { deviceId: string; secret: string; userId: string },
) {
  const payload = {
    userId: device.userId,
    deviceId: device.deviceId,
    type: body.type,
    clientTimestamp: body.clientTimestamp,
    latitude: body.latitude,
    longitude: body.longitude,
    accuracyMeters: body.accuracyMeters,
    branchId: body.branchId,
    clientEventId: body.clientEventId,
  };

  return {
    ...body,
    deviceId: device.deviceId,
    punchSignature: signPunchPayload(device.secret, payload),
  };
}
