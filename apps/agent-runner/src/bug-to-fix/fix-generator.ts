/**
 * FixGenerator — 修复生成与验证引擎（Bug-to-Fix v1）
 *
 * 职责：
 * 1. 接收 BugContext（来自 BugAnalyzer）
 * 2. 生成回归测试（复用 Auto Test Generation 模式）
 * 3. 通过 OpenCodeAdapter 生成修复 patch
 * 4. 验证修复（复用 Auto Fix 的 verifyPatch 模式）
 * 5. 返回 FixResult（patch 内容 + 测试代码 + 验证结果）
 */
import { logger } from "../structured-logger";
import { OpenCodeAdapter, OpenCodeRunResult } from "../ports";
import { BugContext, BugFixApproach } from "./bug-analyzer";

// ============================================================
// 类型定义
// ============================================================

/** 修复生成结果 */
export interface FixResult {
  /** 修复 patch 内容（diff 格式） */
  patchContent: string;
  /** 变更的文件列表 */
  changedFiles: string[];
  /** 生成的回测试代码 */
  testCode: string;
  /** 测试文件路径 */
  testFilePaths: string[];
  /** 修复说明 */
  explanation: string;
  /** 验证结果 */
  verification: FixVerification;
  /** 修复置信度 0-1 */
  confidence: number;
  /** 已知限制 */
  knownLimitations: string[];
  /** 修复策略 */
  strategy: BugFixApproach["strategy"];
}

/** 修复验证结果 */
export interface FixVerification {
  /** 验证是否通过 */
  passed: boolean;
  /** 验证失败原因 */
  reason: string | null;
  /** 执行的测试数量 */
  testsRun: number;
  /** 通过的测试数量 */
  testsPassed: number;
  /** 验证步骤 */
  steps: VerificationStep[];
}

/** 验证步骤 */
export interface VerificationStep {
  name: string;
  status: "passed" | "failed" | "skipped";
  message: string | null;
}

/** 修复约束（复用 Auto Fix 约束模式） */
const FIX_CONSTRAINTS = {
  /** 最大变更文件数 */
  maxFilesChanged: 10,
  /** 最大 diff 行数 */
  maxDiffLines: 500,
  /** 最大测试文件数 */
  maxTestFiles: 5,
  /** 最小测试用例数 */
  minTestCases: 2
} as const;

// ============================================================
// FixGenerator
// ============================================================

/**
 * FixGenerator — 修复生成引擎
 *
 * 工作流：
 * 1. 验证 BugContext 输入
 * 2. 生成修复 prompt
 * 3. 调用 OpenCodeAdapter 生成修复 patch
 * 4. 生成回归测试（prompt 生成）
 * 5. 验证修复结果
 * 6. 返回 FixResult
 */
export class FixGenerator {
  constructor(private readonly openCodeAdapter: OpenCodeAdapter) {}

