import { Injectable } from "@nestjs/common";

/**
 * 进程内指标存储 — 无外部依赖的 Prometheus 计数器/直方图
 *
 * 用于 MetricsController 暴露 Prometheus 格式指标，
 * 通过 HttpMetricsInterceptor 累加请求计数。
 */
@Injectable()
export class MetricsStore {
  // ---- 计数器 ----
  httpRequestsTotal = 0;

  // ---- 直方图桶（分析任务耗时，单位秒） ----
  private analysisJobDurations: number[] = [];
  private static readonly HISTOGRAM_BUCKETS = [5, 10, 30, 60, 120, 300, 600];

  /** 递增 HTTP 请求计数器 */
  incrementHttpRequests(): void {
    this.httpRequestsTotal++;
  }

  /** 记录分析任务耗时 */
  recordAnalysisJobDuration(seconds: number): void {
    this.analysisJobDurations.push(seconds);
    // 保留最近 1000 条，避免内存泄漏
    if (this.analysisJobDurations.length > 1000) {
      this.analysisJobDurations = this.analysisJobDurations.slice(-500);
    }
  }

  /** 获取分析任务耗时直方图数据 */
  getAnalysisJobHistogram(): { sum: number; count: number; buckets: Record<string, number> } {
    const durations = this.analysisJobDurations;
    const sum = durations.reduce((a, b) => a + b, 0);
    const buckets: Record<string, number> = {};

    for (const bound of MetricsStore.HISTOGRAM_BUCKETS) {
      buckets[bound.toFixed(3)] = durations.filter((d) => d <= bound).length;
    }
    buckets["+Inf"] = durations.length;

    return { sum, count: durations.length, buckets };
  }
}
