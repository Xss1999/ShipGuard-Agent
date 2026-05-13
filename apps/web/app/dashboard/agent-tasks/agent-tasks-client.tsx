"use client";

import { useState } from "react";

interface AgentTaskDto {
  id: string;
  provider: string;
  status: string;
  task_type: string;
  report_id: string;
  repository_id: string;
  pull_request_id: string;
  head_sha: string | null;
  source: Record<string, unknown>;
  instructions: string;
  patch: {
    id: string;
    changed_files: string[];
    explanation: string;
    confidence: number | null;
    patch: string;
  } | null;
  verification: {
    id: string;
    status: string;
    steps: { name: string; status: string; message: string | null }[];
  } | null;
  error_code: string | null;
  error_message: string | null;
  approved_at: string | null;
  rejected_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}

interface AgentTasksResult {
  items: AgentTaskDto[];
  next_cursor: string | null;
  has_more: boolean;
}

export function AgentTasksClient({
  initialTasks,
  initialNextCursor,
  initialHasMore,
  orgId,
  login,
  gid,
}: {
  initialTasks: AgentTaskDto[];
  initialNextCursor: string | null;
  initialHasMore: boolean;
  orgId: string;
  login: string;
  gid: number;
}) {
  const [tasks, setTasks] = useState<AgentTaskDto[]>(initialTasks);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  async function fetchTasks(cursor?: string) {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ limit: "50" });
      if (cursor) params.set("cursor", cursor);

      // 通过 Next.js route handler 代理请求（携带认证信息）
      params.set("orgId", orgId);
      const res = await fetch(`/dashboard/agent-tasks/api?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error?.message ?? `API ${res.status}`);
      }
      const body = await res.json();
      const data: AgentTasksResult = body.data;
      if (cursor) {
        // 追加分页数据
        setTasks((prev) => [...prev, ...(data.items ?? [])]);
      } else {
        setTasks(data.items ?? []);
      }
      setNextCursor(data.next_cursor);
      setHasMore(data.has_more);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleAction(taskId: string, action: "approve" | "reject") {
    const confirmMsg =
      action === "approve"
        ? "确认审批此 patch？审批后将可用于创建 Draft PR"
        : "确认拒绝此 agent task？";
    if (!confirm(confirmMsg)) return;

    const prev = tasks.find((t) => t.id === taskId);
    if (!prev) return;

    // 乐观更新
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? { ...t, status: action === "approve" ? "approved" : "rejected" }
          : t
      )
    );

    try {
      const res = await fetch("/dashboard/agent-tasks/api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId, action }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error ?? `API ${res.status}`);
      }
    } catch (err: any) {
      // 失败时回滚状态
      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, status: prev.status } : t))
      );
      setError(err.message);
    }
  }

  async function handleDraftPR(taskId: string) {
    if (!confirm("确认为此 approved task 创建 GitHub Draft PR？")) return;
    try {
      const res = await fetch("/dashboard/agent-tasks/api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId, action: "draft-pr" }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error ?? `API ${res.status}`);
      }
      alert(`Draft PR 创建成功！#${data.data?.draft_pr?.pr_number ?? ""} ${data.data?.draft_pr?.pr_url ?? ""}`);
    } catch (err: any) {
      setError(err.message);
    }
  }

  function statusColor(status: string): string {
    switch (status) {
      case "completed":
        return "var(--accent)";
      case "running":
        return "#3b82f6";
      case "queued":
        return "#f59e0b";
      case "failed":
      case "verification_failed":
        return "var(--danger)";
      case "approved":
        return "#10b981";
      case "rejected":
      case "cancelled":
        return "var(--muted, #999)";
      default:
        return "var(--muted, #999)";
    }
  }

  return (
    <div style={{ marginTop: 24 }}>
      <section className="opsPanel">
        <div className="opsPanelHeader">
          <h2>Agent Tasks ({tasks.length})</h2>
          <button
            className="secondaryAction smallAction"
            onClick={() => fetchTasks()}
            disabled={loading}
          >
            {loading ? "Loading..." : "Refresh"}
          </button>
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

        {tasks.length > 0 ? (
          <div className="opsTableWrap">
            <table className="opsTable">
              <thead>
                <tr>
                  <th></th>
                  <th>ID</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Patch</th>
                  <th>Verification</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((task) => (
                  <>
                    <tr key={task.id}>
                      <td>
                        <button
                          onClick={() =>
                            setExpandedId(expandedId === task.id ? null : task.id)
                          }
                          style={{
                            background: "none",
                            border: "none",
                            cursor: "pointer",
                            fontSize: 12,
                            color: "var(--muted, #999)",
                            padding: "2px 4px",
                          }}
                          title="展开详情"
                        >
                          {expandedId === task.id ? "▼" : "▶"}
                        </button>
                      </td>
                      <td>
                        <code title={task.id}>{task.id.slice(0, 20)}...</code>
                      </td>
                      <td>
                        <code>{task.task_type}</code>
                      </td>
                      <td>
                        <span style={{ color: statusColor(task.status), fontWeight: 600 }}>
                          {task.status}
                        </span>
                      </td>
                      <td>
                        {task.patch ? (
                          <span style={{ color: "var(--accent)" }}>
                            {task.patch.changed_files?.length ?? 0} files, conf=
                            {task.patch.confidence ?? "N/A"}
                          </span>
                        ) : (
                          <span className="muted">&mdash;</span>
                        )}
                      </td>
                      <td>
                        {task.verification ? (
                          <span style={{ color: statusColor(task.verification.status) }}>
                            {task.verification.status} (
                            {task.verification.steps?.filter((s) => s.status === "passed").length ?? 0}
                            /{task.verification.steps?.length ?? 0})
                          </span>
                        ) : (
                          <span className="muted">&mdash;</span>
                        )}
                      </td>
                      <td>
                        <small className="muted">
                          {task.created_at
                            ? new Date(task.created_at).toLocaleString()
                            : "\u2014"}
                        </small>
                      </td>
                      <td>
                        {task.status === "completed" && (
                          <span style={{ display: "inline-flex", gap: 4 }}>
                            <button
                              onClick={() => handleAction(task.id, "approve")}
                              style={{
                                fontSize: 12,
                                padding: "4px 8px",
                                border: "1px solid #10b981",
                                borderRadius: 4,
                                background: "#ecfdf5",
                                color: "#10b981",
                                cursor: "pointer",
                                fontWeight: 600,
                              }}
                            >
                              Approve
                            </button>
                            <button
                              onClick={() => handleAction(task.id, "reject")}
                              style={{
                                fontSize: 12,
                                padding: "4px 8px",
                                border: "1px solid #ef4444",
                                borderRadius: 4,
                                background: "#fef2f2",
                                color: "#ef4444",
                                cursor: "pointer",
                                fontWeight: 600,
                              }}
                            >
                              Reject
                            </button>
                          </span>
                        )}
                        {task.status === "verification_failed" && (
                          <button
                            onClick={() => handleAction(task.id, "reject")}
                            style={{
                              fontSize: 12,
                              padding: "4px 8px",
                              border: "1px solid #ef4444",
                              borderRadius: 4,
                              background: "#fef2f2",
                              color: "#ef4444",
                              cursor: "pointer",
                              fontWeight: 600,
                            }}
                          >
                            Reject
                          </button>
                        )}
                        {task.status === "approved" && (
                          <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                            <span style={{ fontSize: 12, color: "#10b981", fontWeight: 600 }}>
                              ✓ Approved
                            </span>
                            <button
                              onClick={() => handleDraftPR(task.id)}
                              style={{
                                fontSize: 12,
                                padding: "4px 8px",
                                border: "1px solid #3b82f6",
                                borderRadius: 4,
                                background: "#eff6ff",
                                color: "#3b82f6",
                                cursor: "pointer",
                                fontWeight: 600,
                              }}
                            >
                              Create Draft PR
                            </button>
                          </span>
                        )}
                        {task.status === "rejected" && (
                          <span style={{ fontSize: 12, color: "var(--muted, #999)", fontWeight: 600 }}>
                            ✗ Rejected
                          </span>
                        )}
                        {!["completed", "verification_failed", "approved", "rejected"].includes(
                          task.status
                        ) && <span className="muted">&mdash;</span>}
                      </td>
                    </tr>
                    {expandedId === task.id && (task.patch || task.verification) && (
                      <tr key={`${task.id}-detail`}>
                        <td colSpan={8} style={{ padding: 0 }}>
                          <div
                            style={{
                              background: "var(--bg-elevated, #f9fafb)",
                              padding: "12px 16px",
                              borderTop: "1px solid var(--border, #e5e7eb)",
                            }}
                          >
                            {task.patch && (
                              <div style={{ marginBottom: 12 }}>
                                <h4 style={{ margin: "0 0 8px 0", fontSize: 13 }}>
                                  Patch 详情
                                </h4>
                                {task.patch.explanation && (
                                  <p style={{ margin: "0 0 8px 0", fontSize: 13, color: "#374151" }}>
                                    {task.patch.explanation}
                                  </p>
                                )}
                                {task.patch.changed_files && task.patch.changed_files.length > 0 && (
                                  <div style={{ marginBottom: 8 }}>
                                    <small style={{ fontWeight: 600 }}>变更文件:</small>
                                    <ul style={{ margin: "4px 0", paddingLeft: 20, fontSize: 12 }}>
                                      {task.patch.changed_files.map((f, i) => (
                                        <li key={i}>
                                          <code>{f}</code>
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                                {task.patch.patch && (
                                  <pre
                                    style={{
                                      fontSize: 11,
                                      maxHeight: 300,
                                      overflow: "auto",
                                      background: "#1e293b",
                                      color: "#e2e8f0",
                                      padding: 12,
                                      borderRadius: 4,
                                      whiteSpace: "pre-wrap",
                                      wordBreak: "break-all",
                                    }}
                                  >
                                    {task.patch.patch}
                                  </pre>
                                )}
                              </div>
                            )}
                            {task.verification && (
                              <div>
                                <h4 style={{ margin: "0 0 8px 0", fontSize: 13 }}>
                                  验证步骤
                                </h4>
                                <table style={{ fontSize: 12, width: "100%", borderCollapse: "collapse" }}>
                                  <thead>
                                    <tr>
                                      <th style={{ textAlign: "left", padding: "4px 8px", borderBottom: "1px solid #e5e7eb" }}>步骤</th>
                                      <th style={{ textAlign: "left", padding: "4px 8px", borderBottom: "1px solid #e5e7eb" }}>状态</th>
                                      <th style={{ textAlign: "left", padding: "4px 8px", borderBottom: "1px solid #e5e7eb" }}>消息</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {task.verification.steps?.map((step, i) => (
                                      <tr key={i}>
                                        <td style={{ padding: "4px 8px" }}>{step.name}</td>
                                        <td style={{ padding: "4px 8px", color: statusColor(step.status) }}>
                                          {step.status}
                                        </td>
                                        <td style={{ padding: "4px 8px", color: "var(--muted, #999)" }}>
                                          {step.message ?? "—"}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </>
                ))}
              </tbody>
            </table>
            {hasMore && nextCursor && (
              <div style={{ padding: "12px 0", textAlign: "center" }}>
                <button
                  className="secondaryAction smallAction"
                  onClick={() => fetchTasks(nextCursor)}
                  disabled={loading}
                >
                  {loading ? "Loading..." : "Load More"}
                </button>
              </div>
            )}
          </div>
        ) : !loading ? (
          <p className="muted" style={{ marginTop: 12 }}>
            No agent tasks found. Agent tasks are created when a user requests an
            automated fix from a report finding.
          </p>
        ) : null}
      </section>
    </div>
  );
}
