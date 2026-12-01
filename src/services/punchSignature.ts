/**
 * Pure punch-signing helpers shared with the backend DeviceAttestationService.
 *
 * The canonical form is `key=value` pairs joined with `&`, keys sorted
 * ascending, undefined values omitted — byte-for-byte identical to
 * `backend/src/modules/attendance/device-attestation.service.ts`. If the two
 * drift apart, every mobile punch silently degrades to FLAGGED.
 *
 * Kept free of any native import so it stays unit-testable under vitest.
 */

export interface SignablePunchPayload {
  userId: string;
  deviceId: string;
  type: string;
  clientTimestamp: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  branchId: string;
  clientEventId?: string;
}

export function canonicalizePunchPayload(payload: SignablePunchPayload): string {
  const fields = payload as unknown as Record<string, unknown>;
  return Object.keys(payload)
    .sort()
    .filter((key) => fields[key] !== undefined)
    .map((key) => `${key}=${String(fields[key])}`)
    .join('&');
}

export type Sha256 = (bytes: Uint8Array) => Promise<Uint8Array>;

const HMAC_BLOCK_SIZE = 64;
const IPAD = 0x36;
const OPAD = 0x5c;

function toUtf8(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * RFC 2104 HMAC built on an injected SHA-256 primitive, because Hermes exposes
 * no WebCrypto HMAC and expo-crypto only ships raw digests.
 */
export async function hmacSha256Hex(
  secret: string,
  message: string,
  sha256: Sha256,
): Promise<string> {
  let key = toUtf8(secret);
  if (key.length > HMAC_BLOCK_SIZE) {
    key = await sha256(key);
  }

  const padded = new Uint8Array(HMAC_BLOCK_SIZE);
  padded.set(key);

  const innerKey = padded.map((byte) => byte ^ IPAD);
  const outerKey = padded.map((byte) => byte ^ OPAD);

  const messageBytes = toUtf8(message);
  const inner = new Uint8Array(innerKey.length + messageBytes.length);
  inner.set(innerKey);
  inner.set(messageBytes, innerKey.length);

  const innerDigest = await sha256(inner);
  const outer = new Uint8Array(outerKey.length + innerDigest.length);
  outer.set(outerKey);
  outer.set(innerDigest, outerKey.length);

  return toHex(await sha256(outer));
}
