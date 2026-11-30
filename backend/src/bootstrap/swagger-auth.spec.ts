import {
  createSwaggerBasicAuthMiddleware,
  resolveSwaggerPolicy,
} from './swagger-auth';

describe('resolveSwaggerPolicy (Phase E WS5)', () => {
  it('keeps docs on without auth outside production', () => {
    expect(resolveSwaggerPolicy('development', {})).toEqual({
      enabled: true,
      requiresAuth: false,
    });
    expect(resolveSwaggerPolicy('test', {})).toEqual({
      enabled: true,
      requiresAuth: false,
    });
  });

  it('keeps docs off in production without explicit opt-in', () => {
    expect(resolveSwaggerPolicy('production', {})).toEqual({
      enabled: false,
      requiresAuth: false,
    });
  });

  it('fails closed when production opt-in lacks credentials', () => {
    const policy = resolveSwaggerPolicy('production', {
      SWAGGER_ENABLED: 'true',
    });
    expect(policy.enabled).toBe(false);
    expect(policy.reason).toContain('SWAGGER_USERNAME');
  });

  it('enables docs behind auth when opted in with credentials', () => {
    expect(
      resolveSwaggerPolicy('production', {
        SWAGGER_ENABLED: 'true',
        SWAGGER_USERNAME: 'ops',
        SWAGGER_PASSWORD: 's3cret',
      }),
    ).toEqual({ enabled: true, requiresAuth: true });
  });
});

describe('createSwaggerBasicAuthMiddleware (Phase E WS5)', () => {
  const middleware = createSwaggerBasicAuthMiddleware('ops', 's3cret');

  function run(headers: Record<string, string | undefined>) {
    const res = {
      headers: {} as Record<string, string>,
      statusCode: 0,
      body: undefined as unknown,
      setHeader(name: string, value: string) {
        this.headers[name] = value;
      },
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(payload: unknown) {
        this.body = payload;
        return this;
      },
    };
    const next = jest.fn();
    middleware({ headers } as any, res as any, next);
    return { res, next };
  }

  it('rejects missing and wrong credentials with a 401 challenge', () => {
    const missing = run({});
    expect(missing.res.statusCode).toBe(401);
    expect(missing.res.headers['WWW-Authenticate']).toContain('Basic');
    expect(missing.next).not.toHaveBeenCalled();

    const wrong = run({
      authorization:
        'Basic ' + Buffer.from('ops:wrong').toString('base64'),
    });
    expect(wrong.res.statusCode).toBe(401);
    expect(wrong.next).not.toHaveBeenCalled();
  });

  it('passes valid credentials through', () => {
    const ok = run({
      authorization:
        'Basic ' + Buffer.from('ops:s3cret').toString('base64'),
    });
    expect(ok.next).toHaveBeenCalledTimes(1);
    expect(ok.res.statusCode).toBe(0);
  });
});
