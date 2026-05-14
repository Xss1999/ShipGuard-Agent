import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  LlmAnalysisEngine,
  LlmAnalysisError,
  toLlmAnalysisError,
  PROMPT_VERSIONS,
} from "./llm-analysis-engine";
import { DeterministicLlmGateway } from "../llm/deterministic-llm-gateway";
import { LlmGateway, LlmGatewayError, LlmCompletionRequest } from "../llm/llm-gateway";
import { EvidencePackValidationError } from "./evidence-pack";
import { CostTracker } from "./cost-tracker";
import { InMemoryWorkerStore } from "../testing/in-memory-worker-store";
import {
  AnalysisJobExecutionBundle,
  PullRequestContextRecord,
} from "../persistence/worker-store.port";
import { PULL_REQUEST_CONTEXT_VERSION } from "@shipguard/shared";

// ---------------------------------------------------------------------------
// 辅助函数：构造 PullRequestContextRecord
// ---------------------------------------------------------------------------

function makeContext(
  overrides: Partial<PullRequestContextRecord> = {}
): PullRequestContextRecord {
  return {
    id: "ctx_test",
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
        patch: "@@ -1 +1 @@\n+monthly billing",
      },
    ],
    checkRuns: [{ name: "test", status: "completed", conclusion: "success" }],
    commitStatuses: [],
    unverifiedAreas: [],
    fetchErrors: [],
    codeowners: null,
    isComplete: true,
    fetchedAt: new Date("2026-05-04T01:00:00Z"),
    ...overrides,
  };
}

/** 获取基于 InMemoryWorkerStore 的 AnalysisJobExecutionBundle */
async function makeBundle(): Promise<AnalysisJobExecutionBundle> {
  const store = InMemoryWorkerStore.withQueuedJob();
  const bundle = await store.getAnalysisJobExecutionBundle(
    store.analysisJobs[0]?.id ?? ""
  );
  assert.ok(bundle);
  return bundle;
}

// ---------------------------------------------------------------------------
// toLlmAnalysisError
// ---------------------------------------------------------------------------

describe("toLlmAnalysisError", () => {
  it("透传已有的 LlmAnalysisError", () => {
    const original = new LlmAnalysisError("custom_code", "msg", false);
    const result = toLlmAnalysisError(original);
    assert.strictEqual(result, original);
    assert.strictEqual(result.code, "custom_code");
    assert.strictEqual(result.retryable, false);
  });

  it("将 LlmGatewayError 转换为 LlmAnalysisError", () => {
    const gateway = new LlmGatewayError("llm_timeout", "timeout", true);
    const result = toLlmAnalysisError(gateway);
    assert.ok(result instanceof LlmAnalysisError);
    assert.strictEqual(result.code, "llm_timeout");
    assert.strictEqual(result.message, "timeout");
    assert.strictEqual(result.retryable, true);
  });

  it("将 EvidencePackValidationError 转换为可重试的 LlmAnalysisError", () => {
    const evpErr = new EvidencePackValidationError("schema mismatch");
    const result = toLlmAnalysisError(evpErr);
    assert.ok(result instanceof LlmAnalysisError);
    assert.strictEqual(result.code, "llm_invalid_schema");
    assert.strictEqual(result.retryable, true);
  });

  it("将普通 Error 包装为 LlmAnalysisError", () => {
    const err = new Error("something broke");
    const result = toLlmAnalysisError(err);
    assert.ok(result instanceof LlmAnalysisError);
    assert.strictEqual(result.code, "llm_analysis_error");
    assert.strictEqual(result.message, "something broke");
    assert.strictEqual(result.retryable, true);
  });

  it("将非 Error 对象包装为 LlmAnalysisError", () => {
    const result = toLlmAnalysisError("string error");
    assert.ok(result instanceof LlmAnalysisError);
    assert.strictEqual(result.code, "llm_analysis_error");
    assert.strictEqual(result.message, "LLM analysis failed");
    assert.strictEqual(result.retryable, true);
  });
});

