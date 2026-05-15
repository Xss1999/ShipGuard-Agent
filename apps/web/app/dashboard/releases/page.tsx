import { redirect } from "next/navigation";
import { currentSession } from "../../auth/server-session";
import Link from "next/link";
import { apiGet, type OrgDto, type RepoDto, type ReleaseDto } from "../dashboard-api";
import { ReleasesClient } from "./releases-client";

export const dynamic = "force-dynamic";

interface ReleasesResult {
  items: ReleaseDto[];
  next_cursor: string | null;
  has_more: boolean;
}

export default async function ReleasesPage() {
  const session = await currentSession();
  if (!session) redirect("/auth/github/start?return_to=/dashboard/releases");

  const orgs = await apiGet<OrgDto[]>("/api/v1/organizations", session.login, session.githubId);
  const org = orgs[0];

  let initialReleases: ReleaseDto[] = [];
  let initialNextCursor: string | null = null;
  let initialHasMore = false;
  let repos: { id: string; full_name: string }[] = [];

  if (org) {
    const [relResult, repoResult] = await Promise.all([
      apiGet<ReleasesResult>(
        `/api/v1/orgs/${org.id}/releases?limit=50`,
        session.login,
        session.githubId
      ).catch(() => ({ items: [], next_cursor: null, has_more: false })),
      apiGet<{ items: RepoDto[] }>(
        `/api/v1/orgs/${org.id}/repositories?limit=100`,
        session.login,
        session.githubId
      ).catch(() => ({ items: [] })),
    ]);
    initialReleases = relResult.items ?? [];
    initialNextCursor = relResult.next_cursor;
    initialHasMore = relResult.has_more;
    repos = (repoResult.items ?? []).map((r) => ({ id: r.id, full_name: r.full_name }));
  }

  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <p className="eyebrow">Release Guard</p>
          <h1>Releases</h1>
          <p className="muted">
            {org ? `${org.name} · ${session.login}` : session.login}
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
        <ReleasesClient
          initialReleases={initialReleases}
          initialNextCursor={initialNextCursor}
          initialHasMore={initialHasMore}
          orgId={org.id}
          repos={repos}
          login={session.login}
        />
      ) : (
        <p className="muted" style={{ marginTop: 24 }}>
          No organization found. Install ShipGuard on a GitHub repository to get started.
        </p>
      )}
    </main>
  );
}
