import { z } from "zod";

/**
 * .shipguard.yaml Zod Schema
 * 所有字段均为可选 —— 只有显式提供的字段才会覆盖 DB/默认值
 */
export const ShipguardYamlSchema = z.object({
  /** 是否启用 PR 自动分析 */
  auto_analyze_pr: z.boolean().optional(),
  /** 审查评论模式 */
  review_comment_mode: z.enum(["check_only", "inline_comments", "inline_with_check"]).optional(),
  /** 内联评论的最低严重级别 */
  review_comment_min_severity: z.enum(["high", "medium", "low"]).optional(),
  /** 高风险发现时标记 GitHub Check 失败 */
  fail_check_on_high_risk: z.boolean().optional(),
  /** 模板规则开关 */
  enabled_template_rules: z.object({
    migration_rollback_required: z.boolean().optional(),
    auth_security_requires_tests: z.boolean().optional(),
    dependency_manifest_requires_lockfile: z.boolean().optional(),
    ci_deploy_change_requires_successful_check: z.boolean().optional(),
  }).optional(),
  /** 自定义风险路径 */
  risk_paths: z.array(z.object({
    id: z.string(),
    name: z.string(),
    patterns: z.array(z.string()),
    severity: z.enum(["low", "medium", "high", "critical"]),
    enabled: z.boolean().optional(),
  })).optional(),
  /** LLM 配置覆盖 */
  llm: z.object({
    model: z.string().optional(),
    temperature: z.number().min(0).max(2).optional(),
    max_tokens: z.number().int().positive().optional(),
  }).optional(),
  /** 自定义忽略模式 */
  ignore_patterns: z.array(z.string()).optional(),
});

export type ShipguardYamlConfig = z.infer<typeof ShipguardYamlSchema>;

/**
 * 合并配置，优先级：yaml > dbSettings > defaults
 * 仅当 yaml 中字段存在且非 undefined 时才覆盖
 */
export function mergeYamlWithSettings(
  yamlConfig: ShipguardYamlConfig | null,
  dbSettings: Record<string, unknown>,
  defaults: Record<string, unknown>,
): Record<string, unknown> {
  const merged = { ...defaults, ...dbSettings };
  if (!yamlConfig) return merged;

  for (const [key, value] of Object.entries(yamlConfig)) {
    if (value !== undefined) {
      merged[key] = value;
    }
  }
  return merged;
}
