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
}

const CLEANUP_INTERVAL_MS = 60_000;
const CLEANUP_MAX_AGE_MS = 120_000;

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, BucketEntry[]>();
  private lastCleanup = Date.now();

  constructor(private readonly defaultConfig: RateLimitConfig) {}

  check(key: string, config?: Partial<RateLimitConfig>): RateLimitResult {
    this.maybeCleanup();

    const windowMs = config?.windowMs ?? this.defaultConfig.windowMs;
    const maxRequests = config?.maxRequests ?? this.defaultConfig.maxRequests;
    const now = Date.now();
    const windowStart = now - windowMs;

    let entries = this.buckets.get(key) ?? [];
    entries = entries.filter((e) => e.timestamp > windowStart);

    const currentCount = entries.reduce((sum, e) => sum + e.count, 0);

    if (currentCount >= maxRequests) {
      const oldestInWindow = entries[0];
      const retryAfterMs = oldestInWindow
        ? Math.max(1, oldestInWindow.timestamp + windowMs - now)
        : windowMs;

      this.buckets.set(key, entries);
      return {
        allowed: false,
        currentCount,
        limit: maxRequests,
        retryAfterMs
      };
    }

    entries.push({ timestamp: now, count: 1 });
    this.buckets.set(key, entries);

    return {
      allowed: true,
      currentCount: currentCount + 1,
      limit: maxRequests,
      retryAfterMs: 0
    };
  }

  reset(key: string): void {
    this.buckets.delete(key);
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