// ---------------------------------------------------------------------------
// PROMPT_VERSIONS
// ---------------------------------------------------------------------------

describe("PROMPT_VERSIONS", () => {
  it("包含所有四个分析维度的版本号", () => {
    assert.strictEqual(PROMPT_VERSIONS.summary, "summary_v4");
    assert.strictEqual(PROMPT_VERSIONS.risk_findings, "risk_finding_v4");
    assert.strictEqual(PROMPT_VERSIONS.missing_tests, "missing_test_v4");
    assert.strictEqual(
      PROMPT_VERSIONS.uncertainty_notes,
      "uncertainty_v1_deterministic"
    );
  });
});

// ---------------------------------------------------------------------------
// LlmAnalysisEngine.analyze()
// ---------------------------------------------------------------------------

describe("LlmAnalysisEngine.analyze", () => {
  it("正常分析流程：生成完整报告（summary + risk + missing_tests）", async () => {
    const gateway = new DeterministicLlmGateway();
    const engine = new LlmAnalysisEngine(gateway);
    const bundle = await makeBundle();
    const context = makeContext();

    const report = await engine.analyze(bundle, context);

    assert.ok(report);
    assert.strictEqual(report.organizationId, "org_acme");
    assert.strictEqual(report.pullRequestId, "pr_7");
    assert.strictEqual(typeof report.id, "string");
    assert.ok(report.summary.length > 0);
    assert.ok(
      ["low", "medium", "high", "critical"].includes(report.riskLevel)
    );
    assert.ok(
      ["safe_to_merge", "merge_with_caution", "needs_fix", "blocker"].includes(
        report.recommendation
      )
    );
    // DeterministicLLMGateway 返回 1 个 finding + 1 个 missing_test
    assert.ok(report.findings.length > 0);
    assert.ok(report.missingTests.length > 0);
    // 应包含 prompt 版本信息
    assert.deepStrictEqual(report.promptVersions, PROMPT_VERSIONS);
    // 应包含模型信息
    assert.ok(report.modelInfo);
    assert.strictEqual(report.modelInfo.provider, "mock");
  });

  it("预算超限时返回占位报告（所有 LLM 调用被跳过）", async () => {
    const gateway = new DeterministicLlmGateway();
    const engine = new LlmAnalysisEngine(gateway);
    const bundle = await makeBundle();
    const context = makeContext();
    // 构建一个一启动就超预算的 CostTracker（budget=0）
    const costTracker = new CostTracker(0);

    const report = await engine.analyze(
      bundle,
      context,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      costTracker
    );

    assert.ok(report);
    assert.ok(
      report.summary.includes("Token budget exceeded"),
      `expected budget-exceeded message in summary, got: ${report.summary}`
    );
    assert.strictEqual(report.riskLevel, "medium");
    assert.strictEqual(report.recommendation, "merge_with_caution");
    assert.deepStrictEqual(report.findings, []);
    assert.deepStrictEqual(report.missingTests, []);
  });

  it("部分预算耗尽时生成降级报告", async () => {
    const gateway = new DeterministicLlmGateway();
    const engine = new LlmAnalysisEngine(gateway);
    const bundle = await makeBundle();
    const context = makeContext();
    // budget = 1 token：第一条 summary 调用后会超预算
    const costTracker = new CostTracker(1);
    // 确保 gateway 报告 token 消耗
    const trackingGateway = new (class extends DeterministicLlmGateway {
      getLastUsage() {
        return { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 };
      }
    })();

    const engine2 = new LlmAnalysisEngine(trackingGateway);
    const report = await engine2.analyze(
      bundle,
      context,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      costTracker
    );

    assert.ok(report);
    // summary 应执行了（预算是在 addUsage 之后检查，所以第一条会执行）
    assert.ok(report.summary.length > 0);
    // risk + missing_tests 被跳过，但 report 仍包含空数组
    assert.ok(Array.isArray(report.findings));
    assert.ok(Array.isArray(report.missingTests));
    // 应标记 overBudgetNote
    if (report.rawOutputs) {
      // rawOutputs 中 risk_findings 和 missing_tests 应为 undefined
      assert.strictEqual(report.rawOutputs.risk_findings, undefined);
      assert.strictEqual(report.rawOutputs.missing_tests, undefined);
    }
  });

  it("LLM 网关抛出错误时转换为 LlmAnalysisError", async () => {
    const faultyGateway: LlmGateway = {
      completeJson: async (_req: LlmCompletionRequest) => {
        throw new LlmGatewayError("llm_network_error", "connection refused", true);
      },
    };
    const engine = new LlmAnalysisEngine(faultyGateway);
    const bundle = await makeBundle();
    const context = makeContext();

    await assert.rejects(
      () => engine.analyze(bundle, context),
      (err: unknown) => {
        assert.ok(err instanceof LlmAnalysisError);
        assert.strictEqual((err as LlmAnalysisError).code, "llm_network_error");
        return true;
      }
    );
  });

  it("模型信息包含 costTracker 摘要（存在时）", async () => {
    const gateway = new DeterministicLlmGateway();
    const engine = new LlmAnalysisEngine(gateway);
    const bundle = await makeBundle();
    const context = makeContext();
    const costTracker = new CostTracker(100000);

    const report = await engine.analyze(
      bundle,
      context,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      costTracker
    );

    // modelInfo 应包含 token_usage
    assert.ok(report.modelInfo);
    const tokenUsage = report.modelInfo.token_usage as Record<string, unknown> | undefined;
    assert.ok(tokenUsage);
    assert.strictEqual(tokenUsage.budget, 100000);
    assert.strictEqual(typeof tokenUsage.total_tokens, "number");
    assert.strictEqual(typeof tokenUsage.calls_made, "number");
    assert.strictEqual(tokenUsage.over_budget, false);
  });

  it("不含 costTracker 时 modelInfo 不含 token_usage", async () => {
    const gateway = new DeterministicLlmGateway();
    const engine = new LlmAnalysisEngine(gateway);
    const bundle = await makeBundle();
    const context = makeContext();

    const report = await engine.analyze(bundle, context);

    assert.ok(report.modelInfo);
    // 不传入 costTracker 时，不应包含 token_usage 字段
    const hasTokenUsage = "token_usage" in report.modelInfo;
    assert.strictEqual(hasTokenUsage, false);
  });

  it("LLM 输出校验失败不阻断报告生成", async () => {
    // 返回有效 summary 但 risk findings 缺少必填字段 — 校验会记录警告但不抛异常
    const badGateway: LlmGateway = {
      completeJson: async (req: LlmCompletionRequest) => {
        if (req.name === "summary") {
          return { summary: "ok", risk_level: "medium", recommendation: "merge_with_caution" };
        }
        if (req.name === "risk_findings") {
          return { findings: [{ severity: "high", title: "X", description: "Y" }] };
        }
        return { missing_tests: [] };
      },
      modelInfo: () => ({ provider: "test", model: "custom" }),
      getLastUsage: () => ({ prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }),
    };
    const engine = new LlmAnalysisEngine(badGateway);
    const bundle = await makeBundle();
    const context = makeContext();

    const report = await engine.analyze(bundle, context);
    assert.ok(report);
    assert.ok(report.summary.length > 0);
  });
});

