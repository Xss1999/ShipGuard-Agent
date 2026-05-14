import { AgentRunnerStore, AgentRunnerTaskRecord, OpenCodeAdapter } from "../ports";
import { logger } from "../structured-logger";
import { canAutoFix, AUTO_FIX_CONSTRAINTS, type FixCategory } from "./fix-category";

/** 各 fix category 对应的 prompt 模板 */
const FIX_PROMPT_TEMPLATES: Record<FixCategory, string> = {
  lint_fix: "Fix all ESLint and Prettier issues in the following file(s). Do not change any logic, only fix lint/formatting errors.",
  formatting: "Reformat the following file(s) according to project style. Do not change any logic.",
  type_error: "Fix TypeScript type errors in the following file(s). Add null checks, type assertions, or type guards as needed. Do not change runtime behavior.",
  doc_sync: "Update documentation/comments in the following file(s) to match the current code. Keep it concise.",
  small_dep_upgrade: "Upgrade the following dependencies to their latest patch/minor version. Run tests after upgrade.",
  missing_tests: "Add unit tests for the following file(s). Follow existing test patterns in the project.",
  low_risk_config: "Fix the configuration issues in the following file(s). Do not change production settings.",
};

/** 自动修复结果 */
export interface AutoFixResult {
  prompt: string;
  constraints: typeof AUTO_FIX_CONSTRAINTS;
}

/** 修复验证结果 */
export interface FixValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * AutoFixEngine — 自动修复引擎
 *
 * 职责：
 * 1. 评估 finding 是否可自动修复
 * 2. 生成修复 prompt 和约束
 * 3. 验证修复结果是否合法
 */
export class AutoFixEngine {
  constructor(
    private readonly store: AgentRunnerStore,
    private readonly openCodeAdapter: OpenCodeAdapter
  ) {}

  /** 评估 finding 是否可自动修复 */
  evaluateFinding(finding: {
    severity: string;
    category: string;
    filePath: string | null;
    fixCategory?: FixCategory;
  }): { allowed: boolean; reason?: string } {
    return canAutoFix(finding);
  }

  /** 根据 finding 生成修复 prompt 和约束 */
  generateFixTask(
    finding: {
      severity: string;
      category: string;
      filePath: string | null;
      fixCategory?: FixCategory;
    },
    _taskRecord: AgentRunnerTaskRecord
  ): AutoFixResult {
    const category = finding.fixCategory ?? "lint_fix";
    const prompt = FIX_PROMPT_TEMPLATES[category] ?? FIX_PROMPT_TEMPLATES.lint_fix;

    return {
      prompt,
      constraints: AUTO_FIX_CONSTRAINTS,
    };
  }

  /** 验证修复结果是否合规 */
  validateFixResult(result: {
    changedFiles: string[];
    diffText: string;
  }): FixValidationResult {
    // 1. 检查变更文件数
    if (result.changedFiles.length > AUTO_FIX_CONSTRAINTS.maxFilesChanged) {
      return {
        valid: false,
        reason: `changed files (${result.changedFiles.length}) exceeds max (${AUTO_FIX_CONSTRAINTS.maxFilesChanged})`,
      };
    }

    // 2. 检查 diff 行数
    const diffLines = result.diffText.split("\n").length;
    if (diffLines > AUTO_FIX_CONSTRAINTS.maxDiffLines) {
      return {
        valid: false,
        reason: `diff lines (${diffLines}) exceeds max (${AUTO_FIX_CONSTRAINTS.maxDiffLines})`,
      };
    }

    // 3. 检查无黑名单路径
    for (const filePath of result.changedFiles) {
      const check = canAutoFix({
        severity: "low",
        category: "lint_fix",
        filePath,
      });
      if (!check.allowed) {
        return {
          valid: false,
          reason: `changed file "${filePath}" is not allowed for auto-fix: ${check.reason}`,
        };
      }
    }

    return { valid: true };
  }

  /** 运行一次自动修复（端到端流程） */
  async runAutoFix(
    finding: {
      severity: string;
      category: string;
      filePath: string | null;
      fixCategory?: FixCategory;
    },
    taskRecord: AgentRunnerTaskRecord
  ): Promise<{ success: boolean; reason?: string }> {
    // 1. 评估
    const evaluation = this.evaluateFinding(finding);
    if (!evaluation.allowed) {
      logger.warn("auto-fix-engine", "finding not eligible for auto-fix", {
        findingId: taskRecord.id,
        reason: evaluation.reason,
      });
      return { success: false, reason: evaluation.reason };
    }

    // 2. 生成 prompt
    const { prompt } = this.generateFixTask(finding, taskRecord);
    logger.info("auto-fix-engine", "generated fix prompt", {
      taskId: taskRecord.id,
      fixCategory: finding.fixCategory,
    });

    // 3. 运行 OpenCode（实际修复在此处由 agent 执行）
    // 注：实际执行由 agent-task-processor 调度，此处仅生成 prompt
    logger.info("auto-fix-engine", "auto-fix task ready for dispatch", {
      taskId: taskRecord.id,
      promptPreview: prompt.slice(0, 200),
    });

    return { success: true };
  }
}
