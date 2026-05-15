"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import type {
  OrgDto,
  EnvironmentDto,
  RollbackEventDto,
  PromotionDto,
  DeliveryWorkflowDto
} from "../dashboard-api";

/* 状态标签映射 */
const statusLabels: Record<string, string> = {
  healthy: "健康",
  ready: "就绪",
  deploying: "部署中",
  failed: "失败",
  unhealthy: "异常",
  pending: "等待中",
  running: "运行中",
  completed: "已完成",
  cancelled: "已取消"
};

function statusBadge(status: string): string {
  if (status === "healthy" || status === "ready" || status === "completed") return "risk-low";
  if (status === "deploying" || status === "running" || status === "pending") return "risk-medium";
  return "risk-high";
}

function promotionStatusBadge(status: string): { className: string; label: string } {
  if (status === "completed") return { className: "risk-low", label: "已完成" };
  if (status === "running") return { className: "risk-medium", label: "进行中" };
  if (status === "failed") return { className: "risk-high", label: "失败" };
  return { className: "risk-medium", label: statusLabels[status] ?? status };
}

function severityBadge(severity: string): { className: string; label: string } {
  if (severity === "critical") return { className: "risk-high", label: "严重" };
  if (severity === "high") return { className: "risk-high", label: "高" };
  if (severity === "medium") return { className: "risk-medium", label: "中" };
  return { className: "risk-low", label: severity };
}

