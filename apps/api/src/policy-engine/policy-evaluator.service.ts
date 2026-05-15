// ============================================================================
// Policy-as-Code Engine — 策略评估服务
// 负责对给定上下文执行策略条件匹配，返回评估结果
// ============================================================================

import { Injectable, Logger } from "@nestjs/common";
import type {
  PolicyCondition,
  PolicyEvaluationContext,
  PolicyEvaluationResult,
  PolicyRecord,
  PolicySeverity,
  PolicyViolation,
  PolicyAction,
} from "./policy-models";
import { SEVERITY_WEIGHT } from "./policy-models";

// TODO: Move to @shipguard/shared
/** 策略评估总结（包含所有策略的综合结果） */
export interface PolicyEvaluationSummary {
  /** 组织 ID */
  organizationId: string;
  /** 所有策略的评估结果 */
  results: PolicyEvaluationResult[];
  /** 通过的策略数 */
  passedCount: number;
  /** 失败的策略数 */
  failedCount: number;
  /** 当前上下文中生效的综合动作（取最严重的） */
  effectiveAction: PolicyAction | null;
  /** 当前上下文中生效的综合严重性 */
  effectiveSeverity: PolicySeverity | null;
  /** 是否所有策略都通过 */
  allPassed: boolean;
}

/**
 * 动作优先级：block > require_approval > require_additional_review > notify > warn
 */
const ACTION_PRIORITY: Record<PolicyAction, number> = {
  block: 5,
  require_approval: 4,
  require_additional_review: 3,
  notify: 2,
  warn: 1,
};

@Injectable()
export class PolicyEvaluatorService {
  private readonly logger = new Logger(PolicyEvaluatorService.name);

  // ---- 公共 API ----

  /**
   * 评估组织中所有启用的策略
   *
   * 对每个启用策略执行条件评估，返回综合结果。
   * 所有条件为 AND 逻辑 — 全部满足才视为策略命中。
   *
   * @param orgId 组织 ID
   * @param policies 组织策略列表
   * @param context 评估上下文
   * @returns 评估总结
   */
  evaluatePolicies(
    orgId: string,
    policies: PolicyRecord[],
    context: PolicyEvaluationContext
  ): PolicyEvaluationSummary {
    const enabledPolicies = policies.filter((p) => p.enabled);

    // 按策略优先级排序：先按严重性权重降序，同等严重性再按动作优先级降序
    const sorted = [...enabledPolicies].sort((a, b) => {
      const sevDiff = SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity];
      if (sevDiff !== 0) return sevDiff;
      return ACTION_PRIORITY[b.action] - ACTION_PRIORITY[a.action];
    });

    this.logger.debug(
      `评估 ${sorted.length}/${policies.length} 条启用策略 (orgId=${orgId})`
    );

    const results = sorted.map((policy) =>
      this.evaluateSinglePolicy(policy, context)
    );

    const failedResults = results.filter((r) => !r.passed);
    const effective = this.pickEffectiveAction(results.filter((r) => !r.passed));

    const summary: PolicyEvaluationSummary = {
      organizationId: orgId,
      results,
      passedCount: results.length - failedResults.length,
      failedCount: failedResults.length,
      effectiveAction: effective?.action ?? null,
      effectiveSeverity: effective?.severity ?? null,
      allPassed: failedResults.length === 0,
    };

    this.logger.debug(
      `评估完成: ${summary.passedCount} 通过, ${summary.failedCount} 失败, 综合动作=${summary.effectiveAction ?? "none"}`
    );

