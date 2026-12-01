import { Logger } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';

/**
 * The record type is not re-exported from the @nestjs/throttler v5
 * package index, so it is recovered structurally from the interface.
 */
type ThrottlerStorageRecord = Awaited<
  ReturnType<ThrottlerStorage['increment']>
>;

/**
 * Phase E (WS6) — Redis-backed throttler storage with an in-process
 * fallback, for @nestjs/throttler v5 (`increment(key, ttlMs)` →
 * `{ totalHits, timeToExpireSeconds }`).
 *
 * Behaviour:
 * - REDIS_URL unset → `createThrottlerStorage()` returns undefined and
 *   Nest keeps its default in-memory storage. Local dev and the test
 *   suites therefore need NO Redis, exactly as before Phase E.
 * - REDIS_URL set → counters live in Redis (a sliding window per key,
 *   implemented as a sorted set scored by hit time — the same semantics
 *   as the built-in memory storage, which decrements each hit after
 *   its ttl). All instances of the API then share one rate-limit view.
 * - Redis unreachable/erroring at request time → the storage degrades
 *   to a per-process in-memory window and logs a warning (throttled to
 *   one per minute). Rate limiting must never take the API down.
 *
 * ioredis is loaded lazily with require() so the package is only needed
 * when REDIS_URL is actually configured; if it is missing, the factory
 * logs the exact install command and falls back to memory storage.
 */
export interface RedisEvalClient {
  eval(
    script: string,
    numberOfKeys: number,
    ...args: Array<string | number>
  ): Promise<unknown>;
  on(event: string, listener: (...args: any[]) => void): unknown;
}

/**
 * Sliding-window increment, executed atomically by Redis:
 * prune hits older than the window, record this hit, count the window,
 * and report the seconds until the oldest hit leaves the window.
 */
const SLIDING_WINDOW_SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local ttl = tonumber(ARGV[2])
local member = ARGV[3]
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - ttl)
redis.call('ZADD', key, now, member)
local hits = redis.call('ZCARD', key)
local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
local timeToExpire = math.ceil(ttl / 1000)
if oldest[2] then
  timeToExpire = math.max(0, math.ceil((tonumber(oldest[2]) + ttl - now) / 1000))
end
redis.call('PEXPIRE', key, ttl)
return { hits, timeToExpire }
`;

export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly memory = new Map<
    string,
    { totalHits: number; expiresAt: number }
  >();
  private lastFallbackWarningAt = 0;

  constructor(private readonly redis: RedisEvalClient) {}

  async increment(key: string, ttl: number): Promise<ThrottlerStorageRecord> {
    const now = Date.now();
    try {
      const result = (await this.redis.eval(
        SLIDING_WINDOW_SCRIPT,
        1,
        `throttle:${key}`,
        now,
        ttl,
        `${now}-${Math.random().toString(36).slice(2)}`,
      )) as [number, number];
      return {
        totalHits: Number(result[0]),
        timeToExpire: Number(result[1]),
      };
    } catch (error) {
      this.warnFallback(error);
      return this.incrementMemory(key, ttl, now);
    }
  }

  /** Fixed-window in-process fallback (mirrors the default storage's shape). */
  private incrementMemory(
    key: string,
    ttl: number,
    now: number,
  ): ThrottlerStorageRecord {
    const existing = this.memory.get(key);
    if (!existing || existing.expiresAt <= now) {
      this.memory.set(key, { totalHits: 1, expiresAt: now + ttl });
      return { totalHits: 1, timeToExpire: Math.ceil(ttl / 1000) };
    }
    existing.totalHits += 1;
    return {
      totalHits: existing.totalHits,
      timeToExpire: Math.max(
        0,
        Math.ceil((existing.expiresAt - now) / 1000),
      ),
    };
  }

  private warnFallback(error: unknown): void {
    const now = Date.now();
    if (now - this.lastFallbackWarningAt < 60_000) {
      return;
    }
    this.lastFallbackWarningAt = now;
    this.logger.warn(
      `Redis throttler storage unavailable (${error instanceof Error ? error.message : String(error)}); ` +
        'falling back to in-process counters until Redis recovers.',
    );
  }
}

export function createThrottlerStorage(): ThrottlerStorage | undefined {
  const logger = new Logger('ThrottlerStorage');
  const url = process.env.REDIS_URL?.trim();
  if (!url) {
    return undefined;
  }
  try {
    // Lazy require: ioredis is a runtime-only dependency of this path.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const RedisCtor = require('ioredis');
    const client = new RedisCtor(url, {
      // Fail fast into the in-process fallback instead of queueing
      // requests behind a dead Redis.
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    }) as RedisEvalClient;
    // Connection errors are handled per-call by the storage fallback;
    // this listener only prevents an unhandled 'error' event crash.
    client.on('error', () => undefined);
    logger.log('Throttler storage: Redis (REDIS_URL is configured).');
    return new RedisThrottlerStorage(client);
  } catch (error) {
    logger.warn(
      `REDIS_URL is set but ioredis could not be loaded (${error instanceof Error ? error.message : String(error)}). ` +
        'Using in-process throttler storage. To enable Redis storage run: npm install ioredis',
    );
    return undefined;
  }
}
