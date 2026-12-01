import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';

/**
 * Phase E (WS5) — error tracking behind a Sentry-compatible interface.
 *
 * No account and no SDK dependency: when SENTRY_DSN is unset (every
 * environment today) `captureException` is a strict no-op, so wiring it
 * into the exception filter costs nothing. When a DSN IS configured,
 * events are delivered straight to the Sentry envelope ingestion
 * endpoint (the same wire format the official SDKs use) with the
 * built-in fetch — fire-and-forget, short timeout, and every failure
 * swallowed so error reporting can never break a request.
 *
 * DSN format: https://<publicKey>@<host>[:port]/<projectId>
 */
export interface SentryDsn {
  envelopeUrl: string;
  publicKey: string;
  projectId: string;
  /** The DSN exactly as configured, echoed in the envelope header. */
  raw: string;
}

export function parseSentryDsn(raw: string | undefined | null): SentryDsn | null {
  const value = raw?.trim();
  if (!value) {
    return null;
  }
  try {
    const url = new URL(value);
    const publicKey = url.username;
    const projectId = url.pathname.replace(/\//g, '');
    if (!publicKey || !projectId) {
      return null;
    }
    return {
      envelopeUrl: `${url.protocol}//${url.host}/api/${projectId}/envelope/`,
      publicKey,
      projectId,
      raw: value,
    };
  } catch {
    return null;
  }
}

export interface ErrorTrackingContext {
  requestId?: string | null;
  method?: string;
  path?: string;
  statusCode?: number;
  userId?: string | null;
}

@Injectable()
export class ErrorTrackingService {
  private readonly logger = new Logger(ErrorTrackingService.name);
  private readonly dsn: SentryDsn | null;

  constructor(@Optional() config?: ConfigService) {
    const configured =
      config?.get<string>('observability.sentryDsn') ?? process.env.SENTRY_DSN;
    this.dsn = parseSentryDsn(configured);
    if (configured && !this.dsn) {
      this.logger.warn(
        'SENTRY_DSN is set but malformed; error tracking stays disabled.',
      );
    }
  }

  get isEnabled(): boolean {
    return this.dsn !== null;
  }

  captureException(error: unknown, context: ErrorTrackingContext = {}): void {
    if (!this.dsn) {
      return;
    }
    try {
      const eventId = randomUUID().replace(/-/g, '');
      const err = error instanceof Error ? error : new Error(String(error));
      const event = {
        event_id: eventId,
        timestamp: new Date().toISOString(),
        platform: 'node',
        level: 'error',
        logger: 'shiftly-backend',
        server_name: process.env.RENDER_SERVICE_NAME || 'shiftly-backend',
        exception: {
          values: [
            {
              type: err.name || 'Error',
              value: err.message || 'Unknown error',
              stacktrace: err.stack
                ? { frames: [{ filename: err.stack.split('\n')[1]?.trim() || '' }] }
                : undefined,
            },
          ],
        },
        request: {
          method: context.method,
          url: context.path,
        },
        tags: {
          ...(context.requestId ? { request_id: context.requestId } : {}),
          ...(context.statusCode
            ? { status_code: String(context.statusCode) }
            : {}),
        },
        user: context.userId ? { id: context.userId } : undefined,
      };
      const envelope =
        JSON.stringify({
          event_id: eventId,
          sent_at: new Date().toISOString(),
          dsn: this.dsn.raw,
        }) +
        '\n' +
        JSON.stringify({ type: 'event', content_type: 'application/json' }) +
        '\n' +
        JSON.stringify(event);

      const fetchFn: typeof fetch | undefined = (globalThis as any).fetch;
      if (typeof fetchFn !== 'function') {
        return;
      }
      void fetchFn(this.dsn.envelopeUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-sentry-envelope',
          'X-Sentry-Auth':
            `Sentry sentry_version=7, sentry_client=shiftly-backend/1.0, ` +
            `sentry_key=${this.dsn.publicKey}`,
        },
        body: envelope,
        signal:
          typeof AbortSignal !== 'undefined' &&
          typeof AbortSignal.timeout === 'function'
            ? AbortSignal.timeout(2000)
            : undefined,
      }).catch(() => undefined);
    } catch {
      // Error reporting must never throw into the request path.
    }
  }
}
