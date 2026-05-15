import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  EVIDENCE_PACK_VERSION,
  PULL_REQUEST_CONTEXT_VERSION
} from "@shipguard/shared";
import {
  buildEvidencePackV1,
  composeAnalysisReport,
  toAnalysisReportDto,
  EvidencePackValidationError
} from "./evidence-pack";
import { InMemoryWorkerStore } from "../testing/in-memory-worker-store";

describe("Evidence Pack v1", () => {
  it("maps PR context into a tenant-scoped evidence pack", async () => {
    const store = InMemoryWorkerStore.withQueuedJob();
    const bundle = await store.getAnalysisJobExecutionBundle(
      store.analysisJobs[0]?.id ?? ""
    );
    assert.ok(bundle);

    const evidencePack = buildEvidencePackV1(bundle, {
      id: "ctx_job",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_7",
      analysisJobId: "job_7_head456",
      headSha: "head456",
      baseSha: "base123",
      contextVersion: PULL_REQUEST_CONTEXT_VERSION,
      prMetadata: { number: 7, title: "Add monthly billing cycle" },
      changedFiles: [{ path: "src/billing.ts", status: "modified" }],
      diffChunks: [
        {
          file_path: "src/billing.ts",
          patch: "@@ -1 +1\n+monthly billing"
        }
      ],
      checkRuns: [{ name: "test", status: "completed", conclusion: "success" }],
      commitStatuses: [{ context: "ci", state: "success" }],
      unverifiedAreas: [{ type: "missing_patch", file_path: "bin/app" }],
      fetchErrors: [],
      codeowners: null,
      isComplete: true,
      fetchedAt: new Date("2026-05-04T01:00:00Z")
    });

    assert.equal(evidencePack.version, EVIDENCE_PACK_VERSION);
    assert.equal(evidencePack.organization_id, "org_acme");
    assert.equal(evidencePack.repository.full_name, "acme/billing-service");
    assert.equal(evidencePack.pull_request.number, 7);
    assert.equal(evidencePack.context.context_version, PULL_REQUEST_CONTEXT_VERSION);
    assert.equal(evidencePack.files.changed_files.length, 1);
    assert.equal(evidencePack.files.diff_chunks.length, 1);
    assert.equal(evidencePack.ci.check_runs.length, 1);
    assert.equal(evidencePack.unverified_areas.length, 1);
  });

  it("rejects malformed LLM report fields before persistence", () => {
    const store = InMemoryWorkerStore.withQueuedJob();
    const evidencePack = {
      version: EVIDENCE_PACK_VERSION,
      organization_id: "org_acme",
      repository: {
        id: "repo_1001",
        full_name: "acme/billing-service",
        default_branch: "main"
      },
      pull_request: {
        id: "pr_7",
        number: 7,
        title: "Add monthly billing cycle",
        base_branch: "main",
        head_branch: "feature/billing-cycle",
        base_sha: "base123",
        head_sha: "head456"
      },
      context: {
        context_version: PULL_REQUEST_CONTEXT_VERSION,
        fetched_at: "2026-05-04T01:00:00.000Z",
        is_complete: true
      },
      files: {
        changed_files: [],
        diff_chunks: []
      },
      ci: {
        check_runs: [],
        commit_statuses: []
      },
      unverified_areas: [],
      fetch_errors: [],
      uncertainty_notes: [],
      codeowners: null
    };

    assert.throws(
      () =>
        composeAnalysisReport({
          analysisJob: store.analysisJobs[0],
          evidencePack,
          summaryOutput: {
            summary: "Billing change",
            risk_level: "severe",
            recommendation: "needs_fix"
          },
          riskOutput: { findings: [] },
          missingTestsOutput: { missing_tests: [] },
          promptVersions: { summary: "summary_v1" },
          modelInfo: { provider: "mock", model: "deterministic" },
          rawOutputs: {}
        }),
      EvidencePackValidationError
    );
  });

  it("preserves optional metadata fields from bundle (security, codeowners, template_rules)", async () => {
    const store = InMemoryWorkerStore.withQueuedJob();
    const bundle = await store.getAnalysisJobExecutionBundle(
      store.analysisJobs[0]?.id ?? ""
    );
    assert.ok(bundle);

    const evidencePack = buildEvidencePackV1(
      bundle,
      {
        id: "ctx_meta",
        organizationId: "org_acme",
        repositoryId: "repo_1001",
        pullRequestId: "pr_7",
        analysisJobId: "job_7_head456",
        headSha: "head456",
        baseSha: "base123",
        contextVersion: PULL_REQUEST_CONTEXT_VERSION,
        prMetadata: { number: 7, title: "Test PR" },
        changedFiles: [{ path: "src/main.ts", status: "modified" }],
        diffChunks: [{ file_path: "src/main.ts", patch: "@@ -1 +1\n+test" }],
        checkRuns: [],
        commitStatuses: [],
        unverifiedAreas: [],
        fetchErrors: [],
        codeowners: [{ pattern: "src/**", owners: ["@team"], optional: false }],
        isComplete: true,
        fetchedAt: new Date("2026-05-04T01:00:00Z")
      },
      {
        version: "v1",
        file_classifications: [{ file_path: "src/main.ts", category: "source" }],
        dependency_edges: [],
        test_mappings: [],
        high_risk_paths: [],
        verified_checks: [],
        unverified_areas: [],
        risk_signals: [],
        test_signals: [],
        owners: []
      } as any,
      {
        prompt_injection_signals: [],
        redaction_applied: false
      },
      {
        ruleset_version: "template_rules_v1",
        enabled_rules: [],
        matches: []
      },
      [
        {
          id: "rule_1",
          name: "Custom Security Rule",
          description: "Check for SQL injection risks",
          severity: "high",
          content: "pattern: raw_query",
          scope: { repositoryId: "repo_1001" }
        }
      ],
      [
        {
          id: "mem_1",
          memory_type: "risk_observation",
          scope: "repo_1001",
          content: "Previous billing change caused incident #1234",
          confidence: 0.85
        }
      ],
      [{ pattern: "src/billing/**", owners: ["@billing-team"], optional: false }]
    );

    assert.equal(evidencePack.version, EVIDENCE_PACK_VERSION);
    assert.ok(evidencePack.security, "Expected security field to be present");
    assert.equal(evidencePack.security?.redaction_applied, false);
    assert.ok(evidencePack.change_graph, "Expected change_graph to be present");
    assert.equal(evidencePack.change_graph?.file_classifications?.length, 1);
    assert.equal(evidencePack.template_rules?.ruleset_version, "template_rules_v1");
    assert.equal(evidencePack.custom_rules?.length, 1);
    assert.equal(evidencePack.custom_rules?.[0]?.name, "Custom Security Rule");
    assert.equal(evidencePack.team_memories?.length, 1);
    assert.equal(evidencePack.team_memories?.[0]?.content, "Previous billing change caused incident #1234");
    assert.equal(evidencePack.codeowners?.length, 1);
    assert.equal(evidencePack.codeowners?.[0]?.owners?.[0], "@billing-team");
  });
});

