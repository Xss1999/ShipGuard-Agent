"use client";

import { useState } from "react";
import Link from "next/link";

interface ReleaseDto {
  id: string;
  organization_id: string;
  repository_id: string;
  version_tag: string;
  target_branch: string;
  head_sha: string | null;
  status: string;
  release_type: string;
  included_pr_ids: unknown[];
  release_recommendation: string | null;
  risk_summary: string | null;
  created_by: string | null;
  released_at: string | null;
  rolled_back_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}

interface ReleasesResult {
  items: ReleaseDto[];
  next_cursor: string | null;
  has_more: boolean;
}

export function ReleasesClient({
  initialReleases,
  initialNextCursor,
  initialHasMore,
  orgId,
  repos,
  login,
}: {
  initialReleases: ReleaseDto[];
  initialNextCursor: string | null;
  initialHasMore: boolean;
  orgId: string;
  repos: { id: string; full_name: string }[];
  login: string;
}) {
  const [releases, setReleases] = useState<ReleaseDto[]>(initialReleases);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [analyzing, setAnalyzing] = useState<string | null>(null);

  // Create release form state
  const [showCreate, setShowCreate] = useState(false);
  const [newTag, setNewTag] = useState("");
  const [newRepo, setNewRepo] = useState(repos[0]?.id ?? "");
  const [newBranch, setNewBranch] = useState("main");
  const [creating, setCreating] = useState(false);

  async function fetchReleases(cursor?: string) {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ limit: "50", orgId });
      if (cursor) params.set("cursor", cursor);
      const res = await fetch(`/dashboard/releases/api?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error?.message ?? `API ${res.status}`);
      }
      const body = await res.json();
      const data: ReleasesResult = body.data;
      if (cursor) {
        setReleases((prev) => [...prev, ...(data.items ?? [])]);
      } else {
        setReleases(data.items ?? []);
      }
      setNextCursor(data.next_cursor);
      setHasMore(data.has_more);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleAnalyze(releaseId: string) {
    setAnalyzing(releaseId);
    setError("");
    try {
      const res = await fetch("/dashboard/releases/api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "analyze", releaseId }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error?.message ?? `API ${res.status}`);
      }
      // Refresh the list after analysis
      await fetchReleases();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setAnalyzing(null);
    }
  }

  async function handleCreate() {
    if (!newTag.trim() || !newRepo) return;
    setCreating(true);
    setError("");
    try {
      const res = await fetch("/dashboard/releases/api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          orgId,
          payload: {
            repository_id: newRepo,
            version_tag: newTag.trim(),
            target_branch: newBranch.trim() || "main",
          },
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error?.message ?? `API ${res.status}`);
      }
      setShowCreate(false);
      setNewTag("");
      await fetchReleases();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setCreating(false);
    }
  }

  function statusStyle(status: string): { color: string; bg: string } {
    switch (status) {
      case "rolled_out":
        return { color: "#10b981", bg: "#ecfdf5" };
      case "in_progress":
        return { color: "#3b82f6", bg: "#eff6ff" };
      case "rolled_back":
        return { color: "#ef4444", bg: "#fef2f2" };
      case "cancelled":
        return { color: "#6b7280", bg: "#f9fafb" };
      case "planned":
      default:
        return { color: "#6b7280", bg: "#f3f4f6" };
    }
  }

  function recStyle(rec: string | null): { color: string; label: string } {
    switch (rec) {
      case "ready_to_release":
        return { color: "#10b981", label: "Ready" };
      case "release_with_caution":
        return { color: "#f59e0b", label: "Caution" };
      case "needs_fix_before_release":
        return { color: "#f97316", label: "Needs Fix" };
      case "release_blocker":
        return { color: "#ef4444", label: "Blocker" };
      default:
        return { color: "#6b7280", label: "—" };
    }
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
    <div style={{ marginTop: 24 }}>
      <section className="opsPanel">
        <div className="opsPanelHeader">
          <h2>Release Guard ({releases.length})</h2>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              className="secondaryAction smallAction"
              onClick={() => fetchReleases()}
              disabled={loading}
            >
              {loading ? "Loading..." : "Refresh"}
            </button>
            <button
              className="secondaryAction smallAction"
              onClick={() => setShowCreate(!showCreate)}
            >
              {showCreate ? "Cancel" : "+ New Release"}
            </button>
          </div>
        </div>

        {error && (
          <div
            className="notice"
            style={{
              borderColor: "#fecaca",
              background: "#fef2f2",
              color: "var(--danger)",
              marginTop: 12,
            }}
          >
            {error}
          </div>
        )}

        {showCreate && (
          <div style={{ marginTop: 12, padding: 16, background: "#f9fafb", borderRadius: 6, border: "1px solid #e5e7eb" }}>
            <h3 style={{ margin: "0 0 12px 0", fontSize: 14 }}>Create New Release</h3>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 4 }}>Version Tag</label>
                <input
                  type="text"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  placeholder="v1.0.0"
                  style={{ padding: "6px 10px", border: "1px solid #d1d5db", borderRadius: 4, fontSize: 13, width: 140 }}
                />
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 4 }}>Repository</label>
                <select
                  value={newRepo}
                  onChange={(e) => setNewRepo(e.target.value)}
                  style={{ padding: "6px 10px", border: "1px solid #d1d5db", borderRadius: 4, fontSize: 13, minWidth: 200 }}
                >
                  {repos.map((r) => (
                    <option key={r.id} value={r.id}>{r.full_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 4 }}>Branch</label>
                <input
                  type="text"
                  value={newBranch}
                  onChange={(e) => setNewBranch(e.target.value)}
                  placeholder="main"
                  style={{ padding: "6px 10px", border: "1px solid #d1d5db", borderRadius: 4, fontSize: 13, width: 100 }}
                />
              </div>
              <button
                onClick={handleCreate}
                disabled={creating || !newTag.trim()}
                style={{
                  padding: "6px 16px",
                  border: "1px solid var(--accent)",
                  borderRadius: 4,
                  background: "var(--accent)",
                  color: "white",
                  cursor: creating ? "wait" : "pointer",
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                {creating ? "Creating..." : "Create"}
              </button>
            </div>
          </div>
        )}

        {releases.length > 0 ? (
          <div className="opsTableWrap" style={{ marginTop: showCreate ? 12 : 0 }}>
            <table className="opsTable">
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Status</th>
                  <th>Recommendation</th>
                  <th>Type</th>
                  <th>Branch</th>
                  <th>PRs</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {releases.map((rel) => {
                  const st = statusStyle(rel.status);
                  const rec = recStyle(rel.release_recommendation);
                  return (
                    <tr key={rel.id}>
                      <td>
                        <strong>{rel.version_tag}</strong>
                      </td>
                      <td>
                        <span
                          style={{
                            color: st.color,
                            background: st.bg,
                            padding: "2px 8px",
                            borderRadius: 4,
                            fontSize: 12,
                            fontWeight: 600,
                          }}
                        >
                          {rel.status}
                        </span>
                      </td>
                      <td>
                        <span style={{ color: rec.color, fontWeight: 600, fontSize: 12 }}>
                          {rec.label}
                        </span>
                      </td>
                      <td>
                        <code style={{ fontSize: 12 }}>{rel.release_type}</code>
                      </td>
                      <td>
                        <code style={{ fontSize: 12 }}>{rel.target_branch}</code>
                      </td>
                      <td>
                        <span style={{ fontSize: 12 }}>
                          {Array.isArray(rel.included_pr_ids) ? rel.included_pr_ids.length : 0}
                        </span>
                      </td>
                      <td>
                        <small className="muted">
                          {rel.created_at ? new Date(rel.created_at).toLocaleDateString() : "—"}
                        </small>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: 4 }}>
                          <Link
                            href={`/dashboard/releases/${rel.id}`}
                            className="secondaryAction smallAction"
                            style={{ fontSize: 11, padding: "3px 6px" }}
                          >
                            Detail
                          </Link>
                          <button
                            onClick={() => handleAnalyze(rel.id)}
                            disabled={analyzing === rel.id}
                            style={{
                              fontSize: 11,
                              padding: "3px 6px",
                              border: "1px solid #3b82f6",
                              borderRadius: 4,
                              background: "#eff6ff",
                              color: "#3b82f6",
                              cursor: analyzing === rel.id ? "wait" : "pointer",
                              fontWeight: 600,
                            }}
                          >
                            {analyzing === rel.id ? "..." : "Analyze"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {hasMore && nextCursor && (
              <div style={{ padding: "12px 0", textAlign: "center" }}>
                <button
                  className="secondaryAction smallAction"
                  onClick={() => fetchReleases(nextCursor)}
                  disabled={loading}
                >
                  {loading ? "Loading..." : "Load More"}
                </button>
              </div>
            )}
          </div>
        ) : !loading ? (
          <div style={{ marginTop: 24, textAlign: "center" }}>
            <p className="muted" style={{ marginBottom: 12 }}>
              No releases yet. Create a release to start tracking deployment risk.
            </p>
            <button
              className="secondaryAction smallAction"
              onClick={() => setShowCreate(true)}
            >
              Create First Release
            </button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
