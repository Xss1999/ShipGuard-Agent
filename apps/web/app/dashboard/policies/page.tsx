import { redirect } from "next/navigation";
import { currentSession } from "../../auth/server-session";
import Link from "next/link";
import { apiGet, type OrgDto, type PolicyDto } from "../dashboard-api";
import { DashboardNavStatic } from "../../dashboard/dashboard-nav";
import { PoliciesClient } from "./policies-client";

export default async function PoliciesPage() {
  const session = await currentSession();
  if (!session) redirect("/auth/github/start?return_to=/dashboard/policies");

  const orgs = await apiGet<OrgDto[]>("/api/v1/organizations", session.login, session.githubId);
  const org = orgs[0];
  let policies: PolicyDto[] = [];
  if (org) {
    policies = await apiGet<PolicyDto[]>(
      `/api/v1/orgs/${org.id}/policies`,
      session.login,
      session.githubId
    ).catch(() => []);
  }

  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <p className="eyebrow">Policy Engine</p>
          <h1>安全策略</h1>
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
        <PoliciesClient initialPolicies={policies} orgId={org.id} login={session.login} />
      ) : (
        <p className="muted" style={{ marginTop: 24 }}>未找到组织。</p>
      )}
    </main>
  );
}
