/**
 * BugAnalyzer — Bug 分析引擎（Bug-to-Fix v1）
 *
 * 职责：
 * 1. 接收已解析的 Sentry 错误数据
 * 2. 分析堆栈帧，识别源文件和行号
 * 3. 通过 OpenCodeAdapter 查询代码上下文（理解 bug）
 * 4. 查询最近的关联 PR（模拟）
 * 5. 生成修复建议方法
 * 6. 返回 BugContext 供 FixGenerator 使用
 */
import { logger } from "../structured-logger";
import { OpenCodeAdapter, OpenCodeRunResult } from "../ports";

// ============================================================
// 类型定义（TODO: 迁移到 @shipguard/shared）
// ============================================================

/** 代码位置信息 */
export interface CodeLocation {
  /** 文件路径 */
  filePath: string;
  /** 起始行号（1-based） */
  startLine: number;
  /** 结束行号（1-based），null 表示仅一行 */
  endLine: number | null;
  /** 函数名 */
  functionName: string;
  /** 代码片段（上下文 N 行） */
  codeSnippet: string;
  /** 所在模块 */
  moduleName: string;
}

/** 关联 PR 信息 */
export interface RelatedPr {
  /** PR 编号 */
  number: number;
  /** PR 标题 */
  title: string;
  /** PR 作者 */
  author: string;
  /** 关联原因 */
  relevance: string;
  /** 变更的文件列表 */
  changedFiles: string[];
  /** 合并时间 */
  mergedAt: string | null;
}

/** 错误详情（从 Sentry 解析后传入） */
export interface SentryErrorDetails {
  /** Sentry event_id */
  eventId: string;
  /** 错误类型 */
  errorType: string;
  /** 错误消息 */
  message: string;
  /** 严重级别 */
  level: string;
  /** 堆栈帧列表 */
  stackFrames: StackFrameInput[];
  /** 受影响用户数 */
  affectedUsers: number;
  /** 错误频率（24h） */
  frequency: number;
}

/** 堆栈帧输入 */
export interface StackFrameInput {
  filePath: string;
  line: number;
  column: number;
  functionName: string;
  inApp: boolean;
}

/** Bug 分析上下文 — BugAnalyzer 产出 */
export interface BugContext {
  /** 原始 Sentry 错误详情 */
  error: SentryErrorDetails;
  /** 识别到的代码位置列表（按优先级排序：inApp 帧优先） */
  codeLocations: CodeLocation[];
  /** 关联的 PR 列表 */
  relatedPrs: RelatedPr[];
  /** 分析后的修复建议方法 */
  suggestedApproach: BugFixApproach;
  /** 分析置信度 0-1 */
  confidence: number;
  /** 不确定性说明 */
  uncertaintyNotes: string[];
}

/** 修复建议方法 */
export interface BugFixApproach {
  /** 方法概述 */
  summary: string;
  /** Root cause 分析 */
  rootCause: string;
  /** 修复策略 */
  strategy: "null_check" | "type_guard" | "boundary_fix" | "dependency_update" | "logic_fix" | "unknown";
  /** 需要修改的文件 */
  affectedFiles: string[];
  /** 建议修改的代码行 */
  suggestedLines: string[];
  /** 复杂性评估 */
  complexity: "low" | "medium" | "high";
}

// ============================================================
// BugAnalyzer
// ============================================================

/**
 * BugAnalyzer — 分析 Sentry 错误并定位代码
 *
 * 工作流：
 * 1. 解析堆栈帧 → 提取 in-app 帧
 * 2. 对每个关键帧定位代码（OpenCodeAdapter）
 * 3. 查询近期关联 PR（模拟）
 * 4. 生成修复建议方法
 * 5. 评估置信度
 */
export class BugAnalyzer {
  /** 代码上下文行数（目标行前后各取 N 行） */
  private readonly contextLines = 10;

  constructor(private readonly openCodeAdapter: OpenCodeAdapter) {}

