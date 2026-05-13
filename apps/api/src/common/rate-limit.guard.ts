import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable
} from "@nestjs/common";
import { Request, Response } from "express";
import {
  RateLimitConfig,
  SlidingWindowRateLimiter
} from "./sliding-window-rate-limiter";

export const RATE_LIMITER = Symbol("RATE_LIMITER");
export const RATE_LIMIT_CONFIGS = Symbol("RATE_LIMIT_CONFIGS");

/** 分级速率限制配置：按端点组设置不同限制 */
export interface TieredRateLimitConfigs {
  /** GET /api/v1/ — 读操作 */
  apiRead: RateLimitConfig;
  /** POST/PATCH/DELETE /api/v1/ — 写操作 */
  apiWrite: RateLimitConfig;
  /** POST /webhooks/ — Webhook 接收 */
  webhook: RateLimitConfig;
}

/** 默认分级配置 */
const DEFAULT_CONFIGS: TieredRateLimitConfigs = {
  apiRead: { windowMs: 60_000, maxRequests: 200 },
  apiWrite: { windowMs: 60_000, maxRequests: 60 },
  webhook: { windowMs: 60_000, maxRequests: 100 }
};

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    @Inject(RATE_LIMITER) private readonly limiter: SlidingWindowRateLimiter,
    @Inject(RATE_LIMIT_CONFIGS) private readonly configs: TieredRateLimitConfigs
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const ip = request.ip ?? request.socket?.remoteAddress ?? "unknown";
    const path = request.path;
    const method = request.method.toUpperCase();

    // 健康检查和监控端点不受限
    if (path === "/healthz" || path === "/healthz/detail" || path === "/metrics") {
      return true;
    }

    let config: RateLimitConfig;
    let keyPrefix: string;

    if (path.startsWith("/webhooks/")) {
      config = this.configs.webhook;
      keyPrefix = "webhook";
    } else if (path.startsWith("/api/v1/")) {
      // 区分读写操作
      if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
        config = this.configs.apiRead;
        keyPrefix = "api:read";
      } else {
        config = this.configs.apiWrite;
        keyPrefix = "api:write";
      }
    } else {
      return true;
    }

    const key = `${keyPrefix}:${ip}`;
    const result = await this.limiter.check(key, config);

    // 注入 Rate Limit 响应头
    response.setHeader("X-RateLimit-Limit", String(result.limit));
    response.setHeader("X-RateLimit-Remaining", String(Math.max(0, result.limit - result.currentCount)));
    response.setHeader("X-RateLimit-Reset", String(Math.ceil(result.resetAtMs / 1000)));

    if (!result.allowed) {
      response.setHeader("Retry-After", String(Math.ceil(result.retryAfterMs / 1000)));
      throw new HttpException(
        `Rate limit exceeded. Retry after ${Math.ceil(result.retryAfterMs / 1000)}s.`,
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    return true;
  }
}

export function createRateLimitLimiter(): SlidingWindowRateLimiter {
  const redisUrl = process.env.REDIS_URL;
  return new SlidingWindowRateLimiter(DEFAULT_CONFIGS.apiRead, redisUrl);
}

export function createRateLimitConfigs(): TieredRateLimitConfigs {
  return {
    apiRead: {
      windowMs: parseInt(process.env.RATE_LIMIT_API_READ_WINDOW_MS ?? "60000", 10),
      maxRequests: parseInt(process.env.RATE_LIMIT_API_READ_MAX_REQUESTS ?? "200", 10)
    },
    apiWrite: {
      windowMs: parseInt(process.env.RATE_LIMIT_API_WRITE_WINDOW_MS ?? "60000", 10),
      maxRequests: parseInt(process.env.RATE_LIMIT_API_WRITE_MAX_REQUESTS ?? "60", 10)
    },
    webhook: {
      windowMs: parseInt(process.env.RATE_LIMIT_WEBHOOK_WINDOW_MS ?? "60000", 10),
      maxRequests: parseInt(process.env.RATE_LIMIT_WEBHOOK_MAX_REQUESTS ?? "100", 10)
    }
  };
}
