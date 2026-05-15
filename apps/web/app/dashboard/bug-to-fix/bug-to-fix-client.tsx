"use client";

import { useState, useEffect } from "react";
import type { OrgDto, AgentTaskDto } from "../dashboard-api";

interface TasksResponse {
  data: { items: AgentTaskDto[]; next_cursor: string | null; has_more: boolean };
}

const statusLabels: Record<string, string> = {
  pending: "等待中",
  queued: "排队中",
  running: "运行中",
  waiting_arbitration: "等待仲裁",
  arbitration_complete: "仲裁完成",
  completed: "已完成",
  approved: "已审批",
  rejected: "已拒绝",
  cancelled: "已取消",
  failed: "失败"
};

function statusClass(status: string): string {
  if (status === "completed" || status === "approved") return "risk-low";
  if (status === "failed" || status === "rejected" || status === "cancelled") return "risk-critical";
  if (status === "running" || status === "waiting_arbitration") return "risk-medium";
  return "";
}

export function BugToFixClient({ orgs, login }: { orgs: OrgDto[]; login: string }) {
  const [selectedOrgId, setSelectedOrgId] = useState<string>(orgs[0]?.id ?? "");
  const [tasks, setTasks] = useState<AgentTaskDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadTasks = (orgId: string) => {
    if (!orgId) return;
    setLoading(true);
    setError("");
    setTasks([]);
    fetch(`/dashboard/bug-to-fix/api?orgId=${encodeURIComponent(orgId)}&limit=50`)
      .then((res) => {
        if (!res.ok) throw new Error(`API ${res.status}`);
        return res.json();
      })
      .then((json: TasksResponse) => {
        /* 过滤 bug_to_fix 类型 */
        const items = (json.data?.items ?? []).filter((t) => t.task_type === "bug_to_fix");
        setTasks(items);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "加载失败"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadTasks(selectedOrgId);
  }, [selectedOrgId]);

  if (orgs.length === 0) {
    return (
      <div className="opsPanel" style={{ marginTop: 24 }}>
        <div style={{ padding: 40, textAlign: "center" }}>
          <h2>未找到组织</h2>
          <p className="muted">请先安装 ShipGuard GitHub App。</p>
        </div>
      </div>
    );
  }

  return (
    <div style={{ marginTop: 24 }}>
      {/* 组织选择器 */}
      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h2>Bug 修复任务</h2>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="muted">组织:</span>
            <select
              className="inlineSelect"
              value={selectedOrgId}
              onChange={(e) => setSelectedOrgId(e.target.value)}
            >
              {orgs.map((org) => (
                <option key={org.id} value={org.id}>{org.name}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div className="notice" style={{ marginTop: 16, borderColor: "#fecaca", background: "#fef2f2", color: "var(--danger)" }}>
          {error}
        </div>
      )}

      {loading && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 40, textAlign: "center" }}>
            <p className="muted">加载中...</p>
          </div>
        </div>
      )}

      {/* Bug-to-Fix 任务表格 */}
      {!loading && tasks.length > 0 && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div className="opsPanelHeader">
            <h2>Bug 修复运行记录 ({tasks.length})</h2>
          </div>
          <div className="opsTableWrap">
            <table className="opsTable">
              <thead>
                <tr>
                  <th>任务 ID</th>
                  <th>状态</th>
                  <th>指令预览</th>
                  <th>服务商</th>
                  <th>创建时间</th>
                  <th>更新时间</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((task) => (
                  <tr key={task.id}>
                    <td>
                      <code style={{ fontSize: 12 }}>{task.id}</code>
                    </td>
                    <td>
                      <span className={`riskBadge ${statusClass(task.status)}`}>
                        {statusLabels[task.status] ?? task.status}
                      </span>
                    </td>
                    <td>
                      <small style={{ maxWidth: 300, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {task.instructions.length > 80 ? task.instructions.slice(0, 80) + "..." : task.instructions}
                      </small>
                    </td>
                    <td>{task.provider}</td>
                    <td className="muted">{task.created_at ? new Date(task.created_at).toLocaleString() : "-"}</td>
                    <td className="muted">{task.updated_at ? new Date(task.updated_at).toLocaleString() : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!loading && tasks.length === 0 && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 40, textAlign: "center" }}>
            <p className="muted">暂无 Bug 修复任务。请确保已创建 bug_to_fix 类型的 Agent 任务。</p>
          </div>
        </div>
      )}
    </div>
  );
}
