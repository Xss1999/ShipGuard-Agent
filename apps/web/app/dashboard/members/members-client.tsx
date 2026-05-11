"use client";

import { useState } from "react";
import type { MemberDto } from "../dashboard-api";

const ROLES = ["owner", "admin", "maintainer", "reviewer", "viewer"];

export function MembersClient({
  initialMembers,
  orgId,
  currentUserId
}: {
  initialMembers: MemberDto[];
  orgId: string;
  currentUserId: string;
}) {
  const [members, setMembers] = useState(initialMembers);
  const [showAdd, setShowAdd] = useState(false);
  const [newUserId, setNewUserId] = useState("");
  const [newRole, setNewRole] = useState("viewer");
  const [error, setError] = useState("");

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    try {
      const res = await fetch(`/dashboard/members/api?action=add&orgId=${orgId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: newUserId, role: newRole })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to add member");
      setMembers((m) => [...m, json.data]);
      setShowAdd(false);
      setNewUserId("");
      setNewRole("viewer");
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleRoleChange(member: MemberDto, newRole: string) {
    setError("");
    try {
      const res = await fetch(`/dashboard/members/api?action=updateRole&orgId=${orgId}&memberId=${member.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: newRole })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to update role");
      setMembers((m) => m.map((mem) => (mem.id === member.id ? json.data : mem)));
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function handleRemove(member: MemberDto) {
    setError("");
    try {
      const res = await fetch(`/dashboard/members/api?action=remove&orgId=${orgId}&memberId=${member.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      if (!res.ok) {
        const json = await res.json();
        throw new Error(json.error ?? "Failed to remove member");
      }
      setMembers((m) => m.filter((mem) => mem.id !== member.id));
    } catch (err: any) {
      setError(err.message);
    }
  }

  return (
    <div className="opsPanel" style={{ marginTop: 24 }}>
      <div className="opsPanelHeader" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span>
          <h2 style={{ margin: 0 }}>Members ({members.length})</h2>
        </span>
        <button className="primaryAction smallAction" onClick={() => setShowAdd(!showAdd)}>
          {showAdd ? "Cancel" : "Add Member"}
        </button>
      </div>

      {error && (
        <div className="notice" style={{ borderColor: "#fecaca", background: "#fef2f2", color: "var(--danger)", marginTop: 12 }}>
          {error}
        </div>
      )}

      {showAdd && (
        <form onSubmit={handleAdd} style={{ padding: 16, display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <strong>User ID</strong>
            <input value={newUserId} onChange={(e) => setNewUserId(e.target.value)} required placeholder="user_github_12345" />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <strong>Role</strong>
            <select className="inlineSelect" value={newRole} onChange={(e) => setNewRole(e.target.value)}>
              {ROLES.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </label>
          <button className="primaryAction smallAction" type="submit">Add</button>
        </form>
      )}

      <div className="opsTableWrap">
        <table className="opsTable">
          <thead>
            <tr>
              <th>User ID</th>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Joined</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => {
              const isSelf = member.user_id === currentUserId;
              return (
                <tr key={member.id}>
                  <td><code>{member.user_id}</code></td>
                  <td>{member.name ?? <span className="muted">—</span>}</td>
                  <td>{member.email ?? <span className="muted">—</span>}</td>
                  <td>
                    {isSelf ? (
                      <span className={`roleBadge role-${member.role}`}>{member.role}</span>
                    ) : (
                      <select
                        className="inlineSelect"
                        value={member.role}
                        onChange={(e) => handleRoleChange(member, e.target.value)}
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td>{new Date(member.created_at).toLocaleDateString()}</td>
                  <td>
                    <button
                      className="deleteAction smallAction"
                      disabled={isSelf}
                      onClick={() => handleRemove(member)}
                      title={isSelf ? "Cannot remove yourself" : "Remove member"}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              );
            })}
            {members.length === 0 && (
              <tr>
                <td colSpan={6} style={{ textAlign: "center" }}>
                  <span className="muted">No members found.</span>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
