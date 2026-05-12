"use client";

import { useState, useCallback } from "react";
import type { AnalysisFindingDto, AnalysisReportDto } from "@shipguard/shared";
import { updateFindingStatus } from "../report-api";

/** 内联常量 — 避免从 @shipguard/shared 导入运行时值触发 Turbopack ESM/CJS 冲突 */
const FINDING_CATEGORIES = [
  "test_gap", "migration", "security", "performance",
  "compatibility", "maintainability", "requirement_mismatch",
  "dependency_risk", "prompt_injection", "unknown_risk"
] as const;

const FINDING_STATUSES = [
  "open", "acknowledged", "fixed", "dismissed", "false_positive"
] as const;

/** 状态 badge 颜色映射 */
const STATUS_STYLES: Record<string, string> = {
  open: "risk-low",
  acknowledged: "risk-medium",
  fixed: "risk-low",
  dismissed: "risk-medium",
  false_positive: "risk-medium"
};

const STATUS_LABELS: Record<string, string> = {
  open: "Open",
  acknowledged: "Acknowledged",
  fixed: "Fixed",
  dismissed: "Dismissed",
  false_positive: "False Positive"
};

/** 类别显示名称映射 */
const CATEGORY_LABELS: Record<string, string> = {
  test_gap: "Test Gap",
  migration: "Migration",
  security: "Security",
  performance: "Performance",
  compatibility: "Compatibility",
  maintainability: "Maintainability",
  requirement_mismatch: "Requirement Mismatch",
  dependency_risk: "Dependency Risk",
  prompt_injection: "Prompt Injection",
  unknown_risk: "Unknown Risk"
};

const SEVERITY_OPTIONS = ["", "low", "medium", "high", "critical"] as const;
const STATUS_OPTIONS = ["", ...FINDING_STATUSES] as const;

interface FindingsPanelProps {
  findings: AnalysisFindingDto[];
  reportId: string;
  onReportUpdate: (report: AnalysisReportDto) => void;
}

