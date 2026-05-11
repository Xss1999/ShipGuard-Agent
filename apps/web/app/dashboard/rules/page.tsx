import { redirect } from "next/navigation";
import { currentSession } from "../../auth/server-session";
import Link from "next/link";
import { apiGet, type OrgDto, type RuleDto } from "../dashboard-api";
import { RulesClient } from "./rules-client";

export default async function RulesPage() {
  const session = await currentSession();
  if (!session) redirect("/auth/github/start?return_to=/dashboard/rules");

  const orgs = await apiGet<OrgDto[]>("/api/v1/organizations", session.login, session.githubId);
  const org = orgs[0];
  let rules: RuleDto[] = [];
  if (org) {
    rules = await apiGet<RuleDto[]>(`/api/v1/orgs/${org.id}/rules`, session.login, session.githubId);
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
        <div style={{ display: "flex", gap: 12 }}>
          <Link href="/dashboard" className="secondaryAction">Dashboard</Link>
          <Link href="/dashboard/memories" className="secondaryAction">Memory</Link>
          <form action="/auth/logout" method="post">
            <button className="secondaryAction" type="submit">Sign out</button>
          </form>
        </div>
      </section>

      {org ? (
        <RulesClient initialRules={rules} orgId={org.id} login={session.login} />
      ) : (
        <p className="muted" style={{ marginTop: 24 }}>No organization found.</p>
      )}
    </main>
  );
}
