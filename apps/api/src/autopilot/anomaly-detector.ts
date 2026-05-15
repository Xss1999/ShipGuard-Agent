// ============================================================================
// F31 - Autopilot Auto-Rollback — 异常检测器
// 对比部署前基线与当前指标，判断是否触发自动回滚。
// 支持 Prometheus/Sentry（通过 ObservabilityService）和日志级别降级。
// ============================================================================

import { Injectable, Optional, Logger } from "@nestjs/common";
import { ObservabilityService } from "../observability/observability.service";
import type {
  DeploymentBaseline,
  AnomalyDetectionResult,
  Anomaly,
  AnomalyThresholds,
} from "./rollback-models";
import { DEFAULT_THRESHOLDS } from "./rollback-models";

/**
 * 异常检测器 —— 核心职责：
 * 1. 在部署前捕获基线指标快照
 * 2. 在观察窗口内对比当前指标与基线，判断是否异常
 * 3. 优雅降级：当 Prometheus 不可用时，使用 Sentry 计数和内置计数器作为后备
 */
@Injectable()
export class AnomalyDetector {
  private readonly logger = new Logger(AnomalyDetector.name);

  /** 内置错误计数器（用于无 Prometheus 时的降级检测） */
  private internalErrorCount = 0;

  /** 可配置阈值 */
  private readonly thresholds: AnomalyThresholds;

  constructor(
    @Optional() private readonly observability: ObservabilityService | null,
  ) {
    // 从环境变量读取可配置阈值，未配置则使用默认值
    this.thresholds = {
      errorRateMultiplier: this.readEnvNumber("ROLLBACK_ERROR_RATE_MULTIPLIER", DEFAULT_THRESHOLDS.errorRateMultiplier),
      latencyMultiplier: this.readEnvNumber("ROLLBACK_LATENCY_MULTIPLIER", DEFAULT_THRESHOLDS.latencyMultiplier),
      sentryNewErrorThreshold: this.readEnvNumber("ROLLBACK_SENTRY_ERROR_THRESHOLD", DEFAULT_THRESHOLDS.sentryNewErrorThreshold),
      observationWindowMinutes: this.readEnvNumber("ROLLBACK_OBSERVATION_WINDOW_MINUTES", DEFAULT_THRESHOLDS.observationWindowMinutes),
      checkIntervalMs: this.readEnvNumber("ROLLBACK_CHECK_INTERVAL_MS", DEFAULT_THRESHOLDS.checkIntervalMs),
    };
  }

  // ============================================================================
  // 公开方法
  // ============================================================================

  /**
   * 捕获部署前基线快照。
   * 当 ObservabilityService 可用时查询 Prometheus；不可用时使用零值降级。
   * @returns 基线快照
   */
  async captureBaseline(): Promise<DeploymentBaseline> {
    const capturedAt = new Date();

    if (this.observability) {
      try {
        const [errorRate, latencyP99, requestCount] = await Promise.all([
          this.observability.getErrorRate(5),
          this.observability.getLatencyP99(5),
          this.observability.getRequestCount(5),
        ]);
        const sentryErrorCount = this.observability.getSentryErrorCount();

        this.logger.log(
          `基线已捕获: errorRate=${errorRate.toFixed(2)}%, latencyP99=${latencyP99.toFixed(4)}s, requests=${requestCount}, sentryErrors=${sentryErrorCount}`
        );

        return { errorRate, latencyP99, requestCount, sentryErrorCount, capturedAt };
      } catch (err) {
        this.logger.warn(`Prometheus 查询失败，使用零值基线: ${(err as Error).message}`);
      }
    }

    // 优雅降级：无 ObservabilityService 或查询失败时，使用零值 + 当前 Sentry 计数
    this.logger.warn("ObservabilityService 不可用，使用零值基线（降级模式）");
    const sentryErrorCount = this.observability?.getSentryErrorCount() ?? 0;
    return { errorRate: 0, latencyP99: 0, requestCount: 0, sentryErrorCount, capturedAt };
  }

  /**
   * 检测异常 —— 对比当前指标与基线，判断是否触发回滚。
   *
   * 检测规则（可配置）：
   * - 错误率 > 基线 × 倍数阈值（默认 5x）
   * - P99 延迟 > 基线 × 倍数阈值（默认 2x）
   * - Sentry 新增错误数 > 阈值（默认 10）
   *
   * @param baseline 部署前基线快照
   * @returns 检测结果，含异常列表和是否回滚建议
   */
  async detectAnomalies(baseline: DeploymentBaseline): Promise<AnomalyDetectionResult> {
    const anomalies: Anomaly[] = [];

    if (this.observability) {
      await this.detectPrometheusAnomalies(baseline, anomalies);
    } else {
      await this.detectFallbackAnomalies(baseline, anomalies);
    }

    // Sentry 错误计数检测（ObservabilityService 可用时补充检测）
    if (this.observability) {
      this.detectSentryAnomalies(baseline, anomalies);
    }

    const severity = this.calculateSeverity(anomalies);
    const shouldRollback = anomalies.length > 0;

    if (anomalies.length > 0) {
      this.logger.warn(
        `检测到 ${anomalies.length} 个异常，严重级别: ${severity}，建议回滚: ${shouldRollback}`,
      );
    }

    return { shouldRollback, anomalies, severity };
  }

  /**
   * 获取可配置的观察窗口时长（分钟）。
   */
  getObservationWindowMinutes(): number {
    return this.thresholds.observationWindowMinutes;
  }

  /**
   * 递增内部错误计数器（供外部模块在无 Prometheus 时手动上报）。
   */
  incrementErrorCount(): void {
    this.internalErrorCount++;
  }

