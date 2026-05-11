import type {
  PlanAffectedModuleDto,
  PlanAgentSuitabilityDto,
  PlanRiskPathDto,
  PlanOwnerSuggestionDto,
  PlanStepDto,
  UncertaintyNoteDto
} from "@shipguard/shared";
import { LlmGateway } from "../llm/llm-gateway";

export interface IssueToPlanInput {
  issueTitle: string;
  issueBody: string | null;
  issueLabels: string[];
  repositoryFullName: string;
  primaryLanguage: string | null;
  teamMemories: Array<{ memoryType: string; content: string }>;
  riskPaths: Array<{ name: string; patterns: string[]; severity: string }>;
  recentPrSummaries: Array<{ title: string; riskLevel: string }>;
}

export interface IssueToPlanOutput {
  requirement_summary: string;
  clarifying_questions: string[];
  affected_modules: PlanAffectedModuleDto[];
  risk_paths: PlanRiskPathDto[];
  relevant_history: Array<{ type: string; summary: string; ref: string }>;
  recommended_steps: PlanStepDto[];
  test_plan: Array<{ area: string; suggested_test: string; priority: "high" | "medium" | "low" }>;
  owner_suggestions: PlanOwnerSuggestionDto[];
  agent_suitability: PlanAgentSuitabilityDto | null;
  uncertainty_notes: UncertaintyNoteDto[];
}

const PLAN_PROMPT_VERSION = "issue_to_plan_v1";

export class IssueToPlanEngine {
  constructor(private readonly gateway: LlmGateway) {}

  async analyze(input: IssueToPlanInput): Promise<IssueToPlanOutput> {
    const context = buildPlanContext(input);
    const raw = await this.gateway.completeJson({
      name: "issue_to_plan",
      system: planSystemPrompt(),
      user: context
    });

    const result = raw as Record<string, unknown>;
    return {
      requirement_summary: asString(result.requirement_summary, input.issueTitle),
      clarifying_questions: asStringArray(result.clarifying_questions),
      affected_modules: asArray(result.affected_modules).map(normalizeModule),
      risk_paths: asArray(result.risk_paths).map(normalizeRiskPath),
      relevant_history: asArray(result.relevant_history).map(normalizeHistory),
      recommended_steps: asArray(result.recommended_steps).map(normalizeStep),
      test_plan: asArray(result.test_plan).map(normalizeTestPlan),
      owner_suggestions: asArray(result.owner_suggestions).map(normalizeOwner),
      agent_suitability: result.agent_suitability ? normalizeSuitability(result.agent_suitability) : null,
      uncertainty_notes: asArray(result.uncertainty_notes).map(normalizeNote)
    };
  }
}

function buildPlanContext(input: IssueToPlanInput): string {
  const parts: string[] = [];
  parts.push(`# Repository: ${input.repositoryFullName}`);
  if (input.primaryLanguage) parts.push(`Primary Language: ${input.primaryLanguage}`);
  parts.push("");
  parts.push(`# Issue Title\n${input.issueTitle}`);
  if (input.issueBody) parts.push(`\n# Issue Description\n${input.issueBody}`);
  if (input.issueLabels.length > 0) parts.push(`\nLabels: ${input.issueLabels.join(", ")}`);

  if (input.teamMemories.length > 0) {
    parts.push("\n# Team Knowledge");
    for (const m of input.teamMemories) {
      parts.push(`[${m.memoryType}] ${m.content}`);
    }
  }

  if (input.riskPaths.length > 0) {
    parts.push("\n# Known Risk Paths");
    for (const rp of input.riskPaths) {
      parts.push(`- ${rp.name} (${rp.severity}): ${rp.patterns.join(", ")}`);
    }
  }

  if (input.recentPrSummaries.length > 0) {
    parts.push("\n# Recent Related PRs");
    for (const pr of input.recentPrSummaries.slice(0, 10)) {
      parts.push(`- [${pr.riskLevel}] ${pr.title}`);
    }
  }

  return parts.join("\n");
}

