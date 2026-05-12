"use client";

import { useState, Fragment } from "react";
import type { AuditLogEntryDto } from "../dashboard-api";
import { buildExportUrl } from "../dashboard-api";

const ACTIONS = [
  "create",
  "update",
  "delete",
  "enable",
  "disable",
  "login",
  "logout",
  "invite",
  "remove",
  "review",
  "approve",
  "reject"
];

const RESOURCE_TYPES = [
  "organization",
  "repository",
  "rule",
  "memory",
  "member",
  "report",
  "webhook",
  "api_key",
  "setting"
];

export function AuditLogsClient({
  initialLogs,
  initialNextCursor,
  initialHasMore,
  orgId,
  login
}: {
  initialLogs: AuditLogEntryDto[];
  initialNextCursor: string | null;
  initialHasMore: boolean;
  orgId: string;
  login: string;
}) {
  const [logs, setLogs] = useState(initialLogs);
  const [nextCursor, setNextCursor] = useState(initialNextCursor);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [actionFilter, setActionFilter] = useState("");
  const [resourceTypeFilter, setResourceTypeFilter] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  async function fetchLogs(cursor?: string, append?: boolean) {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      params.set("orgId", orgId);
      params.set("limit", "50");
      if (actionFilter) params.set("action", actionFilter);
      if (resourceTypeFilter) params.set("resource_type", resourceTypeFilter);
      if (cursor) params.set("cursor", cursor);

      const res = await fetch(`/dashboard/audit-logs/api?${params.toString()}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? `API ${res.status}`);

      const data = body.data ?? body;
      if (append) {
        setLogs((prev) => [...prev, ...(data.items ?? [])]);
      } else {
        setLogs(data.items ?? []);
      }
      setNextCursor(data.next_cursor ?? null);
      setHasMore(data.has_more ?? false);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function applyFilters() {
    setLogs([]);
    setNextCursor(null);
    setHasMore(false);
    fetchLogs();
  }

  function loadMore() {
    if (nextCursor) {
      fetchLogs(nextCursor, true);
    }
  }

  function toggleExpand(id: string) {
    setExpandedId((prev) => (prev === id ? null : id));
  }

  return (
    <div style={{ marginTop: 24 }}>
      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h2>Filters</h2>
        </div>

        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 12 }}>
          <label>
            <strong>Action</strong>
            <select value={actionFilter} onChange={(e) => setActionFilter(e.target.value)}>
              <option value="">All</option>
              {ACTIONS.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </label>

          <label>
            <strong>Resource Type</strong>
            <select value={resourceTypeFilter} onChange={(e) => setResourceTypeFilter(e.target.value)}>
              <option value="">All</option>
              {RESOURCE_TYPES.map((rt) => (
                <option key={rt} value={rt}>{rt}</option>
              ))}
            </select>
          </label>

          <div style={{ display: "flex", alignItems: "flex-end", gap: 8 }}>
            <button className="primaryAction" onClick={applyFilters} disabled={loading}>
              {loading ? "Loading..." : "Filter"}
            </button>
            <button
              className="secondaryAction smallAction"
              onClick={() => {
                setActionFilter("");
                setResourceTypeFilter("");
              }}
            >
              Reset
            </button>
            <button
              className="secondaryAction smallAction"
              onClick={() => {
                const params = new URLSearchParams();
                params.set("format", "csv");
                if (actionFilter) params.set("action", actionFilter);
                if (resourceTypeFilter) params.set("resource_type", resourceTypeFilter);
                window.open(buildExportUrl(`/api/v1/orgs/${orgId}/audit-logs/export?${params.toString()}`, "csv"), "_blank");
              }}
            >
              Export CSV
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div
          className="notice"
          style={{
            borderColor: "#fecaca",
            background: "#fef2f2",
            color: "var(--danger)",
            marginTop: 12
          }}
        >
          {error}
        </div>
      )}

      <section className="opsPanel" style={{ marginTop: 16 }}>
        <div className="opsPanelHeader">
          <h2>Audit Entries ({logs.length})</h2>
          {hasMore && <span className="muted">More available</span>}
        </div>

        {logs.length > 0 ? (
          <div className="opsTableWrap">
            <table className="opsTable">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Resource Type</th>
                  <th>Resource ID</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => (
                  <Fragment key={log.id}>
                    <tr
                      style={{ cursor: "pointer" }}
                      onClick={() => toggleExpand(log.id)}
                    >
                      <td>
                        <small>{new Date(log.created_at).toLocaleString()}</small>
                      </td>
                      <td>
                        <span title={log.actor_user_id ?? undefined}>
                          {log.actor_user_id ?? log.actor_type}
                        </span>
                      </td>
                      <td>
                        <code>{log.action}</code>
                      </td>
                      <td>
                        <code>{log.resource_type}</code>
                      </td>
                      <td>
                        <code>{log.resource_id ?? "—"}</code>
                      </td>
                    </tr>
                    {expandedId === log.id && (
                      <tr>
                        <td colSpan={5} style={{ background: "var(--surface)", padding: 12 }}>
                          <div className="detailList">
                            <strong>Metadata</strong>
                            <pre
                              style={{
                                margin: "8px 0 0",
                                padding: 12,
                                background: "var(--bg)",
                                borderRadius: 6,
                                fontSize: 13,
                                overflow: "auto",
                                maxHeight: 300
                              }}
                            >
                              {JSON.stringify(log.metadata, null, 2)}
                            </pre>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">No audit log entries found.</p>
        )}

        {hasMore && (
          <div style={{ marginTop: 12, textAlign: "center" }}>
            <button className="secondaryAction" onClick={loadMore} disabled={loading}>
              {loading ? "Loading..." : "Load more"}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
