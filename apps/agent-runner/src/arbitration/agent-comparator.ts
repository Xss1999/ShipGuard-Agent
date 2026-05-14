import { AgentPatchRecord, SandboxRunRecord } from "../ports";
import { ArbitrationScoreDetail } from "@shipguard/shared";

/** 安全风险路径模式 — 命中越多 risk 分越低 */
const HIGH_RISK_PATH_PATTERNS = [
  /\.env/,
  /auth\//,
  /security\//,
  /payment\//,
];

/** 各维度权重 */
const WEIGHTS = {
  risk: 0.25,
  test_completeness: 0.20,
  diff_size: 0.15,
  rule_compliance: 0.15,
  readability: 0.10,
  confidence: 0.15,
} as const;

export interface CompareInput {
  provider: string;
  patch: AgentPatchRecord;
  sandboxRun: SandboxRunRecord;
}

/**
 * 多 Agent 输出比较器
 * 对同一问题由多个 Agent 生成的输出进行多维度评分，选出最优 patch。
 */
export class AgentComparator {
  /**
   * 比较多个 agent 的输出，返回评分详情列表
   */
  compare(results: CompareInput[]): ArbitrationScoreDetail[] {
    const totalTests = Math.max(
      1,
      ...results.map((r) => r.patch.testsAdded.length)
    );

    const scores: ArbitrationScoreDetail[] = results.map((input) => {
      const dimensions = {
        risk: this.computeRiskScore(input.patch),
        test_completeness: this.computeTestCompletenessScore(
          input.patch,
          totalTests
        ),
        diff_size: this.computeDiffSizeScore(input.patch),
        rule_compliance: this.computeRuleComplianceScore(),
        readability: this.computeReadabilityScore(),
        confidence: this.computeConfidenceScore(input.patch),
      };

      const totalScore = this.weightedSum(dimensions);

      return {
        provider: input.provider,
        dimensions,
        totalScore: Math.round(totalScore * 100) / 100,
        isWinner: false,
      };
    });

    // 标记最高分为 winner
    if (scores.length > 0) {
      const maxScore = Math.max(...scores.map((s) => s.totalScore));
      const winner = scores.find((s) => s.totalScore === maxScore);
      if (winner) {
        winner.isWinner = true;
      }
    }

    return scores;
  }

  // ---- 各维度评分逻辑 ----

  /**
   * risk: 扫描 changedFiles，命中安全高风险路径越多分越低
   * 基础分 100，每个命中扣 20 分，最低 0
   */
  private computeRiskScore(patch: AgentPatchRecord): number {
    const hitCount = patch.changedFiles.filter((file) =>
      HIGH_RISK_PATH_PATTERNS.some((pattern) => pattern.test(file))
    ).length;
    return Math.max(0, 100 - hitCount * 20);
  }

  /**
   * test_completeness: 新增测试文件数 / 总测试数 * 100
   */
  private computeTestCompletenessScore(
    patch: AgentPatchRecord,
    totalTests: number
  ): number {
    return Math.min(100, (patch.testsAdded.length / totalTests) * 100);
  }

  /**
   * diff_size: 变更文件越少分越高
   * 100 - min(100, changedFiles.length * 5)
   */
  private computeDiffSizeScore(patch: AgentPatchRecord): number {
    return Math.max(0, 100 - Math.min(100, patch.changedFiles.length * 5));
  }

  /**
   * rule_compliance: 默认 80（后续集成规则引擎）
   */
  private computeRuleComplianceScore(): number {
    return 80;
  }

  /**
   * readability: 默认 70（后续集成 LLM 评分）
   */
  private computeReadabilityScore(): number {
    return 70;
  }

  /**
   * confidence: 直接使用 agent 声明的 confidence 值 * 100
   */
  private computeConfidenceScore(patch: AgentPatchRecord): number {
    if (patch.confidence == null) {
      return 0;
    }
    return Math.min(100, patch.confidence * 100);
  }

  /**
   * 加权求和
   */
  private weightedSum(dimensions: ArbitrationScoreDetail["dimensions"]): number {
    return (
      dimensions.risk * WEIGHTS.risk +
      dimensions.test_completeness * WEIGHTS.test_completeness +
      dimensions.diff_size * WEIGHTS.diff_size +
      dimensions.rule_compliance * WEIGHTS.rule_compliance +
      dimensions.readability * WEIGHTS.readability +
      dimensions.confidence * WEIGHTS.confidence
    );
  }
}