  /**
   * 获取并重置内部错误计数器。
   */
  drainErrorCount(): number {
    const count = this.internalErrorCount;
    this.internalErrorCount = 0;
    return count;
  }

  // ============================================================================
  // 内部方法
  // ============================================================================

  /**
   * 通过 ObservabilityService 查询 Prometheus 指标并检测异常。
   */
  private async detectPrometheusAnomalies(
    baseline: DeploymentBaseline,
    anomalies: Anomaly[],
  ): Promise<void> {
    if (!this.observability) return;

    try {
      const windowMin = this.thresholds.observationWindowMinutes;
      const [currentErrorRate, currentLatency, currentRequests] = await Promise.all([
        this.observability.getErrorRate(windowMin),
        this.observability.getLatencyP99(windowMin),
        this.observability.getRequestCount(windowMin),
      ]);

      // 1. 错误率飙升检测
      if (baseline.errorRate > 0 && currentErrorRate > baseline.errorRate * this.thresholds.errorRateMultiplier) {
        const ratio = currentErrorRate / baseline.errorRate;
        anomalies.push({
          type: "error_rate_spike",
          currentValue: Math.round(currentErrorRate * 100) / 100,
          baselineValue: Math.round(baseline.errorRate * 100) / 100,
          threshold: this.thresholds.errorRateMultiplier,
          message: `错误率从 ${baseline.errorRate.toFixed(2)}% 飙升至 ${currentErrorRate.toFixed(2)}% (${ratio.toFixed(1)}x 基线)`,
        });
      }

      // 如果基线错误率为 0 但当前有显著错误率（> 1%）
      if (baseline.errorRate === 0 && currentErrorRate > 1) {
        anomalies.push({
          type: "error_rate_spike",
          currentValue: Math.round(currentErrorRate * 100) / 100,
          baselineValue: 0,
          threshold: this.thresholds.errorRateMultiplier,
          message: `基线无错误，但当前错误率升至 ${currentErrorRate.toFixed(2)}%（可能为新引入错误）`,
        });
      }

      // 2. P99 延迟飙升检测
      if (baseline.latencyP99 > 0 && currentLatency > baseline.latencyP99 * this.thresholds.latencyMultiplier) {
        const ratio = currentLatency / baseline.latencyP99;
        anomalies.push({
          type: "latency_spike",
          currentValue: Math.round(currentLatency * 10000) / 10000,
          baselineValue: Math.round(baseline.latencyP99 * 10000) / 10000,
          threshold: this.thresholds.latencyMultiplier,
          message: `P99 延迟从 ${baseline.latencyP99.toFixed(3)}s 增至 ${currentLatency.toFixed(3)}s (${ratio.toFixed(1)}x 基线)`,
        });
      }

      this.logger.verbose(
        `Prometheus 检测完成: errRate=${currentErrorRate.toFixed(2)}%, p99=${currentLatency.toFixed(4)}s, reqs=${currentRequests}`
      );
    } catch (err) {
      this.logger.warn(`Prometheus 异常检测失败: ${(err as Error).message}`);
    }
  }

  /**
   * Sentry 新增错误数检测（对比基线快照与当前计数）。
   */
  private detectSentryAnomalies(
    baseline: DeploymentBaseline,
    anomalies: Anomaly[],
  ): void {
    if (!this.observability) return;

    const currentSentryCount = this.observability.getSentryErrorCount();
    const newErrors = currentSentryCount - baseline.sentryErrorCount;

    if (newErrors > this.thresholds.sentryNewErrorThreshold) {
      anomalies.push({
        type: "error_count_threshold",
        currentValue: newErrors,
        baselineValue: baseline.sentryErrorCount,
        threshold: this.thresholds.sentryNewErrorThreshold,
        message: `Sentry 在观察窗口内捕获 ${newErrors} 个新错误（阈值: ${this.thresholds.sentryNewErrorThreshold}）`,
      });
    }
  }

  /**
   * 降级模式：无 Prometheus 时，通过内置计数器和日志进行基础异常检测。
   */
  private async detectFallbackAnomalies(
    _baseline: DeploymentBaseline,
    anomalies: Anomaly[],
  ): Promise<void> {
    // 降级模式：检查内置错误计数器
    const internalErrors = this.drainErrorCount();
    if (internalErrors > this.thresholds.sentryNewErrorThreshold) {
      anomalies.push({
        type: "error_count_threshold",
        currentValue: internalErrors,
        baselineValue: 0,
        threshold: this.thresholds.sentryNewErrorThreshold,
        message: `降级模式：观察窗口内记录 ${internalErrors} 个内部错误（阈值: ${this.thresholds.sentryNewErrorThreshold}），Prometheus 不可用`,
      });
    }
  }

  /**
   * 根据异常数量和类型计算最高严重级别。
   */
  private calculateSeverity(
    anomalies: Anomaly[],
  ): "low" | "medium" | "high" | "critical" {
    if (anomalies.length === 0) return "low";

    const hasLatency = anomalies.some((a) => a.type === "latency_spike");
    const hasErrorSpike = anomalies.some((a) => a.type === "error_rate_spike");
    const hasErrorCount = anomalies.some((a) => a.type === "error_count_threshold");

    // 关键：同时存在错误率飙升和延迟飙升
    if (hasErrorSpike && hasLatency) return "critical";
    // 高：错误率飙升
    if (hasErrorSpike) return "high";
    // 中：延迟飙升或多个 Sentry 错误
    if (hasLatency || anomalies.length >= 2) return "medium";
    // 低：少量 Sentry 错误
    return "low";
  }

  /**
   * 从环境变量读取数值，解析失败时返回默认值。
   */
  private readEnvNumber(key: string, defaultValue: number): number {
    const raw = process.env[key]?.trim();
    if (!raw) return defaultValue;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : defaultValue;
  }
}
