// ============================================================================
// F30 - Autopilot Auto-Progression Engine — Gate 策略评估
// 根据策略评估结果和步骤上下文判定风险路径，决定是否需要 Gate 审批
// ============================================================================

import type { PolicyEvaluationSummary } from "../policy-engine/policy-evaluator.service";
import type {
  RiskPathLevel,
  GateType,
  GateApproval,
  GateStrategyConfig,
  GateExpiryStatus,
  StepContext,
} from "./autopilot-models";
import { getDefaultGateStrategyConfig } from "./autopilot-models";

/**
 * Gate 策略评估器
 *
 * 负责：
 * 1. 根据 PolicyEvaluationSummary 和步骤上下文判定风险路径
 * 2. 判定是否需要 Gate 审批及 Gate 类型
 * 3. 检查 Gate 是否超时
 *
 * 不是 NestJS 服务 —— 通过构造函数注入配置，保持纯逻辑。
 */
export class GateStrategy {
  private readonly config: GateStrategyConfig;

  constructor(config?: Partial<GateStrategyConfig>) {
    this.config = { ...getDefaultGateStrategyConfig(), ...config };
  }

  // ==========================================================================
  // 风险路径判定
  // ==========================================================================

  /**
   * 根据策略评估结果和步骤上下文判定风险路径
   *
   * 风险路径逻辑：
   * - low: 策略全部通过 + 无安全发现 + CI 绿色 + changedFiles < 10 → 全自动
   * - medium: 策略有 warn/notify 或 changedFiles >= 10 或 medium 风险 → Merge 前暂停
   * - high: 策略 block/require_approval 或 安全发现 或 auth/payment 相关 → Plan 后 + Merge 前暂停
   *
   * @param evaluationSummary 策略评估总结（可为 null，表示无策略）
   * @param context 步骤上下文
   * @returns 风险路径等级
   */
  determineRiskPath(
    evaluationSummary: PolicyEvaluationSummary | null,
    context: StepContext
  ): RiskPathLevel {
    // 如果无策略评估结果，仅基于步骤上下文判断
    if (!evaluationSummary) {
      return this.determineRiskFromContextOnly(context);
    }

    const effectiveAction = evaluationSummary.effectiveAction;

    // high: 策略动作为 block 或 require_approval
    if (effectiveAction === "block" || effectiveAction === "require_approval") {
      return "high";
    }

    // high: 有安全发现
    if (context.hasSecurityFindings) {
      return "high";
    }

    // high: 变更文件包含 auth/payment/security 等关键词
    if (this.hasHighRiskKeywords(context.changedFiles)) {
      return "high";
    }

    // medium: 策略有 warn 或 notify
    if (
      effectiveAction === "warn" ||
      effectiveAction === "notify" ||
      effectiveAction === "require_additional_review"
    ) {
      return "medium";
    }

    // medium: 变更文件数 >= 10
    if (context.changedFilesCount >= 10) {
      return "medium";
    }

    // medium: risk_assess 标记为 medium 风险
    if (context.riskLevel === "medium") {
      return "medium";
    }

    // low: 以上条件均不满足 → 全自动
    return "low";
  }

  // ==========================================================================
  // Gate 审批判定
  // ==========================================================================

  /**
   * 判定当前步骤是否需要 Gate 审批
   *
   * 规则：
   * 1. Release Gate 已启用 且 步骤在 releaseGateSteps 中 → release_gate
   * 2. High-Risk Gate 已启用 且 风险路径为 high → high_risk_gate
   * 3. 中等风险 + 步骤在 releaseGateSteps 中 → release_gate（merge 前需审批）
   * 4. 其他情况 → auto_proceed
   *
   * @param stepName 步骤名称
   * @param riskPath 风险路径等级
   * @returns Gate 类型
   */
  requiresGateApproval(stepName: string, riskPath: RiskPathLevel): GateType {
    // Release Gate: 配置启用 且 步骤在释放 Gate 步骤列表中
    if (
      this.config.releaseGateEnabled &&
      this.config.releaseGateSteps.includes(stepName)
    ) {
      // 低风险时，Release Gate 也可以自动通过
      if (riskPath === "low") {
        return "auto_proceed";
      }
      return "release_gate";
    }

    // High-Risk Gate: 高风险路径 + 配置启用
    if (riskPath === "high" && this.config.highRiskGateEnabled) {
      return "high_risk_gate";
    }

    // 中等风险 + 关键步骤（即使不在 releaseGateSteps 中也检查）
    if (
      riskPath === "medium" &&
      this.config.highRiskGateEnabled &&
      (stepName === "merge" || stepName === "release_guard")
    ) {
      return "release_gate";
    }

    // 默认：自动推进
    return "auto_proceed";
  }

  // ==========================================================================
  // Gate 超时检查
  // ==========================================================================

  /**
   * 检查 Gate 是否超时
   *
   * - active: 在 timeoutHours 内，正常等待
   * - timeout_warn: 超过 timeoutHours 但未到 expiryHours，发送提醒通知
   * - expired: 超过 expiryHours，自动取消 Gate
   *
   * @param gate Gate 审批记录
   * @returns 超时状态
   */
  checkGateExpiry(gate: GateApproval): GateExpiryStatus {
    const now = new Date();
    const requestedTime = new Date(gate.requestedAt).getTime();
    const elapsedHours =
      (now.getTime() - requestedTime) / (1000 * 60 * 60);

    if (elapsedHours >= this.config.gateExpiryHours) {
      return "expired";
    }

    if (elapsedHours >= this.config.gateTimeoutHours) {
      return "timeout_warn";
    }

    return "active";
  }

  // ==========================================================================
  // 私有辅助方法
  // ==========================================================================

  /**
   * 检查文件路径列表中是否包含高风险关键词
   */
  private hasHighRiskKeywords(changedFiles: string[]): boolean {
    const keywords = this.config.highRiskKeywords.map((k) => k.toLowerCase());
    return changedFiles.some((file) => {
      const lower = file.toLowerCase();
      return keywords.some((kw) => lower.includes(kw));
    });
  }

  /**
   * 在无策略评估结果时，仅基于步骤上下文判定风险
   */
  private determineRiskFromContextOnly(context: StepContext): RiskPathLevel {
    // 有安全发现 → high
    if (context.hasSecurityFindings) {
      return "high";
    }

    // 变更文件包含高风险关键词 → high
    if (this.hasHighRiskKeywords(context.changedFiles)) {
      return "high";
    }

    // 风险标记为 high → high
    if (context.riskLevel === "high" || context.riskLevel === "critical") {
      return "high";
    }

    // 变更文件数 >= 10 或 风险为 medium → medium
    if (context.changedFilesCount >= 10 || context.riskLevel === "medium") {
      return "medium";
    }

    return "low";
  }

  // ==========================================================================
  // 静态工厂方法
  // ==========================================================================

  /**
   * 获取默认配置
   */
  static getDefaultConfig(): GateStrategyConfig {
    return getDefaultGateStrategyConfig();
  }
}
