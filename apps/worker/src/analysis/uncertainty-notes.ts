import { UncertaintyNoteDto, SecuritySignalsDto, ChangeGraphLiteDto } from "@shipguard/shared";

export interface UncertaintyNotesInput {
  contextIsComplete: boolean;
  fetchErrors: Record<string, unknown>[];
  security: SecuritySignalsDto | undefined;
  changeGraph: ChangeGraphLiteDto | undefined;
  hasCodeowners: boolean;
  highRiskPathsWithoutCI: number;
}

export function generateDeterministicUncertaintyNotes(
  input: UncertaintyNotesInput
): UncertaintyNoteDto[] {
  const notes: UncertaintyNoteDto[] = [];

  if (!input.contextIsComplete) {
    notes.push({
      note: "PR context fetch was incomplete; some files or CI data may be missing.",
      impact: "Analysis may not cover all changes. Manual review recommended for areas not captured."
    });
  }

  if (input.fetchErrors.length > 0) {
    notes.push({
      note: `${input.fetchErrors.length} fetch error(s) occurred during context gathering.`,
      impact: "Some data sources were unavailable. Analysis is based on partial information."
    });
  }

  if (input.security?.prompt_injection_signals?.length) {
    notes.push({
      note: "Potential prompt injection detected in PR content; security guardrails have been applied.",
      impact: "Risk assessment has been sanitized. Summary may not reflect the PR author's true intent."
    });
  }

  if (!input.hasCodeowners) {
    notes.push({
      note: "No CODEOWNERS file found for this repository.",
      impact: "Unable to identify file owners for targeted review recommendations."
    });
  }

  if (input.highRiskPathsWithoutCI > 0) {
    notes.push({
      note: `${input.highRiskPathsWithoutCI} high-risk file(s) lack successful CI verification.`,
      impact: "Changes to critical paths without CI validation may introduce regressions."
    });
  }

  if (input.changeGraph && input.changeGraph.unverified_areas.length > 3) {
    notes.push({
      note: `${input.changeGraph.unverified_areas.length} areas could not be verified from available data.`,
      impact: "Large number of unverified areas reduces analysis confidence."
    });
  }

  return notes;
}
