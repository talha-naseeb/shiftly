import { Injectable, NestMiddleware, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Request, Response, NextFunction } from 'express';

const SENSITIVE_QUERY_KEYS =
  /([?&](?:token|access_token|accessToken|refresh_token|refreshToken|password|secret|nationalId|iqamaNumber)=)[^&#]*/gi;

export interface HttpRequestLogEntry {
  requestId: string;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  clientIp: string;
  timestamp: string;
  /** Phase E (WS5): severity derived from the status code. */
  level: 'info' | 'warn' | 'error';
}

export function resolveHttpLogLevel(
  statusCode: number,
): HttpRequestLogEntry['level'] {
  if (statusCode >= 500) return 'error';
  if (statusCode >= 400) return 'warn';
  return 'info';
}

/**
 * Phase E (WS5): structured logging. The default 'human' format is the
 * historical one-line console format, byte for byte. With
 * LOG_FORMAT=json the same entry is emitted as one JSON object per line
 * on stdout, ready for a log aggregator to parse.
 */
export function formatHttpLogLine(
  entry: HttpRequestLogEntry,
  format: string | undefined,
): string {
  if (format === 'json') {
    return JSON.stringify({ context: 'HTTP', ...entry });
  }
  const icon = entry.statusCode >= 400 ? '⚠️' : '📡';
  return (
    `${icon} [reqId=${entry.requestId}] [${entry.method}] ${entry.path} ` +
    `-> ${entry.statusCode} (${entry.durationMs}ms) [from ${entry.clientIp}]`
  );
}

const MAX_RECENT_HTTP_LOGS = 200;
const recentHttpLogs: HttpRequestLogEntry[] = [];

export function getRecentHttpLogs(limit = 50, minStatus?: number): HttpRequestLogEntry[] {
  const capped = Math.min(MAX_RECENT_HTTP_LOGS, Math.max(1, Number(limit) || 50));
  const filtered =
    typeof minStatus === 'number' && !Number.isNaN(minStatus)
      ? recentHttpLogs.filter((entry) => entry.statusCode >= minStatus)
      : recentHttpLogs;
  return filtered.slice(0, capped);
}

export function redactSensitiveUrl(url: string): string {
  return url
    .replace(/[\r\n]/g, '')
    .replace(SENSITIVE_QUERY_KEYS, '$1[REDACTED]');
}

@Injectable()
export class HttpLoggerMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP');

  use(req: Request, res: Response, next: NextFunction): void {
    const { method, originalUrl, ip } = req;
    const incomingReqId = req.headers['x-request-id'];
    const rawReqId =
      typeof incomingReqId === 'string' && incomingReqId.trim().length > 0
        ? incomingReqId.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64)
        : randomUUID();
    const requestId = rawReqId || randomUUID();

    (req as any).requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    const start = Date.now();

    res.on('finish', () => {
      const { statusCode } = res;
      const duration = Date.now() - start;
      const forwarded = req.headers['x-forwarded-for'];
      const rawIp =
        (typeof forwarded === 'string'
          ? forwarded.split(',')[0]
          : forwarded?.[0]) ||
        req.socket.remoteAddress ||
        ip ||
        'unknown';
      const clientIp = rawIp.replace(/[\r\n]/g, '').trim();
      const safeUrl = redactSensitiveUrl(originalUrl);

      const entry: HttpRequestLogEntry = {
        requestId,
        method,
        path: safeUrl,
        statusCode,
        durationMs: duration,
        clientIp,
        timestamp: new Date().toISOString(),
        level: resolveHttpLogLevel(statusCode),
      };
      recentHttpLogs.unshift(entry);
      if (recentHttpLogs.length > MAX_RECENT_HTTP_LOGS) {
        recentHttpLogs.length = MAX_RECENT_HTTP_LOGS;
      }
      if (process.env.LOG_FORMAT === 'json') {
        // Written raw so aggregators get one clean JSON object per line
        // (the Nest logger would wrap it in its own text format).
        process.stdout.write(`${formatHttpLogLine(entry, 'json')}\n`);
      } else {
        this.logger.log(formatHttpLogLine(entry, 'human'));
      }
    });

    next();
  }
}
