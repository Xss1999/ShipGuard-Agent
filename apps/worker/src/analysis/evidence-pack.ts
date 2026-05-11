import { createHash } from "node:crypto";
import {
  AnalysisFindingDto,
  AnalysisReportDto,
  ChangeGraphLiteDto,
  EVIDENCE_PACK_VERSION,
  EvidencePackDto,
  EvidencePackVersion,
  MERGE_RECOMMENDATIONS,
  MergeRecommendation,
  RISK_LEVELS,
  RiskLevel,
  SecuritySignalsDto,
  TemplateRulesEvidenceDto,
  BUILTIN_TEMPLATE_RULES,
  UncertaintyNoteDto,
  FINDING_CATEGORIES,
  FindingCategory,
  SourceRefDto
} from "@shipguard/shared";
import { generateFindingId } from "./finding-id";
import {
  AnalysisJobExecutionBundle,
  AnalysisReportRecord,
  CustomRuleForAnalysis,
  PullRequestContextRecord,
  WorkerAnalysisJobRecord
} from "../persistence/worker-store.port";

export class EvidencePackValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EvidencePackValidationError";
  }
}

export interface SummaryOutput {
  summary: unknown;
  risk_level: unknown;
  recommendation: unknown;
}

export interface RiskOutput {
  findings: unknown;
}

export interface MissingTestsOutput {
  missing_tests: unknown;
}

export interface ComposeAnalysisReportInput {
  analysisJob: WorkerAnalysisJobRecord;
  evidencePack: EvidencePackDto;
  summaryOutput: SummaryOutput;
  riskOutput: RiskOutput;
  missingTestsOutput: MissingTestsOutput;
  promptVersions: Record<string, unknown>;
  modelInfo: Record<string, unknown>;
  rawOutputs: Record<string, unknown>;
}

export function buildEvidencePackV1(
  bundle: AnalysisJobExecutionBundle,
  context: PullRequestContextRecord,
  changeGraph?: ChangeGraphLiteDto,
  security?: SecuritySignalsDto,
  templateRules?: TemplateRulesEvidenceDto,
  customRules?: CustomRuleForAnalysis[],
  teamMemories?: import("../persistence/worker-store.port").TeamMemoryForAnalysis[],
  codeowners?: import("@shipguard/shared").CodeownersRuleDto[] | null
): EvidencePackDto {
  return {
    version: EVIDENCE_PACK_VERSION,
    organization_id: bundle.analysisJob.organizationId,
    repository: {
      id: bundle.repository.id,
      full_name: bundle.repository.fullName,
      default_branch: "defaultBranch" in bundle.repository
        ? String(bundle.repository.defaultBranch)
        : "main"
    },
    pull_request: {
      id: bundle.pullRequest.id,
      number: bundle.pullRequest.number,
      title: bundle.pullRequest.title,
      description: bundle.pullRequest.description ?? null,
      state: bundle.pullRequest.state,
      base_branch: bundle.pullRequest.baseBranch,
      head_branch: bundle.pullRequest.headBranch,
      base_sha: context.baseSha,
      head_sha: context.headSha
    },
    context: {
      context_version: context.contextVersion,
      fetched_at: context.fetchedAt.toISOString(),
      is_complete: context.isComplete
    },
    files: {
      changed_files: context.changedFiles,
      diff_chunks: context.diffChunks
    },
    ci: {
      check_runs: context.checkRuns,
      commit_statuses: context.commitStatuses
    },
    unverified_areas: context.unverifiedAreas,
    fetch_errors: context.fetchErrors,
    security,
    change_graph: changeGraph,
    template_rules: templateRules,
    custom_rules: customRules?.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      severity: r.severity,
      content: r.content
    })),
    team_memories: teamMemories?.map((m) => ({
      id: m.id,
      memory_type: m.memory_type,
      scope: m.scope,
      content: m.content,
      confidence: m.confidence
    })),
    uncertainty_notes: [],
    codeowners: codeowners ?? null
  };
}

