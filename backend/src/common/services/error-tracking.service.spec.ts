import {
  ErrorTrackingService,
  parseSentryDsn,
} from './error-tracking.service';

describe('parseSentryDsn (Phase E WS5)', () => {
  it('parses a standard DSN into an envelope endpoint', () => {
    expect(parseSentryDsn('https://abc123@o42.ingest.sentry.io/987')).toEqual({
      envelopeUrl: 'https://o42.ingest.sentry.io/api/987/envelope/',
      publicKey: 'abc123',
      projectId: '987',
      raw: 'https://abc123@o42.ingest.sentry.io/987',
    });
  });

  it('returns null for unset, empty and malformed values', () => {
    expect(parseSentryDsn(undefined)).toBeNull();
    expect(parseSentryDsn('')).toBeNull();
    expect(parseSentryDsn('not a url')).toBeNull();
    expect(parseSentryDsn('https://sentry.example.com/123')).toBeNull();
  });
});

describe('ErrorTrackingService (Phase E WS5)', () => {
  const originalFetch = globalThis.fetch;
  const originalDsn = process.env.SENTRY_DSN;

  afterEach(() => {
    (globalThis as any).fetch = originalFetch;
    if (originalDsn === undefined) {
      delete process.env.SENTRY_DSN;
    } else {
      process.env.SENTRY_DSN = originalDsn;
    }
  });

  it('is a strict no-op when no DSN is configured', () => {
    delete process.env.SENTRY_DSN;
    const fetchSpy = jest.fn();
    (globalThis as any).fetch = fetchSpy;
    const service = new ErrorTrackingService();
    expect(service.isEnabled).toBe(false);
    expect(() =>
      service.captureException(new Error('boom'), { statusCode: 500 }),
    ).not.toThrow();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('posts a Sentry envelope when a DSN is configured, and never throws on transport failure', async () => {
    process.env.SENTRY_DSN = 'https://abc123@o42.ingest.sentry.io/987';
    const fetchSpy = jest
      .fn()
      .mockRejectedValue(new Error('network down'));
    (globalThis as any).fetch = fetchSpy;
    const service = new ErrorTrackingService();
    expect(service.isEnabled).toBe(true);
    expect(() =>
      service.captureException(new Error('kaboom'), {
        requestId: 'req-1',
        method: 'POST',
        path: '/api/payroll/runs',
        statusCode: 500,
      }),
    ).not.toThrow();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://o42.ingest.sentry.io/api/987/envelope/');
    expect(init.headers['X-Sentry-Auth']).toContain('sentry_key=abc123');
    const lines = String(init.body).split('\n');
    expect(JSON.parse(lines[0]).event_id).toBeTruthy();
    expect(JSON.parse(lines[1]).type).toBe('event');
    const event = JSON.parse(lines[2]);
    expect(event.exception.values[0].value).toBe('kaboom');
    expect(event.tags).toEqual({ request_id: 'req-1', status_code: '500' });
    // Let the rejected fetch settle; the service must swallow it.
    await new Promise((resolve) => setImmediate(resolve));
  });
});
