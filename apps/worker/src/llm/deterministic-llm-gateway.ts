import { LlmCompletionRequest, LlmGateway } from "./llm-gateway";

export class DeterministicLlmGateway implements LlmGateway {
  async completeJson(request: LlmCompletionRequest): Promise<unknown> {
    if (request.name.startsWith("risk_findings")) {
      return {
        findings: [
          {
            id: "deterministic_review_changed_file_behavior",
            severity: "low",
            category: "maintainability",
            confidence: 0.7,
            title: "Review changed file behavior",
            description:
              "The deterministic analyzer found a code change that should be reviewed against existing tests.",
            file_path: null,
            evidence: "Evidence Pack v1 changed_files",
            recommendation: "Confirm the touched path has relevant test coverage."
          }
        ]
      };
    }

    if (request.name.startsWith("missing_tests")) {
      return {
        missing_tests: [
          {
            area: "changed files",
            reason: "No test evidence is available in the current context.",
            suggested_test: "Add or verify tests around the modified behavior."
          }
        ]
      };
    }

    return {
      summary: "Deterministic analysis completed for the pull request.",
      risk_level: "low",
      recommendation: "safe_to_merge"
    };
  }

  modelInfo(): Record<string, unknown> {
    return {
      provider: "mock",
      model: "deterministic"
    };
  }
}
