"use client";

import Link from "next/link";
import type { OrgDto, RepoDto, MemberDto } from "../dashboard-api";

const QUICK_LINKS = [
  { href: "/dashboard/rules", label: "Rules", description: "Manage security rules and policies" },
  { href: "/dashboard/memories", label: "Memory", description: "Team memory and knowledge base" },
  { href: "/dashboard/analytics", label: "Analytics", description: "Security metrics and trends" },
  { href: "/dashboard/members", label: "Members", description: "Organization members and roles" },
  { href: "/dashboard/audit-logs", label: "Audit Log", description: "Activity and change history" }
];

export function SettingsClient({
  org,
  repos,
  members,
  login,
  currentUserId
}: {
  org: OrgDto;
  repos: RepoDto[];
  members: MemberDto[];
  login: string;
  currentUserId: string;
}) {
  const currentUserMember = members.find((m) => m.user_id === currentUserId);

  return (
    <div style={{ marginTop: 24 }}>
      <div className="opsMetricGrid">
        <article>
          <span>User Info</span>
          <strong>{login}</strong>
          <small className="muted">ID: {currentUserId}</small>
          <small className="muted">
            Role: {currentUserMember?.role ?? org.role ?? "member"}
          </small>
        </article>
        <article>
          <span>Organization</span>
          <strong>{org.name}</strong>
          <small className="muted">Slug: {org.slug}</small>
          <small className="muted">Members: {members.length}</small>
        </article>
        <article>
          <span>Repositories</span>
          <strong>{repos.length}</strong>
          <small className="muted">
            Active: {repos.filter((r) => r.is_active).length}
          </small>
          <small className="muted">
            Inactive: {repos.filter((r) => !r.is_active).length}
          </small>
        </article>
      </div>

      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h3>Repositories Overview</h3>
          <span>{repos.length} total</span>
        </div>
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
                    <small className="muted">{repo.provider}</small>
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
              {repos.length === 0 && (
                <tr>
                  <td colSpan={3} style={{ textAlign: "center" }}>
                    <span className="muted">No repositories found.</span>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h3>Quick Links</h3>
        </div>
        <div className="opsMetricGrid" style={{ marginTop: 8 }}>
          {QUICK_LINKS.map((link) => (
            <article key={link.href} style={{ textDecoration: "none" }}>
              <Link href={link.href} style={{ textDecoration: "none", color: "inherit" }}>
                <strong style={{ fontSize: 16 }}>{link.label}</strong>
                <small className="muted">{link.description}</small>
              </Link>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
