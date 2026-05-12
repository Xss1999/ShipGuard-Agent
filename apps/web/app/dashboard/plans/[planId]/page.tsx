import { redirect } from "next/navigation";
import { currentSession } from "../../../auth/server-session";
import Link from "next/link";
import { apiGet, type OrgDto } from "../../dashboard-api";
import { PlanDetailClient } from "./plan-detail-client";

interface PlanDetail {
  id: string;
  organization_id: string;
  repository_id: string;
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
  source_refs: Array<{ type: string; path: string; start_line: number | null; end_line: number | null }>;
  plan_version: number;
  created_at: string;
  updated_at: string;
}

export default async function PlanDetailPage({
  params
}: {
  params: Promise<{ planId: string }>;
}) {
  const session = await currentSession();
  if (!session) redirect("/auth/github/start?return_to=/dashboard/plans");

  const { planId } = await params;
  const gid = session.githubId;
  const login = session.login;

  const plan = await apiGet<PlanDetail>(`/api/v1/plans/${planId}`, login, gid);

  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <p className="eyebrow">Plan #{plan?.source_id ?? planId}</p>
          <h1>{plan?.requirement_summary ?? "Plan Not Found"}</h1>
          <p className="muted">
            {plan ? `${plan.source_type.replace("_", " ")} · v${plan.plan_version} · ${plan.status}` : ""}
          </p>
        </div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <Link href="/dashboard/plans" className="secondaryAction smallAction">Back to Plans</Link>
          <form action="/auth/logout" method="post">
            <button className="secondaryAction smallAction" type="submit">Sign out</button>
          </form>
        </div>
      </section>

      {plan ? <PlanDetailClient plan={plan} githubLogin={login} githubId={gid} /> : (
        <p className="muted" style={{ marginTop: 24 }}>Plan not found.</p>
      )}
    </main>
  );
}
