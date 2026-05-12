"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import Link from "next/link";
import type { RepoDto, ReportListItemDto, ReportListResultDto } from "../dashboard-api";
import { buildExportUrl } from "../dashboard-api";

const RISK_LEVELS = ["low", "medium", "high", "critical"];
const RECOMMENDATIONS = [
  { value: "safe_to_merge", label: "Safe to Merge" },
  { value: "merge_with_caution", label: "Merge with Caution" },
  { value: "needs_fix", label: "Needs Fix" },
  { value: "blocker", label: "Blocker" }
];
const FINDING_SEVERITIES = ["low", "medium", "high", "critical"];

export function ReportsClient({
  orgId,
  repos,
  initialReports,
  initialFilters,
  login,
  gid
}: {
  orgId: string;
  repos: RepoDto[];
  initialReports: ReportListResultDto;
  initialFilters: Record<string, string | undefined>;
  login: string;
  gid: number;
}) {
  const [reports, setReports] = useState<ReportListItemDto[]>(initialReports.items);
  const [nextCursor, setNextCursor] = useState<string | null>(initialReports.next_cursor);
  const [hasMore, setHasMore] = useState(initialReports.has_more);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [riskLevel, setRiskLevel] = useState(initialFilters.risk_level ?? "");
  const [repoId, setRepoId] = useState(initialFilters.repository_id ?? "");
  const [recommendation, setRecommendation] = useState(initialFilters.recommendation ?? "");
  const [findingSeverity, setFindingSeverity] = useState(initialFilters.finding_severity ?? "");
  const [search, setSearch] = useState(initialFilters.search ?? "");
  const [sort, setSort] = useState(initialFilters.sort ?? "newest");
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);

  // 点击外部关闭导出下拉
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    }
    if (exportOpen) document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [exportOpen]);

  const buildUrl = useCallback(
    (cursor?: string) => {
      const params = new URLSearchParams();
      params.set("limit", "20");
      if (riskLevel) params.set("risk_level", riskLevel);
      if (repoId) params.set("repository_id", repoId);
      if (recommendation) params.set("recommendation", recommendation);
      if (findingSeverity) params.set("finding_severity", findingSeverity);
      if (sort !== "newest") params.set("sort", sort);
      if (cursor) params.set("cursor", cursor);
      return `/api/v1/orgs/${orgId}/reports?${params.toString()}`;
    },
    [orgId, riskLevel, repoId, recommendation, findingSeverity, sort]
  );

  const doFetch = useCallback(
    async (cursor?: string, append?: boolean) => {
      setLoading(true);
      setError("");
      try {
        const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001";
        const internalUrl =
          process.env.SHIPGUARD_API_INTERNAL_URL ?? process.env.SHIPGUARD_API_BASE_URL ?? baseUrl;
        const token = process.env.NEXT_PUBLIC_SHIPGUARD_INTERNAL_API_TOKEN;

        const url = `${internalUrl.replace(/\/+$/, "")}${buildUrl(cursor)}`;
        const userId = gid != null ? stableUserId("github", gid) : login;

        const res = await fetch(url, {
          headers: {
            "X-ShipGuard-Internal-Token": token ?? "",
            "x-shipguard-user-id": userId
          },
          cache: "no-store"
        });
        if (!res.ok) {
          const body = await res.json().catch(() => null);
          throw new Error(body?.error?.message ?? `API ${res.status}`);
        }
        const body = await res.json();
        const data: ReportListResultDto = body.data;
        if (append) {
          setReports((prev) => [...prev, ...data.items]);
        } else {
          setReports(data.items);
        }
        setNextCursor(data.next_cursor);
        setHasMore(data.has_more);
      } catch (err: any) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    },
    [buildUrl, gid, login]
  );

  function applyFilters() {
    setReports([]);
    setNextCursor(null);
    setHasMore(false);
    doFetch();
  }

  function loadMore() {
    if (nextCursor) {
      doFetch(nextCursor, true);
    }
  }

  function resetFilters() {
    setRiskLevel("");
    setRepoId("");
    setRecommendation("");
    setFindingSeverity("");
    setSearch("");
    setSort("newest");
  }

  const activeFilterCount = [riskLevel, repoId, recommendation, findingSeverity, search].filter(
    Boolean
  ).length;

  return (
    <div style={{ marginTop: 24 }}>
      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h2>Filters</h2>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {activeFilterCount > 0 && (
              <span className="muted">{activeFilterCount} active</span>
            )}
            <div ref={exportRef} style={{ position: "relative" }}>
              <button
                className="secondaryAction smallAction"
                onClick={() => setExportOpen((p) => !p)}
              >
                Export
              </button>
              {exportOpen && (
                <div
                  style={{
                    position: "absolute",
                    right: 0,
                    top: "100%",
                    marginTop: 4,
                    background: "var(--surface)",
                    border: "1px solid var(--border)",
                    borderRadius: 6,
                    boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
                    zIndex: 50,
                    minWidth: 140
                  }}
                >
                  <button
                    style={{
                      display: "block",
                      width: "100%",
                      padding: "8px 14px",
                      border: "none",
                      background: "none",
                      cursor: "pointer",
                      textAlign: "left",
                      fontSize: 14
                    }}
                    onClick={() => {
                      setExportOpen(false);
                      window.open(buildExportUrl(`/api/v1/orgs/${orgId}/reports/export`, "csv"), "_blank");
                    }}
                  >
                    Export CSV
                  </button>
                  <button
                    style={{
                      display: "block",
                      width: "100%",
                      padding: "8px 14px",
                      border: "none",
                      background: "none",
                      cursor: "pointer",
                      textAlign: "left",
                      fontSize: 14
                    }}
                    onClick={() => {
                      setExportOpen(false);
                      window.open(buildExportUrl(`/api/v1/orgs/${orgId}/reports/export`, "json"), "_blank");
                    }}
                  >
                    Export JSON
                  </button>
                </div>
              )}
            </div>
            <button className="secondaryAction smallAction" onClick={resetFilters}>
              Reset
            </button>
          </div>
        </div>

        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 12 }}>
          <label>
            <strong>Risk</strong>
            <select value={riskLevel} onChange={(e) => setRiskLevel(e.target.value)}>
              <option value="">All</option>
              {RISK_LEVELS.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </label>

          <label>
            <strong>Repo</strong>
            <select value={repoId} onChange={(e) => setRepoId(e.target.value)}>
              <option value="">All</option>
              {repos.map((r) => (
                <option key={r.id} value={r.id}>{r.full_name}</option>
              ))}
            </select>
          </label>

          <label>
            <strong>Recommendation</strong>
            <select value={recommendation} onChange={(e) => setRecommendation(e.target.value)}>
              <option value="">All</option>
              {RECOMMENDATIONS.map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </select>
          </label>

          <label>
            <strong>Finding Severity</strong>
            <select
              value={findingSeverity}
              onChange={(e) => setFindingSeverity(e.target.value)}
            >
              <option value="">All</option>
              {FINDING_SEVERITIES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>

          <label>
            <strong>Sort</strong>
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="newest">Newest first</option>
              <option value="risk">Highest risk first</option>
            </select>
          </label>
        </div>

        <div style={{ display: "flex", gap: 12, marginTop: 12 }}>
          <input
            type="text"
            placeholder="Search by PR title..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: 1, padding: "6px 10px" }}
            onKeyDown={(e) => {
              if (e.key === "Enter") applyFilters();
            }}
          />
          <button className="primaryAction" onClick={applyFilters} disabled={loading}>
            {loading ? "Loading..." : "Apply"}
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
            marginTop: 12
          }}
        >
          {error}
        </div>
      )}

      <section className="opsPanel" style={{ marginTop: 16 }}>
        <div className="opsPanelHeader">
          <h2>Reports ({reports.length})</h2>
          {hasMore && <span className="muted">More available</span>}
        </div>

        {reports.length > 0 ? (
          <div className="opsTableWrap">
            <table className="opsTable">
              <thead>
                <tr>
                  <th>PR</th>
                  <th>Repo</th>
                  <th>Risk</th>
                  <th>Recommendation</th>
                  <th>Findings</th>
                  <th>Feedback</th>
                  <th>Generated</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((report) => (
                  <tr key={report.id}>
                    <td>
                      <Link href={`/reports/${report.id}`}>
                        <strong>
                          {report.pull_request_number
                            ? `#${report.pull_request_number}`
                            : "—"}
                        </strong>
                      </Link>
                      <span style={{ marginLeft: 8 }}>
                        {report.pull_request_title
                          ? report.pull_request_title.length > 40
                            ? `${report.pull_request_title.slice(0, 40)}...`
                            : report.pull_request_title
                          : "—"}
                      </span>
                    </td>
                    <td>
                      <code>{report.repository_full_name ?? "—"}</code>
                    </td>
                    <td>
                      <span className={`riskBadge risk-${report.risk_level}`}>
                        {report.risk_level}
                      </span>
                    </td>
                    <td>{formatRec(report.recommendation)}</td>
                    <td>{report.finding_count}</td>
                    <td>
                      {report.has_feedback ? (
                        <span style={{ color: "var(--accent)" }}>Reviewed</span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>
                      <small className="muted">
                        {report.generated_at
                          ? new Date(report.generated_at).toLocaleDateString()
                          : "—"}
                      </small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">No reports found matching your filters.</p>
        )}

        {hasMore && (
          <div style={{ marginTop: 12, textAlign: "center" }}>
            <button
              className="secondaryAction"
              onClick={loadMore}
              disabled={loading}
            >
              {loading ? "Loading..." : "Load more"}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

function formatRec(rec: string): string {
  return rec
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function stableUserId(provider: string, providerUserId: string | number): string {
  const normalized = String(providerUserId)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `user_${provider}_${normalized || "unknown"}`;
}
