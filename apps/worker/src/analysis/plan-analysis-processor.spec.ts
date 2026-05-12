import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PlanAnalysisProcessor } from "./plan-analysis-processor";
import { IssueToPlanEngine, IssueToPlanOutput } from "./issue-to-plan-engine";
import { InMemoryWorkerStore } from "../testing/in-memory-worker-store";
import { EngineeringPlanRecord } from "../persistence/worker-store.port";

function createMockEngine(output: IssueToPlanOutput): IssueToPlanEngine {
  return {
    analyze: async () => output
  } as unknown as IssueToPlanEngine;
}

function createFailingEngine(error: Error): IssueToPlanEngine {
  return {
    analyze: async () => { throw error; }
  } as unknown as IssueToPlanEngine;
}

const basePlan: EngineeringPlanRecord = {
  id: "plan_42",
  organizationId: "org_acme",
  repositoryId: "repo_1001",
  sourceType: "github_issue",
  sourceId: "42",
  sourceUrl: "https://github.com/acme/billing/issues/42",
  status: "draft",
  requirementSummary: "Add invoice export feature",
  clarifyingQuestions: [],
  affectedModules: [],
  riskPaths: [],
  relevantHistory: [],
  recommendedSteps: [],
  testPlan: [],
  ownerSuggestions: [],
  agentSuitability: null,
  uncertaintyNotes: [],
  sourceRefs: [],
  planVersion: 1,
  error: null
};

describe("PlanAnalysisProcessor", () => {
  it("transitions plan from draft to ready with analysis results", async () => {
    const store = new InMemoryWorkerStore();
    store.repositories.push({
      id: "repo_1001",
      organizationId: "org_acme",
      githubInstallationId: null,
      providerRepoId: 1001,
      owner: "acme",
      name: "billing",
      fullName: "acme/billing",
      defaultBranch: "main"
    });
    store.engineeringPlans.push({ ...basePlan });

    const engine = createMockEngine({
      requirement_summary: "Implement invoice export to PDF and CSV",
      clarifying_questions: ["Which export formats?"],
      affected_modules: [{ module: "billing", reason: "core feature", files: ["src/export.ts"] }],
      risk_paths: [{ path: "billing", reason: "payment data", severity: "high" as const }],
      relevant_history: [],
      recommended_steps: [{ step: 1, title: "Add export module", description: "Create export service", estimated_complexity: "medium" as const, files_likely_changed: ["src/export.ts"], dependencies: [] }],
      test_plan: [{ area: "export", suggested_test: "Test PDF output", priority: "high" as const }],
      owner_suggestions: [{ owner: "billing-team", confidence: 0.9, reason: "owns billing module" }],
      agent_suitability: { level: "suitable" as const, task_types: ["implement_fix" as const], reasoning: "clear scope" },
      uncertainty_notes: []
    });

    const processor = new PlanAnalysisProcessor(store, engine);
    await processor.process({
      plan_id: "plan_42",
      organization_id: "org_acme",
      repository_id: "repo_1001",
      source_type: "github_issue",
      source_id: "42"
    });

    const plan = store.engineeringPlans[0];
    assert.equal(plan.status, "ready");
    assert.equal(plan.requirementSummary, "Implement invoice export to PDF and CSV");
    assert.equal(plan.clarifyingQuestions.length, 1);
    assert.equal(plan.affectedModules.length, 1);
    assert.equal(plan.planVersion, 2);
    assert.equal(plan.error, null);
  });

  it("transitions plan to error when LLM fails", async () => {
    const store = new InMemoryWorkerStore();
    store.repositories.push({
      id: "repo_1001",
      organizationId: "org_acme",
      githubInstallationId: null,
      providerRepoId: 1001,
      owner: "acme",
      name: "billing",
      fullName: "acme/billing",
      defaultBranch: "main"
    });
    store.engineeringPlans.push({ ...basePlan });

    const engine = createFailingEngine(new Error("LLM service unavailable"));
    const processor = new PlanAnalysisProcessor(store, engine);

    await assert.rejects(
      () => processor.process({
        plan_id: "plan_42",
        organization_id: "org_acme",
        repository_id: "repo_1001",
        source_type: "github_issue",
        source_id: "42"
      }),
      /LLM service unavailable/
    );

    const plan = store.engineeringPlans[0];
    assert.equal(plan.status, "error");
    assert.equal(plan.error, "LLM service unavailable");
  });

  it("transitions plan to error when plan not found", async () => {
    const store = new InMemoryWorkerStore();
    const engine = createMockEngine({} as any);
    const processor = new PlanAnalysisProcessor(store, engine);

    await assert.rejects(
      () => processor.process({
        plan_id: "plan_nonexistent",
        organization_id: "org_acme",
        repository_id: "repo_1001",
        source_type: "github_issue",
        source_id: "99"
      }),
      /Plan not found/
    );
  });

  it("transitions plan to error when repository not found", async () => {
    const store = new InMemoryWorkerStore();
    store.engineeringPlans.push({ ...basePlan, repositoryId: "repo_missing" });
    const engine = createMockEngine({} as any);
    const processor = new PlanAnalysisProcessor(store, engine);

    await assert.rejects(
      () => processor.process({
        plan_id: "plan_42",
        organization_id: "org_acme",
        repository_id: "repo_missing",
        source_type: "github_issue",
        source_id: "42"
      }),
      /Repository not found/
    );

    const plan = store.engineeringPlans[0];
    assert.equal(plan.status, "error");
    assert.ok(plan.error?.includes("Repository not found"));
  });
});
