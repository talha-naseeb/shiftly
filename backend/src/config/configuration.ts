const DEV_JWT_SECRET = 'macqhr-local-development-only-secret-change-me';
const DEV_DATABASE_URL =
  'postgresql://macqhr_user:secure_password@localhost:5432/macqhr_db?schema=public';

function resolveRequiredValue(
  name: string,
  value: string | undefined,
  devFallback: string,
  environment: string,
): string {
  const normalized = value?.trim() ?? '';

  if (normalized.length > 0) {
    return normalized;
  }

  if (environment === 'production') {
    throw new Error(
      `${name} must be set in production. Refusing to start with a development default.`,
    );
  }

  return devFallback;
}

export function parseTrustProxy(
  raw: string | undefined,
): boolean | number | string {
  const value = raw?.trim();
  if (!value) return false;

  const normalized = value.toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false' || normalized === 'off' || normalized === 'no') {
    return false;
  }
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}

export interface AppConfig {
  port: number;
  environment: string;
  databaseUrl: string;
  databaseUrlUnpooled: string;
  neon: {
    branch: string | null;
    branchId: string | null;
  };
  jwt: {
    secret: string;
  };
  security: {
    defaultGeofenceRadiusMeters: number;
    maxAllowedGpsAccuracyMeters: number;
    maxAllowedNtpDriftMinutes: number;
    trustProxy: boolean | number | string;
  };
  attestation: {
    keyEncryptionSecret: string;
    signatureWindowSeconds: number;
    offlineSyncWindowHours: number;
  };
  queue: {
    workerEnabled: boolean;
    pollIntervalMs: number;
    batchSize: number;
    maxAttempts: number;
    backoffBaseMs: number;
    staleLockMs: number;
  };
  email: {
    // Phase C: outbound mail transport for the EMAIL outbox handler. Empty means
    // "no transport configured" — the handler then throws so the row backs off and
    // lands in DEAD instead of pretending the mail was sent.
    webhookUrl: string;
    from: string;
  };
  saudiLabor: {
    gosiEmployeeRate: number;
    gosiEmployerRate: number;
  };
  azure: {
    tenantId: string;
    clientId: string;
    clientSecret: string;
  };
  auth: {
    accessTokenTtl: string;
    refreshTokenDays: number;
    absoluteSessionHours: number;
    superAdminAbsoluteSessionHours: number;
    maxFailedLogins: number;
    lockoutMinutes: number;
  };
  sso: {
    enabled: boolean;
  };
  // Phase E (WS5/WS6): observability + shared rate-limit storage.
  observability: {
    /** Sentry DSN; empty = error tracking disabled (no-op). */
    sentryDsn: string;
    /** 'json' for one-JSON-object-per-line request logs; anything else = human format. */
    logFormat: string;
  };
  redis: {
    /** REDIS_URL; empty = throttler uses in-process storage. */
    url: string;
  };
}

