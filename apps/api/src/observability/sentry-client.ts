import { Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";

/** Sentry 事件严重级别 */
type SentryLevel = "fatal" | "error" | "warning" | "info" | "debug";

/** Sentry 异常帧 */
interface SentryFrame {
  filename?: string;
  function?: string;
  lineno?: number;
}

/** Sentry 异常链元素 */
interface SentryExceptionValue {
  type: string;
  value: string;
  stacktrace?: { frames: SentryFrame[] };
}

/** Sentry 事件结构 */
interface SentryEvent {
  event_id: string;
  timestamp: number;
  level: SentryLevel;
  platform: string;
  exception?: {
    values: SentryExceptionValue[];
  };
  message?: string;
  extra?: Record<string, unknown>;
  /* eslint-disable @typescript-eslint/naming-convention */
  /* eslint-enable @typescript-eslint/naming-convention */
}

/**
 * 轻量级 Sentry 客户端。
 *
 * 不依赖 @sentry/node，使用 Node.js 内置 fetch 直接调用
 * Sentry HTTP Envelope API。未配置 DSN 时所有方法为空操作（no-op），
 * 保证服务在未配置 Sentry 时正常运行。
 *
 * 所有已捕获的事件存储在内存中，供 /metrics 端点上报统计信息。
 */
@Injectable()
export class SentryClient {
  private enabled = false;
  private dsnHost: string | null = null;
  private dsnPublicKey: string | null = null;
  private dsnProjectId: string | null = null;

  /** 已捕获的错误总数（计数器） */
  private capturedErrorCount = 0;

  constructor(dsn: string | null) {
    const trimmed = dsn?.trim();
    if (trimmed) {
      this.parseDsn(trimmed);
    }
  }

  // ---- 公开方法 ----

  /** 是否已启用 Sentry */
  isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * 捕获异常并发送到 Sentry。
   *
   * @param error - Error 对象
   * @param context - 可选的额外上下文信息
   */
  captureException(error: Error, context?: Record<string, unknown>): void {
    if (!this.enabled) return;

    this.capturedErrorCount++;

    const event = this.buildEvent({
      level: "error",
      exception: {
        values: [
          {
            type: error.name || "Error",
            value: error.message || String(error)
          }
        ]
      },
      extra: context
    });

    this.sendEnvelope(event);
  }

  /**
   * 发送消息事件到 Sentry。
   *
   * @param message - 消息文本
   * @param level - 严重级别，默认 "info"
   */
  captureMessage(
    message: string,
    level: "error" | "warning" | "info" = "info"
  ): void {
    if (!this.enabled) return;

    if (level === "error") {
      this.capturedErrorCount++;
    }

    const event = this.buildEvent({
      level,
      message
    });

    this.sendEnvelope(event);
  }

  /** 返回已捕获的错误总数（供 metrics 使用） */
  getCapturedErrorCount(): number {
    return this.capturedErrorCount;
  }

  // ---- 内部方法 ----

  /** 解析 Sentry DSN，提取 host / public key / project id */
  private parseDsn(dsn: string): void {
    try {
      const url = new URL(dsn);
      this.dsnHost = url.host;
      this.dsnPublicKey = url.username;
      // 移除路径前后的斜杠（DSN path 为 /project_id）
      this.dsnProjectId = url.pathname.replace(/^\//, "").replace(/\/$/, "");

      if (this.dsnHost && this.dsnPublicKey && this.dsnProjectId) {
        this.enabled = true;
      }
    } catch {
      // DSN 格式无效，保持 disabled
    }
  }

  /** 构建最小化的 Sentry 事件对象 */
  private buildEvent(overrides: {
    level: SentryLevel;
    exception?: { values: SentryExceptionValue[] };
    message?: string;
    extra?: Record<string, unknown>;
  }): SentryEvent {
    return {
      event_id: randomUUID().replace(/-/g, ""),
      timestamp: Date.now() / 1000,
      platform: "node",
      ...overrides
    };
  }

  /** 通过 HTTP Envelope API 发送事件到 Sentry */
  private async sendEnvelope(event: SentryEvent): Promise<void> {
    if (!this.dsnHost || !this.dsnPublicKey || !this.dsnProjectId) return;

    try {
      const envelope = this.buildEnvelopeBody(event);
      const url = `https://${this.dsnHost}/api/${this.dsnProjectId}/envelope/`;

      await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-sentry-envelope",
          "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${this.dsnPublicKey}`
        },
        body: envelope
      });
      // fire-and-forget — 发送失败不影响主流程
    } catch {
      // 优雅降级：静默忽略发送失败
    }
  }

  /**
   * 构建 Sentry Envelope 格式。
   *
   * Envelope 格式为多行 JSON（以 \n 分隔）：
   *   1. Envelope Header（事件元信息）
   *   2. Item Header（负载类型和长度）
   *   3. Item Body（事件 JSON）
   */
  private buildEnvelopeBody(event: SentryEvent): string {
    const eventPayload = JSON.stringify(event);

    const envelopeHeader = JSON.stringify({
      /* eslint-disable @typescript-eslint/naming-convention */
      event_id: event.event_id,
      sent_at: new Date().toISOString()
      /* eslint-enable @typescript-eslint/naming-convention */
    });

    const itemHeader = JSON.stringify({
      type: "event",
      content_type: "application/json",
      length: Buffer.byteLength(eventPayload)
    });

    return `${envelopeHeader}\n${itemHeader}\n${eventPayload}\n`;
  }
}