export function composeAnalysisReport(
  input: ComposeAnalysisReportInput
): AnalysisReportRecord {
  const summary = requireNonEmptyString(
    input.summaryOutput.summary,
    "summary"
  );
  const riskLevel = requireEnum<RiskLevel>(
    input.summaryOutput.risk_level,
    RISK_LEVELS,
    "risk_level"
  );
  const recommendation = requireEnum<MergeRecommendation>(
    input.summaryOutput.recommendation,
    MERGE_RECOMMENDATIONS,
    "recommendation"
  );

  const reportIdStr = reportId(input.analysisJob.id);

  const findings = normalizeFindings(input.riskOutput.findings, reportIdStr);
  const missingTests = normalizeMissingTests(
    input.missingTestsOutput.missing_tests
  );

  const allowedPaths = buildAllowedPathSet(input.evidencePack);
  const validationErrors: Record<string, unknown>[] = [];

  const verifiedFindings = findings.filter((finding) => {
    if (finding.file_path === null) return true;
    if (!allowedPaths.has(finding.file_path)) {
      validationErrors.push({
        level: "warning",
        code: "finding_unknown_file",
        message: `Finding ${finding.id} references file outside evidence pack: ${finding.file_path}`
      });
      return false;
    }
    return true;
  });
  const templateRuleFindings = templateRuleMatchesToFindings(
    input.evidencePack.template_rules,
    allowedPaths,
    validationErrors,
    reportIdStr
  );

  return {
    id: reportIdStr,
    organizationId: input.analysisJob.organizationId,
    repositoryId: input.analysisJob.repositoryId,
    pullRequestId: input.analysisJob.pullRequestId,
    analysisJobId: input.analysisJob.id,
    headSha: input.analysisJob.headSha ?? null,
    evidencePackVersion: input.evidencePack.version as EvidencePackVersion,
    summary,
    riskLevel,
    recommendation,
    findings: [...templateRuleFindings, ...verifiedFindings],
    missingTests,
    evidencePack: input.evidencePack,
    promptVersions: input.promptVersions,
    modelInfo: input.modelInfo,
    rawOutputs: input.rawOutputs,
    validationErrors,
    uncertaintyNotes: input.evidencePack.uncertainty_notes ?? [],
    generatedAt: new Date()
  };
}

function templateRuleMatchesToFindings(
  templateRules: TemplateRulesEvidenceDto | undefined,
  allowedPaths: Set<string>,
  validationErrors: Record<string, unknown>[],
  reportIdStr: string
): AnalysisFindingDto[] {
  if (!templateRules) {
    return [];
  }

  let findingOffset = 0;
  return templateRules.matches.flatMap((match) => {
    if (!allowedPaths.has(match.file_path)) {
      validationErrors.push({
        level: "warning",
        code: "template_rule_unknown_file",
        message: `Template rule match for ${match.rule_id} references file outside evidence pack: ${match.file_path}`
      });
      return [];
    }
    const rule = BUILTIN_TEMPLATE_RULES.find((item) => item.id === match.rule_id);
    const title = rule?.name ?? match.rule_id;
    const category = templateRuleCategory(match.rule_id);
    const finding: AnalysisFindingDto = {
      id: generateFindingId(reportIdStr, findingOffset, title),
      severity: match.severity,
      category,
      confidence: 0.9,
      title,
      description: match.evidence,
      file_path: match.file_path,
      source_refs: match.file_path ? [{ type: "file", path: match.file_path, start_line: null, end_line: null, commit_sha: null }] : [],
      evidence: match.evidence,
      recommendation: match.recommendation,
      status: "open"
    };
    findingOffset++;
    return [finding];
  });
}

function templateRuleCategory(ruleId: string): FindingCategory {
  if (ruleId.includes("migration")) return "migration";
  if (ruleId.includes("auth") || ruleId.includes("security")) return "security";
  if (ruleId.includes("dependency") || ruleId.includes("manifest")) return "dependency_risk";
  if (ruleId.includes("ci") || ruleId.includes("deploy")) return "maintainability";
  return "unknown_risk";
}

export function toAnalysisReportDto(
  report: AnalysisReportRecord
): AnalysisReportDto {
  return {
    id: report.id,
    organization_id: report.organizationId,
    repository_id: report.repositoryId,
    pull_request_id: report.pullRequestId,
    analysis_job_id: report.analysisJobId,
    head_sha: report.headSha ?? null,
    evidence_pack_version: report.evidencePackVersion,
    summary: report.summary,
    risk_level: report.riskLevel,
    recommendation: report.recommendation,
    findings: report.findings,
    missing_tests: report.missingTests,
    evidence_pack: report.evidencePack,
    prompt_versions: report.promptVersions,
    model_info: report.modelInfo,
    validation_errors: report.validationErrors,
    uncertainty_notes: report.uncertaintyNotes ?? [],
    generated_at: report.generatedAt.toISOString()
  };
}

