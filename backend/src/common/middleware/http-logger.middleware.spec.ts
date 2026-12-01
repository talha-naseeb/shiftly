import {
  HttpRequestLogEntry,
  formatHttpLogLine,
  redactSensitiveUrl,
  resolveHttpLogLevel,
} from './http-logger.middleware';

const entry: HttpRequestLogEntry = {
  requestId: 'req-123',
  method: 'GET',
  path: '/api/employees?limit=25',
  statusCode: 200,
  durationMs: 12,
  clientIp: '127.0.0.1',
  timestamp: '2026-11-30T12:00:00.000Z',
  level: 'info',
};

describe('http-logger.middleware helpers (Phase E WS5)', () => {
  it('maps status codes to log levels', () => {
    expect(resolveHttpLogLevel(200)).toBe('info');
    expect(resolveHttpLogLevel(404)).toBe('warn');
    expect(resolveHttpLogLevel(500)).toBe('error');
  });

  it('keeps the historical human format byte for byte', () => {
    expect(formatHttpLogLine(entry, 'human')).toBe(
      '📡 [reqId=req-123] [GET] /api/employees?limit=25 -> 200 (12ms) [from 127.0.0.1]',
    );
    expect(formatHttpLogLine({ ...entry, statusCode: 503 }, undefined)).toContain('⚠️');
  });

  it('emits one parseable JSON object in json mode', () => {
    const parsed = JSON.parse(formatHttpLogLine(entry, 'json'));
    expect(parsed).toEqual({ context: 'HTTP', ...entry });
  });

  it('still redacts sensitive query parameters', () => {
    expect(redactSensitiveUrl('/api/auth?token=abc123&ok=1')).toBe(
      '/api/auth?token=[REDACTED]&ok=1',
    );
  });
});
