import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fetchAdminAttendance, normalizeAttestationStatus } from '../api/client';
import axios from 'axios';

vi.mock('axios', () => {
  const instance = {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
    interceptors: {
      request: { use: vi.fn() },
      response: { use: vi.fn() },
    },
    defaults: { headers: { common: {} } },
  };
  return {
    default: {
      create: vi.fn(() => instance),
      isAxiosError: vi.fn(),
    },
  };
});

function rawPunch(overrides: Record<string, unknown> = {}) {
  return {
    id: 'punch-1',
    type: 'CHECK_IN',
    timestamp: '2026-11-29T08:00:00.000Z',
    distanceToBranch: 12,
    accuracyMeters: 8,
    status: 'FLAGGED',
    securityFlags: ['ATTESTATION_FAILED'],
    isMockLocation: false,
    isDeviceRooted: false,
    biometricVerified: true,
    wasOfflineSynced: false,
    attestationStatus: 'FAILED',
    attestationReason: 'Punch signature does not match the enrolled device key.',
    attestationProvider: 'DEVICE_KEY_HMAC',
    user: { employeeId: 'EMP-001', firstName: 'Sara', lastName: 'Alvi', jobTitle: 'Engineer' },
    branch: { name: 'Riyadh HQ' },
    ...overrides,
  };
}

describe('Web Admin: attendance device attestation', () => {
  let mockClient: any;

  beforeEach(() => {
    vi.clearAllMocks();
    mockClient = (axios.create as any)();
  });

  it('carries the device attestation verdict onto the punch log', async () => {
    mockClient.get.mockResolvedValueOnce({ data: [rawPunch()] });

    const [punch] = await fetchAdminAttendance();

    expect(punch.attestationStatus).toBe('FAILED');
    expect(punch.attestationReason).toBe(
      'Punch signature does not match the enrolled device key.',
    );
  });

  it('treats a punch recorded before device signing existed as unattested', async () => {
    mockClient.get.mockResolvedValueOnce({
      data: [rawPunch({ attestationStatus: undefined, securityFlags: [] })],
    });

    const [punch] = await fetchAdminAttendance();

    expect(punch.attestationStatus).toBe('UNATTESTED');
  });

  it('rejects an unknown attestation status instead of inventing one', () => {
    expect(normalizeAttestationStatus('VERIFIED')).toBe('VERIFIED');
    expect(normalizeAttestationStatus('REPLAYED')).toBe('REPLAYED');
    expect(normalizeAttestationStatus('SOMETHING_NEW')).toBe('UNATTESTED');
    expect(normalizeAttestationStatus(null)).toBe('UNATTESTED');
  });
});
