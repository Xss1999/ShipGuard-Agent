import { redirect } from "next/navigation";
import { currentSession } from "../../auth/server-session";
import Link from "next/link";
import { apiGet, type OrgDto } from "../dashboard-api";
import { AgentTasksClient } from "./agent-tasks-client";

interface AgentTaskDto {
  id: string;
  provider: string;
  status: string;
  task_type: string;
  report_id: string;
  repository_id: string;
  pull_request_id: string;
  head_sha: string | null;
  source: Record<string, unknown>;
  instructions: string;
  patch: {
    id: string;
    changed_files: string[];
    explanation: string;
    confidence: number | null;
    patch: string;
  } | null;
  verification: {
    id: string;
    status: string;
    steps: { name: string; status: string; message: string | null }[];
  } | null;
  error_code: string | null;
  error_message: string | null;
  created_at: string | null;
  updated_at: string | null;
}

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
          <Link href="/dashboard" className="secondaryAction smallAction">Dashboard</Link>
          <Link href="/dashboard/rules" className="secondaryAction smallAction">Rules</Link>
          <Link href="/dashboard/memories" className="secondaryAction smallAction">Memory</Link>
          <Link href="/dashboard/analytics" className="secondaryAction smallAction">Analytics</Link>
          <Link href="/dashboard/reports" className="secondaryAction smallAction">Reports</Link>
          <Link href="/dashboard/members" className="secondaryAction smallAction">Members</Link>
          <Link href="/dashboard/settings" className="secondaryAction smallAction">Settings</Link>
          <Link href="/dashboard/audit-logs" className="secondaryAction smallAction">Audit Log</Link>
          <Link href="/dashboard/agent-tasks" className="secondaryAction smallAction">Agent Tasks</Link><Link href="/dashboard/releases" className="secondaryAction smallAction">Releases</Link>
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
