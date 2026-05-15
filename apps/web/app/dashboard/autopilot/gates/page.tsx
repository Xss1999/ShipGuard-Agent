export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { currentSession } from "../../../auth/server-session";
import Link from "next/link";
import { apiGet, type OrgDto } from "../../dashboard-api";
import { DashboardNavStatic } from "../../../dashboard/dashboard-nav";
import { AutopilotGatesClient } from "./autopilot-gates-client";

export default async function AutopilotGatesPage() {
  const session = await currentSession();
  if (!session) redirect("/auth/github/start?return_to=/dashboard/autopilot/gates");

  const orgs = await apiGet<OrgDto[]>("/api/v1/organizations", session.login, session.githubId);

  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <p className="eyebrow">Gate Approval</p>
          <h1>Gate 审批管理</h1>
          <p className="muted">
            {orgs.length > 0 ? `${orgs[0].name} · ${session.login}` : session.login}
          </p>
        </div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <DashboardNavStatic />
          <form action="/auth/logout" method="post">
            <button className="secondaryAction smallAction" type="submit">Sign out</button>
          </form>
        </div>
      </section>

      <AutopilotGatesClient orgs={orgs} login={session.login} />
    </main>
  );
}