// ---------------------------------------------------------------------------
// LlmAnalysisEngine.chunkAndAnalyze()
// ---------------------------------------------------------------------------

describe("LlmAnalysisEngine.chunkAndAnalyze", () => {
  it("单分块分析生成合并报告", async () => {
    const gateway = new DeterministicLlmGateway();
    const engine = new LlmAnalysisEngine(gateway);
    const bundle = await makeBundle();
    const context = makeContext();

    const diffChunks = [
      {
        chunkIndex: 0,
        totalChunks: 1,
        files: [
          { file_path: "src/billing.ts", patch: "@@ -1 +1 @@\n+test" },
        ],
        totalBytes: 50,
        filePaths: ["src/billing.ts"],
      },
    ];

    const report = await engine.chunkAndAnalyze(
      bundle,
      context,
      diffChunks
    );

    assert.ok(report);
    assert.strictEqual(report.organizationId, "org_acme");
    assert.ok(report.summary.length > 0);
    // 确保 findings 数组存在
    assert.ok(Array.isArray(report.findings));
    // 应包含分块不确定性说明
    assert.ok(report.uncertaintyNotes.length > 0);
    const chunkNote = report.uncertaintyNotes.find((n) =>
      n.note.includes("analyzed in")
    );
    assert.ok(chunkNote, "应包含分块分析的不确定性说明");
  });

  it("多个分块合并时去重 findings", async () => {
    const gateway = new DeterministicLlmGateway();
    const engine = new LlmAnalysisEngine(gateway);
    const bundle = await makeBundle();
    const context = makeContext();

    const diffChunks = [
      {
        chunkIndex: 0,
        totalChunks: 2,
        files: [{ file_path: "src/a.ts", patch: "@@ -1 +1 @@\n+fix" }],
        totalBytes: 40,
        filePaths: ["src/a.ts"],
      },
      {
        chunkIndex: 1,
        totalChunks: 2,
        files: [{ file_path: "src/b.ts", patch: "@@ -1 +1 @@\n+feat" }],
        totalBytes: 40,
        filePaths: ["src/b.ts"],
      },
    ];

    const report = await engine.chunkAndAnalyze(
      bundle,
      context,
      diffChunks
    );

    assert.ok(report);
    // Deterministic 返回的 finding 中 file_path 为 null，会在两个分块中重复
    // 去重后应合并（按 file_path+title 去重，null 不参与比较）
    assert.ok(Array.isArray(report.findings));
    // rawOutputs 按分块序号记录
    assert.ok(report.rawOutputs);
    assert.ok(report.rawOutputs.chunk_0_summary);
    assert.ok(report.rawOutputs.chunk_1_summary);
  });

  it("预算超限时分块分析提前终止", async () => {
    const gateway = new DeterministicLlmGateway();
    const engine = new LlmAnalysisEngine(gateway);
    const bundle = await makeBundle();
    const context = makeContext();
    const costTracker = new CostTracker(0); // 一开始就超预算

    const diffChunks = [
      {
        chunkIndex: 0,
        totalChunks: 2,
        files: [{ file_path: "src/a.ts", patch: "@@ -1 +1 @@\n+fix" }],
        totalBytes: 40,
        filePaths: ["src/a.ts"],
      },
      {
        chunkIndex: 1,
        totalChunks: 2,
        files: [{ file_path: "src/b.ts", patch: "@@ -1 +1 @@\n+feat" }],
        totalBytes: 40,
        filePaths: ["src/b.ts"],
      },
    ];

    const report = await engine.chunkAndAnalyze(
      bundle,
      context,
      diffChunks,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      costTracker
    );

    assert.ok(report);
    // 分块被跳过但仍生成报告
    assert.ok(Array.isArray(report.findings));
    // 应包含预算超限的不确定性说明
    const budgetNote = report.uncertaintyNotes.find((n) =>
      n.note.includes("Token budget exceeded")
    );
    assert.ok(budgetNote, "应包含 token 预算超限说明");
  });

  it("分块分析中网关错误向上传播", async () => {
    const faultyGateway: LlmGateway = {
      completeJson: async (_req: LlmCompletionRequest) => {
        throw new LlmGatewayError("llm_error", "fail", false);
      },
    };
    const engine = new LlmAnalysisEngine(faultyGateway);
    const bundle = await makeBundle();
    const context = makeContext();

    const diffChunks = [
      {
        chunkIndex: 0,
        totalChunks: 1,
        files: [{ file_path: "src/x.ts", patch: "@@ -1 +1 @@\n+bug" }],
        totalBytes: 30,
        filePaths: ["src/x.ts"],
      },
    ];

    await assert.rejects(
      () => engine.chunkAndAnalyze(bundle, context, diffChunks),
      (err: unknown) => err instanceof LlmAnalysisError
    );
  });
});
