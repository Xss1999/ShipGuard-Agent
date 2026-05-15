import { redirect } from "next/navigation";
import { currentSession } from "../../auth/server-session";
import Link from "next/link";
import {
  apiGet,
  type OrgDto,
  type RepoDto,
  type Paginated,
  type ReportListResultDto
} from "../dashboard-api";
import { ReportsClient } from "./reports-client";

export default async function ReportsPage({
  searchParams
}: {
  searchParams?: Promise<Record<string, string | undefined>>;
}) {
  const session = await currentSession();
  if (!session) redirect("/auth/github/start?return_to=/dashboard/reports");

  const query = (await searchParams) ?? {};
  const gid = session.githubId;
  const login = session.login;

  const orgs = await apiGet<OrgDto[]>("/api/v1/organizations", login, gid);
  const org = orgs[0];

  let repos: RepoDto[] = [];
  let initialReports: ReportListResultDto = { items: [], next_cursor: null, has_more: false };

  if (org) {
    const repoResult = await apiGet<Paginated<RepoDto>>(
      `/api/v1/orgs/${org.id}/repositories?limit=100`,
      login,
      gid
    );
    repos = repoResult.items;

    const params = buildQueryParams(query);
    initialReports = await apiGet<ReportListResultDto>(
      `/api/v1/orgs/${org.id}/reports?${params}`,
      login,
      gid
    );
  }

  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <p className="eyebrow">Reports</p>
          <h1>Analysis Reports</h1>
          <p className="muted">
            {org ? `${org.name} · ${initialReports.items.length} reports` : session.login}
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
        <ReportsClient
          orgId={org.id}
          repos={repos}
          initialReports={initialReports}
          initialFilters={query}
          login={login}
          gid={gid}
        />
      ) : (
        <p className="muted" style={{ marginTop: 24 }}>No organization found.</p>
      )}
    </main>
  );
}

function buildQueryParams(query: Record<string, string | undefined>): string {
  const params = new URLSearchParams();
  const limit = query.limit ?? "20";
  params.set("limit", limit);
  if (query.risk_level) params.set("risk_level", query.risk_level);
  if (query.repository_id) params.set("repository_id", query.repository_id);
  if (query.recommendation) params.set("recommendation", query.recommendation);
  if (query.finding_severity) params.set("finding_severity", query.finding_severity);
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  if (query.search) params.set("search", query.search);
  if (query.sort) params.set("sort", query.sort);
  if (query.cursor) params.set("cursor", query.cursor);
  return params.toString();
}
