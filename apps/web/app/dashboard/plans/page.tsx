import { redirect } from "next/navigation";
import { currentSession } from "../../auth/server-session";
import Link from "next/link";
import { apiGet, type OrgDto } from "../dashboard-api";
import { PlansClient } from "./plans-client";

interface PlanListItem {
  id: string;
  source_type: string;
  source_id: string;
  source_url: string | null;
  status: string;
  requirement_summary: string;
  repository_id: string;
  created_at: string;
  updated_at: string;
  plan_version: number;
  affected_modules: Array<{ module: string; reason: string }>;
  risk_paths: Array<{ path: string; severity: string }>;
}

interface PlanListResult {
  items: PlanListItem[];
  next_cursor: string | null;
  has_more: boolean;
}

export default async function PlansPage() {
  const session = await currentSession();
  if (!session) redirect("/auth/github/start?return_to=/dashboard/plans");

  const gid = session.githubId;
  const login = session.login;

  const orgs = await apiGet<OrgDto[]>("/api/v1/organizations", login, gid);
  const org = orgs[0];

  let initialPlans: PlanListResult = { items: [], next_cursor: null, has_more: false };

  if (org) {
    initialPlans = await apiGet<PlanListResult>(
      `/api/v1/orgs/${org.id}/plans?limit=20`,
      login,
      gid
    );
  }

  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <p className="eyebrow">Plans</p>
          <h1>Engineering Plans</h1>
          <p className="muted">
            {org ? `${org.name} · ${initialPlans.items.length} plans` : session.login}
          </p>
        </div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <Link href="/dashboard" className="secondaryAction smallAction">Dashboard</Link><Link href="/dashboard/rules" className="secondaryAction smallAction">Rules</Link><Link href="/dashboard/memories" className="secondaryAction smallAction">Memory</Link><Link href="/dashboard/analytics" className="secondaryAction smallAction">Analytics</Link><Link href="/dashboard/reports" className="secondaryAction smallAction">Reports</Link><Link href="/dashboard/members" className="secondaryAction smallAction">Members</Link><Link href="/dashboard/settings" className="secondaryAction smallAction">Settings</Link><Link href="/dashboard/audit-logs" className="secondaryAction smallAction">Audit Log</Link><Link href="/dashboard/agent-tasks" className="secondaryAction smallAction">Agent Tasks</Link><Link href="/dashboard/releases" className="secondaryAction smallAction">Releases</Link><Link href="/dashboard/intelligence" className="secondaryAction smallAction">Intelligence</Link><Link href="/dashboard/policies" className="secondaryAction smallAction">Policies</Link><Link href="/dashboard/enterprise" className="secondaryAction smallAction">Enterprise</Link><Link href="/dashboard/delivery-graph" className="secondaryAction smallAction">Delivery Graph</Link><Link href="/dashboard/auto-merge" className="secondaryAction smallAction">Auto Merge</Link><Link href="/dashboard/delivery-workflows" className="secondaryAction smallAction">Workflows</Link><Link href="/dashboard/autopilot" className="secondaryAction smallAction">Autopilot</Link>
          <form action="/auth/logout" method="post">
            <button className="secondaryAction smallAction" type="submit">Sign out</button>
          </form>
        </div>
      </section>

      {org ? (
        <PlansClient
          orgId={org.id}
          plans={initialPlans.items}
          hasMore={initialPlans.has_more}
          nextCursor={initialPlans.next_cursor}
          login={login}
          gid={gid}
        />
      ) : (
        <p className="muted" style={{ marginTop: 24 }}>No organization found.</p>
      )}
    </main>
  );
}
