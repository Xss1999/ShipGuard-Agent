import { Injectable } from "@nestjs/common";

/** Prometheus instant-query 返回的单条结果 */
export interface PrometheusQueryResult {
  metric: Record<string, string>;
  /** [timestamp, value] — timestamp 是 Unix 时间戳（秒），value 是字符串 */
  value: [number, string];
}

/**
 * Prometheus HTTP API 客户端。
 *
 * 使用 Node.js 内置 fetch 查询 Prometheus /api/v1/query 端点。
 * 当 prometheusUrl 为 null 或调用失败时，所有方法返回空/0 值，
 * 保证服务在未配置 Prometheus 时正常运行。
 */
@Injectable()
export class PrometheusClient {
  constructor(private readonly prometheusUrl: string | null) {}

  /** 是否已配置 Prometheus 地址 */
  get isConfigured(): boolean {
    return !!this.prometheusUrl?.trim();
  }

  /**
   * 执行 PromQL instant query。
   *
   * @param promql - PromQL 查询表达式
   * @returns 查询结果数组；未配置或出错时返回空数组
   */
  async query(promql: string): Promise<PrometheusQueryResult[]> {
    if (!this.isConfigured || !this.prometheusUrl) return [];

    try {
      const url = `${this.prometheusUrl}/api/v1/query?query=${encodeURIComponent(promql)}`;
      const response = await fetch(url);

      if (!response.ok) return [];

      const body = (await response.json()) as {
        status: string;
        data?: { resultType: string; result: PrometheusQueryResult[] };
      };

      if (body.status !== "success" || !body.data?.result) return [];

      return body.data.result;
    } catch {
      // 优雅降级：fetch 失败时返回空结果
      return [];
    }
  }

  /**
   * 获取窗口内的错误率百分比。
   *
   * @param windowMinutes - 统计窗口（分钟），默认 5 分钟
   * @returns 错误率百分比（0-100），未配置或查询失败时返回 0
   */
  async getErrorRate(windowMinutes: number = 5): Promise<number> {
    const promql = `rate(http_requests_total{status=~"5.."}[${windowMinutes}m]) / rate(http_requests_total[${windowMinutes}m]) * 100`;
    const results = await this.query(promql);
    if (results.length === 0) return 0;

    const value = parseFloat(results[0].value[1]);
    return Number.isFinite(value) ? value : 0;
  }

  /**
   * 获取窗口内的 P99 延迟。
   *
   * @param windowMinutes - 统计窗口（分钟），默认 5 分钟
   * @returns P99 延迟（秒），未配置或查询失败时返回 0
   */
  async getLatencyP99(windowMinutes: number = 5): Promise<number> {
    const promql = `histogram_quantile(0.99, rate(http_request_duration_seconds_bucket[${windowMinutes}m]))`;
    const results = await this.query(promql);
    if (results.length === 0) return 0;

    const value = parseFloat(results[0].value[1]);
    return Number.isFinite(value) ? value : 0;
  }

  /**
   * 获取窗口内的请求总数。
   *
   * @param windowMinutes - 统计窗口（分钟），默认 5 分钟
   * @returns 请求总数，未配置或查询失败时返回 0
   */
  async getRequestCount(windowMinutes: number = 5): Promise<number> {
    const promql = `increase(http_requests_total[${windowMinutes}m])`;
    const results = await this.query(promql);
    if (results.length === 0) return 0;

    const total = results.reduce(
      (sum, r) => sum + parseFloat(r.value[1]),
      0
    );
    return Number.isFinite(total) ? total : 0;
  }
}
