import Link from "next/link";
import { redirect } from "next/navigation";
import { currentSession } from "../auth/server-session";
import {
  apiGet,
  type OrgDto,
  type RepoDto,
  type PrListItemDto,
  type Paginated
} from "./dashboard-api";

export default async function DashboardPage() {
  const session = await currentSession();
  if (!session) redirect("/auth/github/start?return_to=/dashboard");

  const gid = session.githubId;
  const login = session.login;
  const orgs = await apiGet<OrgDto[]>("/api/v1/organizations", login, gid);
  const activeOrg = orgs[0];

  let repos: RepoDto[] = [];
  let prs: PrListItemDto[] = [];
  if (activeOrg) {
    const repoResult = await apiGet<Paginated<RepoDto>>(
      `/api/v1/orgs/${activeOrg.id}/repositories?limit=50`,
      login,
      gid
    );
    repos = repoResult.items;

    if (repos.length > 0) {
      const prResult = await apiGet<Paginated<PrListItemDto>>(
        `/api/v1/repositories/${repos[0].id}/pull-requests?limit=20`,
        login,
        gid
      );
      prs = prResult.items;
    }
  }

  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <p className="eyebrow">Dashboard</p>
          <h1>ShipGuard</h1>
          <p className="muted">Signed in as {session.login}</p>
        </div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <Link href="/dashboard" className="secondaryAction smallAction">Dashboard</Link><Link href="/dashboard/rules" className="secondaryAction smallAction">Rules</Link><Link href="/dashboard/memories" className="secondaryAction smallAction">Memory</Link><Link href="/dashboard/analytics" className="secondaryAction smallAction">Analytics</Link><Link href="/dashboard/reports" className="secondaryAction smallAction">Reports</Link><Link href="/dashboard/members" className="secondaryAction smallAction">Members</Link><Link href="/dashboard/settings" className="secondaryAction smallAction">Settings</Link><Link href="/dashboard/audit-logs" className="secondaryAction smallAction">Audit Log</Link><Link href="/dashboard/agent-tasks" className="secondaryAction smallAction">Agent Tasks</Link><Link href="/dashboard/releases" className="secondaryAction smallAction">Releases</Link><Link href="/dashboard/intelligence" className="secondaryAction smallAction">Intelligence</Link><Link href="/dashboard/policies" className="secondaryAction smallAction">Policies</Link><Link href="/dashboard/enterprise" className="secondaryAction smallAction">Enterprise</Link><Link href="/dashboard/delivery-graph" className="secondaryAction smallAction">Delivery Graph</Link><Link href="/dashboard/auto-merge" className="secondaryAction smallAction">Auto Merge</Link><Link href="/dashboard/delivery-workflows" className="secondaryAction smallAction">Workflows</Link><Link href="/dashboard/autopilot" className="secondaryAction smallAction">Autopilot</Link>
          <form action="/auth/logout" method="post">
            <button className="secondaryAction smallAction" type="submit">Sign out</button>
          </form>
        </div>
      </section>

      {activeOrg ? (
        <>
          <OrgCard org={activeOrg} repos={repos} />
          <RepoList repos={repos} orgId={activeOrg.id} login={session.login} />
          <PrTable prs={prs} repos={repos} />
        </>
      ) : (
        <EmptyStateNoOrg />
      )}
    </main>
  );
}

function OrgCard({ org, repos }: { org: OrgDto; repos: RepoDto[] }) {
  return (
    <section className="opsMetricGrid" style={{ marginTop: 24 }}>
      <article>
        <span>Organization</span>
        <strong>{org.name}</strong>
        <small>Role: {org.role}</small>
      </article>
      <article>
        <span>Repositories</span>
        <strong>{repos.length}</strong>
        <small>Active repos</small>
      </article>
      <article>
        <span>Quick Links</span>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
          <Link href="/dashboard/rules" className="secondaryAction smallAction">Rules Editor</Link>
          <Link href="/dashboard/memories" className="secondaryAction smallAction">Team Memory</Link>
          <Link href="/dashboard/analytics" className="secondaryAction smallAction">Analytics</Link>
        </div>
      </article>
    </section>
  );
}

function RepoList({ repos, orgId, login }: { repos: RepoDto[]; orgId: string; login: string }) {
  return (
    <section className="opsPanel" style={{ marginTop: 16 }}>
      <div className="opsPanelHeader">
        <h2>Repositories</h2>
        <span>{repos.length} repos</span>
      </div>
      {repos.length > 0 ? (
        <div className="opsTableWrap">
          <table className="opsTable">
            <thead>
              <tr>
                <th>Repository</th>
                <th>Default Branch</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {repos.map((repo) => (
                <tr key={repo.id}>
                  <td>
                    <strong>{repo.full_name}</strong>
                  </td>
                  <td>
                    <code>{repo.default_branch}</code>
                  </td>
                  <td>
                    <span className={`riskBadge ${repo.is_active ? "risk-low" : "risk-medium"}`}>
                      {repo.is_active ? "Active" : "Inactive"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">No repositories found.</p>
      )}
    </section>
  );
}

function PrTable({ prs, repos }: { prs: PrListItemDto[]; repos: RepoDto[] }) {
  const repoName = repos[0]?.full_name ?? "";
  return (
    <section className="opsPanel" style={{ marginTop: 16 }}>
      <div className="opsPanelHeader">
        <h2>Recent Pull Requests</h2>
        <span>{prs.length} PRs{repoName ? ` in ${repoName}` : ""}</span>
      </div>
      {prs.length > 0 ? (
        <div className="opsTableWrap">
          <table className="opsTable">
            <thead>
              <tr>
                <th>PR</th>
                <th>Author</th>
                <th>Risk</th>
                <th>Report</th>
                <th>Updated</th>
              </tr>
            </thead>
            <tbody>
              {prs.map((pr) => (
                <tr key={pr.id}>
                  <td>
                    <strong>#{pr.provider_pr_number}</strong>
                    <span>{pr.title}</span>
                  </td>
                  <td>{pr.author ?? "—"}</td>
                  <td>
                    {pr.risk_level ? (
                      <span className={`riskBadge risk-${pr.risk_level}`}>{pr.risk_level}</span>
                    ) : (
                      <span className="muted">No report</span>
                    )}
                  </td>
                  <td>
                    {pr.latest_report_id ? (
                      <Link href={`/reports/${pr.latest_report_id}`}>View Report</Link>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>
                    <small className="muted">{pr.updated_at ? new Date(pr.updated_at).toLocaleDateString() : "—"}</small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div style={{ padding: 24, textAlign: "center" }}>
          <p className="muted" style={{ fontSize: 16 }}>No pull requests found yet.</p>
          <p className="muted">Open a PR on a monitored repository to see your first analysis.</p>
        </div>
      )}
    </section>
  );
}

function EmptyStateNoOrg() {
  const installUrl =
    process.env.NEXT_PUBLIC_GITHUB_APP_INSTALL_URL ??
    "https://github.com/apps/ShipGuard-Agent/installations/new";

  return (
    <section className="opsPanel" style={{ marginTop: 24 }}>
      <div style={{ padding: 40, textAlign: "center" }}>
        <h2 style={{ marginBottom: 8 }}>Welcome to ShipGuard!</h2>
        <p className="muted" style={{ maxWidth: 480, margin: "0 auto 16px" }}>
          No organizations found. Install the ShipGuard GitHub App on a repository to get started with automated PR analysis.
        </p>
        <a className="primaryAction" href={installUrl} style={{ display: "inline-block" }}>
          Install GitHub App
        </a>
      </div>
    </section>
  );
}