function normalizeFindings(value: unknown, reportIdStr: string): AnalysisFindingDto[] {
  if (!Array.isArray(value)) {
    throw new EvidencePackValidationError("findings must be an array");
  }

  return value.map((finding, index) => {
    if (!isRecord(finding)) {
      throw new EvidencePackValidationError(`findings[${index}] must be an object`);
    }

    const title = requireNonEmptyString(finding.title, `findings[${index}].title`);
    const filePath = optionalString(finding.file_path);
    const category = parseCategory(finding.category);
    const confidence = parseConfidence(finding.confidence);
    const sourceRefs = parseSourceRefs(finding.source_refs, filePath);

    return {
      id: generateFindingId(reportIdStr, index, title),
      severity: requireEnum<RiskLevel>(
        finding.severity,
        RISK_LEVELS,
        `findings[${index}].severity`
      ),
      category,
      confidence,
      title,
      description: requireNonEmptyString(
        finding.description,
        `findings[${index}].description`
      ),
      file_path: filePath,
      source_refs: sourceRefs,
      evidence: optionalString(finding.evidence),
      recommendation: optionalString(finding.recommendation),
      status: "open" as const
    };
  });
}

function parseCategory(value: unknown): FindingCategory {
  if (typeof value === "string" && FINDING_CATEGORIES.includes(value as FindingCategory)) {
    return value as FindingCategory;
  }
  return "unknown_risk";
}

function parseConfidence(value: unknown): number {
  if (typeof value === "number" && isFinite(value)) {
    return Math.max(0, Math.min(1, value));
  }
  return 0.7;
}

function parseSourceRefs(value: unknown, fallbackPath: string | null): SourceRefDto[] {
  if (Array.isArray(value) && value.length > 0) {
    return value.filter(isRecord).map((ref) => ({
      type: "file" as const,
      path: typeof ref.path === "string" ? ref.path : (fallbackPath ?? ""),
      start_line: typeof ref.start_line === "number" ? ref.start_line : null,
      end_line: typeof ref.end_line === "number" ? ref.end_line : null,
      commit_sha: typeof ref.commit_sha === "string" ? ref.commit_sha : null
    }));
  }
  if (fallbackPath) {
    return [{ type: "file", path: fallbackPath, start_line: null, end_line: null, commit_sha: null }];
  }
  return [];
}

function normalizeMissingTests(value: unknown) {
  if (!Array.isArray(value)) {
    throw new EvidencePackValidationError("missing_tests must be an array");
  }

  return value.map((missingTest, index) => {
    if (!isRecord(missingTest)) {
      throw new EvidencePackValidationError(
        `missing_tests[${index}] must be an object`
      );
    }

    return {
      area: requireNonEmptyString(missingTest.area, `missing_tests[${index}].area`),
      reason: requireNonEmptyString(
        missingTest.reason,
        `missing_tests[${index}].reason`
      ),
      suggested_test: requireNonEmptyString(
        missingTest.suggested_test,
        `missing_tests[${index}].suggested_test`
      )
    };
  });
}

function requireNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new EvidencePackValidationError(`${field} must be a non-empty string`);
  }
  return value.trim();
}

function requireEnum<T extends string>(
  value: unknown,
  allowedValues: readonly T[],
  field: string
): T {
  if (typeof value !== "string" || !allowedValues.includes(value as T)) {
    throw new EvidencePackValidationError(`${field} has an unsupported value`);
  }
  return value as T;
}

function optionalString(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "string") {
    return null;
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function buildAllowedPathSet(evidencePack: EvidencePackDto): Set<string> {
  const paths = new Set<string>();

  const files = evidencePack.files;
  if (files?.changed_files) {
    for (const f of files.changed_files as Record<string, unknown>[]) {
      const p = String(f.filename ?? f.path ?? "");
      if (p) paths.add(p);
    }
  }

  const cg = evidencePack.change_graph;
  if (cg?.file_classifications) {
    for (const fc of cg.file_classifications) {
      if (fc.file_path) paths.add(fc.file_path);
    }
  }

  return paths;
}

function reportId(analysisJobId: string): string {
  return `report_${createHash("sha256")
    .update(analysisJobId)
    .digest("hex")
    .slice(0, 24)}`;
}