describe("composeAnalysisReport — findings and validation", () => {
  const makeBundle = () => {
    const store = InMemoryWorkerStore.withQueuedJob();
    return store;
  };

  const baseEvidencePack = (): any => ({
    version: EVIDENCE_PACK_VERSION,
    organization_id: "org_acme",
    repository: {
      id: "repo_1001",
      full_name: "acme/billing-service",
      default_branch: "main"
    },
    pull_request: {
      id: "pr_7",
      number: 7,
      title: "Test PR",
      description: "Testing compose report",
      state: "open",
      base_branch: "main",
      head_branch: "feature/test",
      base_sha: "base123",
      head_sha: "head456"
    },
    context: {
      context_version: PULL_REQUEST_CONTEXT_VERSION,
      fetched_at: "2026-05-04T01:00:00.000Z",
      is_complete: true
    },
    files: {
      changed_files: [
        { filename: "src/main.ts", status: "modified" },
        { filename: "src/utils.ts", status: "added" }
      ],
      diff_chunks: []
    },
    ci: {
      check_runs: [],
      commit_statuses: []
    },
    unverified_areas: [],
    fetch_errors: [],
    uncertainty_notes: [
      { note: "Diff was truncated at 2500 lines", impact: "Some files may be incomplete" }
    ],
    codeowners: null
  });

  it("builds report with validated findings from LLM output", () => {
    const store = makeBundle();
    const report = composeAnalysisReport({
      analysisJob: store.analysisJobs[0]! as any,
      evidencePack: baseEvidencePack(),
      summaryOutput: {
        summary: "PR introduces new billing logic",
        risk_level: "medium",
        recommendation: "merge_with_caution"
      },
      riskOutput: {
        findings: [
          {
            severity: "high",
            category: "security",
            confidence: 0.9,
            title: "SQL injection risk in billing query",
            description: "Raw SQL concatenation detected in src/main.ts",
            file_path: "src/main.ts",
            evidence: "query += 'WHERE id = ' + user_input",
            recommendation: "Use parameterized queries instead",
            source_refs: []
          },
          {
            severity: "medium",
            category: "maintainability",
            confidence: 0.7,
            title: "Missing error handling",
            description: "No try-catch around API call",
            file_path: "src/utils.ts",
            evidence: "await fetch('/api/billing')",
            recommendation: "Add error boundary"
          }
        ]
      },
      missingTestsOutput: {
        missing_tests: [
          {
            area: "billing calculation",
            reason: "No test covers new billing cycle",
            suggested_test: "Test monthly cycle edge cases"
          }
        ]
      },
      promptVersions: { summary: "v1" },
      modelInfo: { provider: "test", model: "test-model" },
      rawOutputs: {}
    });

    assert.ok(report);
    assert.equal(report.summary, "PR introduces new billing logic");
    assert.equal(report.riskLevel, "medium");
    assert.equal(report.recommendation, "merge_with_caution");
    assert.equal(report.findings.length, 2);
    assert.equal(report.findings[0]?.title, "SQL injection risk in billing query");
    assert.equal(report.findings[0]?.severity, "high");
    assert.equal(report.findings[0]?.file_path, "src/main.ts");
    assert.equal(report.findings[1]?.title, "Missing error handling");
    assert.equal(report.missingTests.length, 1);
    assert.equal(report.missingTests[0]?.area, "billing calculation");
    assert.equal(report.uncertaintyNotes.length, 1);
    assert.equal(report.uncertaintyNotes[0]?.note, "Diff was truncated at 2500 lines");
  });

  it("handles empty findings array gracefully", () => {
    const store = makeBundle();
    const report = composeAnalysisReport({
      analysisJob: store.analysisJobs[0]! as any,
      evidencePack: baseEvidencePack(),
      summaryOutput: {
        summary: "No issues found",
        risk_level: "low",
        recommendation: "safe_to_merge"
      },
      riskOutput: {
        findings: []
      },
      missingTestsOutput: {
        missing_tests: []
      },
      promptVersions: {},
      modelInfo: {},
      rawOutputs: {}
    });

    assert.ok(report);
    assert.equal(report.findings.length, 0);
    assert.equal(report.missingTests.length, 0);
    assert.equal(report.riskLevel, "low");
    assert.equal(report.recommendation, "safe_to_merge");
  });

  it("filters out findings referencing files outside the evidence pack", () => {
    const store = makeBundle();
    const report = composeAnalysisReport({
      analysisJob: store.analysisJobs[0]! as any,
      evidencePack: baseEvidencePack(),
      summaryOutput: {
        summary: "Mixed findings",
        risk_level: "high",
        recommendation: "needs_fix"
      },
      riskOutput: {
        findings: [
          {
            severity: "high",
            category: "security",
            confidence: 0.95,
            title: "Valid finding",
            description: "In src/main.ts",
            file_path: "src/main.ts",
            evidence: "valid",
            recommendation: "Fix"
          },
          {
            severity: "critical",
            category: "security",
            confidence: 0.99,
            title: "Out-of-scope finding",
            description: "References unknown file",
            file_path: "secrets/admin.env",
            evidence: "secret",
            recommendation: "Remove"
          },
          {
            severity: "low",
            category: "unknown_risk",
            confidence: 0.5,
            title: "No file path finding",
            description: "General observation",
            file_path: null,
            evidence: "n/a",
            recommendation: "Consider refactor"
          }
        ]
      },
      missingTestsOutput: { missing_tests: [] },
      promptVersions: {},
      modelInfo: {},
      rawOutputs: {}
    });

    assert.ok(report);
    // findings 带 file_path=null 应该保留，带 file_path 但不在 allowedPaths 中应该被过滤
    const validFiles = report.findings.filter((f) => f.file_path === "src/main.ts");
    const noFile = report.findings.filter((f) => f.file_path === null);
    const filtered = report.findings.filter((f) => f.file_path === "secrets/admin.env");
    assert.equal(validFiles.length, 1);
    assert.equal(noFile.length, 1);
    assert.equal(filtered.length, 0, "Out-of-scope finding should be filtered");
    assert.equal(report.validationErrors.length, 1);
    assert.equal((report.validationErrors[0] as any)?.code, "finding_unknown_file");
  });

  it("appends overBudgetNote to uncertainty notes", () => {
    const store = makeBundle();
    const report = composeAnalysisReport({
      analysisJob: store.analysisJobs[0]! as any,
      evidencePack: baseEvidencePack(),
      summaryOutput: {
        summary: "Partial analysis",
        risk_level: "high",
        recommendation: "needs_fix"
      },
      riskOutput: { findings: [] },
      missingTestsOutput: { missing_tests: [] },
      promptVersions: {},
      modelInfo: {},
      rawOutputs: {},
      overBudgetNote: "Analysis truncated due to token budget exceeded"
    });

    assert.equal(report.uncertaintyNotes.length, 2); // original + overBudgetNote
    assert.equal(
      report.uncertaintyNotes.some((n: any) =>
        n.note.includes("Analysis truncated")
      ),
      true
    );
  });

  it("accepts model info with optional token usage", () => {
    const store = makeBundle();
    const report = composeAnalysisReport({
      analysisJob: store.analysisJobs[0]! as any,
      evidencePack: baseEvidencePack(),
      summaryOutput: {
        summary: "Test",
        risk_level: "low",
        recommendation: "safe_to_merge"
      },
      riskOutput: { findings: [] },
      missingTestsOutput: { missing_tests: [] },
      promptVersions: { system: "system_v3" },
      modelInfo: { provider: "deepseek", model: "v4" },
      rawOutputs: { raw_risk: "{}" },
      tokenUsage: { total_tokens: 15000, prompt_tokens: 8000, completion_tokens: 7000 }
    });

    assert.ok(report);
    assert.equal(report.promptVersions?.system, "system_v3");
    assert.equal((report.modelInfo as any)?.provider, "deepseek");
    assert.equal((report.modelInfo as any)?.token_usage?.total_tokens, 15000);
  });
});

