/**
 * Offline Resilience & Anti-Tamper Attendance Queue + Saudi Labor Law / GOSI Calculator
 * Implements RULES.md Section 4.3 & Section 5:
 * - Offline punch queueing sealed with the enrolled device HMAC-SHA256 key
 * - Saudi Labor Law GOSI calculation (9.75% Employee / 11.75% Employer contribution)
 * - Wage Protection System (WPS / Mudad) record formatting
 */

import {
  canonicalizePunchPayload,
  hmacSha256Hex,
  Sha256,
} from './punchSignature';

export type OfflinePunchType = 'CHECK_IN' | 'CHECK_OUT' | 'BREAK_START' | 'BREAK_END';

export interface OfflineAttendancePunch {
  /** queueId echoed back by /attendance/offline-sync */
  id: string;
  employeeId: string;
  action: OfflinePunchType;
  clientTimestampIso: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  branchId: string;
  deviceId: string;
  clientEventId: string;
  /** HMAC-SHA256 over the canonical payload, keyed with the device enrolment secret. */
  signatureHash: string;
  synced: boolean;
}

/**
 * A queued punch that could not be sealed because this install has no enrolled
 * device key yet (first launch while offline). It still reaches the server so the
 * hour is not lost, and the backend records it as UNATTESTED for HR review.
 */
export type UnsignedOfflinePunch = OfflineAttendancePunch & { signatureHash: '' };

export function queueUnsignedOfflinePunch(params: {
  employeeId: string;
  action: OfflinePunchType;
  clientEventId: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  branchId: string;
  timestampIso?: string;
}): UnsignedOfflinePunch {
  return {
    id: params.clientEventId,
    employeeId: params.employeeId,
    action: params.action,
    clientTimestampIso: params.timestampIso ?? new Date().toISOString(),
    latitude: params.latitude,
    longitude: params.longitude,
    accuracyMeters: params.accuracyMeters,
    branchId: params.branchId,
    deviceId: '',
    clientEventId: params.clientEventId,
    signatureHash: '',
    synced: false,
  };
}

export interface GosiCalculationBreakdown {
  basicSalarySar: number;
  housingAllowanceSar: number;
  contributoryWageSar: number; // capped at 45,000 SAR per Saudi GOSI regulations
  employeeDeductionSar: number; // 9.75% (9% Annuities + 0.75% SANED unemployment)
  employerContributionSar: number; // 9% Annuities + 2% Occupational Hazards + 0.75% SANED
  netPayableAfterGosiSar: number;
  mudadWpsCompliant: boolean;
}

export const GOSI_MAX_CONTRIBUTORY_CAP_SAR = 45000;
export const GOSI_EMPLOYEE_RATE = 0.0975; // 9.75% for Saudi nationals
export const GOSI_EMPLOYER_RATE = 0.1175; // 11.75%

/** The exact body /attendance/offline-sync expects for one queued punch. */
export function toOfflineSyncItem(punch: OfflineAttendancePunch) {
  return {
    queueId: punch.id,
    type: punch.action,
    latitude: punch.latitude,
    longitude: punch.longitude,
    accuracyMeters: punch.accuracyMeters,
    clientTimestamp: punch.clientTimestampIso,
    deviceId: punch.deviceId,
    punchSignature: punch.signatureHash,
    clientEventId: punch.clientEventId,
    branchId: punch.branchId,
  };
}

function signaturePayload(punch: OfflineAttendancePunch) {
  return {
    userId: punch.employeeId,
    deviceId: punch.deviceId,
    type: punch.action,
    clientTimestamp: punch.clientTimestampIso,
    latitude: punch.latitude,
    longitude: punch.longitude,
    accuracyMeters: punch.accuracyMeters,
    branchId: punch.branchId,
    clientEventId: punch.clientEventId,
  };
}

/**
 * Generates the device-key HMAC that seals an offline punch, so neither the
 * coordinates nor the timestamp can be edited in local storage before sync.
 */
export function generatePunchSignature(
  secret: string,
  payload: ReturnType<typeof signaturePayload>,
  sha256: Sha256,
): Promise<string> {
  return hmacSha256Hex(secret, canonicalizePunchPayload(payload), sha256);
}

/**
 * Verifies that a queued offline punch has not been tampered with since creation.
 */
export async function verifyPunchSignature(
  punch: OfflineAttendancePunch,
  secret: string,
  sha256: Sha256,
): Promise<boolean> {
  const expected = await generatePunchSignature(
    secret,
    signaturePayload(punch),
    sha256,
  );
  return timingSafeEqualHex(punch.signatureHash, expected);
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Creates a signed offline attendance punch ready for storage & sync.
 */
export async function createSignedOfflinePunch(
  params: {
    employeeId: string;
    action: OfflinePunchType;
    latitude: number;
    longitude: number;
    accuracyMeters: number;
    branchId: string;
    deviceId: string;
    secret: string;
    clientEventId: string;
    timestampIso?: string;
  },
  sha256: Sha256,
): Promise<OfflineAttendancePunch> {
  const clientTimestampIso = params.timestampIso ?? new Date().toISOString();
  const base = {
    id: params.clientEventId,
    employeeId: params.employeeId,
    action: params.action,
    clientTimestampIso,
    latitude: params.latitude,
    longitude: params.longitude,
    accuracyMeters: params.accuracyMeters,
    branchId: params.branchId,
    deviceId: params.deviceId,
    clientEventId: params.clientEventId,
    synced: false,
  };

  return {
    ...base,
    signatureHash: await generatePunchSignature(
      params.secret,
      signaturePayload(base as OfflineAttendancePunch),
      sha256,
    ),
  };
}

/**
 * Calculates Saudi GOSI & Mudad WPS compliance breakdown per RULES.md Section 5.2.
 */
export function calculateSaudiGosiBreakdown(params: {
  basicSalarySar: number;
  housingAllowanceSar: number;
  transportAllowanceSar: number;
  overtimeSar: number;
  iban: string;
}): GosiCalculationBreakdown {
  const rawSubjectWage = params.basicSalarySar + params.housingAllowanceSar;
  const contributoryWageSar = Math.min(
    GOSI_MAX_CONTRIBUTORY_CAP_SAR,
    Math.max(0, rawSubjectWage)
  );

  const employeeDeductionSar =
    Math.round(contributoryWageSar * GOSI_EMPLOYEE_RATE * 100) / 100;
  const employerContributionSar =
    Math.round(contributoryWageSar * GOSI_EMPLOYER_RATE * 100) / 100;

  const grossSalary =
    params.basicSalarySar +
    params.housingAllowanceSar +
    params.transportAllowanceSar +
    params.overtimeSar;

  const netPayableAfterGosiSar =
    Math.round((grossSalary - employeeDeductionSar) * 100) / 100;

  const normalizedIban = params.iban.replace(/\s+/g, '').toUpperCase();
  const mudadWpsCompliant =
    normalizedIban.startsWith('SA') && normalizedIban.length === 24;

  return {
    basicSalarySar: params.basicSalarySar,
    housingAllowanceSar: params.housingAllowanceSar,
    contributoryWageSar,
    employeeDeductionSar,
    employerContributionSar,
    netPayableAfterGosiSar,
    mudadWpsCompliant,
  };
}
