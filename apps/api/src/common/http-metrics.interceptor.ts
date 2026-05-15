import { Injectable, NestInterceptor, ExecutionContext, CallHandler } from "@nestjs/common";
import { Observable } from "rxjs";
import { tap } from "rxjs/operators";
import { MetricsStore } from "../observability/metrics-store";

/**
 * HTTP 请求指标拦截器 — 统计请求总数
 *
 * 每次 HTTP 请求完成后递增计数器，供 /metrics 端点暴露。
 */
@Injectable()
export class HttpMetricsInterceptor implements NestInterceptor {
  constructor(private readonly metricsStore: MetricsStore) {}

  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      tap({
        next: () => this.metricsStore.incrementHttpRequests(),
        error: () => this.metricsStore.incrementHttpRequests()
      })
    );
  }
}