  /**
   * 分析 Sentry 错误 — 主入口
   *
   * @param error - 已解析的 Sentry 错误详情
   * @param cwd - 工作目录（仓库根路径）
   * @returns BugContext 分析结果
   */
  async analyze(
    error: SentryErrorDetails,
    cwd: string
  ): Promise<BugContext> {
    logger.info("bug-analyzer", "开始分析 Sentry 错误", {
      eventId: error.eventId,
      errorType: error.errorType,
      frameCount: error.stackFrames.length
    });

    const uncertaintyNotes: string[] = [];

    try {
      // 1. 提取关键帧（inApp 帧优先，取前 5 个）
      const criticalFrames = this.extractCriticalFrames(error.stackFrames);
      logger.debug("bug-analyzer", "提取关键帧", {
        total: error.stackFrames.length,
        critical: criticalFrames.length
      });

      // 2. 定位每个关键帧的代码
      const codeLocations: CodeLocation[] = [];
      for (const frame of criticalFrames) {
        try {
          const location = await this.locateCode(frame, cwd);
          if (location) {
            codeLocations.push(location);
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          logger.warn("bug-analyzer", "代码定位失败", {
            file: frame.filePath,
            line: frame.line,
            error: msg
          });
          uncertaintyNotes.push(`无法定位 ${frame.filePath}:${frame.line} 的代码 — ${msg}`);
        }
      }

      if (codeLocations.length === 0) {
        uncertaintyNotes.push("未找到任何可定位的 inApp 代码位置，可能所有帧都来自依赖包");
        return this.buildFallbackContext(error, uncertaintyNotes);
      }

      // 3. 查询关联 PR
      let relatedPrs: RelatedPr[] = [];
      try {
        relatedPrs = await this.findRelatedPrs(codeLocations, cwd);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn("bug-analyzer", "关联 PR 查询失败", { error: msg });
        uncertaintyNotes.push(`关联 PR 查询失败 — ${msg}`);
      }

      // 4. 生成修复建议方法
      const suggestedApproach = this.buildSuggestedApproach(
        error,
        codeLocations,
        relatedPrs
      );

      // 5. 计算置信度
      const confidence = this.calculateConfidence(
        codeLocations,
        relatedPrs,
        uncertaintyNotes
      );

      const bugContext: BugContext = {
        error,
        codeLocations,
        relatedPrs,
        suggestedApproach,
        confidence,
        uncertaintyNotes
      };

      logger.info("bug-analyzer", "分析完成", {
        eventId: error.eventId,
        locationsFound: codeLocations.length,
        relatedPrsFound: relatedPrs.length,
        confidence
      });

      return bugContext;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error("bug-analyzer", "分析过程发生严重错误", {
        eventId: error.eventId,
        error: msg
      });
      return this.buildErrorContext(error, msg);
    }
  }

  // ---- 内部方法 ----

  /** 提取关键堆栈帧（inApp 帧优先，最多取 5 个） */
  private extractCriticalFrames(
    frames: StackFrameInput[]
  ): StackFrameInput[] {
    const inAppFrames = frames.filter((f) => f.inApp);
    const depFrames = frames.filter((f) => !f.inApp);

    // inApp 帧在前，依赖帧在后
    const ordered = [...inAppFrames, ...depFrames];

    // 去重（同文件+同行号的帧只保留第一个）
    const seen = new Set<string>();
    const unique: StackFrameInput[] = [];
    for (const frame of ordered) {
      const key = `${frame.filePath}:${frame.line}`;
      if (!seen.has(key)) {
        seen.add(key);
        unique.push(frame);
      }
    }

    return unique.slice(0, 5);
  }

  /** 定位代码 — 通过 OpenCodeAdapter 读取文件内容 */
  private async locateCode(
    frame: StackFrameInput,
    cwd: string
  ): Promise<CodeLocation | null> {
    const { filePath, line, functionName } = frame;

    // 跳过无效行号
    if (line <= 0) {
      logger.debug("bug-analyzer", "跳过无效行号帧", { filePath, line });
      return null;
    }

    // 通过 OpenCodeAdapter 执行代码查找
    const prompt = `请读取文件 \`${filePath}\` 的第 ${Math.max(1, line - this.contextLines)} 到第 ${line + this.contextLines} 行，并分析第 ${line} 行的代码上下文。如果文件不存在，明确说明。`;
    const result: OpenCodeRunResult = await this.openCodeAdapter.run({
      cwd,
      prompt,
      env: {
        FILE_TO_READ: filePath,
        TARGET_LINE: String(line)
      }
    });

    // 尝试从 OpenCode 输出中解析代码片段
    const codeSnippet = this.extractCodeSnippetFromOutput(
      result.stdout,
      filePath,
      line
    );

    const moduleName = this.inferModuleName(filePath);

    return {
      filePath,
      startLine: line,
      endLine: null,
      functionName,
      codeSnippet,
      moduleName
    };
  }

  /** 从 OpenCode 输出中提取代码片段 */
  private extractCodeSnippetFromOutput(
    stdout: string,
    _filePath: string,
    _line: number
  ): string {
    // 尝试从输出中提取代码块
    const codeBlockMatch = stdout.match(
      /```(?:typescript|javascript|ts|js|python|java)?\s*\n([\s\S]*?)```/
    );
    if (codeBlockMatch) {
      return codeBlockMatch[1].trim();
    }

    // 如果没有代码块标记，返回前 500 个字符作为摘要
    if (stdout.length > 0) {
      return stdout.slice(0, 500).trim();
    }

    return "// 无法获取代码上下文（OpenCode 返回空输出）";
  }

  /** 根据文件路径推断模块名 */
  private inferModuleName(filePath: string): string {
    const parts = filePath.split("/");
    // 如果路径在 src/ 下，取 src/ 后面的第一个目录
    const srcIndex = parts.indexOf("src");
    if (srcIndex !== -1 && srcIndex + 2 < parts.length) {
      return parts[srcIndex + 1];
    }

    // 否则取倒数第二级目录
    if (parts.length >= 2) {
      return parts[parts.length - 2];
    }

    return "root";
  }

  /** 查找关联 PR（模拟实现 — 通过 OpenCodeAdapter 查询 git log） */
  private async findRelatedPrs(
    locations: CodeLocation[],
    cwd: string
  ): Promise<RelatedPr[]> {
    if (locations.length === 0) return [];

    const targetFile = locations[0].filePath;
    const prompt = `请查看文件 \`${targetFile}\` 最近的 git 历史，找出与之相关的 PR。使用 git log 和 git blame 命令。`;

    let result: OpenCodeRunResult;
    try {
      result = await this.openCodeAdapter.run({ cwd, prompt });
    } catch {
      // 如果 OpenCode 调用失败，返回空列表
      return [];
    }

    // 尝试从输出中解析 PR 信息
    return this.parseRelatedPrsFromOutput(result.stdout, targetFile);
  }

  /** 从 git log 输出中解析关联 PR */
  private parseRelatedPrsFromOutput(
    stdout: string,
    targetFile: string
  ): RelatedPr[] {
    const prs: RelatedPr[] = [];

    // 匹配 Merge pull request #123 模式
    const prPattern = /(?:Merge pull request|PR)\s*#(\d+)\s*(?:from\s+\S+)?[:\s-]*([^\n]*)/gi;
    let match: RegExpExecArray | null;

    while ((match = prPattern.exec(stdout)) !== null) {
      const number = parseInt(match[1], 10);
      const title = match[2]?.trim() || `PR #${number}`;

      // 避免重复
      if (prs.some((p) => p.number === number)) continue;

      prs.push({
        number,
        title,
        author: "unknown",
        relevance: `可能引入了文件 ${targetFile} 的变更`,
        changedFiles: [targetFile],
        mergedAt: null
      });
    }

    return prs.slice(0, 5);
  }

  /** 构建修复建议方法 */
  private buildSuggestedApproach(
    error: SentryErrorDetails,
    locations: CodeLocation[],
    relatedPrs: RelatedPr[]
  ): BugFixApproach {
    const affectedFiles = locations.map((l) => l.filePath);
    const primary = locations[0];

    // 根据错误类型推断修复策略
    const strategy = this.inferStrategy(error);

    // 生成 root cause 分析
    const rootCause = primary
      ? `错误发生在 ${primary.filePath}:${primary.startLine} (${primary.functionName}) — ${error.message}`
      : `未知位置 — ${error.message}`;

    // 生成建议的代码行
    const suggestedLines = locations.map(
      (l) => `${l.filePath}:${l.startLine} (${l.functionName})`
    );

    // 评估复杂性
    const complexity = this.assessComplexity(error, locations, relatedPrs);

    return {
      summary: `${error.errorType}: ${error.message}`,
      rootCause,
      strategy,
      affectedFiles,
      suggestedLines,
      complexity
    };
  }

  /** 根据错误类型推断修复策略 */
  private inferStrategy(error: SentryErrorDetails): BugFixApproach["strategy"] {
    const msg = error.message.toLowerCase();
    const type = error.errorType.toLowerCase();

    if (
      type.includes("typeerror") &&
      (msg.includes("null") || msg.includes("undefined"))
    ) {
      return "null_check";
    }

    if (type.includes("typeerror") || type.includes("referenceerror")) {
      return "type_guard";
    }

    if (
      msg.includes("range") ||
      msg.includes("index") ||
      msg.includes("boundary")
    ) {
      return "boundary_fix";
    }

    if (msg.includes("dependency") || msg.includes("module")) {
      return "dependency_update";
    }

    if (type.includes("error") && msg.length > 0) {
      return "logic_fix";
    }

    return "unknown";
  }

  /** 评估修复复杂性 */
  private assessComplexity(
    error: SentryErrorDetails,
    locations: CodeLocation[],
    relatedPrs: RelatedPr[]
  ): BugFixApproach["complexity"] {
    // 多个文件 → 高复杂性
    if (locations.length > 2) return "high";

    // 有多个关联 PR → 中复杂性
    if (relatedPrs.length >= 3) return "medium";

    // Type error 或 Reference error → 低复杂性
    const type = error.errorType.toLowerCase();
    if (type.includes("typeerror") || type.includes("referenceerror")) {
      return "low";
    }

    // 默认中复杂性
    return "medium";
  }

  /** 计算分析置信度 */
  private calculateConfidence(
    locations: CodeLocation[],
    relatedPrs: RelatedPr[],
    notes: string[]
  ): number {
    let score = 0.5; // 基础分

    // 有代码定位 +0.2
    if (locations.length > 0) score += 0.2;

    // 有 in-app 定位 +0.15
    if (locations.some((l) => l.startLine > 0)) score += 0.15;

    // 有关联 PR +0.1
    if (relatedPrs.length > 0) score += 0.1;

    // 有不确定性说明 -0.05 每条
    score -= notes.length * 0.05;

    return Math.max(0, Math.min(1, score));
  }

  /** 构建 fallback 上下文（无有效 inApp 帧） */
  private buildFallbackContext(
    error: SentryErrorDetails,
    notes: string[]
  ): BugContext {
    return {
      error,
      codeLocations: [],
      relatedPrs: [],
      suggestedApproach: {
        summary: `无法自动定位错误: ${error.message}`,
        rootCause: "所有堆栈帧均来自依赖包，无法定位到项目源码",
        strategy: "unknown",
        affectedFiles: [],
        suggestedLines: [],
        complexity: "high"
      },
      confidence: 0.1,
      uncertaintyNotes: notes
    };
  }

  /** 构建错误上下文（分析过程本身出错） */
  private buildErrorContext(
    error: SentryErrorDetails,
    reason: string
  ): BugContext {
    return {
      error,
      codeLocations: [],
      relatedPrs: [],
      suggestedApproach: {
        summary: `分析失败: ${reason}`,
        rootCause: reason,
        strategy: "unknown",
        affectedFiles: [],
        suggestedLines: [],
        complexity: "high"
      },
      confidence: 0,
      uncertaintyNotes: [`分析引擎内部错误: ${reason}`]
    };
  }
}
