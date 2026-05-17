import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Test, TestingModule } from "@nestjs/testing";
import { AutoMergeEngineService } from "./auto-merge-engine.service";
import { AutoMergeConfigService } from "./auto-merge-config.service";
import { InMemoryShipGuardStore } from "../testing/in-memory-shipguard-store";
import { SHIPGUARD_STORE } from "../persistence/shipguard-store.port";
import { EVIDENCE_PACK_VERSION } from "@shipguard/shared";
import type { AutoMergeConfigRecord } from "./auto-merge-models";
import { PolicyEngineService } from "../policy-engine/policy-engine.service";

const mockPolicyEngine = {
  async evaluatePolicies() {
    return {
      allPassed: true,
      passedCount: 0,
      failedCount: 0,
      results: [],
    };
  },
};

describe("AutoMergeEngineService", () => {
  let service: AutoMergeEngineService;
  let configService: AutoMergeConfigService;
  let store: InMemoryShipGuardStore;

  // 保存原始的 globalThis.fetch 以备恢复
  const originalFetch = globalThis.fetch;
  const originalGithubAppToken = process.env.GITHUB_APP_TOKEN;

  beforeEach(async () => {
    process.env.GITHUB_APP_TOKEN = "test-github-token";
    globalThis.fetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/status")) {
        return {
          ok: true,
          json: async () => ({ state: "success", statuses: [] }),
        } as Response;
      }
      if (url.includes("/files")) {
        return {
          ok: true,
          json: async () => [
            { filename: "src/app.ts" },
            { filename: "config/production.yaml" },
            { filename: "db/migrations/2024.sql" },
          ],
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({}),
        text: async () => "",
      } as Response;
    };

    store = new InMemoryShipGuardStore();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AutoMergeEngineService,
        AutoMergeConfigService,
        { provide: SHIPGUARD_STORE, useValue: store },
        { provide: PolicyEngineService, useValue: mockPolicyEngine },
      ],
    }).compile();

    service = module.get<AutoMergeEngineService>(AutoMergeEngineService);
    configService = module.get<AutoMergeConfigService>(AutoMergeConfigService);

    // 设置默认的仓库和 PR
    store.repositories.push({
      id: "repo_1",
      organizationId: "org_1",
      provider: "github",
      providerRepoId: 1001,
      owner: "org",
      name: "service-a",
      fullName: "org/service-a",
      defaultBranch: "main",
      isActive: true,
    });

    store.pullRequests.push({
      id: "pr_1",
      organizationId: "org_1",
      repositoryId: "repo_1",
      provider: "github",
      providerPrId: 2001,
      number: 1,
      title: "Add feature X",
      state: "open",
      baseBranch: "main",
      headBranch: "feature/x",
      headSha: "sha_abc",
      changedFilesCount: 5,
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalGithubAppToken === undefined) {
      delete process.env.GITHUB_APP_TOKEN;
    } else {
      process.env.GITHUB_APP_TOKEN = originalGithubAppToken;
    }
  });

  /** 为仓库创建一个启用的自动合入配置 */
  async function enableAutoMerge(
    repoId: string = "repo_1",
    overrides?: Partial<AutoMergeConfigRecord>
  ) {
    return configService.updateConfig(repoId, {
      enabled: true,
      minRiskLevel: "medium",
      waitHours: 1,
      maxFilesChanged: 50,
      requireTests: false,
      requiredCiChecks: [],
      excludedPaths: [],
      ...overrides,
    });
  }

  /** 为 PR 添加分析报告 */
  function seedReport(prId: string, riskLevel: "low" | "medium" | "high" | "critical", findings?: Array<{ severity: string; title: string; file_path?: string; description?: string }>) {
    store.reports.push({
      id: `report_${prId}`,
      organizationId: "org_1",
      repositoryId: "repo_1",
      pullRequestId: prId,
      analysisJobId: `job_${prId}`,
      headSha: "sha_abc",
      evidencePackVersion: EVIDENCE_PACK_VERSION,
      summary: `Report for ${prId}`,
      riskLevel,
      recommendation: "safe_to_merge",
      findings: (findings ?? []).map((f) => ({ ...f })) as any,
      missingTests: [],
      evidencePack: { version: EVIDENCE_PACK_VERSION },
      promptVersions: {},
      modelInfo: {},
      rawOutputs: {},
      validationErrors: [],
      uncertaintyNotes: [],
      generatedAt: new Date(),
    });
  }

  // ========================================================================
  // evaluatePR
  // ========================================================================
  describe("evaluatePR", () => {
    it("throws when PR does not exist", async () => {
      await assert.rejects(
        () => service.evaluatePR("nonexistent"),
        /PR 不存在/
      );
    });

    it("fails when auto-merge is not enabled", async () => {
      const evaluation = await service.evaluatePR("pr_1");
      assert.equal(evaluation.canMerge, false);
      const enabledCheck = evaluation.checks.find((c) => c.checkName === "auto_merge_enabled");
      assert.ok(enabledCheck);
      assert.equal(enabledCheck.passed, false);
    });

    it("fails when no analysis report exists", async () => {
      await enableAutoMerge();

      const evaluation = await service.evaluatePR("pr_1");
      assert.equal(evaluation.canMerge, false);
      const riskCheck = evaluation.checks.find((c) => c.checkName === "risk_level");
      assert.ok(riskCheck);
      assert.equal(riskCheck.passed, false);
      assert.match(riskCheck.details, /无可用分析报告/);
    });

    it("fails when risk level exceeds threshold", async () => {
      await enableAutoMerge("repo_1", { minRiskLevel: "low" });
      seedReport("pr_1", "critical", []);

      const evaluation = await service.evaluatePR("pr_1");
      assert.equal(evaluation.canMerge, false);
      const riskCheck = evaluation.checks.find((c) => c.checkName === "risk_level");
      assert.ok(riskCheck);
      assert.equal(riskCheck.passed, false);
      assert.match(riskCheck.details, /超出配置阈值/);
    });

    it("passes all checks for a low-risk PR with enabled config", async () => {
      await enableAutoMerge("repo_1", { minRiskLevel: "low" });
      seedReport("pr_1", "low", []);

      const evaluation = await service.evaluatePR("pr_1");
      assert.equal(evaluation.canMerge, true);
      assert.equal(evaluation.riskLevel, "low");
      assert.equal(evaluation.findingsCount, 0);
      assert.ok(evaluation.waitUntil instanceof Date);
      // waitUntil 应该在未来 1 小时（配置的 waitHours）
      const now = Date.now();
      assert.ok(evaluation.waitUntil!.getTime() > now);
    });

    it("fails CI check when CI-related findings exist", async () => {
      await enableAutoMerge();
      seedReport("pr_1", "low", [
        { severity: "high", title: "CI build failed", description: "ci failed: compilation error" },
      ]);

      const evaluation = await service.evaluatePR("pr_1");
      const ciCheck = evaluation.checks.find((c) => c.checkName === "ci_status");
      assert.ok(ciCheck);
      assert.equal(ciCheck.passed, false);
      assert.match(ciCheck.details, /CI 相关 findings/);
    });

    it("fails findings check when critical/high findings exist", async () => {
      await enableAutoMerge();
      seedReport("pr_1", "low", [
        { severity: "critical", title: "SQL injection vulnerability" },
        { severity: "low", title: "Minor style issue" },
      ]);

      const evaluation = await service.evaluatePR("pr_1");
      const findingsCheck = evaluation.checks.find((c) => c.checkName === "findings");
      assert.ok(findingsCheck);
      assert.equal(findingsCheck.passed, false);
      assert.match(findingsCheck.details, /critical\/high findings/);
    });

    it("passes findings check when only low/medium findings exist", async () => {
      await enableAutoMerge();
      seedReport("pr_1", "low", [
        { severity: "low", title: "Style issue" },
        { severity: "medium", title: "Performance improvement" },
      ]);

      const evaluation = await service.evaluatePR("pr_1");
      const findingsCheck = evaluation.checks.find((c) => c.checkName === "findings");
      assert.ok(findingsCheck);
      assert.equal(findingsCheck.passed, true);
    });

    it("fails file_paths check when excluded paths match", async () => {
      await enableAutoMerge("repo_1", {
        excludedPaths: ["src/secrets/", "config/"],
      });
      seedReport("pr_1", "low", [
        { severity: "low", title: "Config change", file_path: "config/production.yaml" },
        { severity: "low", title: "Safe change", file_path: "src/utils/helper.ts" },
      ]);

      const evaluation = await service.evaluatePR("pr_1");
      const pathCheck = evaluation.checks.find((c) => c.checkName === "file_paths");
      assert.ok(pathCheck);
      assert.equal(pathCheck.passed, false);
      assert.match(pathCheck.details, /被排除的路径/);
    });

    it("passes file_paths when no excluded paths configured", async () => {
      await enableAutoMerge("repo_1", { excludedPaths: [] });
      seedReport("pr_1", "low", [
        { severity: "low", title: "Config change", file_path: "config/production.yaml" },
      ]);

      const evaluation = await service.evaluatePR("pr_1");
      const pathCheck = evaluation.checks.find((c) => c.checkName === "file_paths");
      assert.ok(pathCheck);
      assert.equal(pathCheck.passed, true);
    });

    it("fails file_size when files exceed limit", async () => {
      await enableAutoMerge("repo_1", { maxFilesChanged: 3 });
      seedReport("pr_1", "low", []);

      // PR already has changedFilesCount = 5
      const evaluation = await service.evaluatePR("pr_1");
      const sizeCheck = evaluation.checks.find((c) => c.checkName === "file_size");
      assert.ok(sizeCheck);
      assert.equal(sizeCheck.passed, false);
      assert.match(sizeCheck.details, /超过上限/);
    });

    it("passes file_size when files are within limit", async () => {
      await enableAutoMerge("repo_1", { maxFilesChanged: 10 });
      seedReport("pr_1", "low", []);

      const evaluation = await service.evaluatePR("pr_1");
      const sizeCheck = evaluation.checks.find((c) => c.checkName === "file_size");
      assert.ok(sizeCheck);
      assert.equal(sizeCheck.passed, true);
    });

    it("fails tests check when requireTests=true and missingTests exist", async () => {
      await enableAutoMerge("repo_1", { requireTests: true });
      store.reports.push({
        id: "report_pr_1",
        organizationId: "org_1",
        repositoryId: "repo_1",
        pullRequestId: "pr_1",
        analysisJobId: "job_pr_1",
        headSha: "sha_abc",
        evidencePackVersion: EVIDENCE_PACK_VERSION,
        summary: "Missing tests",
        riskLevel: "low",
        recommendation: "safe_to_merge",
        findings: [],
        missingTests: [{ file: "src/newFeature.ts", reason: "No test coverage" }],
        evidencePack: { version: EVIDENCE_PACK_VERSION },
        promptVersions: {},
        modelInfo: {},
        rawOutputs: {},
        validationErrors: [],
        uncertaintyNotes: [],
        generatedAt: new Date(),
      } as any);

      const evaluation = await service.evaluatePR("pr_1");
      const testsCheck = evaluation.checks.find((c) => c.checkName === "tests");
      assert.ok(testsCheck);
      assert.equal(testsCheck.passed, false);
      assert.match(testsCheck.details, /缺少/);
    });

    it("passes tests check when requireTests is false", async () => {
      await enableAutoMerge("repo_1", { requireTests: false });
      seedReport("pr_1", "low", []);

      const evaluation = await service.evaluatePR("pr_1");
      const testsCheck = evaluation.checks.find((c) => c.checkName === "tests");
      assert.ok(testsCheck);
      assert.equal(testsCheck.passed, true);
      assert.match(testsCheck.details, /未要求包含测试/);
    });

    it("policy check always passes (stub)", async () => {
      await enableAutoMerge();
      seedReport("pr_1", "low", []);

      const evaluation = await service.evaluatePR("pr_1");
      const policyCheck = evaluation.checks.find((c) => c.checkName === "policy_allows");
      assert.ok(policyCheck);
      assert.equal(policyCheck.passed, true);
    });

    it("handles file_paths with comma-separated paths in findings", async () => {
      await enableAutoMerge("repo_1", { excludedPaths: ["db/migrations"] });
      seedReport("pr_1", "low", [
        {
          severity: "low",
          title: "Multiple changes",
          file_path: "src/utils.ts, db/migrations/2024.sql, src/app.ts",
        },
      ]);

      const evaluation = await service.evaluatePR("pr_1");
      const pathCheck = evaluation.checks.find((c) => c.checkName === "file_paths");
      assert.ok(pathCheck);
      assert.equal(pathCheck.passed, false);
    });
  });

  // ========================================================================
  // Individual check methods
  // ========================================================================
  describe("checkAutoMergeEnabled", () => {
    it("returns passed=true when config.enabled=true", () => {
      const result = service.checkAutoMergeEnabled({
        id: "cfg_1",
        orgId: "org_1",
        repoId: "repo_1",
        enabled: true,
        minRiskLevel: "low",
        requiredCiChecks: [],
        waitHours: 2,
        excludedPaths: [],
        maxFilesChanged: 50,
        requireTests: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      assert.equal(result.passed, true);
      assert.equal(result.checkName, "auto_merge_enabled");
    });

    it("returns passed=false when config.enabled=false", () => {
      const result = service.checkAutoMergeEnabled({
        id: "cfg_2",
        orgId: "org_1",
        repoId: "repo_1",
        enabled: false,
        minRiskLevel: "low",
        requiredCiChecks: [],
        waitHours: 2,
        excludedPaths: [],
        maxFilesChanged: 50,
        requireTests: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      assert.equal(result.passed, false);
      assert.match(result.details, /未启用/);
    });
  });

  describe("checkRiskLevel", () => {
    it("returns passed=true when risk is within threshold", () => {
      const result = service.checkRiskLevel(
        { id: "pr_1", organizationId: "org_1", repositoryId: "repo_1", provider: "github", providerPrId: 1, number: 1, title: "PR", state: "open", baseBranch: "main", headBranch: "feat" } as any,
        { riskLevel: "low" } as any,
        { minRiskLevel: "medium" } as any,
      );
      assert.equal(result.passed, true);
    });

    it("returns passed=false when risk exceeds threshold", () => {
      const result = service.checkRiskLevel(
        { id: "pr_1", organizationId: "org_1", repositoryId: "repo_1", provider: "github", providerPrId: 1, number: 1, title: "PR", state: "open", baseBranch: "main", headBranch: "feat" } as any,
        { riskLevel: "critical" } as any,
        { minRiskLevel: "low" } as any,
      );
      assert.equal(result.passed, false);
    });

    it("returns passed=false when no report", () => {
      const result = service.checkRiskLevel(
        { id: "pr_1", organizationId: "org_1", repositoryId: "repo_1", provider: "github", providerPrId: 1, number: 1, title: "PR", state: "open", baseBranch: "main", headBranch: "feat" } as any,
        null,
        { minRiskLevel: "medium" } as any,
      );
      assert.equal(result.passed, false);
    });
  });

  describe("calculateWaitUntil", () => {
    it("calculates waitUntil as now + waitHours", () => {
      const config: AutoMergeConfigRecord = {
        id: "cfg_1",
        orgId: "org_1",
        repoId: "repo_1",
        enabled: true,
        minRiskLevel: "low",
        requiredCiChecks: [],
        waitHours: 2,
        excludedPaths: [],
        maxFilesChanged: 50,
        requireTests: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const before = Date.now();
      const result = service.calculateWaitUntil(config);
      const after = Date.now();

      // waitUntil 应该在 (before + 2h) 到 (after + 2h) 之间
      const expectedMin = before + 2 * 60 * 60 * 1000;
      const expectedMax = after + 2 * 60 * 60 * 1000;
      assert.ok(result.getTime() >= expectedMin - 100, "waitUntil should be at least now + 2h");
      assert.ok(result.getTime() <= expectedMax + 100, "waitUntil should be at most now + 2h");
    });
  });

  // ========================================================================
  // executeMerge
  // ========================================================================
  describe("executeMerge", () => {
    it("throws when evaluation fails (not all checks pass)", async () => {
      await assert.rejects(
        () => service.executeMerge("pr_1", "merge"),
        /未满足自动合入条件/
      );
    });

    it("throws when waiting window has not elapsed", async () => {
      await enableAutoMerge("repo_1", { waitHours: 24, minRiskLevel: "low" });
      seedReport("pr_1", "low", []);

      await assert.rejects(
        () => service.executeMerge("pr_1", "merge"),
        /等待窗口尚未到期/
      );
    });

    it("throws when PR does not exist during merge", async () => {
      // 创建一个未关联到 PR 的配置场景
      const nonexistentPrId = "pr_missing";
      await assert.rejects(
        () => service.evaluatePR(nonexistentPrId),
        /PR 不存在/
      );
    });

    it("rejects when GITHUB_APP_TOKEN is not set", async () => {
      delete process.env.GITHUB_APP_TOKEN;
      await enableAutoMerge("repo_1", { waitHours: 0.5, minRiskLevel: "low" });
      seedReport("pr_1", "low", []);

      await assert.rejects(
        () => service.executeMerge("pr_1", "merge"),
        /GITHUB_APP_TOKEN/
      );
    });
  });

  // ========================================================================
  // cancelAutoMerge
  // ========================================================================
  describe("cancelAutoMerge", () => {
    it("returns null when no active auto-merge log exists", async () => {
      const result = await service.cancelAutoMerge("pr_1", "No longer needed");
      assert.equal(result, null);
    });

    it("cancels an approved auto-merge", async () => {
      store.autoMergeLogs.push({
        id: "amlog_001",
        orgId: "org_1",
        prId: "pr_1",
        configSnapshot: {},
        checksResult: {},
        mergedAt: null,
        mergeMethod: "merge",
        status: "approved",
        cancelReason: null,
        failureReason: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.cancelAutoMerge("pr_1", "PR updated");
      assert.notEqual(result, null);
      assert.equal(result!.status, "cancelled");
      assert.equal(result!.cancelReason, "PR updated");
    });

    it("cancels a pending auto-merge", async () => {
      store.autoMergeLogs.push({
        id: "amlog_002",
        orgId: "org_1",
        prId: "pr_1",
        configSnapshot: {},
        checksResult: {},
        mergedAt: null,
        mergeMethod: "squash",
        status: "pending",
        cancelReason: null,
        failureReason: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.cancelAutoMerge("pr_1", "Manual override");
      assert.notEqual(result, null);
      assert.equal(result!.status, "cancelled");
    });

    it("throws when trying to cancel an already merged auto-merge", async () => {
      store.autoMergeLogs.push({
        id: "amlog_003",
        orgId: "org_1",
        prId: "pr_1",
        configSnapshot: {},
        checksResult: {},
        mergedAt: new Date(),
        mergeMethod: "merge",
        status: "merged",
        cancelReason: null,
        failureReason: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      await assert.rejects(
        () => service.cancelAutoMerge("pr_1", "Too late"),
        /Cannot cancel auto-merge/
      );
    });
  });

  // ========================================================================
  // getAutoMergeStatus & getAutoMergeLogs
  // ========================================================================
  describe("getAutoMergeStatus", () => {
    it("returns null when no logs exist", async () => {
      const result = await service.getAutoMergeStatus("pr_1");
      assert.equal(result, null);
    });

    it("returns active log for pending status", async () => {
      store.autoMergeLogs.push({
        id: "amlog_004",
        orgId: "org_1",
        prId: "pr_1",
        configSnapshot: {},
        checksResult: {},
        mergedAt: null,
        mergeMethod: "merge",
        status: "pending",
        cancelReason: null,
        failureReason: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.getAutoMergeStatus("pr_1");
      assert.notEqual(result, null);
      assert.equal(result!.status, "pending");
    });

    it("returns null when only terminal logs exist", async () => {
      store.autoMergeLogs.push({
        id: "amlog_005",
        orgId: "org_1",
        prId: "pr_1",
        configSnapshot: {},
        checksResult: {},
        mergedAt: new Date(),
        mergeMethod: "merge",
        status: "merged",
        cancelReason: null,
        failureReason: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.getAutoMergeStatus("pr_1");
      assert.equal(result, null);
    });
  });

  describe("getAutoMergeLogs", () => {
    it("returns logs for a repo sorted by createdAt desc", async () => {
      // 创建 PR 在这个仓库下
      store.pullRequests.push({
        id: "pr_log_1",
        organizationId: "org_1",
        repositoryId: "repo_1",
        provider: "github",
        providerPrId: 3001,
        number: 2,
        title: "PR for logs",
        state: "closed",
        baseBranch: "main",
        headBranch: "feature/log",
        headSha: "sha_log",
      });

      const early = new Date("2026-01-01");
      const late = new Date("2026-05-01");

      store.autoMergeLogs.push({
        id: "amlog_early",
        orgId: "org_1",
        prId: "pr_log_1",
        configSnapshot: {},
        checksResult: {},
        mergedAt: early,
        mergeMethod: "merge",
        status: "merged",
        cancelReason: null,
        failureReason: null,
        createdAt: early,
        updatedAt: early,
      });

      store.autoMergeLogs.push({
        id: "amlog_late",
        orgId: "org_1",
        prId: "pr_log_1",
        configSnapshot: {},
        checksResult: {},
        mergedAt: late,
        mergeMethod: "squash",
        status: "merged",
        cancelReason: null,
        failureReason: null,
        createdAt: late,
        updatedAt: late,
      });

      const result = await service.getAutoMergeLogs("repo_1");
      assert.equal(result.length, 2);
      // 按 createdAt 降序
      assert.ok(result[0].createdAt.getTime() >= result[1].createdAt.getTime());
    });

    it("returns empty array when no logs for repo", async () => {
      const result = await service.getAutoMergeLogs("repo_empty");
      assert.equal(result.length, 0);
    });
  });
});