function planSystemPrompt(): string {
  return `You are ShipGuard Issue-to-Plan, an engineering planning assistant.

Given a GitHub Issue, repository context, team knowledge, and risk history, generate an Engineering Plan.

OUTPUT FORMAT — respond with a single JSON object:

{
  "requirement_summary": "1-2 sentence summary of what needs to be done",
  "clarifying_questions": ["questions about ambiguous requirements"],
  "affected_modules": [
    { "module": "module-name", "reason": "why affected", "files": ["likely/file.ts"] }
  ],
  "risk_paths": [
    { "path": "area-name", "reason": "why risky", "severity": "high|medium|low" }
  ],
  "relevant_history": [
    { "type": "pr|issue|memory", "summary": "what happened", "ref": "reference" }
  ],
  "recommended_steps": [
    { "step": 1, "title": "step title", "description": "details", "estimated_complexity": "low|medium|high", "files_likely_changed": ["file.ts"], "dependencies": [] }
  ],
  "test_plan": [
    { "area": "test area", "suggested_test": "what to test", "priority": "high|medium|low" }
  ],
  "owner_suggestions": [
    { "owner": "team-or-person", "confidence": 0.8, "reason": "why" }
  ],
  "agent_suitability": {
    "level": "highly_suitable|suitable|partially_suitable|not_suitable",
    "task_types": ["add_test|implement_fix|docs_update|refactor|dependency_update"],
    "reasoning": "why"
  },
  "uncertainty_notes": [
    { "note": "what is uncertain", "impact": "potential impact" }
  ]
}

RULES:
- Be specific about files and modules based on the repository context
- Consider team memories and risk paths when identifying risks
- If agent_suitability is not_suitable, set to null instead
- Provide concrete test suggestions, not generic advice
- Include uncertainty notes for anything ambiguous in the issue`;
}

function asString(v: unknown, fallback: string): string {
  return typeof v === "string" && v.trim() ? v.trim() : fallback;
}

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((s): s is string => typeof s === "string");
}

function asArray(v: unknown): Record<string, unknown>[] {
  if (!Array.isArray(v)) return [];
  return v.filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null);
}

function normalizeModule(m: Record<string, unknown>): PlanAffectedModuleDto {
  return {
    module: String(m.module ?? "unknown"),
    reason: String(m.reason ?? ""),
    files: asStringArray(m.files)
  };
}

function normalizeRiskPath(r: Record<string, unknown>): PlanRiskPathDto {
  const severity = String(r.severity ?? "medium");
  return {
    path: String(r.path ?? ""),
    reason: String(r.reason ?? ""),
    severity: severity === "high" || severity === "low" ? severity : "medium"
  };
}

function normalizeHistory(h: Record<string, unknown>): { type: string; summary: string; ref: string } {
  return {
    type: String(h.type ?? "unknown"),
    summary: String(h.summary ?? ""),
    ref: String(h.ref ?? "")
  };
}

function normalizeStep(s: Record<string, unknown>): PlanStepDto {
  return {
    step: typeof s.step === "number" ? s.step : 1,
    title: String(s.title ?? ""),
    description: String(s.description ?? ""),
    estimated_complexity: ["low", "medium", "high"].includes(String(s.estimated_complexity)) ? String(s.estimated_complexity) as PlanStepDto["estimated_complexity"] : "medium",
    files_likely_changed: asStringArray(s.files_likely_changed),
    dependencies: asStringArray(s.dependencies)
  };
}

function normalizeTestPlan(t: Record<string, unknown>): { area: string; suggested_test: string; priority: "high" | "medium" | "low" } {
  const priority = String(t.priority);
  return {
    area: String(t.area ?? ""),
    suggested_test: String(t.suggested_test ?? ""),
    priority: ["high", "medium", "low"].includes(priority) ? priority as "high" | "medium" | "low" : "medium"
  };
}

function normalizeOwner(o: Record<string, unknown>): PlanOwnerSuggestionDto {
  return {
    owner: String(o.owner ?? ""),
    confidence: typeof o.confidence === "number" ? o.confidence : 0.5,
    reason: String(o.reason ?? "")
  };
}

function normalizeSuitability(s: unknown): PlanAgentSuitabilityDto | null {
  const r = s as Record<string, unknown>;
  const level = String(r.level ?? "not_suitable");
  if (level === "not_suitable") return null;
  return {
    level: ["highly_suitable", "suitable", "partially_suitable"].includes(level) ? level as PlanAgentSuitabilityDto["level"] : "partially_suitable",
    task_types: asStringArray(r.task_types).filter((t): t is "add_test" | "implement_fix" | "docs_update" | "refactor" | "dependency_update" => ["add_test", "implement_fix", "docs_update", "refactor", "dependency_update"].includes(t)),
    reasoning: String(r.reasoning ?? "")
  };
}

function normalizeNote(n: Record<string, unknown>): UncertaintyNoteDto {
  return {
    note: String(n.note ?? ""),
    impact: String(n.impact ?? "")
  };
}