export function AutopilotDashboardClient({ orgs, login }: { orgs: OrgDto[]; login: string }) {
  const [selectedOrgId, setSelectedOrgId] = useState<string>(orgs[0]?.id ?? "");
  const [environments, setEnvironments] = useState<EnvironmentDto[]>([]);
  const [rollbacks, setRollbacks] = useState<RollbackEventDto[]>([]);
  const [promotions, setPromotions] = useState<PromotionDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  /* 通过 API 路由代理请求后端数据 */
  async function apiProxy<T>(action: string, orgId: string, extra?: Record<string, string>): Promise<T> {
    const params = new URLSearchParams({ action, orgId, ...extra });
    const res = await fetch(`/dashboard/autopilot/api?${params}`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? "请求失败");
    return json.data ?? json;
  }

  /* 根据选中的组织加载全部数据 */
  const loadData = (orgId: string) => {
    if (!orgId) return;
    setLoading(true);
    setError("");
    setEnvironments([]);
    setRollbacks([]);
    setPromotions([]);

    Promise.all([
      apiProxy<EnvironmentDto[]>("environments", orgId)
        .then((d) => setEnvironments(Array.isArray(d) ? d : []))
        .catch((e) => setError(e instanceof Error ? e.message : "加载环境数据失败")),
      apiProxy<RollbackEventDto[]>("rollbacks", orgId)
        .then((d) => setRollbacks(Array.isArray(d) ? d : (d as any)?.items ?? []))
        .catch(() => null),
      apiProxy<PromotionDto[]>("promotions", orgId)
        .then((d) => setPromotions(Array.isArray(d) ? d : (d as any)?.items ?? []))
        .catch(() => null)
    ]).finally(() => setLoading(false));
  };

  useEffect(() => {
    loadData(selectedOrgId);
  }, [selectedOrgId]);

  /* 格式化日期 */
  const fmtDate = (ts: string | null | undefined): string => {
    if (!ts) return "—";
    return new Date(ts).toLocaleString();
  };

  /* 截断 ID 用于展示 */
  const shortId = (id: string): string => (id.length > 8 ? id.slice(0, 8) : id);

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
      {orgs.length > 1 && (
        <div className="opsPanel">
          <div className="opsPanelHeader">
            <h2>自动驾驶面板</h2>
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
      )}

      {/* 错误提示 */}
      {error && (
        <div
          className="notice"
          style={{ marginTop: 16, borderColor: "#fecaca", background: "#fef2f2", color: "var(--danger)" }}
        >
          {error}
        </div>
      )}

      {/* 加载状态 */}
      {loading && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 40, textAlign: "center" }}>
            <p className="muted">加载中...</p>
          </div>
        </div>
      )}

      {/* 环境面板 */}
      {!loading && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div className="opsPanelHeader">
            <h2>环境 ({environments.length})</h2>
          </div>
          {environments.length === 0 ? (
            <div style={{ padding: 24, textAlign: "center" }}>
              <p className="muted">暂无环境数据。</p>
            </div>
          ) : (
            <div className="opsTableWrap">
              <table className="opsTable">
                <thead>
                  <tr>
                    <th>环境</th>
                    <th>类型</th>
                    <th>版本</th>
                    <th>状态</th>
                    <th>最近测试</th>
                    <th>最近部署</th>
                  </tr>
                </thead>
                <tbody>
                  {environments.map((env) => (
                    <tr key={env.id}>
                      <td><strong>{env.name}</strong></td>
                      <td className="muted">{env.type}</td>
                      <td><code>{env.current_version ?? "—"}</code></td>
                      <td>
                        <span className={`riskBadge ${statusBadge(env.status)}`}>
                          {statusLabels[env.status] ?? env.status}
                        </span>
                      </td>
                      <td>
                        {env.last_test_result ? (
                          <span className={`riskBadge ${env.last_test_result.passed ? "risk-low" : "risk-high"}`}>
                            {env.last_test_result.passed ? "通过" : "失败"} ({env.last_test_result.passed_tests}/{env.last_test_result.total_tests})
                          </span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td className="muted">{fmtDate(env.last_deployed_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 推进历史面板 */}
      {!loading && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div className="opsPanelHeader">
            <h2>推进历史 ({promotions.length})</h2>
          </div>
          {promotions.length === 0 ? (
            <div style={{ padding: 24, textAlign: "center" }}>
              <p className="muted">暂无推进记录。</p>
            </div>
          ) : (
            <div className="opsTableWrap">
              <table className="opsTable">
                <thead>
                  <tr>
                    <th>来源环境</th>
                    <th>目标环境</th>
                    <th>版本</th>
                    <th>状态</th>
                    <th>开始时间</th>
                    <th>完成时间</th>
                  </tr>
                </thead>
                <tbody>
                  {promotions.map((p) => {
                    const badge = promotionStatusBadge(p.status);
                    return (
                      <tr key={p.id}>
                        <td>{p.from_environment}</td>
                        <td>{p.to_environment}</td>
                        <td><code>{p.version}</code></td>
                        <td>
                          <span className={`riskBadge ${badge.className}`}>
                            {badge.label}
                          </span>
                        </td>
                        <td className="muted">{fmtDate(p.started_at)}</td>
                        <td className="muted">{fmtDate(p.completed_at)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 回滚事件面板 */}
      {!loading && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div className="opsPanelHeader">
            <h2>最近回滚 ({rollbacks.length})</h2>
          </div>
          {rollbacks.length === 0 ? (
            <div style={{ padding: 24, textAlign: "center" }}>
              <p className="muted">暂无回滚记录。</p>
            </div>
          ) : (
            <div className="opsTableWrap">
              <table className="opsTable">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>工作流</th>
                    <th>严重程度</th>
                    <th>结果</th>
                    <th>时间</th>
                  </tr>
                </thead>
                <tbody>
                  {rollbacks.map((r) => {
                    const sev = severityBadge(r.severity);
                    return (
                      <tr key={r.id}>
                        <td><code>{shortId(r.id)}</code></td>
                        <td><code>{shortId(r.workflow_id)}</code></td>
                        <td>
                          <span className={`riskBadge ${sev.className}`}>{sev.label}</span>
                        </td>
                        <td>{r.result}</td>
                        <td className="muted">{fmtDate(r.created_at)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 快速链接 */}
      {!loading && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div className="opsPanelHeader">
            <h2>快捷操作</h2>
          </div>
          <div style={{ padding: 16, display: "flex", gap: 12, flexWrap: "wrap" }}>
            <Link href="/dashboard/autopilot/gates" className="primaryAction smallAction">
              Gate 审批
            </Link>
            <Link href="/dashboard/autopilot/analytics" className="secondaryAction smallAction">
              分析面板
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
