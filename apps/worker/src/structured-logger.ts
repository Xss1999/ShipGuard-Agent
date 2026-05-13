/**
 * Worker 专用结构化 Logger。
 * 输出 JSON 格式，与 API 的 StructuredLogger 格式保持一致。
 * 目前 Worker 运行时代码无 console.log 调用。
 * 引入此模块后，Worker 内的新代码可以使用 logger.info/error/warn。
 */

interface StructuredLogEntry {
  level: string;
  timestamp: string;
  context: string;
  message: string;
  meta?: Record<string, unknown>;
}

function write(level: string, context: string, message: string, meta?: Record<string, unknown>): void {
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

/** Worker 结构化日志工具 */
export const logger = {
  info: (context: string, message: string, meta?: Record<string, unknown>) =>
    write("info", context, message, meta),

  error: (context: string, message: string, meta?: Record<string, unknown>) =>
    write("error", context, message, meta),

  warn: (context: string, message: string, meta?: Record<string, unknown>) =>
    write("warn", context, message, meta),

  debug: (context: string, message: string, meta?: Record<string, unknown>) =>
    write("debug", context, message, meta)
};
