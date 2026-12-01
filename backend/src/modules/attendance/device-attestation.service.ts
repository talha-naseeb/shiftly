import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { PrismaService } from '../../database/prisma.service';

export type AttestationVerdict = 'VERIFIED' | 'UNATTESTED' | 'FAILED' | 'REPLAYED';

export interface AttestationResult {
  status: AttestationVerdict;
  reason: string;
  provider: string | null;
  deviceRegistrationId: string | null;
}

/**
 * The exact fields a punch signature covers. Any other payload change must
 * produce a different signature, so a tampered coordinate is rejected.
 */
export interface PunchSignaturePayload {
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

const UNATTESTED: AttestationResult = {
  status: 'UNATTESTED',
  reason: 'Punch arrived without a registered device signature.',
  provider: null,
  deviceRegistrationId: null,
};

@Injectable()
export class DeviceAttestationService {
  private readonly logger = new Logger(DeviceAttestationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  static canonicalize(payload: PunchSignaturePayload): string {
    const fields = payload as unknown as Record<string, unknown>;
    return Object.keys(payload)
      .sort()
      .filter((key) => fields[key] !== undefined)
      .map((key) => `${key}=${String(fields[key])}`)
      .join('&');
  }

  /** Shared with the mobile enrolment flow and the tests that forge payloads. */
  static sign(secret: string, payload: PunchSignaturePayload): string {
    return createHmac('sha256', secret).update(DeviceAttestationService.canonicalize(payload)).digest('hex');
  }

  private kek(): Buffer {
    const secret = this.configService.get<string>('attestation.keyEncryptionSecret');
    if (!secret) {
      throw new Error('attestation.keyEncryptionSecret is not configured.');
    }
    return createHash('sha256').update(secret).digest();
  }

  private encrypt(secret: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.kek(), iv);
    const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return [iv.toString('base64'), cipher.getAuthTag().toString('base64'), ciphertext.toString('base64')].join(':');
  }

  private decrypt(record: string): string | null {
    try {
      const [iv, tag, data] = record.split(':');
      const decipher = createDecipheriv('aes-256-gcm', this.kek(), Buffer.from(iv, 'base64'));
      decipher.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
    } catch (error) {
      this.logger.error('Failed to decrypt a device enrolment secret.', error);
      return null;
    }
  }

  /**
   * Registers a device for the caller and returns its signing secret once.
   * Re-enrolling the same deviceId rotates the secret and clears a revocation.
   */
  async enroll(input: {
    userId: string;
    workspaceId?: string | null;
    platform: 'IOS' | 'ANDROID' | 'WEB';
    deviceId?: string;
  }): Promise<{ deviceId: string; secret: string; enrolledAt: Date }> {
    const deviceId = input.deviceId?.trim() || `dev_${randomBytes(8).toString('hex')}`;
    const secret = randomBytes(32).toString('hex');

    const registration = await this.prisma.deviceRegistration.upsert({
      where: { userId_deviceId: { userId: input.userId, deviceId } },
      create: {
        userId: input.userId,
        workspaceId: input.workspaceId ?? null,
        deviceId,
        platform: input.platform,
        secretHash: createHash('sha256').update(secret).digest('hex'),
        secretEncrypted: this.encrypt(secret),
      },
      update: {
        workspaceId: input.workspaceId ?? null,
        platform: input.platform,
        secretHash: createHash('sha256').update(secret).digest('hex'),
        secretEncrypted: this.encrypt(secret),
        revokedAt: null,
        revokedById: null,
      },
      select: { deviceId: true, enrolledAt: true },
    });

    return { deviceId, secret, enrolledAt: registration.enrolledAt };
  }

  async revoke(input: { userId: string; deviceId: string; actorId?: string | null }) {
    const registration = await this.prisma.deviceRegistration.findUnique({
      where: { userId_deviceId: { userId: input.userId, deviceId: input.deviceId } },
      select: { id: true, revokedAt: true },
    });

    if (!registration) {
      return { revoked: false as const, reason: 'unknown_device' as const };
    }

    if (!registration.revokedAt) {
      await this.prisma.deviceRegistration.update({
        where: { id: registration.id },
        data: { revokedAt: new Date(), revokedById: input.actorId ?? null },
      });
    }

    return { revoked: true as const, reason: 'revoked' as const };
  }

  async listForUser(userId: string) {
    return this.prisma.deviceRegistration.findMany({
      where: { userId },
      orderBy: { enrolledAt: 'desc' },
      select: {
        deviceId: true,
        platform: true,
        enrolledAt: true,
        lastSeenAt: true,
        revokedAt: true,
      },
    });
  }

  /**
   * Turns the evidence a punch carries into a server-side verdict. Nothing here
   * trusts a client-declared boolean; a missing signature is UNATTESTED, never VERIFIED.
   */
  async verify(input: {
    userId: string;
    deviceId?: string;
    signature?: string;
    payload: PunchSignaturePayload;
    windowSeconds?: number;
  }): Promise<AttestationResult> {
    if (!input.deviceId || !input.signature) {
      return UNATTESTED;
    }

    const registration = await this.prisma.deviceRegistration.findUnique({
      where: { userId_deviceId: { userId: input.userId, deviceId: input.deviceId } },
      select: { id: true, secretEncrypted: true, revokedAt: true },
    });

    if (!registration) {
      return { status: 'FAILED', reason: 'Device is not enrolled for this account.', provider: 'DEVICE_KEY_HMAC', deviceRegistrationId: null };
    }

    if (registration.revokedAt) {
      return { status: 'FAILED', reason: 'Device enrolment has been revoked.', provider: 'DEVICE_KEY_HMAC', deviceRegistrationId: registration.id };
    }

    const secret = this.decrypt(registration.secretEncrypted);
    if (!secret) {
      return { status: 'FAILED', reason: 'Device secret could not be decrypted.', provider: 'DEVICE_KEY_HMAC', deviceRegistrationId: registration.id };
    }

    const expected = DeviceAttestationService.sign(secret, input.payload);
    const provided = Buffer.from(input.signature, 'utf8');
    const reference = Buffer.from(expected, 'utf8');
    if (provided.length !== reference.length || !timingSafeEqual(provided, reference)) {
      return { status: 'FAILED', reason: 'Punch signature does not match the enrolled device key.', provider: 'DEVICE_KEY_HMAC', deviceRegistrationId: registration.id };
    }

    const windowSeconds =
      input.windowSeconds ??
      (this.configService.get<number>('attestation.signatureWindowSeconds') || 300);
    const signedAt = new Date(input.payload.clientTimestamp).getTime();
    if (!Number.isFinite(signedAt) || Math.abs(Date.now() - signedAt) > windowSeconds * 1000) {
      return { status: 'FAILED', reason: 'Punch signature is outside the accepted time window.', provider: 'DEVICE_KEY_HMAC', deviceRegistrationId: registration.id };
    }

    if (input.payload.clientEventId) {
      const duplicate = await this.prisma.attendanceRecord.findFirst({
        where: { userId: input.userId, clientEventId: input.payload.clientEventId },
        select: { id: true },
      });
      if (duplicate) {
        return { status: 'REPLAYED', reason: 'This punch event has already been recorded.', provider: 'DEVICE_KEY_HMAC', deviceRegistrationId: registration.id };
      }
    }

    await this.prisma.deviceRegistration.update({
      where: { id: registration.id },
      data: { lastSeenAt: new Date() },
    });

    return {
      status: 'VERIFIED',
      reason: 'Signature verified against the enrolled device key.',
      provider: 'DEVICE_KEY_HMAC',
      deviceRegistrationId: registration.id,
    };
  }
}
