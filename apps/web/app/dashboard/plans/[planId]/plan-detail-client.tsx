"use client";

import { useState } from "react";
import { apiPatch, apiPost } from "../../dashboard-api";

const SEVERITY_COLORS: Record<string, string> = {
  low: "text-green-600 bg-green-50",
  medium: "text-yellow-600 bg-yellow-50",
  high: "text-orange-600 bg-orange-50",
  critical: "text-red-600 bg-red-50"
};

const STATUS_BADGE: Record<string, string> = {
  draft: "bg-gray-100 text-gray-700",
  analyzing: "bg-blue-100 text-blue-700",
  ready: "bg-green-100 text-green-700",
  adopted: "bg-purple-100 text-purple-700",
  dismissed: "bg-red-100 text-red-700"
};

interface PlanDetail {
  id: string;
  source_type: string;
  source_id: string;
  source_url: string | null;
  status: string;
  requirement_summary: string;
  clarifying_questions: string[];
  affected_modules: Array<{ module: string; reason: string; files: string[] }>;
  risk_paths: Array<{ path: string; reason: string; severity: string }>;
  relevant_history: Array<{ type: string; summary: string; ref: string }>;
  recommended_steps: Array<{
    step: number;
    title: string;
    description: string;
    estimated_complexity: string;
    files_likely_changed: string[];
    dependencies: string[];
  }>;
  test_plan: Array<{ area: string; suggested_test: string; priority: string }>;
  owner_suggestions: Array<{ owner: string; confidence: number; reason: string }>;
  agent_suitability: {
    level: string;
    task_types: string[];
    reasoning: string;
  } | null;
  uncertainty_notes: Array<{ note: string; impact: string }>;
  plan_version: number;
  created_at: string;
  updated_at: string;
}

