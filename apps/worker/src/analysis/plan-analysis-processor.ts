import { PlanAnalysisJobQueuePayload } from "@shipguard/shared";
import { IssueToPlanEngine, IssueToPlanInput } from "./issue-to-plan-engine";
import { WorkerStore } from "../persistence/worker-store.port";

export class PlanAnalysisProcessor {
  constructor(
    private readonly store: WorkerStore,
    private readonly engine: IssueToPlanEngine
  ) {}

  async process(payload: PlanAnalysisJobQueuePayload): Promise<void> {
    const { plan_id } = payload;

    await this.store.updateEngineeringPlan(plan_id, { status: "analyzing" });

    let plan;
    try {
      plan = await this.store.getEngineeringPlan(plan_id);
      if (!plan) {
        throw new Error(`Engineering plan not found: ${plan_id}`);
      }
    } catch (err) {
      await this.store.updateEngineeringPlan(plan_id, {
        status: "error",
        error: err instanceof Error ? err.message : String(err)
      });
      throw err;
    }

    try {
      const repo = await this.store.getRepositoryWithLanguages(plan.repositoryId);
      if (!repo) {
        throw new Error(`Repository not found: ${plan.repositoryId}`);
      }

      const [teamMemories, recentPRs, riskPaths] = await Promise.all([
        this.store.listActiveTeamMemories(plan.organizationId),
        this.store.listRecentPRs(plan.repositoryId, 10),
        this.store.listRepositoryRiskPaths(plan.repositoryId)
      ]);

      const input: IssueToPlanInput = {
        issueTitle: plan.requirementSummary,
        issueBody: null,
        issueLabels: [],
        repositoryFullName: repo.fullName,
        primaryLanguage: repo.primaryLanguage,
        teamMemories: teamMemories.map((m) => ({
          memoryType: m.memory_type,
          content: m.content
        })),
        riskPaths: riskPaths.map((rp) => ({
          name: rp.reason,
          patterns: [rp.pattern],
          severity: "medium"
        })),
        recentPrSummaries: recentPRs
      };

      const result = await this.engine.analyze(input);

      await this.store.updateEngineeringPlan(plan_id, {
        status: "ready",
        requirementSummary: result.requirement_summary,
        clarifyingQuestions: result.clarifying_questions,
        affectedModules: result.affected_modules,
        riskPaths: result.risk_paths,
        relevantHistory: result.relevant_history,
        recommendedSteps: result.recommended_steps,
        testPlan: result.test_plan,
        ownerSuggestions: result.owner_suggestions,
        agentSuitability: result.agent_suitability,
        uncertaintyNotes: result.uncertainty_notes,
        planVersion: plan.planVersion + 1,
        error: null
      });
    } catch (err) {
      await this.store.updateEngineeringPlan(plan_id, {
        status: "error",
        error: err instanceof Error ? err.message : String(err)
      });
      throw err;
    }
  }
}
