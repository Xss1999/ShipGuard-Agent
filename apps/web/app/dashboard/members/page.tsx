import { redirect } from "next/navigation";
import { currentSession } from "../../auth/server-session";
import Link from "next/link";
import { apiGet, type OrgDto, type MemberDto } from "../dashboard-api";
import { DashboardNavStatic } from "../../dashboard/dashboard-nav";
import { MembersClient } from "./members-client";

export default async function MembersPage() {
  const session = await currentSession();
  if (!session) redirect("/auth/github/start?return_to=/dashboard/members");

  const orgs = await apiGet<OrgDto[]>("/api/v1/organizations", session.login, session.githubId);
  const org = orgs[0];
  let members: MemberDto[] = [];
  if (org) {
    members = await apiGet<MemberDto[]>(`/api/v1/orgs/${org.id}/members`, session.login, session.githubId);
  }

  const currentUserId = `user_github_${session.githubId}`;

  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <p className="eyebrow">Members</p>
          <h1>Members</h1>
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
        <MembersClient initialMembers={members} orgId={org.id} currentUserId={currentUserId} />
      ) : (
        <p className="muted" style={{ marginTop: 24 }}>No organization found.</p>
      )}
    </main>
  );
}
