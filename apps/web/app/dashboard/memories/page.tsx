import { redirect } from "next/navigation";
import { currentSession } from "../../auth/server-session";
import Link from "next/link";
import { apiGet, type OrgDto, type MemoryDto } from "../dashboard-api";
import { MemoriesClient } from "./memories-client";

export default async function MemoriesPage() {
  const session = await currentSession();
  if (!session) redirect("/auth/github/start?return_to=/dashboard/memories");

  const orgs = await apiGet<OrgDto[]>("/api/v1/organizations", session.login, session.githubId);
  const org = orgs[0];
  let memories: MemoryDto[] = [];
  if (org) {
    memories = await apiGet<MemoryDto[]>(`/api/v1/orgs/${org.id}/memories?status=active`, session.login, session.githubId);
  }

  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <p className="eyebrow">Team Memory</p>
          <h1>Team Memory</h1>
          <p className="muted">
            {org ? `${org.name} · ${session.login}` : session.login}
          </p>
        </div>
        <div style={{ display: "flex", gap: 12 }}>
          <Link href="/dashboard" className="secondaryAction">Dashboard</Link>
          <Link href="/dashboard/rules" className="secondaryAction">Rules</Link>
          <form action="/auth/logout" method="post">
            <button className="secondaryAction" type="submit">Sign out</button>
          </form>
        </div>
      </section>

      {org ? (
        <MemoriesClient initialMemories={memories} orgId={org.id} login={session.login} />
      ) : (
        <p className="muted" style={{ marginTop: 24 }}>No organization found.</p>
      )}
    </main>
  );
}