    return summary;
  }

  /**
   * 评估单条策略
   *
   * 策略的 condition 列表为 AND 逻辑 — 所有条件都满足时，策略视为"通过"（未命中）。
   * 如果某个条件不满足，策略"失败"（命中），生成对应的策略动作。
   */
  evaluateSinglePolicy(
    policy: PolicyRecord,
    context: PolicyEvaluationContext
  ): PolicyEvaluationResult {
    const violations: PolicyViolation[] = [];
    const skippedFields: string[] = [];

    for (const condition of policy.condition) {
      const actual = this.resolveFieldValue(condition.field, context);

      // 字段在上下文中不存在 → 数据不足，跳过评估（不视为违规）
      if (actual === undefined) {
        skippedFields.push(condition.field);
        continue;
      }

      const satisfied = this.compare(condition.operator, actual, condition.value);

      if (!satisfied) {
        // 条件不满足 => 策略命中 => 记录违规
        violations.push({
          policyId: policy.id,
          policyName: policy.name,
          description: `条件不满足: ${condition.field} ${condition.operator} ${JSON.stringify(condition.value)}`,
          failedField: condition.field,
          expectedValue: condition.value,
          actualValue: actual,
        });
      }
    }

    const passed = violations.length === 0;

    let message: string;
    if (passed && skippedFields.length > 0) {
      const isAllSkipped = skippedFields.length === policy.condition.length;
      message = isAllSkipped
        ? `策略 "${policy.name}" 通过 — 所有条件数据不足，默认放行`
        : `策略 "${policy.name}" 通过 — 部分字段数据不足，默认放行: ${skippedFields.join(", ")}`;
    } else if (passed) {
      message = `策略 "${policy.name}" 通过 — 所有条件满足`;
    } else {
      message = `策略 "${policy.name}" 命中 — ${violations.length} 个条件未满足，动作: ${policy.action}`;
    }

    return {
      policyId: policy.id,
      policyName: policy.name,
      passed,
      violations,
      severity: policy.severity,
      action: policy.action,
      message,
    };
  }

  /**
   * 评估单个条件
   *
   * 从上下文中解析 field 的值，然后按 operator 进行比较。
   */
  evaluateCondition(
    condition: PolicyCondition,
    context: PolicyEvaluationContext
  ): boolean {
    const actual = this.resolveFieldValue(condition.field, context);
    const expected = condition.value;

    // 空值保护：字段在上下文中不存在 → 数据不足，默认放行（不视为违规）
    if (actual === undefined) {
      this.logger.warn(
        `字段 "${condition.field}" 在评估上下文中不存在，数据不足 — 默认放行`
      );
      return true;
    }

    return this.compare(condition.operator, actual, expected);
  }

  // ---- 字段解析 ----

  /**
   * 从上下文对象中按 dot-notation 路径解析值
   *
   * 例如 "pr.changedFilesCount" → context.pr.changedFilesCount
   * 例如 "findings.bySeverity.critical" → context.findings.bySeverity.critical
   */
  private resolveFieldValue(
    field: string,
    context: PolicyEvaluationContext
  ): unknown {
    const parts = field.split(".");
    let current: unknown = context;

    for (const part of parts) {
      if (current === null || current === undefined) {
        return undefined;
      }
      if (typeof current !== "object") {
        return undefined;
      }
      current = (current as Record<string, unknown>)[part];
    }

    return current;
  }

  // ---- 比较逻辑 ----

  /**
   * 根据操作符比较实际值与期望值
   */
  private compare(
    operator: PolicyCondition["operator"],
    actual: unknown,
    expected: unknown
  ): boolean {
    switch (operator) {
      case "eq":
        return this.deepEqual(actual, expected);

      case "neq":
        return !this.deepEqual(actual, expected);

      case "gt":
        return this.numericCompare(actual, expected) > 0;

      case "gte":
        return this.numericCompare(actual, expected) >= 0;

      case "lt":
        return this.numericCompare(actual, expected) < 0;

      case "lte":
        return this.numericCompare(actual, expected) <= 0;

      case "contains":
        return this.containsCheck(actual, expected);

      case "matches":
        return this.matchesCheck(actual, expected);

      case "in":
        return this.inCheck(actual, expected);

      default:
        this.logger.warn(`未知操作符: ${operator}`);
        return false;
    }
  }

  /**
   * 深度相等比较
   */
  private deepEqual(a: unknown, b: unknown): boolean {
    // 处理 Date 类型
    if (a instanceof Date && b instanceof Date) {
      return a.getTime() === b.getTime();
    }
    // 处理基本类型和 null
    if (a === b) return true;
    if (a == null || b == null) return false;
    if (typeof a !== typeof b) return false;

    // 数组比较
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) return false;
      return a.every((item, index) => this.deepEqual(item, b[index]));
    }

    // 对象比较
    if (typeof a === "object" && typeof b === "object") {
      const keysA = Object.keys(a as object);
      const keysB = Object.keys(b as object);
      if (keysA.length !== keysB.length) return false;
      return keysA.every((key) =>
        this.deepEqual(
          (a as Record<string, unknown>)[key],
          (b as Record<string, unknown>)[key]
        )
      );
    }

    // eslint 安全回退
    void String(a).localeCompare(String(b));
    return false;
  }

  /**
   * 数值比较：将两个值转为数字比较，非数字返回 NaN
   */
  private numericCompare(a: unknown, b: unknown): number {
    const numA = Number(a);
    const numB = Number(b);
    if (isNaN(numA) || isNaN(numB)) {
      this.logger.warn(`数值比较失败: ${String(a)} vs ${String(b)}`);
      return NaN;
    }
    // 正数 a > b, 0 a == b, 负数 a < b
    return numA - numB;
  }

  /**
   * 包含检查
   * - actual 是数组 → 检查数组是否包含 expected
   * - actual 是字符串 → 检查字符串是否包含 expected（子串匹配）
   */
  private containsCheck(actual: unknown, expected: unknown): boolean {
    if (Array.isArray(actual)) {
      return actual.some((item) => this.deepEqual(item, expected));
    }
    if (typeof actual === "string" && (typeof expected === "string" || expected != null)) {
      return actual.includes(String(expected));
    }
    return false;
  }

  /**
   * 正则/glob 模式匹配
   *
   * - actual 是字符串数组 → 检查是否任一元素匹配 pattern（如文件路径匹配）
   * - actual 是字符串 → 检查该字符串是否匹配 pattern
   * - expected 必须是字符串形式的正则表达式
   */
  private matchesCheck(actual: unknown, expected: unknown): boolean {
    if (typeof expected !== "string") {
      this.logger.warn(`matches 操作符要求 value 为字符串正则表达式，实际为 ${typeof expected}`);
      return false;
    }

    try {
      const regex = new RegExp(expected);
      // 类型收窄：matches 仅支持 string 或 string[] 的 actual
      if (Array.isArray(actual)) {
        return actual.some(
          (item) => typeof item === "string" && regex.test(item)
        );
      }
      if (typeof actual === "string") {
        return regex.test(actual);
      }
      this.logger.warn(`matches 要求 actual 为字符串或字符串数组，实际为 ${typeof actual}`);
      return false;
    } catch (err) {
      this.logger.warn(
        `无效的正则表达式 "${expected}": ${err instanceof Error ? err.message : String(err)}`
      );
      return false;
    }
  }

  /**
   * 集合检查
   * expected 必须是数组，actual 是其中任意元素
   */
  private inCheck(actual: unknown, expected: unknown): boolean {
    if (!Array.isArray(expected)) {
      this.logger.warn(`in 操作符要求 value 为数组，实际为 ${typeof expected}`);
      return false;
    }
    return expected.some((item) => this.deepEqual(actual, item));
  }

  // ---- 路径模式匹配（公开方法，可供外部调用） ----

  /**
   * 检查文件路径是否匹配 glob/regex 模式
   *
   * supports:
   * - 可直接传入 RegExp
   * - 文件路径可以是字符串数组
   */
  testPathPattern(pattern: RegExp, filePath: string | string[]): boolean {
    if (Array.isArray(filePath)) {
      return filePath.some((fp) => pattern.test(fp));
    }
    return pattern.test(filePath);
  }

  /**
   * 便捷方法：将 glob-like 字符串转为 RegExp 后匹配
   *
   * 支持简化 glob：
   * - `**` → `.*`
   * - `*` → `[^/]*`
   * - `?` → `.`
   */
  checkPathPattern(pattern: string, filePath: string | string[]): boolean {
    try {
      const regex = this.globToRegExp(pattern);
      return this.testPathPattern(regex, filePath);
    } catch (err) {
      this.logger.warn(
        `checkPathPattern 失败: pattern="${pattern}", error=${err instanceof Error ? err.message : String(err)}`
      );
      return false;
    }
  }

  /**
   * 将简化 glob 模式转换为正则表达式
   */
  private globToRegExp(pattern: string): RegExp {
    let escaped = "";
    for (let i = 0; i < pattern.length; i++) {
      const ch = pattern[i];
      if (ch === "*") {
        // 检查是否是 **
        if (i + 1 < pattern.length && pattern[i + 1] === "*") {
          escaped += ".*";
          i++; // 跳过第二个 *
        } else {
          escaped += "[^/]*";
        }
      } else if (ch === "?") {
        escaped += ".";
      } else if (".^$+()[]{}|\\".includes(ch)) {
        escaped += "\\" + ch;
      } else {
        escaped += ch;
      }
    }
    return new RegExp(`^${escaped}$`, "i");
  }

  // ---- 综合动作 ----

  /**
   * 从失败的评估结果中选出最严重（最高优先级）的动作和严重性
   */
  private pickEffectiveAction(
    failedResults: PolicyEvaluationResult[]
  ): Pick<PolicyEvaluationResult, "action" | "severity"> | null {
    if (failedResults.length === 0) return null;

    // 按动作优先级排序（从高到低）
    let best: PolicyEvaluationResult | null = null;

    for (const result of failedResults) {
      if (!best) {
        best = result;
        continue;
      }

      const currPriority = ACTION_PRIORITY[result.action];
      const bestPriority = ACTION_PRIORITY[best.action];

      if (currPriority > bestPriority) {
        best = result;
      } else if (
        currPriority === bestPriority &&
        SEVERITY_WEIGHT[result.severity] > SEVERITY_WEIGHT[best.severity]
      ) {
        best = result;
      }
    }

    return best ? { action: best.action, severity: best.severity } : null;
  }

  /**
   * 获取当前上下文的综合生效动作
   */
  getEffectiveActions(
    orgId: string,
    policies: PolicyRecord[],
    context: PolicyEvaluationContext
  ): { action: PolicyAction | null; severity: PolicySeverity | null } {
    const summary = this.evaluatePolicies(orgId, policies, context);
    return {
      action: summary.effectiveAction,
      severity: summary.effectiveSeverity,
    };
  }

  /**
   * 获取单条策略的违规列表
   */
  getViolations(
    policy: PolicyRecord,
    context: PolicyEvaluationContext
  ): PolicyViolation[] {
    const result = this.evaluateSinglePolicy(policy, context);
    return result.violations;
  }
}
