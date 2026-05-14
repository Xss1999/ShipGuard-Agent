import { Injectable, Logger } from "@nestjs/common";

/**
 * Sentry 堆栈帧 — 解析后的标准化格式
 *
 * file_path 经过路径归一化处理，去除前缀和哈希
 */
export interface ParsedStackFrame {
  /** 文件路径（归一化后，如 src/utils/parser.ts） */
  filePath: string;
  /** 行号（1-based，非负整數） */
  line: number;
  /** 列号（0-based，非负整數） */
  column: number;
  /** 函数名（匿名函数为 "<anonymous>"） */
  functionName: string;
  /** 是否来自 node_modules（第三方依赖帧） */
  inApp: boolean;
}

/**
 * Sentry 解析后的错误事件
 */
export interface ParsedSentryError {
  /** Sentry event_id */
  eventId: string;
  /** 错误消息 */
  message: string;
  /** 错误类型（如 TypeError, Error） */
  errorType: string;
  /** 严重级别 */
  level: string;
  /** 发生时间戳（ISO 8601） */
  timestamp: string;
  /** 项目标识 */
  project: string;
  /** 环境 */
  environment: string;
  /** 受影响用户数 */
  affectedUsers: number;
  /** 错误频率（最近 24 小时内发生次数） */
  frequency: number;
  /** 解析后的堆栈帧列表 */
  stackFrames: ParsedStackFrame[];
  /** 平台 */
  platform: string;
}

// ---- Sentry Webhook 原始载荷类型 ----

interface SentryWebhookFrame {
  filename?: string;
  function?: string;
  abs_path?: string;
  lineno?: number;
  colno?: number;
  in_app?: boolean;
  module?: string;
  context_line?: string;
}

interface SentryWebhookStacktrace {
  frames: SentryWebhookFrame[];
}

interface SentryWebhookExceptionValue {
  type: string;
  value: string;
  stacktrace?: SentryWebhookStacktrace;
}

interface SentryWebhookException {
  values: SentryWebhookExceptionValue[];
}

interface SentryWebhookEvent {
  event_id: string;
  level: string;
  platform: string;
  timestamp: number;
  message?: string;
  exception?: SentryWebhookException;
  project?: number;
  environment?: string;
  user?: {
    id?: string;
    ip_address?: string;
  };
  tags?: Array<[string, string]>;
}

interface SentryWebhookPayload {
  action: string;
  data: {
    event: SentryWebhookEvent;
    triggered_rule?: string;
  };
}

/** 需要处理的严重级别（只处理 error 及更高级别） */
const PROCESSABLE_LEVELS = new Set(["error", "fatal"]);

/** 跳过处理的严重级别 */
const SKIPPED_LEVELS = new Set(["warning", "info", "debug"]);

/**
 * SentryIngestor — Sentry Webhook 接收器
 *
 * 职责：
 * 1. 解析 Sentry Webhook 原始载荷
 * 2. 过滤低严重级别（warning/info/debug 跳过）
 * 3. 提取错误消息、堆栈帧、频率、受影响用户数
 * 4. 堆栈帧路径归一化
 */
@Injectable()
export class SentryIngestor {
  private readonly logger = new Logger(SentryIngestor.name);

  /**
   * 解析 Sentry webhook 载荷为结构化错误事件
   *
   * @param rawBody - webhook 原始请求体
   * @returns 解析后的错误事件，若应跳过则返回 null
   */
  parseWebhook(rawBody: unknown): ParsedSentryError | null {
    const payload = this.validatePayload(rawBody);
    if (!payload) {
      this.logger.warn("无效的 Sentry webhook payload，跳过处理");
      return null;
    }

    const event = payload.data.event;

    // 严重级别过滤
    if (SKIPPED_LEVELS.has(event.level)) {
      this.logger.verbose(
        `跳过 ${event.level} 级别的事件 (event_id: ${event.event_id})`
      );
      return null;
    }

    if (!PROCESSABLE_LEVELS.has(event.level)) {
      this.logger.warn(
        `未知严重级别 "${event.level}"，跳过处理 (event_id: ${event.event_id})`
      );
      return null;
    }

    // 提取异常信息
    const exception = event.exception?.values?.[0];
    const errorType = exception?.type ?? "Error";
    const errorMessage =
      exception?.value ?? event.message ?? "Unknown error";

    // 解析堆栈帧
    const rawFrames = exception?.stacktrace?.frames ?? [];
    const stackFrames = this.parseStackFrames(rawFrames);

    // 提取受影响用户数和频率
    const affectedUsers = this.extractAffectedUsers(event);
    const frequency = this.extractFrequency(event);
    const project = this.extractProject(event);

    return {
      eventId: event.event_id,
      message: errorMessage,
      errorType,
      level: event.level,
      timestamp: new Date(event.timestamp * 1000).toISOString(),
      project,
      environment: event.environment ?? "production",
      affectedUsers,
      frequency,
      stackFrames,
      platform: event.platform ?? "unknown"
    };
  }

  /**
   * 批量解析多个 webhook 载荷
   */
  parseBatch(rawBodies: unknown[]): ParsedSentryError[] {
    const results: ParsedSentryError[] = [];
    for (const body of rawBodies) {
      const parsed = this.parseWebhook(body);
      if (parsed) {
        results.push(parsed);
      }
    }
    return results;
  }

