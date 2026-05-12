import { LoggerService, LogLevel } from "@nestjs/common";

/** 结构化日志条目 */
interface StructuredLogEntry {
  level: string;
  timestamp: string;
  context: string;
  message: string;
  meta?: Record<string, unknown>;
}

/**
 * NestJS 兼容的结构化 Logger，输出 JSON 格式。
 * 替代 console.log/error/warn，方便日志采集和分析。
 */
export class StructuredLogger implements LoggerService {
  private static instance: StructuredLogger;
  private context = "Application";

  /** 允许通过静态方法在 NestJS 外部使用（Worker / AgentRunner） */
  static getInstance(): StructuredLogger {
    if (!StructuredLogger.instance) {
      StructuredLogger.instance = new StructuredLogger();
    }
    return StructuredLogger.instance;
  }

  /** 设置默认上下文（如类名、模块名） */
  setContext(context: string): void {
    this.context = context;
  }

  log(message: string, context?: string, meta?: Record<string, unknown>): void {
    this.write("info", message, context ?? this.context, meta);
  }

  error(message: string, trace?: string, context?: string, meta?: Record<string, unknown>): void {
    this.write("error", message, context ?? this.context, { ...meta, ...(trace ? { trace } : {}) });
  }

  warn(message: string, context?: string, meta?: Record<string, unknown>): void {
    this.write("warn", message, context ?? this.context, meta);
  }

  debug(message: string, context?: string, meta?: Record<string, unknown>): void {
    this.write("debug", message, context ?? this.context, meta);
  }

  verbose(message: string, context?: string, meta?: Record<string, unknown>): void {
    this.write("verbose", message, context ?? this.context, meta);
  }

  /** NestJS LoggerService 要求的 logLevels 控制 */
  isLevelEnabled(level: LogLevel): boolean {
    return true;
  }

  private write(level: string, message: string, context: string, meta?: Record<string, unknown>): void {
    const entry: StructuredLogEntry = {
      level,
      timestamp: new Date().toISOString(),
      context,
      message
    };
    if (meta && Object.keys(meta).length > 0) {
      entry.meta = meta;
    }
    const line = JSON.stringify(entry);

    if (level === "error") {
      process.stderr.write(line + "\n");
    } else {
      process.stdout.write(line + "\n");
    }
  }
}

/**
 * 工具函数：供非 NestJS 环境（Worker / AgentRunner）快速使用。
 * 用法：`logger.info("SlackNotification", "发送通知", { title: payload.title })`
 */
export const logger = {
  info: (context: string, message: string, meta?: Record<string, unknown>) =>
    StructuredLogger.getInstance().log(message, context, meta),

  error: (context: string, message: string, meta?: Record<string, unknown>) =>
    StructuredLogger.getInstance().error(message, undefined, context, meta),

  warn: (context: string, message: string, meta?: Record<string, unknown>) =>
    StructuredLogger.getInstance().warn(message, context, meta),

  debug: (context: string, message: string, meta?: Record<string, unknown>) =>
    StructuredLogger.getInstance().debug(message, context, meta)
};
