import {
  ChangeGraphLiteDto,
  MergeRecommendation,
  RepositorySettingsDto,
  TemplateRuleId,
  TemplateRuleMatchDto,
  TemplateRulesEvidenceDto
} from "@shipguard/shared";
import { PullRequestContextRecord } from "../persistence/worker-store.port";

const RECOMMENDATION_ORDER: Record<MergeRecommendation, number> = {
  safe_to_merge: 0,
  merge_with_caution: 1,
  needs_fix: 2,
  blocker: 3
};

const ROLLBACK_EVIDENCE =
  /\b(rollback|roll back|revert|reversible|down migration|down\.sql|down\(|--\s*down)\b/i;

const LOCKFILES = new Set([
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lockb",
  "bun.lock"
]);

export function evaluateTemplateRules(input: {
  settings: RepositorySettingsDto;
  context: PullRequestContextRecord;
  changeGraph: ChangeGraphLiteDto;
}): TemplateRulesEvidenceDto {
  const { settings, context, changeGraph } = input;
  const matches: TemplateRuleMatchDto[] = [];
  const patchByPath = buildPatchByPath(context);
  const prDescription = prText(context);

  if (isRuleEnabled(settings, "migration_rollback_required")) {
    for (const file of changeGraph.file_classifications) {
      if (file.category !== "migration") continue;
      const evidenceText = `${patchByPath.get(file.file_path) ?? ""}\n${prDescription}`;
      if (!ROLLBACK_EVIDENCE.test(evidenceText)) {
        matches.push({
          rule_id: "migration_rollback_required",
          severity: "high",
          file_path: file.file_path,
          evidence: "Migration file changed without rollback evidence.",
          recommendation: "Add rollback plan or explain reversibility."
        });
      }
    }
  }

  const hasTestChange = changeGraph.file_classifications.some(
    (file) => file.category === "test"
  );
  if (
    isRuleEnabled(settings, "auth_security_requires_tests") &&
    !hasTestChange
  ) {
    for (const match of changeGraph.high_risk_paths) {
      if (match.category !== "auth/security") continue;
      matches.push({
        rule_id: "auth_security_requires_tests",
        severity: "high",
        file_path: match.file_path,
        evidence: "Auth/security path changed without related test changes.",
        recommendation: "Add or update tests that cover the auth/security behavior."
      });
    }
    for (const filePath of matchConfiguredAuthSecurityPaths(
      settings,
      changeGraph
    )) {
      matches.push({
        rule_id: "auth_security_requires_tests",
        severity: "high",
        file_path: filePath,
        evidence: "Configured auth/security risk path changed without related test changes.",
        recommendation: "Add or update tests that cover the configured high-risk behavior."
      });
    }
  }

  if (isRuleEnabled(settings, "dependency_manifest_requires_lockfile")) {
    const manifestFiles = changeGraph.file_classifications.filter((file) =>
      isDependencyManifest(file.file_path)
    );
    const lockfileChanged = changeGraph.file_classifications.some((file) =>
      LOCKFILES.has(basename(file.file_path))
    );
    if (manifestFiles.length > 0 && !lockfileChanged) {
      for (const file of manifestFiles) {
        matches.push({
          rule_id: "dependency_manifest_requires_lockfile",
          severity: "medium",
          file_path: file.file_path,
          evidence: "Dependency manifest changed without a lockfile update.",
          recommendation: "Commit the corresponding lockfile update or explain why it is unchanged."
        });
      }
    }
  }

  const hasSuccessfulCheck = changeGraph.verified_checks.some((check) =>
    ["success", "successful", "passed"].includes(
      String(check.conclusion ?? "").toLowerCase()
    )
  );
  if (
    isRuleEnabled(settings, "ci_deploy_change_requires_successful_check") &&
    !hasSuccessfulCheck
  ) {
    for (const match of changeGraph.high_risk_paths) {
      if (match.category !== "ci/deploy") continue;
      matches.push({
        rule_id: "ci_deploy_change_requires_successful_check",
        severity: "medium",
        file_path: match.file_path,
        evidence: "CI/deploy configuration changed without a successful external check.",
        recommendation: "Run CI successfully before merging this deployment-related change."
      });
    }
  }

  return {
    ruleset_version: settings.ruleset_version,
    enabled_rules: Object.entries(settings.enabled_template_rules)
      .filter(([, enabled]) => enabled)
      .map(([id]) => id as TemplateRuleId),
    matches: dedupeMatches(matches)
  };
}

export function applyTemplateRuleRecommendationFloor(
  recommendation: MergeRecommendation,
  matches: TemplateRuleMatchDto[]
): MergeRecommendation {
  const floor = matches.reduce<MergeRecommendation>((current, match) => {
    const next = recommendationFloorForRule(match.rule_id);
    return RECOMMENDATION_ORDER[next] > RECOMMENDATION_ORDER[current]
      ? next
      : current;
  }, "safe_to_merge");

  return RECOMMENDATION_ORDER[floor] > RECOMMENDATION_ORDER[recommendation]
    ? floor
    : recommendation;
}

function isRuleEnabled(
  settings: RepositorySettingsDto,
  ruleId: TemplateRuleId
): boolean {
  return settings.enabled_template_rules[ruleId] === true;
}

function matchConfiguredAuthSecurityPaths(
  settings: RepositorySettingsDto,
  changeGraph: ChangeGraphLiteDto
): string[] {
  const authSecurityPaths = settings.risk_paths.filter(
    (path) => path.enabled && isAuthSecurityRiskPath(path)
  );
  if (authSecurityPaths.length === 0) {
    return [];
  }

  const matches = new Set<string>();
  for (const file of changeGraph.file_classifications) {
    const normalizedPath = normalizePath(file.file_path);
    for (const riskPath of authSecurityPaths) {
      if (
        riskPath.patterns.some((pattern) =>
          globToRegex(pattern).test(normalizedPath)
        )
      ) {
        matches.add(file.file_path);
      }
    }
  }
  return [...matches];
}

function isAuthSecurityRiskPath(
  riskPath: RepositorySettingsDto["risk_paths"][number]
): boolean {
  const label = `${riskPath.id} ${riskPath.name}`.toLowerCase();
  return label.includes("auth") || label.includes("security");
}

function recommendationFloorForRule(ruleId: TemplateRuleId): MergeRecommendation {
  return ruleId === "migration_rollback_required"
    ? "needs_fix"
    : "merge_with_caution";
}

function buildPatchByPath(
  context: PullRequestContextRecord
): Map<string, string> {
  const patches = new Map<string, string>();
  for (const chunk of context.diffChunks as Record<string, unknown>[]) {
    const filePath = stringValue(chunk.file_path, stringValue(chunk.filename, ""));
    const patch = stringValue(chunk.patch, "");
    if (filePath && patch) {
      patches.set(filePath, patch);
    }
  }
  return patches;
}

function prText(context: PullRequestContextRecord): string {
  const metadata = context.prMetadata as Record<string, unknown>;
  return [
    stringValue(metadata.title, ""),
    stringValue(metadata.description, ""),
    stringValue(metadata.body, "")
  ].join("\n");
}

function isDependencyManifest(filePath: string): boolean {
  return basename(filePath) === "package.json";
}

function basename(filePath: string): string {
  return filePath.split(/[\\/]/).pop() ?? filePath;
}

function globToRegex(pattern: string): RegExp {
  const normalized = normalizePath(pattern);
  let source = "";
  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];
    const next = normalized[index + 1];
    if (char === "*" && next === "*") {
      source += ".*";
      index += 1;
    } else if (char === "*") {
      source += "[^/]*";
    } else {
      source += escapeRegex(char ?? "");
    }
  }
  return new RegExp(`^${source}$`);
}

function normalizePath(filePath: string): string {
  return filePath.replace(/\\/g, "/");
}

function escapeRegex(value: string): string {
  return value.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
}

function dedupeMatches(
  matches: TemplateRuleMatchDto[]
): TemplateRuleMatchDto[] {
  const seen = new Set<string>();
  return matches.filter((match) => {
    const key = `${match.rule_id}:${match.file_path}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() !== "" ? value : fallback;
}
