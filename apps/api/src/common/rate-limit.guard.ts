import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable
} from "@nestjs/common";
import { Request } from "express";
import {
  RateLimitConfig,
  SlidingWindowRateLimiter
} from "./sliding-window-rate-limiter";

export const RATE_LIMITER = Symbol("RATE_LIMITER");
export const RATE_LIMIT_CONFIGS = Symbol("RATE_LIMIT_CONFIGS");

export interface RateLimitConfigs {
  api: RateLimitConfig;
  webhook: RateLimitConfig;
}

const DEFAULT_CONFIGS: RateLimitConfigs = {
  api: { windowMs: 60_000, maxRequests: 100 },
  webhook: { windowMs: 60_000, maxRequests: 30 }
};

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    @Inject(RATE_LIMITER) private readonly limiter: SlidingWindowRateLimiter,
    @Inject(RATE_LIMIT_CONFIGS) private readonly configs: RateLimitConfigs
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const ip = request.ip ?? request.socket?.remoteAddress ?? "unknown";
    const path = request.path;

    let config: RateLimitConfig;
    let keyPrefix: string;

    if (path.startsWith("/webhooks/")) {
      config = this.configs.webhook;
      keyPrefix = "webhook";
    } else if (path.startsWith("/api/v1/")) {
      config = this.configs.api;
      keyPrefix = "api";
    } else {
      return true;
    }

    const key = `${keyPrefix}:${ip}`;
    const result = this.limiter.check(key, config);

    if (!result.allowed) {
      throw new HttpException(
        `Rate limit exceeded. Retry after ${Math.ceil(result.retryAfterMs / 1000)}s.`,
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    return true;
  }
}

export function createRateLimitLimiter(): SlidingWindowRateLimiter {
  return new SlidingWindowRateLimiter(DEFAULT_CONFIGS.api);
}

export function createRateLimitConfigs(): RateLimitConfigs {
  return {
    api: {
      windowMs: parseInt(process.env.RATE_LIMIT_API_WINDOW_MS ?? "60000", 10),
      maxRequests: parseInt(
        process.env.RATE_LIMIT_API_MAX_REQUESTS ?? "100",
        10
      )
    },
    webhook: {
      windowMs: parseInt(
        process.env.RATE_LIMIT_WEBHOOK_WINDOW_MS ?? "60000",
        10
      ),
      maxRequests: parseInt(
        process.env.RATE_LIMIT_WEBHOOK_MAX_REQUESTS ?? "30",
        10
      )
    }
  };
}
