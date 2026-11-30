import { timingSafeEqual } from 'crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * Phase E (WS5) — Swagger exposure policy.
 *
 * Before Phase E the docs were disabled in production unless
 * SWAGGER_ENABLED=true, but when opted in they were served to anyone
 * who found the URL. Policy now:
 * - Non-production: docs on (unchanged developer experience).
 * - Production: docs only when SWAGGER_ENABLED=true AND both
 *   SWAGGER_USERNAME and SWAGGER_PASSWORD are set; the docs routes are
 *   then behind HTTP Basic auth. Opt-in without credentials fails
 *   closed — the docs stay off and bootstrap logs why.
 */
export interface SwaggerPolicy {
  enabled: boolean;
  requiresAuth: boolean;
  reason?: string;
}

export function resolveSwaggerPolicy(
  environment: string,
  env: NodeJS.ProcessEnv = process.env,
): SwaggerPolicy {
  if (environment !== 'production') {
    return { enabled: true, requiresAuth: false };
  }
  if (env.SWAGGER_ENABLED !== 'true') {
    return { enabled: false, requiresAuth: false };
  }
  if (!env.SWAGGER_USERNAME || !env.SWAGGER_PASSWORD) {
    return {
      enabled: false,
      requiresAuth: false,
      reason:
        'SWAGGER_ENABLED=true in production requires SWAGGER_USERNAME and SWAGGER_PASSWORD; docs left disabled.',
    };
  }
  return { enabled: true, requiresAuth: true };
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

/** Express middleware enforcing HTTP Basic auth for the docs routes. */
export function createSwaggerBasicAuthMiddleware(
  username: string,
  password: string,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const header = req.headers.authorization ?? '';
    const [scheme, encoded] = header.split(' ');
    let authorized = false;
    if (scheme === 'Basic' && encoded) {
      const decoded = Buffer.from(encoded, 'base64').toString('utf8');
      const separator = decoded.indexOf(':');
      if (separator >= 0) {
        authorized =
          safeEqual(decoded.slice(0, separator), username) &&
          safeEqual(decoded.slice(separator + 1), password);
      }
    }
    if (!authorized) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Shiftly API Docs"');
      res.status(401).json({
        statusCode: 401,
        error: 'Unauthorized',
        message: 'API documentation requires authentication.',
      });
      return;
    }
    next();
  };
}