export default (): AppConfig => {
  const environment = process.env.NODE_ENV || 'development';
  const jwtSecret = resolveRequiredValue(
    'JWT_SECRET',
    process.env.JWT_SECRET,
    DEV_JWT_SECRET,
    environment,
  );

  if (environment === 'production' && jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters in production.');
  }

  const databaseUrl = resolveRequiredValue(
    'DATABASE_URL',
    process.env.DATABASE_URL,
    DEV_DATABASE_URL,
    environment,
  );
  const databaseUrlUnpooled =
    process.env.DATABASE_URL_UNPOOLED?.trim() || databaseUrl;

  return {
    port: parseInt(process.env.PORT || '4000', 10),
    environment,
    databaseUrl,
    databaseUrlUnpooled,
    neon: {
      branch: process.env.NEON_BRANCH?.trim() || null,
      branchId: process.env.NEON_BRANCH_ID?.trim() || null,
    },
    jwt: {
      secret: jwtSecret,
    },
    security: {
      defaultGeofenceRadiusMeters: parseFloat(
        process.env.DEFAULT_GEOFENCE_RADIUS_METERS || '150',
      ),
      maxAllowedGpsAccuracyMeters: parseFloat(
        process.env.MAX_ALLOWED_GPS_ACCURACY_METERS || '50',
      ),
      maxAllowedNtpDriftMinutes: parseFloat(
        process.env.MAX_ALLOWED_NTP_DRIFT_MINUTES || '5',
      ),
      trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
    },
    // Phase C: the outbox queue is drained by an in-process worker. Tests drive it
    // explicitly, so the loop stays off unless a caller asks for it.
    queue: {
      workerEnabled:
        process.env.QUEUE_WORKER_ENABLED !== undefined
          ? ['true', '1', 'yes'].includes(process.env.QUEUE_WORKER_ENABLED.toLowerCase())
          : environment !== 'test',
      pollIntervalMs: parseInt(process.env.QUEUE_POLL_INTERVAL_MS || '5000', 10),
      batchSize: parseInt(process.env.QUEUE_BATCH_SIZE || '25', 10),
      maxAttempts: parseInt(process.env.QUEUE_MAX_ATTEMPTS || '5', 10),
      backoffBaseMs: parseInt(process.env.QUEUE_BACKOFF_BASE_MS || '30000', 10),
      staleLockMs: parseInt(process.env.QUEUE_STALE_LOCK_MS || '300000', 10),
    },
    email: {
      webhookUrl: process.env.EMAIL_WEBHOOK_URL || '',
      from: process.env.EMAIL_FROM || 'no-reply@shiftly.app',
    },
    // Phase B: device enrolment secrets are stored encrypted with this KEK, and a
    // punch signature is only accepted inside the skew window.
    attestation: {
      keyEncryptionSecret: resolveRequiredValue(
        'DEVICE_KEY_ENCRYPTION_SECRET',
        process.env.DEVICE_KEY_ENCRYPTION_SECRET,
        'macqhr-local-device-key-secret-change-me',
        environment,
      ),
      signatureWindowSeconds: parseInt(
        process.env.PUNCH_SIGNATURE_WINDOW_SECONDS || '300',
        10,
      ),
      offlineSyncWindowHours: parseInt(
        process.env.OFFLINE_SYNC_WINDOW_HOURS || '72',
        10,
      ),
    },
    saudiLabor: {
      gosiEmployeeRate: parseFloat(
        process.env.SAUDI_GOSI_EMPLOYEE_RATE || '0.0975',
      ),
      gosiEmployerRate: parseFloat(
        process.env.SAUDI_GOSI_EMPLOYER_RATE || '0.1175',
      ),
    },
    azure: {
      tenantId: process.env.AZURE_TENANT_ID || '',
      clientId: process.env.AZURE_CLIENT_ID || '',
      clientSecret: process.env.AZURE_CLIENT_SECRET || '',
    },
    auth: {
      accessTokenTtl: process.env.JWT_ACCESS_EXPIRATION || '15m',
      refreshTokenDays: parseInt(process.env.REFRESH_TOKEN_DAYS || '7', 10),
      absoluteSessionHours: parseInt(process.env.SESSION_ABSOLUTE_HOURS || '720', 10),
      superAdminAbsoluteSessionHours: parseInt(process.env.SUPER_ADMIN_SESSION_HOURS || '8', 10),
      maxFailedLogins: parseInt(process.env.MAX_FAILED_LOGINS || '5', 10),
      lockoutMinutes: parseInt(process.env.LOCKOUT_MINUTES || '15', 10),
    },
    sso: {
      enabled: process.env.SSO_ENABLED === 'true',
    },
    observability: {
      sentryDsn: process.env.SENTRY_DSN || '',
      logFormat: process.env.LOG_FORMAT || 'human',
    },
    redis: {
      url: process.env.REDIS_URL || '',
    },
  };
};
