import { Injectable } from "@nestjs/common";
import { PrometheusClient } from "./prometheus-client";
import { SentryClient } from "./sentry-client";

/**
 * 可观测性聚合服务。
 *
 * 封装 PrometheusClient 和 SentryClient，为 MetricsController
 * 提供统一的查询和上报入口。
 */
@Injectable()
export class ObservabilityService {
  constructor(
    private readonly prometheusClient: PrometheusClient,
    private readonly sentryClient: SentryClient
  ) {}

  // ---- Prometheus 查询 ----

  /** 获取 Prometheus 错误率百分比 */
  async getErrorRate(windowMinutes?: number): Promise<number> {
    return this.prometheusClient.getErrorRate(windowMinutes);
  }

  /** 获取 Prometheus P99 延迟（秒） */
  async getLatencyP99(windowMinutes?: number): Promise<number> {
    return this.prometheusClient.getLatencyP99(windowMinutes);
  }

  /** 获取 Prometheus 请求总数 */
  async getRequestCount(windowMinutes?: number): Promise<number> {
    return this.prometheusClient.getRequestCount(windowMinutes);
  }

  // ---- Sentry 上报 ----

  /** 捕获异常并发送到 Sentry */
  captureException(error: Error, context?: Record<string, unknown>): void {
    this.sentryClient.captureException(error, context);
  }

  // ---- 状态查询 ----

  /** 返回各 provider 的配置状态 */
  getHealth(): { prometheus: boolean; sentry: boolean } {
    return {
      prometheus: this.prometheusClient.isConfigured,
      sentry: this.sentryClient.isEnabled()
    };
  }

  /** 返回已捕获的 Sentry 错误总数 */
  getSentryErrorCount(): number {
    return this.sentryClient.getCapturedErrorCount();
  }
}