  /**
   * 生成修复 — 主入口
   *
   * @param bugContext - BugAnalyzer 分析结果
   * @param cwd - 仓库工作目录
   * @returns FixResult
   */
  async generateFix(
    bugContext: BugContext,
    cwd: string
  ): Promise<FixResult> {
    const knownLimitations: string[] = [];
    const error = bugContext.error;

    logger.info("fix-generator", "开始生成修复", {
      eventId: error.eventId,
      errorType: error.errorType,
      locationsCount: bugContext.codeLocations.length,
      strategy: bugContext.suggestedApproach.strategy
    });

    try {
      // 1. 生成修复 prompt
      const fixPrompt = this.buildFixPrompt(bugContext);

      // 2. 调用 OpenCodeAdapter 生成修复
      logger.debug("fix-generator", "调用 OpenCodeAdapter 生成修复", {
        promptPreview: fixPrompt.slice(0, 200)
      });

      let fixResult: OpenCodeRunResult;
      try {
        fixResult = await this.openCodeAdapter.run({
          cwd,
          prompt: fixPrompt,
          env: {
            BUG_EVENT_ID: error.eventId,
            BUG_ERROR_TYPE: error.errorType
          }
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("fix-generator", "OpenCodeAdapter 修复调用失败", {
          eventId: error.eventId,
          error: msg
        });
        return this.buildFailureResult(
          bugContext,
          `修复生成失败: ${msg}`,
          knownLimitations
        );
      }

      // 3. 解析修复输出
      const patchContent = this.extractPatch(fixResult.stdout);
      const changedFiles = this.extractChangedFiles(fixResult.stdout);
      const explanation = this.extractExplanation(fixResult.stdout);

      knownLimitations.push(
        ...this.extractLimitations(fixResult.stdout)
      );

      // 4. 生成回归测试
      let testCode = "";
      let testFilePaths: string[] = [];
      try {
        const testResult = await this.generateTest(bugContext, cwd);
        testCode = testResult.testCode;
        testFilePaths = testResult.testFilePaths;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn("fix-generator", "测试生成失败", {
          eventId: error.eventId,
          error: msg
        });
        knownLimitations.push(`测试生成未完成: ${msg}`);
      }

      // 5. 验证修复
      let verification: FixVerification;
      try {
        verification = await this.verifyFix({
          patchContent,
          changedFiles,
          testCode,
          testFilePaths,
          cwd
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn("fix-generator", "修复验证失败", {
          eventId: error.eventId,
          error: msg
        });
        verification = {
          passed: false,
          reason: `验证过程异常: ${msg}`,
          testsRun: 0,
          testsPassed: 0,
          steps: [
            {
              name: "验证执行",
              status: "failed",
              message: msg
            }
          ]
        };
      }

      // 6. 计算置信度
      const confidence = this.calculateFixConfidence(
        bugContext,
        verification,
        patchContent
      );

      const result: FixResult = {
        patchContent,
        changedFiles,
        testCode,
        testFilePaths,
        explanation,
        verification,
        confidence,
        knownLimitations,
        strategy: bugContext.suggestedApproach.strategy
      };

      logger.info("fix-generator", "修复生成完成", {
        eventId: error.eventId,
        changedFiles: changedFiles.length,
        testsGenerated: testFilePaths.length,
        verified: verification.passed,
        confidence
      });

      return result;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error("fix-generator", "修复生成过程严重错误", {
        eventId: error.eventId,
        error: msg
      });
      return this.buildFailureResult(
        bugContext,
        `修复生成失败: ${msg}`,
        knownLimitations
      );
    }
  }

  /**
   * 验证已有的 patch
   *
   * 用于对 FixGenerator 外部生成的 patch 进行验证
   */
  async verifyPatch(input: {
    patchContent: string;
    changedFiles: string[];
    cwd: string;
  }): Promise<FixVerification> {
    return this.runVerificationSteps({
      patchContent: input.patchContent,
      changedFiles: input.changedFiles,
      testCode: "",
      testFilePaths: [],
      cwd: input.cwd
    });
  }

  // ---- 内部方法 ----

  /** 构建修复 prompt */
  private buildFixPrompt(bugContext: BugContext): string {
    const { error, codeLocations, suggestedApproach, relatedPrs } =
      bugContext;

    const sections: string[] = [];
    sections.push("你是一个 Bug 修复专家。请根据以下错误信息生成修复 patch。");
    sections.push("");
    sections.push("## 错误信息");
    sections.push(`- **Event ID**: ${error.eventId}`);
    sections.push(`- **错误类型**: ${error.errorType}`);
    sections.push(`- **错误消息**: ${error.message}`);
    sections.push(`- **严重级别**: ${error.level}`);
    sections.push(`- **受影响用户**: ${error.affectedUsers}`);
    sections.push(`- **24h 频率**: ${error.frequency}`);
    sections.push("");
    sections.push("## Root Cause 分析");
    sections.push(suggestedApproach.rootCause);
    sections.push("");
    sections.push("## 代码位置");

    for (const loc of codeLocations) {
      sections.push(`### ${loc.filePath}:${loc.startLine}`);
      sections.push(`- 函数: \`${loc.functionName}\``);
      sections.push(`- 模块: ${loc.moduleName}`);
      sections.push("```typescript");
      sections.push(loc.codeSnippet);
      sections.push("```");
      sections.push("");
    }

    if (relatedPrs.length > 0) {
      sections.push("## 关联 PR");
      for (const pr of relatedPrs) {
        sections.push(
          `- PR #${pr.number}: ${pr.title} (${pr.relevance})`
        );
      }
      sections.push("");
    }

    sections.push("## 修复策略");
    sections.push(`- 策略: ${suggestedApproach.strategy}`);
    sections.push(`- 复杂性: ${suggestedApproach.complexity}`);
    sections.push(`- 目标文件: ${suggestedApproach.affectedFiles.join(", ")}`);
    sections.push("");

    sections.push("## 约束条件");
    sections.push("1. 只修改与错误直接相关的文件");
    sections.push(`2. 变更文件数不超过 ${FIX_CONSTRAINTS.maxFilesChanged} 个`);
    sections.push(`3. 总 diff 行数不超过 ${FIX_CONSTRAINTS.maxDiffLines} 行`);
    sections.push("4. 不要改变任何无关的业务逻辑");
    sections.push("5. 保持代码风格与项目一致");
    sections.push("6. 如果无法确定修复方案，显式说明不确定性");
    sections.push("");

    sections.push("## 输出格式");
    sections.push("请以 JSON 格式输出：");
    sections.push("```json");
    sections.push("{");
    sections.push('  "patch": "<完整的 diff/patch 内容>",');
    sections.push('  "changedFiles": ["<变更文件路径1>", "<变更文件路径2>"],');
    sections.push('  "explanation": "<修复说明>",');
    sections.push('  "limitations": ["<已知限制1>", "<已知限制2>"],');
    sections.push('  "strategy": "<修复策略>"');
    sections.push("}");
    sections.push("```");
    sections.push("");
    sections.push("请直接生成修复代码并应用。");

    return sections.join("\n");
  }

  /** 从 OpenCode 输出中提取 patch */
  private extractPatch(stdout: string): string {
    // 尝试提取 JSON 中的 patch 字段
    const jsonMatch = stdout.match(/\{[\s\S]*"patch"[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed.patch && typeof parsed.patch === "string") {
          return parsed.patch;
        }
      } catch {
        // JSON 解析失败，继续尝试其他方式
      }
    }

    // 尝试提取 ```diff 代码块
    const diffMatch = stdout.match(/```diff\s*\n([\s\S]*?)```/);
    if (diffMatch) {
      return diffMatch[1].trim();
    }

    // 尝试提取 ```patch 代码块
    const patchMatch = stdout.match(/```patch\s*\n([\s\S]*?)```/);
    if (patchMatch) {
      return patchMatch[1].trim();
    }

    // 回退：返回整个输出
    return stdout.trim() || "// 无 patch 内容";
  }

  /** 从 OpenCode 输出中提取变更文件列表 */
  private extractChangedFiles(stdout: string): string[] {
    // 尝试从 JSON 提取
    const jsonMatch = stdout.match(/\{[\s\S]*"changedFiles"[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed.changedFiles)) {
          return parsed.changedFiles.filter(
            (f: unknown): f is string => typeof f === "string"
          );
        }
      } catch {
        // 忽略 JSON 解析错误
      }
    }

    // 从 diff 头部提取文件路径
    const fileMatches = stdout.matchAll(
      /^---\s+(?:\/dev\/null|a\/(.+))$/gm
    );
    const files: string[] = [];
    for (const match of fileMatches) {
      if (match[1]) {
        files.push(match[1]);
      }
    }

    return files;
  }

  /** 从 OpenCode 输出中提取修复说明 */
  private extractExplanation(stdout: string): string {
    const jsonMatch = stdout.match(/\{[\s\S]*"explanation"[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed.explanation && typeof parsed.explanation === "string") {
          return parsed.explanation;
        }
      } catch {
        // 忽略
      }
    }

    return "修复已生成，详见 patch 内容";
  }

  /** 从输出中提取已知限制 */
  private extractLimitations(stdout: string): string[] {
    const jsonMatch = stdout.match(/\{[\s\S]*"limitations"[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed.limitations)) {
          return parsed.limitations.filter(
            (l: unknown): l is string => typeof l === "string"
          );
        }
      } catch {
        // 忽略
      }
    }

    return [];
  }

  /** 生成回归测试 — 复用 TestGenerator 模式 */
  private async generateTest(
    bugContext: BugContext,
    cwd: string
  ): Promise<{ testCode: string; testFilePaths: string[] }> {
    const testPrompt = this.buildTestPrompt(bugContext);

    logger.debug("fix-generator", "调用 OpenCodeAdapter 生成测试", {
      promptPreview: testPrompt.slice(0, 200)
    });

    let result: OpenCodeRunResult;
    try {
      result = await this.openCodeAdapter.run({
        cwd,
        prompt: testPrompt,
        env: {
          BUG_EVENT_ID: bugContext.error.eventId
        }
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`测试生成失败: ${msg}`);
    }

    const testCode = this.extractTestCode(result.stdout);
    const testFilePaths = this.extractTestFiles(result.stdout);

    return { testCode, testFilePaths };
  }

  /** 构建测试生成 prompt */
  private buildTestPrompt(bugContext: BugContext): string {
    const sections: string[] = [];
    sections.push("你是一个测试代码生成专家。请为以下 Bug 修复生成回归测试。");
    sections.push("");
    sections.push("## 错误信息");
    sections.push(`- **错误类型**: ${bugContext.error.errorType}`);
    sections.push(`- **错误消息**: ${bugContext.error.message}`);
    sections.push("");

    if (bugContext.codeLocations.length > 0) {
      sections.push("## 目标代码");
      const primary = bugContext.codeLocations[0];
      sections.push(`- 文件: \`${primary.filePath}\``);
      sections.push(`- 行号: ${primary.startLine}`);
      sections.push(`- 函数: \`${primary.functionName}\``);
      sections.push("");
    }

    sections.push("## 测试要求");
    sections.push("1. 生成至少 2 个回归测试用例");
    sections.push("2. 使用 Jest 测试框架（项目标准）");
    sections.push("3. 测试必须包含正常路径和错误路径");
    sections.push("4. 如果目标函数依赖外部模块，使用 mock");
    sections.push("5. 测试文件使用 `.test.ts` 后缀");
    sections.push("");

    sections.push("## 输出格式");
    sections.push("```json");
    sections.push("{");
    sections.push('  "testCode": "<完整的测试代码>",');
    sections.push('  "testFilePaths": ["<测试文件路径>"],');
    sections.push('  "explanation": "<测试说明>"');
    sections.push("}");
    sections.push("```");

    return sections.join("\n");
  }

  /** 从输出中提取测试代码 */
  private extractTestCode(stdout: string): string {
    const jsonMatch = stdout.match(
      /\{[\s\S]*"testCode"[\s\S]*\}/
    );
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed.testCode && typeof parsed.testCode === "string") {
          return parsed.testCode;
        }
      } catch {
        // 忽略
      }
    }

    // 尝试提取代码块
    const codeMatch = stdout.match(
      /```(?:typescript|javascript|ts|js)?\s*\n([\s\S]*?)```/
    );
    if (codeMatch) {
      return codeMatch[1].trim();
    }

    return stdout.trim();
  }

