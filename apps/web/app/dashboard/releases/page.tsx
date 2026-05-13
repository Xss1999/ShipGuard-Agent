import { redirect } from "next/navigation";
import { currentSession } from "../../auth/server-session";
import Link from "next/link";
import { apiGet, type OrgDto, type RepoDto } from "../dashboard-api";
import { ReleasesClient } from "./releases-client";

export const dynamic = "force-dynamic";

interface ReleaseDto {
  id: string;
  organization_id: string;
  repository_id: string;
  version_tag: string;
  target_branch: string;
  status: string;
  release_type: string;
  included_pr_ids: unknown[];
  release_recommendation: string | null;
  created_at: string | null;
}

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

  const navLinks = [
    { href: "/dashboard", label: "Dashboard" },
    { href: "/dashboard/rules", label: "Rules" },
    { href: "/dashboard/memories", label: "Memory" },
    { href: "/dashboard/analytics", label: "Analytics" },
    { href: "/dashboard/reports", label: "Reports" },
    { href: "/dashboard/agent-tasks", label: "Agent Tasks" },
    { href: "/dashboard/releases", label: "Releases" },
    { href: "/dashboard/members", label: "Members" },
    { href: "/dashboard/settings", label: "Settings" },
    { href: "/dashboard/audit-logs", label: "Audit Log" },
  ];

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
          {navLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="secondaryAction smallAction"
            >
              {link.label}
            </Link>
          ))}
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
