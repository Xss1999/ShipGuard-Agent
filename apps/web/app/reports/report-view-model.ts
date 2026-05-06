import type { AnalysisReportDto } from "@shipguard/shared";

type UnknownRecord = Record<string, unknown>;

export interface ChangeGraphViewModel {
  fileClassifications: UnknownRecord[];
  dependencyEdges: UnknownRecord[];
  testMappings: UnknownRecord[];
  highRiskPaths: UnknownRecord[];
  verifiedChecks: UnknownRecord[];
  unverifiedAreas: UnknownRecord[];
  riskSignals: UnknownRecord[];
  testSignals: UnknownRecord[];
  generatedAt: string;
}

export interface TemplateRulesViewModel {
  rulesetVersion: string;
  enabledRules: string[];
  matches: UnknownRecord[];
}

export interface ReportViewModel {
  reportId: string;
  analysisJobId: string;
  pullRequestId: string;
  repositoryFullName: string;
  pullRequestTitle: string;
  pullRequestNumber: number | null;
  branchLabel: string;
  headSha: string | null;
  summary: string;
  riskLevel: string;
  recommendation: string;
  findings: AnalysisReportDto["findings"];
  missingTests: AnalysisReportDto["missing_tests"];
  changedFiles: UnknownRecord[];
  verifiedChecks: UnknownRecord[];
  commitStatuses: UnknownRecord[];
  unverifiedAreas: UnknownRecord[];
  fetchErrors: UnknownRecord[];
  changeGraph: ChangeGraphViewModel | null;
  templateRules: TemplateRulesViewModel | null;
  modelLabel: string;
  promptLabel: string;
  generatedAt: string;
}

export function buildReportViewModel(
  report: AnalysisReportDto
): ReportViewModel {
  const evidencePack = asRecord(report.evidence_pack);
  const repository = asRecord(evidencePack.repository);
  const pullRequest = asRecord(evidencePack.pull_request);
  const files = asRecord(evidencePack.files);
  const ci = asRecord(evidencePack.ci);
  const modelInfo = asRecord(report.model_info);

  return {
    reportId: report.id,
    analysisJobId: report.analysis_job_id,
    pullRequestId: report.pull_request_id,
    repositoryFullName: stringValue(repository.full_name, report.repository_id),
    pullRequestTitle: stringValue(pullRequest.title, report.pull_request_id),
    pullRequestNumber: numberValue(pullRequest.number),
    branchLabel: branchLabel(pullRequest),
    headSha: report.head_sha,
    summary: report.summary,
    riskLevel: report.risk_level,
    recommendation: report.recommendation,
    findings: report.findings,
    missingTests: report.missing_tests,
    changedFiles: recordArray(files.changed_files),
    verifiedChecks: recordArray(ci.check_runs),
    commitStatuses: recordArray(ci.commit_statuses),
    unverifiedAreas: recordArray(evidencePack.unverified_areas),
    fetchErrors: recordArray(evidencePack.fetch_errors),
    changeGraph: extractChangeGraph(evidencePack),
    templateRules: extractTemplateRules(evidencePack),
    modelLabel: modelLabel(modelInfo),
    promptLabel: Object.keys(report.prompt_versions).join(", ") || "n/a",
    generatedAt: report.generated_at
  };
}

function extractTemplateRules(
  evidencePack: UnknownRecord
): TemplateRulesViewModel | null {
  const templateRules = asRecord(evidencePack.template_rules);
  if (Object.keys(templateRules).length === 0) return null;

  return {
    rulesetVersion: stringValue(templateRules.ruleset_version, "n/a"),
    enabledRules: stringArray(templateRules.enabled_rules),
    matches: recordArray(templateRules.matches)
  };
}

function branchLabel(pullRequest: UnknownRecord): string {
  const base = stringValue(pullRequest.base_branch, "base");
  const head = stringValue(pullRequest.head_branch, "head");
  return `${head} -> ${base}`;
}

function modelLabel(modelInfo: UnknownRecord): string {
  const provider = stringValue(modelInfo.provider, "unknown");
  const model = stringValue(modelInfo.model, "unknown");
  return `${provider} / ${model}`;
}

function asRecord(value: unknown): UnknownRecord {
  return typeof value === "object" && value !== null
    ? (value as UnknownRecord)
    : {};
}

function recordArray(value: unknown): UnknownRecord[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is UnknownRecord =>
          typeof item === "object" && item !== null
      )
    : [];
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() !== "" ? value : fallback;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function numberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function extractChangeGraph(
  evidencePack: UnknownRecord
): ChangeGraphViewModel | null {
  const cg = asRecord(evidencePack.change_graph);
  if (!cg || Object.keys(cg).length === 0) return null;

  return {
    fileClassifications: recordArray(cg.file_classifications),
    dependencyEdges: recordArray(cg.dependency_edges),
    testMappings: recordArray(cg.test_mappings),
    highRiskPaths: recordArray(cg.high_risk_paths),
    verifiedChecks: recordArray(cg.verified_checks),
    unverifiedAreas: recordArray(cg.unverified_areas),
    riskSignals: recordArray(cg.risk_signals),
    testSignals: recordArray(cg.test_signals),
    generatedAt: stringValue(cg.generated_at, "")
  };
}