export function PlanDetailClient({ plan, githubLogin, githubId }: { plan: PlanDetail; githubLogin: string; githubId?: number }) {
  const [status, setStatus] = useState(plan.status);
  const [loading, setLoading] = useState(false);

  async function handleStatusUpdate(newStatus: string) {
    setLoading(true);
    try {
      const updated = await apiPatch<PlanDetail>(`/api/v1/plans/${plan.id}/status`, { status: newStatus }, githubLogin, githubId);
      setStatus(updated.status);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to update plan status");
    } finally {
      setLoading(false);
    }
  }

  async function handleReAnalyze() {
    setLoading(true);
    try {
      const updated = await apiPost<PlanDetail>(`/api/v1/plans/${plan.id}/re-analyze`, {}, githubLogin, githubId);
      setStatus(updated.status);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to re-analyze plan");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6 mt-4">
      {/* Header */}
      <div className="flex items-center gap-3">
        <span className={`text-xs px-2 py-0.5 rounded ${STATUS_BADGE[status] ?? ""}`}>
          {status}
        </span>
        {plan.source_url && (
          <a href={plan.source_url} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline">
            View Source →
          </a>
        )}
        <div className="flex gap-2 ml-auto">
          {status === "ready" && (
            <>
              <button
                onClick={() => handleStatusUpdate("adopted")}
                disabled={loading}
                className="text-xs px-3 py-1 rounded bg-green-600 text-white hover:bg-green-700 disabled:opacity-50"
              >
                Adopt
              </button>
              <button
                onClick={() => handleStatusUpdate("dismissed")}
                disabled={loading}
                className="text-xs px-3 py-1 rounded bg-gray-500 text-white hover:bg-gray-600 disabled:opacity-50"
              >
                Dismiss
              </button>
            </>
          )}
          {status !== "analyzing" && (
            <button
              onClick={handleReAnalyze}
              disabled={loading}
              className="text-xs px-3 py-1 rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
            >
              Re-analyze
            </button>
          )}
        </div>
      </div>

      {/* Clarifying Questions */}
      {plan.clarifying_questions.length > 0 && (
        <section className="border rounded-lg p-4">
          <h3 className="text-sm font-semibold mb-2">Clarifying Questions</h3>
          <ul className="list-disc list-inside text-sm space-y-1">
            {plan.clarifying_questions.map((q, i) => (
              <li key={i} className="text-gray-700">{q}</li>
            ))}
          </ul>
        </section>
      )}

      {/* Recommended Steps */}
      {plan.recommended_steps.length > 0 && (
        <section className="border rounded-lg p-4">
          <h3 className="text-sm font-semibold mb-3">Recommended Steps</h3>
          <div className="space-y-3">
            {plan.recommended_steps.map((step) => (
              <div key={step.step} className="flex gap-3">
                <div className="flex-shrink-0 w-7 h-7 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-xs font-bold">
                  {step.step}
                </div>
                <div className="flex-1">
                  <p className="text-sm font-medium">{step.title}</p>
                  <p className="text-xs text-gray-600 mt-0.5">{step.description}</p>
                  <div className="flex gap-2 mt-1">
                    <span className={`text-xs px-1.5 py-0.5 rounded ${SEVERITY_COLORS[step.estimated_complexity] ?? ""}`}>
                      {step.estimated_complexity}
                    </span>
                    {step.files_likely_changed.map((f) => (
                      <span key={f} className="text-xs bg-gray-100 px-1.5 py-0.5 rounded font-mono">{f}</span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Affected Modules */}
      {plan.affected_modules.length > 0 && (
        <section className="border rounded-lg p-4">
          <h3 className="text-sm font-semibold mb-2">Affected Modules</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {plan.affected_modules.map((m) => (
              <div key={m.module} className="bg-blue-50 rounded p-2">
                <p className="text-sm font-medium text-blue-800">{m.module}</p>
                <p className="text-xs text-blue-600">{m.reason}</p>
                {m.files.length > 0 && (
                  <div className="mt-1 flex gap-1 flex-wrap">
                    {m.files.map((f) => (
                      <span key={f} className="text-xs bg-white px-1 py-0.5 rounded font-mono">{f}</span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Risk Paths */}
      {plan.risk_paths.length > 0 && (
        <section className="border rounded-lg p-4">
          <h3 className="text-sm font-semibold mb-2">Risk Paths</h3>
          <div className="space-y-1">
            {plan.risk_paths.map((rp) => (
              <div key={rp.path} className="flex items-center gap-2">
                <span className={`text-xs px-1.5 py-0.5 rounded ${SEVERITY_COLORS[rp.severity] ?? ""}`}>
                  {rp.severity}
                </span>
                <span className="text-sm font-medium">{rp.path}</span>
                <span className="text-xs text-gray-500">{rp.reason}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Test Plan */}
      {plan.test_plan.length > 0 && (
        <section className="border rounded-lg p-4">
          <h3 className="text-sm font-semibold mb-2">Test Plan</h3>
          <div className="space-y-1">
            {plan.test_plan.map((tp, i) => (
              <div key={i} className="flex items-start gap-2">
                <span className={`text-xs px-1.5 py-0.5 rounded mt-0.5 ${SEVERITY_COLORS[tp.priority] ?? ""}`}>
                  {tp.priority}
                </span>
                <div>
                  <p className="text-sm">{tp.area}</p>
                  <p className="text-xs text-gray-600">{tp.suggested_test}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Agent Suitability */}
      {plan.agent_suitability && (
        <section className="border rounded-lg p-4">
          <h3 className="text-sm font-semibold mb-2">Agent Suitability</h3>
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">{plan.agent_suitability.level.replace("_", " ")}</span>
            <div className="flex gap-1">
              {plan.agent_suitability.task_types.map((t) => (
                <span key={t} className="text-xs bg-gray-100 px-1.5 py-0.5 rounded">{t.replace("_", " ")}</span>
              ))}
            </div>
          </div>
          <p className="text-xs text-gray-600 mt-1">{plan.agent_suitability.reasoning}</p>
        </section>
      )}

      {/* Uncertainty Notes */}
      {plan.uncertainty_notes.length > 0 && (
        <section className="border rounded-lg p-4 bg-yellow-50">
          <h3 className="text-sm font-semibold mb-2">Uncertainty Notes</h3>
          {plan.uncertainty_notes.map((n, i) => (
            <div key={i} className="mb-2">
              <p className="text-sm">{n.note}</p>
              <p className="text-xs text-yellow-700">Impact: {n.impact}</p>
            </div>
          ))}
        </section>
      )}

      {/* Owner Suggestions */}
      {plan.owner_suggestions.length > 0 && (
        <section className="border rounded-lg p-4">
          <h3 className="text-sm font-semibold mb-2">Suggested Owners</h3>
          <div className="space-y-1">
            {plan.owner_suggestions.map((o) => (
              <div key={o.owner} className="flex items-center gap-2 text-sm">
                <span className="font-medium">{o.owner}</span>
                <span className="text-xs text-gray-400">{Math.round(o.confidence * 100)}%</span>
                <span className="text-xs text-gray-500">{o.reason}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
