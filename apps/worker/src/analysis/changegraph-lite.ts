import {
  CHANGEGRAPH_LITE_VERSION,
  ChangeGraphLiteDto,
  CodeownersRuleDto,
  DependencyEdgeDto,
  FileCategory,
  FileClassificationDto,
  FileOwnerDto,
  HighRiskPathMatchDto,
  MergeRecommendation,
  RiskLevel,
  RiskSignalDto,
  TestMappingDto,
  TestSignalDto,
  UnverifiedAreaDto,
  VerifiedCheckDto
} from "@shipguard/shared";
import { PullRequestContextRecord } from "../persistence/worker-store.port";
import { matchCodeowners } from "../github/codeowners-parser";

interface ChangedFile {
  path: string;
  status: string;
  patch?: string;
}

export function buildChangeGraphLite(
  context: PullRequestContextRecord
): ChangeGraphLiteDto {
  const patchMap = new Map<string, string>();
  for (const dc of unwrapArray(context.diffChunks)) {
    const filePath = String(dc.file_path ?? "");
    const patch = typeof dc.patch === "string" ? dc.patch : undefined;
    if (filePath && patch) {
      patchMap.set(filePath, patch);
    }
  }

  const changedFiles: ChangedFile[] = unwrapArray(context.changedFiles).map(
    (f: Record<string, unknown>) => ({
      path: String(f.filename ?? f.path ?? ""),
      status: String(f.status ?? "modified"),
      patch: patchMap.get(String(f.filename ?? f.path ?? ""))
    })
  );

  const fileClassifications = classifyFiles(changedFiles);
  const dependencyEdges = extractDependencies(changedFiles);
  const testMappings = buildTestMappings(fileClassifications);
  const highRiskPaths = matchHighRiskPaths(changedFiles);
  const verifiedChecks = normalizeVerifiedChecks(context);
  const unverifiedAreas = buildUnverifiedAreas(
    changedFiles,
    context.unverifiedAreas as Record<string, unknown>[]
  );
  const riskSignals = buildRiskSignals(
    fileClassifications,
    highRiskPaths,
    verifiedChecks,
    changedFiles
  );
  const testSignals = buildTestSignals(
    fileClassifications,
    testMappings
  );

  return {
    version: CHANGEGRAPH_LITE_VERSION,
    file_classifications: fileClassifications,
    dependency_edges: dependencyEdges,
    test_mappings: testMappings,
    high_risk_paths: highRiskPaths,
    verified_checks: verifiedChecks,
    unverified_areas: unverifiedAreas,
    risk_signals: riskSignals,
    test_signals: testSignals,
    owners: matchOwners(context.changedFiles, context.codeowners ?? null),
    generated_at: new Date().toISOString()
  };
}

export function matchOwners(
  changedFiles: Record<string, unknown>[],
  codeowners: CodeownersRuleDto[] | null
): FileOwnerDto[] {
  if (!codeowners || codeowners.length === 0) return [];
  return changedFiles
    .map((file) => {
      const filePath = typeof file.path === "string" ? file.path : "";
      const owners = matchCodeowners(filePath, codeowners);
      return { file_path: filePath, owners };
    })
    .filter((entry) => entry.owners.length > 0);
}

export function classifyFiles(
  changedFiles: ChangedFile[]
): FileClassificationDto[] {
  return changedFiles.map((f) => ({
    file_path: f.path,
    status: f.status,
    category: classifyFile(f.path)
  }));
}

function classifyFile(filePath: string): FileCategory {
  const pattern = patterns.find(([regex]) => regex.test(filePath));
  return pattern ? pattern[1] : "unknown";
}

