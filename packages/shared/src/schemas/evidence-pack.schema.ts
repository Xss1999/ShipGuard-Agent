import * as z from "zod";

// ============================================================================
// 基础枚举 Schema
// ============================================================================

export const RiskLevelSchema = z.enum(["low", "medium", "high", "critical"]);

export const RiskScoreSchema = z.number().int().min(0).max(100);

export const MergeRecommendationSchema = z.enum([
  "safe_to_merge",
  "merge_with_caution",
  "needs_fix",
  "blocker",
]);

// ============================================================================
// SourceRef — 证据来源引用
// ============================================================================

export const SourceRefTypeSchema = z.enum([
  "file",
  "diff",
  "test_result",
  "check_run",
  "rule",
  "historical_pr",
  "issue",
  "release",
]);

export const SourceRefSchema = z.object({
  type: SourceRefTypeSchema,
  path: z.string().optional(),
  start_line: z.number().int().positive().nullable().optional(),
  end_line: z.number().int().positive().nullable().optional(),
  commit_sha: z.string().nullable().optional(),
});

export type SourceRef = z.infer<typeof SourceRefSchema>;

// ============================================================================
// Finding — 分析发现
// ============================================================================

export const FindingCategorySchema = z.enum([
  "test_gap",
  "migration",
  "security",
  "performance",
  "compatibility",
  "maintainability",
  "requirement_mismatch",
  "dependency_risk",
  "prompt_injection",
  "unknown_risk",
]);

export const FindingStatusSchema = z.enum([
  "open",
  "acknowledged",
  "fixed",
  "dismissed",
  "false_positive",
]);

/** LLM 输出的单条 finding，包含 task 要求的所有字段 + LLM 实际输出的兼容字段 */
export const FindingSchema = z.object({
  id: z.string(),
  title: z.string().min(1),
  category: FindingCategorySchema,
  severity: RiskLevelSchema,
  confidence: z.number().min(0).max(1),
  description: z.string().min(1),
  source_refs: z.array(SourceRefSchema).optional().default([]),
  recommended_action: z.string().optional(),
  status: FindingStatusSchema.optional().default("open"),
  // LLM 兼容字段（当前 prompt 要求输出但 task 规范中未要求）
  file_path: z.string().nullable().optional(),
  evidence: z.string().nullable().optional(),
  recommendation: z.string().nullable().optional(),
});

/** LLM 输出的 finding 校验专用 —— id/status 由代码生成 */
export const LlmFindingInputSchema = z.object({
  title: z.string().min(1),
  category: FindingCategorySchema.optional().default("unknown_risk"),
  severity: RiskLevelSchema,
  confidence: z.number().min(0).max(1).optional().default(0.7),
  description: z.string().min(1),
  source_refs: z
    .array(
      z.object({
        type: z.string().optional().default("file"),
        path: z.string().optional(),
        start_line: z.number().int().positive().nullable().optional(),
        end_line: z.number().int().positive().nullable().optional(),
        commit_sha: z.string().nullable().optional(),
      })
    )
    .optional()
    .default([]),
  file_path: z.string().nullable().optional(),
  evidence: z.string().nullable().optional(),
  recommendation: z.string().nullable().optional(),
});

export type Finding = z.infer<typeof FindingSchema>;

// ============================================================================
// VerifiedCheck — 已验证的检查项
// ============================================================================

export const VerifiedCheckSchema = z.object({
  type: z.enum(["check_run", "commit_status"]),
  name: z.string().min(1),
  status: z.string().min(1),
  conclusion: z.string().min(1),
  source_ref: SourceRefSchema.optional(),
});

// ============================================================================
// UnverifiedArea — 未验证区域
// ============================================================================

export const UnverifiedAreaSchema = z.object({
  area: z.string().min(1),
  reason: z.string().min(1),
  recommended_action: z.string().optional(),
});

// ============================================================================
// UncertaintyNote — 不确定性说明
// ============================================================================

export const UncertaintyNoteSchema = z.object({
  note: z.string().min(1),
  impact: z.string().min(1),
});

// ============================================================================
// RecommendedAction — 建议操作
// ============================================================================

export const RecommendedActionSchema = z.object({
  priority: z.enum(["low", "medium", "high", "critical"]),
  action: z.string().min(1),
  related_finding_id: z.string().optional(),
});

// ============================================================================
// Impact — 变更影响评估
// ============================================================================

export const ImpactSchema = z.object({
  changed_modules: z.array(z.string()).optional().default([]),
  changed_files_count: z.number().int().nonnegative(),
  additions: z.number().int().nonnegative().optional(),
  deletions: z.number().int().nonnegative().optional(),
  affected_paths: z.array(z.string()).optional().default([]),
  risk_paths: z.array(z.string()).optional().default([]),
  owners: z.array(z.string()).optional().default([]),
  test_files_changed: z.number().int().nonnegative().optional(),
});

// ============================================================================
// AnalysisMetadata — 分析元数据
// ============================================================================

export const AnalysisMetadataSchema = z.object({
  analyzed_at: z.string().min(1),
  model: z.string().min(1),
  prompt_version: z.string().min(1),
  ruleset_version: z.string().min(1),
  analysis_duration_ms: z.number().int().nonnegative(),
  token_usage: z
    .object({
      prompt_tokens: z.number().int().nonnegative(),
      completion_tokens: z.number().int().nonnegative(),
      total_tokens: z.number().int().nonnegative(),
    })
    .optional(),
});

// ============================================================================
// EvidencePack — 完整报告 Schema
// ============================================================================

export const EvidencePackSchema = z.object({
  schema_version: z.string().min(1).optional().default("evidence_pack_v1"),
  report_id: z.string().optional(),
  installation_id: z.string().optional(),
  repo_id: z.string().optional(),
  pull_number: z.number().int().positive().optional(),
  risk_level: RiskLevelSchema,
  risk_score: RiskScoreSchema.optional(),
  merge_recommendation: MergeRecommendationSchema,
  summary: z.string().min(1),
  impact: ImpactSchema.optional(),
  findings: z.array(FindingSchema).optional().default([]),
  verified_checks: z.array(VerifiedCheckSchema).optional().default([]),
  unverified_areas: z.array(UnverifiedAreaSchema).optional().default([]),
  uncertainty_notes: z.array(UncertaintyNoteSchema).optional().default([]),
  recommended_actions: z
    .array(RecommendedActionSchema)
    .optional()
    .default([]),
  source_refs: z.array(SourceRefSchema).optional().default([]),
  risk_justification: z.string().optional(),
  analysis_metadata: AnalysisMetadataSchema.optional(),
});

export type EvidencePack = z.infer<typeof EvidencePackSchema>;

// ============================================================================
// LLM 输出片段 Schema（用于兼容当前分步调用 LLM 的模式）
// ============================================================================

/** 摘要 LLM 输出 */
export const SummaryOutputSchema = z.object({
  summary: z.string().min(1),
  risk_level: RiskLevelSchema,
  recommendation: MergeRecommendationSchema,
});

/** 风险发现 LLM 输出 */
export const RiskFindingsOutputSchema = z.object({
  findings: z.array(FindingSchema),
});

/** 缺失测试 LLM 输出 */
export const MissingTestsOutputSchema = z.object({
  missing_tests: z.array(
    z.object({
      area: z.string().min(1),
      reason: z.string().min(1),
      suggested_test: z.string().min(1),
    })
  ),
});
