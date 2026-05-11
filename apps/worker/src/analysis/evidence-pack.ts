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
  UncertaintyNoteDto
} from "@shipguard/shared";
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

  const findings = normalizeFindings(input.riskOutput.findings);
  const missingTests = normalizeMissingTests(
    input.missingTestsOutput.missing_tests
  );

  const allowedPaths = buildAllowedPathSet(input.evidencePack);
  const validationErrors: Record<string, unknown>[] = [];

  const verifiedFindings = findings.filter((finding, index) => {
    if (finding.file_path === null) return true;
    if (!allowedPaths.has(finding.file_path)) {
      validationErrors.push({
        level: "warning",
        code: "finding_unknown_file",
        message: `Finding ${index} references file outside evidence pack: ${finding.file_path}`
      });
      return false;
    }
    return true;
  });
  const templateRuleFindings = templateRuleMatchesToFindings(
    input.evidencePack.template_rules,
    allowedPaths,
    validationErrors
  );

  return {
    id: reportId(input.analysisJob.id),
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
  validationErrors: Record<string, unknown>[]
): AnalysisFindingDto[] {
  if (!templateRules) {
    return [];
  }

  return templateRules.matches.flatMap((match, index) => {
    if (!allowedPaths.has(match.file_path)) {
      validationErrors.push({
        level: "warning",
        code: "template_rule_unknown_file",
        message: `Template rule match ${index} references file outside evidence pack: ${match.file_path}`
      });
      return [];
    }
    const rule = BUILTIN_TEMPLATE_RULES.find((item) => item.id === match.rule_id);
    return [
      {
        severity: match.severity,
        title: rule?.name ?? match.rule_id,
        description: match.evidence,
        file_path: match.file_path,
        evidence: match.evidence,
        recommendation: match.recommendation
      }
    ];
  });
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

function normalizeFindings(value: unknown): AnalysisFindingDto[] {
  if (!Array.isArray(value)) {
    throw new EvidencePackValidationError("findings must be an array");
  }

  return value.map((finding, index) => {
    if (!isRecord(finding)) {
      throw new EvidencePackValidationError(`findings[${index}] must be an object`);
    }

    return {
      severity: requireEnum<RiskLevel>(
        finding.severity,
        RISK_LEVELS,
        `findings[${index}].severity`
      ),
      title: requireNonEmptyString(finding.title, `findings[${index}].title`),
      description: requireNonEmptyString(
        finding.description,
        `findings[${index}].description`
      ),
      file_path: optionalString(finding.file_path),
      evidence: optionalString(finding.evidence),
      recommendation: optionalString(finding.recommendation)
    };
  });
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
