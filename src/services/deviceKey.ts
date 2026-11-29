import { Platform } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { registerAttendanceDevice } from './backendApi';
import {
  canonicalizePunchPayload,
  hmacSha256Hex,
  Sha256,
  SignablePunchPayload,
} from './punchSignature';
import {
  createSignedOfflinePunch,
  OfflineAttendancePunch,
  OfflinePunchType,
  queueUnsignedOfflinePunch,
  verifyPunchSignature,
} from './offlineSyncAndCompliance';

const DEVICE_KEY_PREFIX = 'macqhr.device.key';

interface DeviceIdentity {
  userId: string;
  deviceId: string;
  secret: string;
}

const storageKey = (userId: string) => `${DEVICE_KEY_PREFIX}.${userId}`;

async function readStored(userId: string): Promise<DeviceIdentity | null> {
  try {
    const raw = Platform.OS === 'web'
      ? globalThis.sessionStorage?.getItem(storageKey(userId))
      : await SecureStore.getItemAsync(storageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DeviceIdentity;
    return parsed.deviceId && parsed.secret ? parsed : null;
  } catch {
    return null;
  }
}

async function writeStored(identity: DeviceIdentity): Promise<void> {
  const raw = JSON.stringify(identity);
  if (Platform.OS === 'web') {
    globalThis.sessionStorage?.setItem(storageKey(identity.userId), raw);
    return;
  }
  await SecureStore.setItemAsync(storageKey(identity.userId), raw);
}

/**
 * Enrols (or reuses) this handset's punch-signing key. The secret never leaves
 * SecureStore and is only ever sent inside an HMAC, so a rooted device cannot
 * forge another employee's punch without their key.
 */
export async function ensureDeviceIdentity(
  token: string,
  userId: string,
  platform: 'IOS' | 'ANDROID' | 'WEB',
): Promise<DeviceIdentity> {
  const existing = await readStored(userId);
  if (existing) return existing;

  const enrolled = await registerAttendanceDevice(token, platform);
  const identity: DeviceIdentity = {
    userId,
    deviceId: enrolled.deviceId,
    secret: enrolled.secret,
  };
  await writeStored(identity);
  return identity;
}

export async function clearDeviceIdentity(userId: string): Promise<void> {
  if (Platform.OS === 'web') {
    globalThis.sessionStorage?.removeItem(storageKey(userId));
    return;
  }
  await SecureStore.deleteItemAsync(storageKey(userId));
}

const expoSha256: Sha256 = async (bytes) =>
  new Uint8Array(
    await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes.buffer as ArrayBuffer),
  );

/** Signs a punch exactly the way the backend verifier recomputes it. */
export function signPunch(
  secret: string,
  payload: SignablePunchPayload,
  sha256: Sha256 = expoSha256,
): Promise<string> {
  return hmacSha256Hex(secret, canonicalizePunchPayload(payload), sha256);
}

/**
 * Attaches this device's id + signature to a live punch body. Returns the body
 * unchanged when no key can be enrolled, so the punch still reaches the server
 * and is recorded as UNATTESTED rather than being lost on a signing error.
 */
export async function attestatePunchBody(
  token: string,
  userId: string,
  platform: 'IOS' | 'ANDROID' | 'WEB',
  body: Omit<SignablePunchPayload, 'userId' | 'deviceId'> & { clientEventId?: string },
): Promise<{ deviceId: string; punchSignature: string }> {
  try {
    const identity = await ensureDeviceIdentity(token, userId, platform);
    const payload: SignablePunchPayload = { userId, deviceId: identity.deviceId, ...body };
    return {
      deviceId: identity.deviceId,
      punchSignature: await signPunch(identity.secret, payload),
    };
  } catch {
    return { deviceId: '', punchSignature: '' };
  }
}

/** Builds a signed offline-queue entry with a fresh client event id. */
export async function sealOfflinePunch(
  token: string,
  userId: string,
  platform: 'IOS' | 'ANDROID' | 'WEB',
  params: {
    action: OfflinePunchType;
    latitude: number;
    longitude: number;
    accuracyMeters: number;
    branchId: string;
    timestampIso?: string;
  },
): Promise<OfflineAttendancePunch> {
  const clientEventId = Crypto.randomUUID();
  const queueParams = {
    employeeId: userId,
    action: params.action,
    clientEventId,
    latitude: params.latitude,
    longitude: params.longitude,
    accuracyMeters: params.accuracyMeters,
    branchId: params.branchId,
    timestampIso: params.timestampIso,
  };
  try {
    const identity = await ensureDeviceIdentity(token, userId, platform);
    return await createSignedOfflinePunch(
      { ...queueParams, secret: identity.secret, deviceId: identity.deviceId },
      expoSha256,
    );
  } catch {
    return queueUnsignedOfflinePunch(queueParams);
  }
}

/** A stable event id so the server can reject a replayed punch. */
export function newClientEventId(): string {
  return Crypto.randomUUID();
}

export async function verifySealedPunch(
  userId: string,
  punch: OfflineAttendancePunch,
): Promise<boolean> {
  const identity = await readStored(userId);
  if (!identity) return false;
  return verifyPunchSignature(punch, identity.secret, expoSha256);
}

