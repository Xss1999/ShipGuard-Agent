import Redis from "ioredis";

interface BucketEntry {
  timestamp: number;
  count: number;
}

export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
}

export interface RateLimitResult {
  allowed: boolean;
  currentCount: number;
  limit: number;
  retryAfterMs: number;
  /** 窗口起始时间戳（用于 X-RateLimit-Reset header） */
  resetAtMs: number;
}

const CLEANUP_INTERVAL_MS = 60_000;
const CLEANUP_MAX_AGE_MS = 120_000;

/**
 * 滑动窗口 Rate Limiter。
 * 当提供 Redis URL 时使用 Redis sorted set 实现（分布式安全），
 * 否则 fallback 到内存实现。
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, BucketEntry[]>();
  private lastCleanup = Date.now();
  private redis?: Redis;

  constructor(
    private readonly defaultConfig: RateLimitConfig,
    redisUrl?: string
  ) {
    if (redisUrl) {
      this.redis = new Redis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        retryStrategy: () => null // 连接失败不重试，直接 fallback
      });
      this.redis.connect().catch(() => {
        // Redis 连接失败，使用内存 fallback
        this.redis = undefined;
      });
    }
  }

  async check(key: string, config?: Partial<RateLimitConfig>): Promise<RateLimitResult> {
    const windowMs = config?.windowMs ?? this.defaultConfig.windowMs;
    const maxRequests = config?.maxRequests ?? this.defaultConfig.maxRequests;

    if (this.redis && this.redis.status === "ready") {
      return this.redisCheck(key, maxRequests, windowMs);
    }

    return this.memoryCheck(key, maxRequests, windowMs);
  }

  /** 同步版本（用于向后兼容，优先使用 async check） */
  checkSync(key: string, config?: Partial<RateLimitConfig>): RateLimitResult {
    const windowMs = config?.windowMs ?? this.defaultConfig.windowMs;
    const maxRequests = config?.maxRequests ?? this.defaultConfig.maxRequests;
    return this.memoryCheck(key, maxRequests, windowMs);
  }

  reset(key: string): void {
    this.buckets.delete(key);
    if (this.redis) {
      this.redis.del(`ratelimit:${key}`).catch(() => {});
    }
  }

  /** Redis sorted set 滑动窗口 */
  private async redisCheck(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
    const redisKey = `ratelimit:${key}`;
    const now = Date.now();
    const windowStart = now - windowMs;
    const member = `${now}-${Math.random().toString(36).slice(2)}`;

    try {
      const pipe = this.redis!.pipeline();
      pipe.zremrangebyscore(redisKey, 0, windowStart);
      pipe.zadd(redisKey, now, member);
      pipe.zcard(redisKey);
      pipe.pexpire(redisKey, windowMs + 1000);
      const results = await pipe.exec();

      if (!results) {
        return this.memoryCheck(key, limit, windowMs);
      }

      const count = results[2][1] as number;
      const resetAtMs = now + windowMs;

      if (count > limit) {
        // 超限：移除刚添加的记录
        this.redis!.zrem(redisKey, member).catch(() => {});
        return {
          allowed: false,
          currentCount: count - 1,
          limit,
          retryAfterMs: Math.ceil(windowMs / 1000) * 1000,
          resetAtMs
        };
      }

      return {
        allowed: true,
        currentCount: count,
        limit,
        retryAfterMs: 0,
        resetAtMs
      };
    } catch {
      return this.memoryCheck(key, limit, windowMs);
    }
  }

  /** 内存 fallback */
  private memoryCheck(key: string, limit: number, windowMs: number): RateLimitResult {
    this.maybeCleanup();

    const now = Date.now();
    const windowStart = now - windowMs;

    let entries = this.buckets.get(key) ?? [];
    entries = entries.filter((e) => e.timestamp > windowStart);

    const currentCount = entries.reduce((sum, e) => sum + e.count, 0);

    if (currentCount >= limit) {
      const oldestInWindow = entries[0];
      const retryAfterMs = oldestInWindow
        ? Math.max(1, oldestInWindow.timestamp + windowMs - now)
        : windowMs;

      this.buckets.set(key, entries);
      return {
        allowed: false,
        currentCount,
        limit,
        retryAfterMs,
        resetAtMs: now + windowMs
      };
    }

    entries.push({ timestamp: now, count: 1 });
    this.buckets.set(key, entries);

    return {
      allowed: true,
      currentCount: currentCount + 1,
      limit,
      retryAfterMs: 0,
      resetAtMs: now + windowMs
    };
  }

  private maybeCleanup(): void {
    const now = Date.now();
    if (now - this.lastCleanup < CLEANUP_INTERVAL_MS) return;
    this.lastCleanup = now;

    const cutoff = now - CLEANUP_MAX_AGE_MS;
    for (const [key, entries] of this.buckets) {
      const filtered = entries.filter((e) => e.timestamp > cutoff);
      if (filtered.length === 0) {
        this.buckets.delete(key);
      } else {
        this.buckets.set(key, filtered);
      }
    }
  }
}
