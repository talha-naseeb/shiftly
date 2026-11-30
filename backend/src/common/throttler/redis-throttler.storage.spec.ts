import {
  RedisEvalClient,
  RedisThrottlerStorage,
  createThrottlerStorage,
} from './redis-throttler.storage';

/**
 * In-test stand-in for Redis: executes the same sliding-window semantics
 * as the Lua script, in memory. The Lua itself runs only against a real
 * Redis (none exists in the verify environment — see PHASE-E-REPORT).
 */
class FakeRedis implements RedisEvalClient {
  private readonly windows = new Map<string, Array<{ at: number; member: string }>>();

  on(): unknown {
    return undefined;
  }

  async eval(
    _script: string,
    _numberOfKeys: number,
    ...args: Array<string | number>
  ): Promise<unknown> {
    const [key, nowRaw, ttlRaw, member] = args;
    const now = Number(nowRaw);
    const ttl = Number(ttlRaw);
    const entries = (this.windows.get(String(key)) ?? []).filter(
      (entry) => entry.at > now - ttl,
    );
    entries.push({ at: now, member: String(member) });
    this.windows.set(String(key), entries);
    const oldest = entries[0];
    const timeToExpire = oldest
      ? Math.max(0, Math.ceil((oldest.at + ttl - now) / 1000))
      : Math.ceil(ttl / 1000);
    return [entries.length, timeToExpire];
  }
}

class FailingRedis implements RedisEvalClient {
  on(): unknown {
    return undefined;
  }

  async eval(): Promise<unknown> {
    throw new Error('Connection is closed.');
  }
}

describe('RedisThrottlerStorage (Phase E WS6)', () => {
  it('counts hits inside the window and reports expiry seconds', async () => {
    const storage = new RedisThrottlerStorage(new FakeRedis());
    const ttl = 60_000;
    expect(await storage.increment('ip-1', ttl)).toEqual({
      totalHits: 1,
      timeToExpire: 60,
    });
    expect((await storage.increment('ip-1', ttl)).totalHits).toBe(2);
    expect((await storage.increment('ip-2', ttl)).totalHits).toBe(1);
  });

  it('degrades to in-process counters when Redis errors, without throwing', async () => {
    const storage = new RedisThrottlerStorage(new FailingRedis());
    const first = await storage.increment('ip-9', 60_000);
    const second = await storage.increment('ip-9', 60_000);
    expect(first.totalHits).toBe(1);
    expect(second.totalHits).toBe(2);
    expect(second.timeToExpire).toBeGreaterThan(0);
    expect(second.timeToExpire).toBeLessThanOrEqual(60);
  });
});

describe('createThrottlerStorage (Phase E WS6)', () => {
  const original = process.env.REDIS_URL;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.REDIS_URL;
    } else {
      process.env.REDIS_URL = original;
    }
  });

  it('returns undefined (Nest default memory storage) when REDIS_URL is unset', () => {
    delete process.env.REDIS_URL;
    expect(createThrottlerStorage()).toBeUndefined();
  });
});