  /**
   * 检查给定错误是否值得触发 Bug-to-Fix 流程
   *
   * 判断标准：
   * - 有可用的堆栈帧（非空）
   * - 频率 ≥ 3（至少发生 3 次，避免偶发错误）
   * - 至少有 1 个 in_app 帧（排除纯第三方库错误）
   */
  shouldTriggerBugFix(parsed: ParsedSentryError): boolean {
    if (parsed.stackFrames.length === 0) {
      return false;
    }
    if (parsed.frequency < 3) {
      return false;
    }
    const hasInAppFrame = parsed.stackFrames.some((f) => f.inApp);
    if (!hasInAppFrame) {
      return false;
    }
    return true;
  }

  // ---- 内部方法 ----

  /** 验证载荷结构 */
  private validatePayload(raw: unknown): SentryWebhookPayload | null {
    if (!raw || typeof raw !== "object") return null;
    const obj = raw as Record<string, unknown>;
    if (typeof obj.action !== "string") return null;

    const data = obj.data;
    if (!data || typeof data !== "object") return null;

    const event = (data as Record<string, unknown>).event;
    if (!event || typeof event !== "object") return null;

    const evt = event as Record<string, unknown>;
    if (typeof evt.event_id !== "string") return null;
    if (typeof evt.level !== "string") return null;
    if (typeof evt.timestamp !== "number") return null;

    return obj as unknown as SentryWebhookPayload;
  }

  /** 归一化文件路径 */
  private normalizeFilePath(raw: string | undefined): string | null {
    if (!raw || raw.trim() === "") return null;

    let path = raw.trim();

    // 移除 webpack:// 前缀
    if (path.startsWith("webpack://")) {
      path = path.slice("webpack://".length);
    }

    // 移除 file:// 前缀
    if (path.startsWith("file://")) {
      path = path.slice("file://".length);
    }

    // 移除前导的 / 和 ./
    while (path.startsWith("/") || path.startsWith("./")) {
      if (path.startsWith("./")) {
        path = path.slice(2);
      } else {
        path = path.slice(1);
      }
    }

    // 移除项目根路径前缀（如 /app/, /usr/src/app/, /var/task/）
    const knownPrefixes = ["app/", "usr/src/app/", "var/task/", "home/node/"];
    for (const prefix of knownPrefixes) {
      if (path.startsWith(prefix)) {
        path = path.slice(prefix.length);
        break;
      }
    }

    // 移除查询参数和 hash
    const queryIndex = path.indexOf("?");
    if (queryIndex !== -1) {
      path = path.slice(0, queryIndex);
    }
    const hashIndex = path.indexOf("#");
    if (hashIndex !== -1) {
      path = path.slice(0, hashIndex);
    }

    // 验证路径不为空
    if (path.trim() === "") return null;

    return path;
  }

  /** 解析堆栈帧列表 */
  private parseStackFrames(rawFrames: SentryWebhookFrame[]): ParsedStackFrame[] {
    const frames: ParsedStackFrame[] = [];

    for (const frame of rawFrames) {
      // 使用 abs_path 或 filename
      const rawPath = frame.abs_path ?? frame.filename;
      const normalizedPath = this.normalizeFilePath(rawPath);
      if (!normalizedPath) continue;

      // 判断是否为 node_modules 中的帧
      const inApp =
        frame.in_app !== undefined
          ? frame.in_app
          : !normalizedPath.includes("node_modules");

      frames.push({
        filePath: normalizedPath,
        line: frame.lineno ?? 0,
        column: frame.colno ?? 0,
        functionName: frame.function ?? "<anonymous>",
        inApp
      });
    }

    return frames;
  }

  /** 提取受影响用户数 */
  private extractAffectedUsers(event: SentryWebhookEvent): number {
    // 从 tags 中获取 users 标签
    const tags = event.tags ?? [];
    const usersTag = tags.find(([key]) => key === "users");
    if (usersTag) {
      const count = parseInt(usersTag[1], 10);
      if (!isNaN(count) && count > 0) return count;
    }

    // 有 user 信息至少说明有 1 个用户
    if (event.user?.id) {
      return 1;
    }

    return 0;
  }

  /** 提取错误频率（最近 24 小时） */
  private extractFrequency(event: SentryWebhookEvent): number {
    const tags = event.tags ?? [];

    // 优先从 frequency 标签获取
    const freqTag = tags.find(([key]) => key === "frequency");
    if (freqTag) {
      const freq = parseInt(freqTag[1], 10);
      if (!isNaN(freq) && freq > 0) return freq;
    }

    // 其次从 event_count 标签获取
    const countTag = tags.find(([key]) => key === "event_count");
    if (countTag) {
      const count = parseInt(countTag[1], 10);
      if (!isNaN(count) && count > 0) return count;
    }

    // 默认值为 1（至少发生了一次）
    return 1;
  }

  /** 提取项目标识 */
  private extractProject(event: SentryWebhookEvent): string {
    if (event.project !== undefined) {
      return String(event.project);
    }

    const tags = event.tags ?? [];
    const projectTag = tags.find(([key]) => key === "project");
    if (projectTag) {
      return projectTag[1];
    }

    return "unknown";
  }
}
