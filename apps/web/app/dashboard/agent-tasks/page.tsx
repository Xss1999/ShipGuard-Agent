import { redirect } from "next/navigation";
import { currentSession } from "../../auth/server-session";
import Link from "next/link";
import { apiGet, type OrgDto, type AgentTaskDto } from "../dashboard-api";
import { DashboardNavStatic } from "../../dashboard/dashboard-nav";
import { AgentTasksClient } from "./agent-tasks-client";

interface AgentTasksResult {
  items: AgentTaskDto[];
  next_cursor: string | null;
  has_more: boolean;
}

export const dynamic = "force-dynamic";

export default async function AgentTasksPage() {
  const session = await currentSession();
  if (!session) redirect("/auth/github/start?return_to=/dashboard/agent-tasks");

  const orgs = await apiGet<OrgDto[]>("/api/v1/organizations", session.login, session.githubId);
  const org = orgs[0];

  let initialTasks: AgentTaskDto[] = [];
  let initialNextCursor: string | null = null;
  let initialHasMore = false;

  if (org) {
    const result = await apiGet<AgentTasksResult>(
      `/api/v1/orgs/${org.id}/agent-tasks?limit=50`,
      session.login,
      session.githubId
    );
    initialTasks = result.items ?? [];
    initialNextCursor = result.next_cursor;
    initialHasMore = result.has_more;
  }

  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <p className="eyebrow">Agent</p>
          <h1>Agent Tasks</h1>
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
        <AgentTasksClient
          initialTasks={initialTasks}
          initialNextCursor={initialNextCursor}
          initialHasMore={initialHasMore}
          orgId={org.id}
          login={session.login}
          gid={session.githubId}
        />
      ) : (
        <p className="muted" style={{ marginTop: 24 }}>
          No organization found. Install ShipGuard on a GitHub repository to get started.
        </p>
      )}
    </main>
  );
}