const patterns: [RegExp, FileCategory][] = [
  [/\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs)$/, "test"],
  [/__tests__\//, "test"],
  [/(?:^|\/)test\//, "test"],
  [/(?:^|\/)tests\//, "test"],

  [/\.(md|mdx|rst|txt|adoc)$/, "docs"],
  [/^(?:docs?|documentation)\//, "docs"],
  [/(?:^|\/)README/i, "docs"],

  [/prisma\/migrations\//, "migration"],
  [/(?:^|\/)migrations?\//, "migration"],

  [/package\.json$/, "dependency"],
  [/pnpm-lock\.yaml$/, "dependency"],
  [/yarn\.lock$/, "dependency"],
  [/package-lock\.json$/, "dependency"],
  [/prisma\/schema\.prisma$/, "dependency"],

  [/\.github\/workflows\//, "ci"],
  [/\.(?:yml|yaml)$/, "config"],
  [/\.toml$/, "config"],
  [/(?:^|\/)\.env/, "config"],

  [/Dockerfile/, "deploy"],
  [/docker-compose/i, "deploy"],
  [/deploy\//, "deploy"],
  [/k8s\//, "deploy"],

  [/\.(ts|tsx|js|jsx|mjs|cjs)$/, "source"],
  [/\.(py|pyi|pyx)$/, "source"],
  [/\.(go|rs|java|rb|php)$/, "source"],

  [/\.(png|jpg|jpeg|gif|svg|ico|webp|woff2?|ttf|eot)$/, "asset"],
  [/\.(css|scss|less)$/, "source"],
  [/\.(graphql|gql)$/, "source"]
];

export function extractDependencies(
  changedFiles: ChangedFile[]
): DependencyEdgeDto[] {
  const edges: DependencyEdgeDto[] = [];
  const fileSet = new Set(changedFiles.map((f) => f.path));

  for (const file of changedFiles) {
    if (!file.patch) continue;

    const ext = file.path.split(".").pop()?.toLowerCase();

    if (ext === "ts" || ext === "tsx" || ext === "js" || ext === "jsx" || ext === "mjs" || ext === "cjs") {
      edges.push(...extractJsDeps(file.path, file.patch, fileSet));
    } else if (ext === "py") {
      edges.push(...extractPythonDeps(file.path, file.patch, fileSet));
    } else if (ext === "yml" || ext === "yaml") {
      edges.push(...extractYamlDeps(file.path, file.patch, fileSet));
    }
  }

  return edges;
}

function extractJsDeps(
  sourceFile: string,
  patch: string,
  fileSet: Set<string>
): DependencyEdgeDto[] {
  const edges: DependencyEdgeDto[] = [];

  const importFromRegex = /import\s+(?:type\s*)?(?:{[^}]*}|\*\s+as\s+\w+|\w+)\s+from\s+['"]([^'"]+)['"]/g;
  let match: RegExpExecArray | null;
  while ((match = importFromRegex.exec(patch)) !== null) {
    const target = resolveRelativeImport(sourceFile, match[1], fileSet);
    if (target) {
      edges.push({ source_file: sourceFile, target_file: target, dependency_type: "import" });
    }
  }

  const importSideEffectRegex = /import\s+['"]([^'"]+)['"]/g;
  while ((match = importSideEffectRegex.exec(patch)) !== null) {
    const target = resolveRelativeImport(sourceFile, match[1], fileSet);
    if (target) {
      edges.push({ source_file: sourceFile, target_file: target, dependency_type: "import" });
    }
  }

  const requireRegex = /require\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  while ((match = requireRegex.exec(patch)) !== null) {
    const target = resolveRelativeImport(sourceFile, match[1], fileSet);
    if (target) {
      edges.push({ source_file: sourceFile, target_file: target, dependency_type: "require" });
    }
  }

  const dynamicImportRegex = /import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  while ((match = dynamicImportRegex.exec(patch)) !== null) {
    const target = resolveRelativeImport(sourceFile, match[1], fileSet);
    if (target) {
      edges.push({ source_file: sourceFile, target_file: target, dependency_type: "dynamic_import" });
    }
  }

  return edges;
}

function extractPythonDeps(
  sourceFile: string,
  patch: string,
  fileSet: Set<string>
): DependencyEdgeDto[] {
  const edges: DependencyEdgeDto[] = [];

  const importFromRegex = /from\s+(\S+)\s+import\s+\S+/g;
  let match: RegExpExecArray | null;
  while ((match = importFromRegex.exec(patch)) !== null) {
    const target = resolvePythonModule(sourceFile, match[1], fileSet);
    if (target) {
      edges.push({ source_file: sourceFile, target_file: target, dependency_type: "python_from" });
    }
  }

  const importRegex = /^import\s+(\S+)/gm;
  while ((match = importRegex.exec(patch)) !== null) {
    const target = resolvePythonModule(sourceFile, match[1], fileSet);
    if (target) {
      edges.push({ source_file: sourceFile, target_file: target, dependency_type: "python_import" });
    }
  }

  return edges;
}

function extractYamlDeps(
  sourceFile: string,
  patch: string,
  fileSet: Set<string>
): DependencyEdgeDto[] {
  const edges: DependencyEdgeDto[] = [];

  const usesRegex = /uses:\s*(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = usesRegex.exec(patch)) !== null) {
    const raw = match[1];
    const target = raw.replace(/^\.\//, "");
    if (fileSet.has(target)) {
      edges.push({ source_file: sourceFile, target_file: target, dependency_type: "yaml_uses" });
    }
  }

  return edges;
}

function resolveRelativeImport(
  sourceFile: string,
  importPath: string,
  fileSet: Set<string>
): string | null {
  if (!importPath.startsWith(".")) return null;

  const sourceDir = sourceFile.split("/").slice(0, -1).join("/");
  const resolved = normalizePath(`${sourceDir}/${importPath}`);

  const extensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", "/index.ts", "/index.js", "/index.tsx", ""];
  for (const ext of extensions) {
    const candidate = resolved + ext;
    if (fileSet.has(candidate)) return candidate;
  }
  return null;
}

function resolvePythonModule(
  sourceFile: string,
  modulePath: string,
  fileSet: Set<string>
): string | null {
  if (!modulePath.startsWith(".")) return null;

  const sourceDir = sourceFile.split("/").slice(0, -1).join("/");
  const cleanPath = modulePath.replace(/^\.+/, "");
  const resolved = normalizePath(`${sourceDir}/${cleanPath}`);
  const extensions = [".py", "/__init__.py", ""];
  for (const ext of extensions) {
    const candidate = resolved + ext;
    if (fileSet.has(candidate)) return candidate;
  }
  return null;
}

function normalizePath(path: string): string {
  const parts = path.split("/");
  const result: string[] = [];
  for (const part of parts) {
    if (part === "." || part === "") continue;
    if (part === "..") {
      result.pop();
      continue;
    }
    result.push(part);
  }
  return result.join("/");
}

export function buildTestMappings(
  classifications: FileClassificationDto[]
): TestMappingDto[] {
  const sourceFiles = classifications.filter(
    (c) => c.category === "source"
  );
  const testFiles = classifications.filter(
    (c) => c.category === "test"
  );

  const mappings: TestMappingDto[] = [];

  for (const source of sourceFiles) {
    for (const test of testFiles) {
      const sourcePath = source.file_path;
      const testPath = test.file_path;

      const sourceBase = sourcePath.replace(/\.[^.]+$/, "");
      const testBase = testPath.replace(/\.(?:test|spec)\.[^.]+$/, "");

      if (testBase === sourceBase || testBase === `${sourceBase}.test` || testBase === `${sourceBase}.spec`) {
        mappings.push({
          source_file: sourcePath,
          test_file: testPath,
          mapping_type: "basename_match"
        });
      }

      const sourceDir = sourcePath.split("/").slice(0, -1).join("/");
      const testDir = testPath.split("/").slice(0, -1).join("/");
      if (
        sourceDir !== testDir &&
        (testDir === `__tests__/${sourceDir}` ||
          testDir === `${sourceDir}/__tests__` ||
          testDir.includes(`test/${sourceDir}`) ||
          testDir.includes(`tests/${sourceDir}`))
      ) {
        mappings.push({
          source_file: sourcePath,
          test_file: testPath,
          mapping_type: "directory_match"
        });
      }
    }
  }

  return dedupeMappings(mappings);
}

function dedupeMappings(mappings: TestMappingDto[]): TestMappingDto[] {
  const seen = new Set<string>();
  return mappings.filter((m) => {
    const key = `${m.source_file}|${m.test_file}|${m.mapping_type}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const HIGH_RISK_RULES: {
  rule_id: string;
  category: string;
  risk_level: RiskLevel;
  patterns: RegExp[];
  reason: string;
}[] = [
  {
    rule_id: "hr_migrations_db",
    category: "migrations/db",
    risk_level: "high",
    patterns: [
      /prisma\/migrations\//,
      /\/migrations?\//,
      /\/db\//,
      /\/database\//
    ],
    reason: "Database migration or schema change"
  },
  {
    rule_id: "hr_auth_security",
    category: "auth/security",
    risk_level: "critical",
    patterns: [
      /\/auth\//,
      /\/security\//,
      /\/middleware\//,
      /\/permissions?\//,
      /auth/i,
      /secret/i
    ],
    reason: "Authentication, authorization, or security change"
  },
  {
    rule_id: "hr_ci_deploy",
    category: "ci/deploy",
    risk_level: "medium",
    patterns: [
      /\.github\/workflows\//,
      /deploy\//,
      /Dockerfile/,
      /docker-compose/i
    ],
    reason: "CI/CD or deployment configuration change"
  },
  {
    rule_id: "hr_dependency_config",
    category: "dependency/config",
    risk_level: "medium",
    patterns: [
      /package\.json$/,
      /pnpm-lock\.yaml$/,
      /yarn\.lock$/,
      /package-lock\.json$/,
      /prisma\/schema\.prisma$/
    ],
    reason: "Dependency manifest or schema configuration change"
  }
];

export function matchHighRiskPaths(
  changedFiles: ChangedFile[]
): HighRiskPathMatchDto[] {
  const matches: HighRiskPathMatchDto[] = [];

  for (const file of changedFiles) {
    for (const rule of HIGH_RISK_RULES) {
      if (rule.patterns.some((p) => p.test(file.path))) {
        matches.push({
          rule_id: rule.rule_id,
          category: rule.category,
          risk_level: rule.risk_level,
          file_path: file.path,
          reason: rule.reason
        });
        break;
      }
    }
  }

  return matches;
}

export function normalizeVerifiedChecks(
  context: PullRequestContextRecord
): VerifiedCheckDto[] {
  const verified: VerifiedCheckDto[] = [];

  const checkRuns = unwrapArray(context.checkRuns);
  for (const check of checkRuns) {
    const name =
      typeof check.name === "string" && check.name.trim()
        ? check.name
        : "unnamed check";
    const conclusion =
      typeof check.conclusion === "string" && check.conclusion.trim()
        ? check.conclusion
        : typeof check.status === "string" && check.status.trim()
          ? check.status
          : "unknown";
    verified.push({ name, conclusion, source: "check_run" });
  }

  const statuses = unwrapArray(context.commitStatuses);
  for (const status of statuses) {
    const contextName =
      typeof status.context === "string" && status.context.trim()
        ? status.context
        : "unnamed status";
    const state =
      typeof status.state === "string" && status.state.trim()
        ? status.state
        : "unknown";
    verified.push({ name: contextName, conclusion: state, source: "commit_status" });
  }

  return verified;
}

export function buildUnverifiedAreas(
  changedFiles: ChangedFile[],
  existingUnverified: Record<string, unknown>[]
): UnverifiedAreaDto[] {
  const areas: UnverifiedAreaDto[] = [];

  for (const area of existingUnverified) {
    areas.push({
      type: String(area.type ?? "unverified"),
      file_path: String(area.file_path ?? ""),
      reason: String(area.reason ?? area.message ?? "Could not verify")
    });
  }

  for (const file of changedFiles) {
    if (!file.patch) {
      const alreadyListed = areas.some((a) => a.file_path === file.path);
      if (!alreadyListed) {
        areas.push({
          type: "missing_patch",
          file_path: file.path,
          reason: "No diff/patch available for analysis"
        });
      }
    }
  }

  return areas;
}

export function buildRiskSignals(
  classifications: FileClassificationDto[],
  highRiskPaths: HighRiskPathMatchDto[],
  verifiedChecks: VerifiedCheckDto[],
  changedFiles: ChangedFile[]
): RiskSignalDto[] {
  const signals: RiskSignalDto[] = [];

  for (const match of highRiskPaths) {
    signals.push({
      signal: "high_risk_path_changed",
      category: match.category,
      file_path: match.file_path,
      reason: match.reason
    });
  }

  const sourceFiles = classifications.filter((c) => c.category === "source");
  const testFiles = classifications.filter((c) => c.category === "test");
  if (sourceFiles.length > 0 && testFiles.length === 0) {
    signals.push({
      signal: "no_related_test_changed",
      category: "test_gap",
      file_path: sourceFiles[0]?.file_path ?? "",
      reason: "Source files changed without corresponding test changes"
    });
  }

  const depFiles = classifications.filter((c) => c.category === "dependency");
  for (const dep of depFiles) {
    signals.push({
      signal: "dependency_manifest_changed",
      category: "dependency",
      file_path: dep.file_path,
      reason: "Dependency manifest was modified"
    });
  }

  const configFiles = classifications.filter((c) => c.category === "config");
  for (const cfg of configFiles) {
    signals.push({
      signal: "config_changed",
      category: "config",
      file_path: cfg.file_path,
      reason: "Configuration file was modified"
    });
  }

  const dirs = new Set(changedFiles.map((f) => f.path.split("/")[0]));
  if (dirs.size >= 5) {
    signals.push({
      signal: "many_modules_changed",
      category: "scope",
      file_path: "",
      reason: `${dirs.size} top-level modules changed in this PR`
    });
  }

  return signals;
}

export function buildTestSignals(
  classifications: FileClassificationDto[],
  testMappings: TestMappingDto[]
): TestSignalDto[] {
  const signals: TestSignalDto[] = [];

  const sourceFiles = classifications.filter((c) => c.category === "source");
  const testFiles = classifications.filter((c) => c.category === "test");

  const mappedSources = new Set(testMappings.map((m) => m.source_file));
  for (const source of sourceFiles) {
    if (!mappedSources.has(source.file_path)) {
      signals.push({
        signal: "source_without_test",
        source_file: source.file_path,
        test_file: null,
        reason: "No matching test file found for this source file"
      });
    }
  }

  for (const test of testFiles) {
    const mapped = testMappings.filter((m) => m.test_file === test.file_path);
    if (mapped.length > 0) {
      const sources = mapped.map((m) => m.source_file).join(", ");
      signals.push({
        signal: "test_covers_source",
        source_file: sources,
        test_file: test.file_path,
        reason: `Test file matches ${mapped.length} source file(s)`
      });
    }
  }

  return signals;
}

export function applyRecommendationGuardrail(
  currentRecommendation: MergeRecommendation
): MergeRecommendation {
  if (currentRecommendation === "safe_to_merge") {
    return "merge_with_caution";
  }
  return currentRecommendation;
}

export function shouldApplyGuardrail(
  changeGraph: ChangeGraphLiteDto,
  verifiedChecks: VerifiedCheckDto[]
): boolean {
  const hasHighRisk = changeGraph.high_risk_paths.length > 0;
  const hasTestChanges = changeGraph.file_classifications.some(
    (c) => c.category === "test"
  );
  const hasSuccessfulCI =
    verifiedChecks.length > 0 &&
    verifiedChecks.some(
      (c) => c.conclusion === "success" || c.conclusion === "pass"
    );

  return hasHighRisk && !hasTestChanges && !hasSuccessfulCI;
}

function unwrapArray(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value as Record<string, unknown>[];
  return [];
}
