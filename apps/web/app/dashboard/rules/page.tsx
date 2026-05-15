import { redirect } from "next/navigation";
import { currentSession } from "../../auth/server-session";
import Link from "next/link";
import { apiGet, type OrgDto, type RuleDto } from "../dashboard-api";
import { DashboardNavStatic } from "../../dashboard/dashboard-nav";
import { RulesClient } from "./rules-client";

export default async function RulesPage() {
  const session = await currentSession();
  if (!session) redirect("/auth/github/start?return_to=/dashboard/rules");

  const orgs = await apiGet<OrgDto[]>("/api/v1/organizations", session.login, session.githubId);
  const org = orgs[0];
  let rules: RuleDto[] = [];
  let candidates: RuleDto[] = [];
  if (org) {
    const [allRules, autoRules] = await Promise.all([
      apiGet<RuleDto[]>(`/api/v1/orgs/${org.id}/rules`, session.login, session.githubId),
      apiGet<RuleDto[]>(`/api/v1/orgs/${org.id}/rules/candidates`, session.login, session.githubId).catch(() => [])
    ]);
    rules = allRules.filter((r) => r.source !== "auto_generated");
    candidates = autoRules;
  }

  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <p className="eyebrow">Rules Editor</p>
          <h1>Team Rules</h1>
          <p className="muted">
            {org ? `${org.name} · ${session.login}` : session.login}
          </p>
        </div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <DashboardNavStatic />
          <form action="/auth/logout" method="post">
            <button className="secondaryAction smallAction" type="submit">Sign out</button>
          </form>
        </div>
      </section>

      {org ? (
        <RulesClient initialRules={rules} initialCandidates={candidates} orgId={org.id} login={session.login} />
      ) : (
        <p className="muted" style={{ marginTop: 24 }}>No organization found.</p>
      )}
    </main>
  );
}