export function FindingsPanelClient({
  findings,
  reportId,
  onReportUpdate
}: FindingsPanelProps) {
  const [severityFilter, setSeverityFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [updatingIndex, setUpdatingIndex] = useState<number | null>(null);

  // 客户端过滤
  const filtered = findings.filter((f) => {
    if (severityFilter && f.severity !== severityFilter) return false;
    if (categoryFilter && (f as any).category !== categoryFilter) return false;
    if (statusFilter && f.status !== statusFilter) return false;
    return true;
  });

  const handleStatusChange = useCallback(
    async (findingIndex: number, newStatus: string) => {
      setUpdatingIndex(findingIndex);
      try {
        const updated = await updateFindingStatus(reportId, findingIndex, newStatus);
        onReportUpdate(updated);
      } catch (err) {
        console.error("Failed to update finding status:", err);
      } finally {
        setUpdatingIndex(null);
      }
    },
    [reportId, onReportUpdate]
  );

  const hasFilters = severityFilter || categoryFilter || statusFilter;

  return (
    <section>
      <h2>Findings</h2>

      {/* 过滤器控件 */}
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 12, alignItems: "center" }}>
        <select
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value)}
          style={{ fontSize: 13, padding: "4px 8px", borderRadius: 6, border: "1px solid var(--border)" }}
        >
          <option value="">All Severities</option>
          {SEVERITY_OPTIONS.filter((s) => s).map((s) => (
            <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>
          ))}
        </select>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          style={{ fontSize: 13, padding: "4px 8px", borderRadius: 6, border: "1px solid var(--border)" }}
        >
          <option value="">All Categories</option>
          {FINDING_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {CATEGORY_LABELS[cat] ?? cat}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={{ fontSize: 13, padding: "4px 8px", borderRadius: 6, border: "1px solid var(--border)" }}
        >
          <option value="">All Statuses</option>
          {STATUS_OPTIONS.filter((s) => s).map((s) => (
            <option key={s} value={s}>{STATUS_LABELS[s] ?? s}</option>
          ))}
        </select>

        {hasFilters && (
          <button
            onClick={() => {
              setSeverityFilter("");
              setCategoryFilter("");
              setStatusFilter("");
            }}
            style={{ fontSize: 12, color: "var(--muted)", background: "none", border: "none", cursor: "pointer", textDecoration: "underline" }}
          >
            Clear filters
          </button>
        )}

        <span style={{ fontSize: 12, color: "var(--muted)", marginLeft: "auto" }}>
          Showing {filtered.length} of {findings.length} findings
        </span>
      </div>

      {/* Findings 列表 */}
      {filtered.length > 0 ? (
        <div className="stack">
          {filtered.map((finding) => {
            // 通过 ID 匹配原始 index
            const originalIndex = findings.indexOf(finding);
            const status = finding.status ?? "open";
            const isUpdating = updatingIndex === originalIndex;

            return (
              <article className="findingItem" key={finding.id ?? `${finding.title}-${originalIndex}`}>
                <div className="itemHeader">
                  <strong>{finding.title}</strong>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    {/* 状态 badge */}
                    <span className={`riskBadge ${STATUS_STYLES[status] ?? "risk-medium"}`} style={{ fontSize: 11 }}>
                      {STATUS_LABELS[status] ?? status}
                    </span>
                    {(finding as any).category ? (
                      <span className={`categoryBadge cat-${(finding as any).category}`}>
                        {(finding as any).category}
                      </span>
                    ) : null}
                    <span>{finding.severity}</span>
                    {typeof (finding as any).confidence === "number" ? (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--muted)" }}>
                        <span className="confidenceBar">
                          <span className="confidenceBarFill" style={{ width: `${Math.round((finding as any).confidence * 100)}%` }} />
                        </span>
                        {Math.round((finding as any).confidence * 100)}%
                      </span>
                    ) : null}
                    {finding.id ? (
                      <code style={{ fontSize: 10, color: "var(--muted)", cursor: "pointer" }} title="Click to copy" onClick={() => navigator.clipboard?.writeText(finding.id)}>
                        {finding.id.slice(0, 16)}…
                      </code>
                    ) : null}
                  </div>
                </div>
                <p>{finding.description}</p>
                {finding.file_path ? (
                  <code className="inlineCode">{finding.file_path}</code>
                ) : null}
                {Array.isArray((finding as any).source_refs) && (finding as any).source_refs.length > 0 ? (
                  <div style={{ marginTop: 4 }}>
                    {(finding as any).source_refs.map((ref: any, ri: number) => (
                      <code key={ri} className="inlineCode" style={{ fontSize: 12, marginRight: 8 }}>
                        {ref.path}{ref.start_line != null ? `:${ref.start_line}${ref.end_line != null ? `-${ref.end_line}` : ""}` : ""}
                      </code>
                    ))}
                  </div>
                ) : null}
                {finding.recommendation ? (
                  <p className="muted">{finding.recommendation}</p>
                ) : null}

                {/* 状态操作按钮 */}
                <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                  {status === "open" && (
                    <>
                      <button
                        className="secondaryAction smallAction"
                        disabled={isUpdating}
                        onClick={() => handleStatusChange(originalIndex, "acknowledged")}
                      >
                        {isUpdating ? "..." : "Acknowledge"}
                      </button>
                      <button
                        className="secondaryAction smallAction"
                        disabled={isUpdating}
                        onClick={() => handleStatusChange(originalIndex, "dismissed")}
                      >
                        {isUpdating ? "..." : "Dismiss"}
                      </button>
                    </>
                  )}
                  {status === "acknowledged" && (
                    <>
                      <button
                        className="secondaryAction smallAction"
                        disabled={isUpdating}
                        onClick={() => handleStatusChange(originalIndex, "fixed")}
                      >
                        {isUpdating ? "..." : "Mark Fixed"}
                      </button>
                      <button
                        className="secondaryAction smallAction"
                        disabled={isUpdating}
                        onClick={() => handleStatusChange(originalIndex, "dismissed")}
                      >
                        {isUpdating ? "..." : "Dismiss"}
                      </button>
                    </>
                  )}
                  {(status === "dismissed" || status === "fixed" || status === "false_positive") && (
                    <button
                      className="secondaryAction smallAction"
                      disabled={isUpdating}
                      onClick={() => handleStatusChange(originalIndex, "acknowledged")}
                    >
                      {isUpdating ? "..." : "Reopen"}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <p className="muted">
          {findings.length > 0 ? "No findings match the current filters." : "No findings were reported."}
        </p>
      )}
    </section>
  );
}