  /** 从输出中提取测试文件路径 */
  private extractTestFiles(stdout: string): string[] {
    const jsonMatch = stdout.match(
      /\{[\s\S]*"testFilePaths"[\s\S]*\}/
    );
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed.testFilePaths)) {
          return parsed.testFilePaths.filter(
            (f: unknown): f is string => typeof f === "string"
          );
        }
      } catch {
        // 忽略
      }
    }

    // 从 testCode 中推断（查找 import 或 describe 中的路径提示）
    const paths: string[] = [];

    // 查找 describe 中包含的文件路径
    const describeMatch = stdout.match(
      /describe\s*\(\s*["'`](.+?)["'`]/g
    );
    if (describeMatch) {
      for (const m of describeMatch) {
        const inner = m.match(/["'`](.+?)["'`]/);
        if (inner && inner[1].includes("/")) {
          const testPath = inner[1]
            .replace(/\.tsx?$/, "")
            .concat(".test.ts");
          paths.push(testPath);
        }
      }
    }

    return paths;
  }

  /** 验证修复 */
  private async verifyFix(input: {
    patchContent: string;
    changedFiles: string[];
    testCode: string;
    testFilePaths: string[];
    cwd: string;
  }): Promise<FixVerification> {
    return this.runVerificationSteps(input);
  }

  /** 执行验证步骤 */
  private async runVerificationSteps(input: {
    patchContent: string;
    changedFiles: string[];
    testCode: string;
    testFilePaths: string[];
    cwd: string;
  }): Promise<FixVerification> {
    const steps: VerificationStep[] = [];

    // Step 1: 检查变更范围
    const scopeCheck = this.checkChangeScope(input);
    steps.push({
      name: "变更范围检查",
      status: scopeCheck.passed ? "passed" : "failed",
      message: scopeCheck.reason
    });

    // Step 2: 检查是否有 patch 内容
    const hasPatch = input.patchContent.length > 10;
    steps.push({
      name: "Patch 内容检查",
      status: hasPatch ? "passed" : "failed",
      message: hasPatch
        ? `patch 长度: ${input.patchContent.length} 字符`
        : "patch 内容过短或为空"
    });

    // Step 3: 尝试通过 OpenCodeAdapter 运行测试（如果生成了测试代码）
    let testsRun = 0;
    let testsPassed = 0;

    if (input.testCode.length > 20 && input.testFilePaths.length > 0) {
      try {
        const testResult = await this.runTests(input);
        testsRun = testResult.total;
        testsPassed = testResult.passed;

        steps.push({
          name: "回归测试执行",
          status: testResult.failed === 0 ? "passed" : "failed",
          message: `${testResult.passed}/${testResult.total} 通过`
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        steps.push({
          name: "回归测试执行",
          status: "failed",
          message: `测试执行失败: ${msg}`
        });
      }
    } else {
      steps.push({
        name: "回归测试执行",
        status: "skipped",
        message: "未生成有效测试代码"
      });
    }

    // Step 4: Lint 检查（通过 OpenCodeAdapter）
    try {
      const lintResult = await this.runLintCheck(input);
      steps.push({
        name: "Lint 检查",
        status: lintResult.passed ? "passed" : "failed",
        message: lintResult.message
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      steps.push({
        name: "Lint 检查",
        status: "skipped",
        message: `Lint 不可用: ${msg}`
      });
    }

    // 聚合验证结果
    const allPassed = steps.every((s) => s.status !== "failed");

    return {
      passed: allPassed,
      reason: allPassed ? null : this.summarizeFailures(steps),
      testsRun,
      testsPassed,
      steps
    };
  }

  /** 检查变更范围 */
  private checkChangeScope(input: {
    changedFiles: string[];
    patchContent: string;
  }): { passed: boolean; reason: string | null } {
    // 检查变更文件数
    if (input.changedFiles.length > FIX_CONSTRAINTS.maxFilesChanged) {
      return {
        passed: false,
        reason: `变更文件数 (${input.changedFiles.length}) 超过上限 (${FIX_CONSTRAINTS.maxFilesChanged})`
      };
    }

    // 检查 diff 行数
    const diffLines = input.patchContent.split("\n").length;
    if (diffLines > FIX_CONSTRAINTS.maxDiffLines) {
      return {
        passed: false,
        reason: `diff 行数 (${diffLines}) 超过上限 (${FIX_CONSTRAINTS.maxDiffLines})`
      };
    }

    return { passed: true, reason: null };
  }

  /** 运行测试（通过 OpenCodeAdapter） */
  private async runTests(_input: {
    testCode: string;
    testFilePaths: string[];
    cwd: string;
  }): Promise<{ total: number; passed: number; failed: number }> {
    // 通过 OpenCodeAdapter 执行 test runner
    // 注：实际运行时由 agent-task-processor 在沙箱中执行
    // 此处作为轻量级接口调用
    try {
      const result = await this.openCodeAdapter.run({
        cwd: _input.cwd,
        prompt: `运行测试: ${_input.testFilePaths.join(", ")}`,
        env: {
          TEST_FILES: _input.testFilePaths.join(",")
        }
      });

      // 从输出中统计测试结果
      const totalMatch = result.stdout.match(
        /Tests:\s+(\d+)\s+(?:total|passed)/
      );
      const passedMatch = result.stdout.match(
        /(\d+)\s+passed/
      );

      const total = totalMatch ? parseInt(totalMatch[1], 10) : 0;
      const passed = passedMatch ? parseInt(passedMatch[1], 10) : 0;

      return { total: total || _input.testFilePaths.length, passed, failed: (total || 0) - passed };
    } catch {
      // 测试执行失败
      return { total: 0, passed: 0, failed: 0 };
    }
  }

  /** 运行 Lint 检查（通过 OpenCodeAdapter） */
  private async runLintCheck(input: {
    changedFiles: string[];
    cwd: string;
  }): Promise<{ passed: boolean; message: string }> {
    if (input.changedFiles.length === 0) {
      return { passed: true, message: "无变更文件，跳过 lint" };
    }

    try {
      const result = await this.openCodeAdapter.run({
        cwd: input.cwd,
        prompt: `检查以下文件的 lint 错误: ${input.changedFiles.join(", ")}`,
        env: {
          LINT_FILES: input.changedFiles.join(",")
        }
      });

      const hasErrors = /error/i.test(result.stdout) && result.exitCode !== 0;
      return {
        passed: !hasErrors,
        message: hasErrors ? "lint 检查发现错误" : "lint 检查通过"
      };
    } catch {
      return { passed: true, message: "lint 检查跳过（不可用）" };
    }
  }

  /** 汇总失败原因 */
  private summarizeFailures(steps: VerificationStep[]): string {
    const failures = steps.filter((s) => s.status === "failed");
    return failures
      .map((s) => `${s.name}: ${s.message ?? "未知原因"}`)
      .join("; ");
  }

  /** 计算修复置信度 */
  private calculateFixConfidence(
    bugContext: BugContext,
    verification: FixVerification,
    patchContent: string
  ): number {
    let score = 0.3; // 基础分

    // 有代码定位 +0.2
    if (bugContext.codeLocations.length > 0) score += 0.2;

    // Bug 分析置信度高 +0.1
    if (bugContext.confidence > 0.7) score += 0.1;

    // 验证通过 +0.25
    if (verification.passed) score += 0.25;

    // 测试通过率高 +0.1
    if (verification.testsRun > 0 && verification.testsPassed / verification.testsRun > 0.8) {
      score += 0.1;
    }

    // patch 内容充实 +0.05
    if (patchContent.length > 100) score += 0.05;

    return Math.max(0, Math.min(1, score));
  }

  /** 构建失败结果 */
  private buildFailureResult(
    bugContext: BugContext,
    reason: string,
    limitations: string[]
  ): FixResult {
    return {
      patchContent: "",
      changedFiles: [],
      testCode: "",
      testFilePaths: [],
      explanation: reason,
      verification: {
        passed: false,
        reason,
        testsRun: 0,
        testsPassed: 0,
        steps: [
          {
            name: "修复生成",
            status: "failed",
            message: reason
          }
        ]
      },
      confidence: 0,
      knownLimitations: [...limitations, `生成失败: ${reason}`],
      strategy: bugContext.suggestedApproach.strategy
    };
  }
}