describe("toAnalysisReportDto", () => {
  it("converts an internal report record to the DTO contract", () => {
    const record = {
      id: "report_abc123",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_7",
      analysisJobId: "job_1",
      headSha: "head456",
      evidencePackVersion: EVIDENCE_PACK_VERSION as any,
      summary: "Test summary",
      riskLevel: "medium" as any,
      recommendation: "merge_with_caution" as any,
      findings: [],
      missingTests: [],
      evidencePack: {} as any,
      promptVersions: {},
      modelInfo: {},
      rawOutputs: {},
      validationErrors: [],
      uncertaintyNotes: [{ note: "Truncated diff", impact: "Incomplete" }],
      generatedAt: new Date("2026-05-10T12:00:00.000Z")
    };

    const dto = toAnalysisReportDto(record);

    assert.equal(dto.id, "report_abc123");
    assert.equal(dto.organization_id, "org_acme");
    assert.equal(dto.repository_id, "repo_1001");
    assert.equal(dto.pull_request_id, "pr_7");
    assert.equal(dto.head_sha, "head456");
    assert.equal(dto.summary, "Test summary");
    assert.equal(dto.risk_level, "medium");
    assert.equal(dto.recommendation, "merge_with_caution");
    assert.equal(dto.evidence_pack_version, EVIDENCE_PACK_VERSION);
    assert.equal(dto.findings.length, 0);
    assert.equal(dto.missing_tests.length, 0);
    assert.equal(dto.uncertainty_notes.length, 1);
    assert.equal(dto.uncertainty_notes[0]?.note, "Truncated diff");
    assert.equal(dto.generated_at, "2026-05-10T12:00:00.000Z");
  });
});
