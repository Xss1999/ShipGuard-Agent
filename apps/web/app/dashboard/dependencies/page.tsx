export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { currentSession } from "../../auth/server-session";
import Link from "next/link";
import { apiGet, type OrgDto } from "../dashboard-api";
import { DashboardNavStatic } from "../../dashboard/dashboard-nav";
import { DependenciesClient } from "./dependencies-client";

export default async function DependenciesPage() {
  const session = await currentSession();
  if (!session) redirect("/auth/github/start?return_to=/dashboard/dependencies");

  const orgs = await apiGet<OrgDto[]>("/api/v1/organizations", session.login, session.githubId);

  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <p className="eyebrow">Dependencies</p>
          <h1>依赖扫描</h1>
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

      <DependenciesClient orgs={orgs} login={session.login} />
    </main>
  );
}
