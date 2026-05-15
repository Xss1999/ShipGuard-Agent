"use client";

import { useState, useEffect, useCallback } from "react";
import type { OrgDto, AutopilotGateDto, AutopilotConfigDto } from "../../dashboard-api";

/* Gate 类型标签映射 */
const gateTypeLabels: Record<string, string> = {
  release_gate: "Release Gate",
  high_risk_gate: "High-Risk Gate",
  auto_proceed: "Auto Proceed"
};

/* Gate 类型徽标颜色 */
const gateTypeBadgeColors: Record<string, { bg: string; text: string; border: string }> = {
  release_gate: { bg: "#fee2e2", text: "#991b1b", border: "#fecaca" },
  high_risk_gate: { bg: "#ffedd5", text: "#9a3412", border: "#fed7aa" },
  auto_proceed: { bg: "#dcfce7", text: "#166534", border: "#bbf7d0" }
};

/* 状态标签映射 */
const statusLabels: Record<string, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
  expired: "Expired"
};

/* 状态徽标颜色 */
const statusBadgeColors: Record<string, { bg: string; text: string; border: string }> = {
  pending: { bg: "#dbeafe", text: "#1e40af", border: "#bfdbfe" },
  approved: { bg: "#dcfce7", text: "#166534", border: "#bbf7d0" },
  rejected: { bg: "#fee2e2", text: "#991b1b", border: "#fecaca" },
  expired: { bg: "#f3f4f6", text: "#374151", border: "#e5e7eb" }
};

/* 历史过滤选项 */
const historyFilters = ["all", "pending", "approved", "rejected", "expired"] as const;

export function AutopilotGatesClient({ orgs, login }: { orgs: OrgDto[]; login: string }) {
  const [selectedOrgId, setSelectedOrgId] = useState<string>(orgs[0]?.id ?? "");
  const [gates, setGates] = useState<AutopilotGateDto[]>([]);
  const [config, setConfig] = useState<AutopilotConfigDto | null>(null);
  const [historyFilter, setHistoryFilter] = useState<string>("all");
  const [rejectModal, setRejectModal] = useState<{
    open: boolean;
    gate: AutopilotGateDto | null;
    reason: string;
  }>({ open: false, gate: null, reason: "" });
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  /* 内部 API 代理（与 delivery-workflows 一致的 proxy 模式） */
  async function apiProxy(
    action: string,
    orgId: string,
    body?: unknown
  ): Promise<unknown> {
    const params = new URLSearchParams({ action, orgId });
    const res = await fetch(`/dashboard/autopilot/gates/api?${params}`, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? "请求失败");
    return json.data ?? json;
  }

  /* 加载 Gate 列表与配置 */
  const loadGates = useCallback(
    (orgId: string) => {
      if (!orgId) return;
      setLoading(true);
      setError("");
      setSuccessMsg("");
      setGates([]);
      setConfig(null);

      Promise.all([
        apiProxy("gates", orgId)
          .then((data) => {
            const d = data as { items: AutopilotGateDto[]; total: number };
            setGates(d.items ?? []);
          })
          .catch((e: unknown) =>
            setError(e instanceof Error ? e.message : "加载 Gate 列表失败")
          ),
        apiProxy("config", orgId)
          .then((data) => setConfig(data as AutopilotConfigDto))
          .catch(() => null)
      ]).finally(() => setLoading(false));
    },
    []
  );

  useEffect(() => {
    loadGates(selectedOrgId);
  }, [selectedOrgId, loadGates]);

  /* 批准 Gate */
  async function handleApprove(workflowId: string, stepName: string) {
    setActionLoading(true);
    setError("");
    setSuccessMsg("");
    try {
      await apiProxy("approve", selectedOrgId, {
        workflow_id: workflowId,
        step_name: stepName,
        reason: "手动批准"
      });
      setSuccessMsg(`Gate ${stepName} 已批准`);
      loadGates(selectedOrgId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "审批失败");
    } finally {
      setActionLoading(false);
    }
  }

  /* 打开拒绝弹窗 */
  function openRejectModal(gate: AutopilotGateDto) {
    setRejectModal({ open: true, gate, reason: "" });
  }

  /* 确认拒绝 */
  async function handleReject() {
    if (!rejectModal.gate || !rejectModal.reason.trim()) return;
    setActionLoading(true);
    setError("");
    setSuccessMsg("");
    try {
      await apiProxy("reject", selectedOrgId, {
        workflow_id: rejectModal.gate.workflow_id,
        step_name: rejectModal.gate.step_name,
        reason: rejectModal.reason.trim()
      });
      setRejectModal({ open: false, gate: null, reason: "" });
      setSuccessMsg(`Gate ${rejectModal.gate.step_name} 已拒绝`);
      loadGates(selectedOrgId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "拒绝失败");
    } finally {
      setActionLoading(false);
    }
  }

  /* 过滤 Gate */
  const pendingGates = gates.filter((g) => g.status === "pending");
  const filteredGates = historyFilter === "all"
    ? gates
    : gates.filter((g) => g.status === historyFilter);

  /* 无组织状态 */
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
            <h2>Gate 审批</h2>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span className="muted">组织:</span>
              <select
                className="inlineSelect"
                value={selectedOrgId}
                onChange={(e) => setSelectedOrgId(e.target.value)}
              >
                {orgs.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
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
          style={{
            marginTop: 16,
            borderColor: "#fecaca",
            background: "#fef2f2",
            color: "var(--danger)"
          }}
        >
          {error}
        </div>
      )}

      {/* 成功提示 */}
      {successMsg && (
        <div
          className="notice"
          style={{
            marginTop: 16,
            borderColor: "#bbf7d0",
            background: "#f0fdf4",
            color: "#166534"
          }}
        >
          {successMsg}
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

      {!loading && (
        <>
          {/* 待审批 Gate 面板 */}
          <div className="opsPanel" style={{ marginTop: 16 }}>
            <div className="opsPanelHeader">
              <h2>Pending Gates</h2>
              <span className="muted">{pendingGates.length} 个待审批</span>
            </div>

            {pendingGates.length > 0 ? (
              <div className="opsTableWrap">
                <table className="opsTable">
                  <thead>
                    <tr>
                      <th>Gate 类型</th>
                      <th>工作流</th>
                      <th>步骤</th>
                      <th>请求时间</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingGates.map((gate, idx) => (
                      <tr key={`${gate.workflow_id}-${gate.step_name}-${idx}`}>
                        <td>
                          <span
                            style={{
                              display: "inline-block",
                              padding: "2px 8px",
                              borderRadius: 4,
                              fontSize: 12,
                              fontWeight: 600,
                              background:
                                gateTypeBadgeColors[gate.gate_type]?.bg ?? "#f3f4f6",
                              color:
                                gateTypeBadgeColors[gate.gate_type]?.text ?? "#374151",
                              border: `1px solid ${gateTypeBadgeColors[gate.gate_type]?.border ?? "#e5e7eb"}`
                            }}
                          >
                            {gateTypeLabels[gate.gate_type] ?? gate.gate_type}
                          </span>
                        </td>
                        <td>
                          <code>{gate.workflow_id}</code>
                        </td>
                        <td>
                          <strong>{gate.step_name}</strong>
                        </td>
                        <td className="muted">
                          {new Date(gate.requested_at).toLocaleString()}
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: 6 }}>
                            <button
                              className="primaryAction smallAction"
                              disabled={actionLoading}
                              onClick={() =>
                                handleApprove(gate.workflow_id, gate.step_name)
                              }
                            >
                              Approve
                            </button>
                            <button
                              className="secondaryAction smallAction"
                              style={{
                                color: "#dc2626",
                                borderColor: "#fecaca"
                              }}
                              disabled={actionLoading}
                              onClick={() => openRejectModal(gate)}
                            >
                              Reject
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ padding: 32, textAlign: "center" }}>
                <p style={{ fontWeight: 600, marginBottom: 4 }}>
                  No pending gates — all clear!
                </p>
                <p className="muted">当前没有待审批的 Gate。</p>
              </div>
            )}
          </div>

          {/* Gate 历史面板 */}
          <div className="opsPanel" style={{ marginTop: 16 }}>
            <div className="opsPanelHeader">
              <h2>Gate History</h2>
              <div style={{ display: "flex", gap: 4 }}>
                {historyFilters.map((f) => (
                  <button
                    key={f}
                    className={
                      historyFilter === f
                        ? "primaryAction smallAction"
                        : "secondaryAction smallAction"
                    }
                    onClick={() => setHistoryFilter(f)}
                  >
                    {f === "all"
                      ? "All"
                      : statusLabels[f] ?? f.charAt(0).toUpperCase() + f.slice(1)}
                  </button>
                ))}
              </div>
            </div>

            {filteredGates.length > 0 ? (
              <div className="opsTableWrap">
                <table className="opsTable">
                  <thead>
                    <tr>
                      <th>Gate 类型</th>
                      <th>工作流</th>
                      <th>步骤</th>
                      <th>请求时间</th>
                      <th>状态</th>
                      <th>响应人</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredGates.map((gate, idx) => (
                      <tr key={`hist-${gate.workflow_id}-${gate.step_name}-${idx}`}>
                        <td>
                          <span
                            style={{
                              display: "inline-block",
                              padding: "2px 8px",
                              borderRadius: 4,
                              fontSize: 12,
                              fontWeight: 600,
                              background:
                                gateTypeBadgeColors[gate.gate_type]?.bg ?? "#f3f4f6",
                              color:
                                gateTypeBadgeColors[gate.gate_type]?.text ?? "#374151",
                              border: `1px solid ${gateTypeBadgeColors[gate.gate_type]?.border ?? "#e5e7eb"}`
                            }}
                          >
                            {gateTypeLabels[gate.gate_type] ?? gate.gate_type}
                          </span>
                        </td>
                        <td>
                          <code>{gate.workflow_id}</code>
                        </td>
                        <td>
                          <strong>{gate.step_name}</strong>
                        </td>
                        <td className="muted">
                          {new Date(gate.requested_at).toLocaleString()}
                        </td>
                        <td>
                          <span
                            style={{
                              display: "inline-block",
                              padding: "2px 8px",
                              borderRadius: 4,
                              fontSize: 12,
                              fontWeight: 600,
                              background:
                                statusBadgeColors[gate.status]?.bg ?? "#f3f4f6",
                              color:
                                statusBadgeColors[gate.status]?.text ?? "#374151",
                              border: `1px solid ${statusBadgeColors[gate.status]?.border ?? "#e5e7eb"}`
                            }}
                          >
                            {statusLabels[gate.status] ?? gate.status}
                          </span>
                        </td>
                        <td className="muted">
                          {gate.responded_by ?? "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ padding: 32, textAlign: "center" }}>
                <p className="muted">暂无 Gate 历史记录。</p>
              </div>
            )}
          </div>

          {/* 配置面板 */}
          <div className="opsPanel" style={{ marginTop: 16 }}>
            <div className="opsPanelHeader">
              <h2>Gate Strategy Configuration</h2>
            </div>

            {config ? (
              <div style={{ padding: "12px 16px 16px" }}>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                    gap: 16
                  }}
                >
                  {/* Release Gate 配置卡片 */}
                  <div
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: 8,
                      padding: 16,
                      background: "var(--surface)"
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        marginBottom: 12
                      }}
                    >
                      <h3 style={{ margin: 0, fontSize: 15 }}>Release Gate</h3>
                      <span
                        style={{
                          display: "inline-block",
                          padding: "2px 10px",
                          borderRadius: 99,
                          fontSize: 12,
                          fontWeight: 600,
                          background: config.gate_strategy.release_gate_enabled
                            ? "#dcfce7"
                            : "#fee2e2",
                          color: config.gate_strategy.release_gate_enabled
                            ? "#166534"
                            : "#991b1b",
                          border: `1px solid ${config.gate_strategy.release_gate_enabled ? "#bbf7d0" : "#fecaca"}`
                        }}
                      >
                        {config.gate_strategy.release_gate_enabled
                          ? "Enabled"
                          : "Disabled"}
                      </span>
                    </div>
                    <p className="muted" style={{ fontSize: 13, margin: "0 0 8px" }}>
                      Gate Steps:
                    </p>
                    {config.gate_strategy.release_gate_steps.length > 0 ? (
                      <ul
                        style={{
                          margin: 0,
                          paddingLeft: 20,
                          fontSize: 13,
                          color: "var(--foreground)"
                        }}
                      >
                        {config.gate_strategy.release_gate_steps.map(
                          (step, i) => (
                            <li key={i}>{step}</li>
                          )
                        )}
                      </ul>
                    ) : (
                      <p className="muted" style={{ fontSize: 13, margin: 0 }}>
                        未配置步骤
                      </p>
                    )}
                  </div>

                  {/* High-Risk Gate 配置卡片 */}
                  <div
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: 8,
                      padding: 16,
                      background: "var(--surface)"
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        marginBottom: 12
                      }}
                    >
                      <h3 style={{ margin: 0, fontSize: 15 }}>High-Risk Gate</h3>
                      <span
                        style={{
                          display: "inline-block",
                          padding: "2px 10px",
                          borderRadius: 99,
                          fontSize: 12,
                          fontWeight: 600,
                          background: config.gate_strategy.high_risk_gate_enabled
                            ? "#dcfce7"
                            : "#fee2e2",
                          color: config.gate_strategy.high_risk_gate_enabled
                            ? "#166534"
                            : "#991b1b",
                          border: `1px solid ${config.gate_strategy.high_risk_gate_enabled ? "#bbf7d0" : "#fecaca"}`
                        }}
                      >
                        {config.gate_strategy.high_risk_gate_enabled
                          ? "Enabled"
                          : "Disabled"}
                      </span>
                    </div>
                    <p className="muted" style={{ fontSize: 13, margin: "0 0 8px" }}>
                      关键词:
                    </p>
                    {config.gate_strategy.high_risk_keywords.length > 0 ? (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                        {config.gate_strategy.high_risk_keywords.map((kw, i) => (
                          <code
                            key={i}
                            style={{
                              fontSize: 12,
                              padding: "2px 8px",
                              borderRadius: 4,
                              background: "#ffedd5",
                              color: "#9a3412"
                            }}
                          >
                            {kw}
                          </code>
                        ))}
                      </div>
                    ) : (
                      <p className="muted" style={{ fontSize: 13, margin: 0 }}>
                        未配置关键词
                      </p>
                    )}
                  </div>

                  {/* 超时配置卡片 */}
                  <div
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: 8,
                      padding: 16,
                      background: "var(--surface)"
                    }}
                  >
                    <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Timeout</h3>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center"
                        }}
                      >
                        <span className="muted" style={{ fontSize: 13 }}>
                          告警超时
                        </span>
                        <strong style={{ fontSize: 14 }}>
                          {config.gate_strategy.gate_timeout_hours}h
                        </strong>
                      </div>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center"
                        }}
                      >
                        <span className="muted" style={{ fontSize: 13 }}>
                          过期时间
                        </span>
                        <strong style={{ fontSize: 14 }}>
                          {config.gate_strategy.gate_expiry_hours}h
                        </strong>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ padding: 32, textAlign: "center" }}>
                <p className="muted">暂无 Gate 配置信息。</p>
              </div>
            )}
          </div>
        </>
      )}

      {/* 拒绝弹窗 */}
      {rejectModal.open && rejectModal.gate && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100,
            display: "flex",
            alignItems: "center",
            justifyContent: "center"
          }}
        >
          {/* 遮罩 */}
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: "rgba(0,0,0,0.45)"
            }}
            onClick={() =>
              setRejectModal({ open: false, gate: null, reason: "" })
            }
          />

          {/* 弹窗卡片 */}
          <div
            style={{
              position: "relative",
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 12,
              padding: 24,
              width: 420,
              maxWidth: "90vw",
              boxShadow: "0 20px 60px rgba(0,0,0,0.2)"
            }}
          >
            <h3 style={{ margin: "0 0 8px", fontSize: 17 }}>
              拒绝 Gate: {rejectModal.gate.step_name}
            </h3>
            <p className="muted" style={{ margin: "0 0 16px", fontSize: 13 }}>
              工作流: <code>{rejectModal.gate.workflow_id}</code>
              &nbsp;&middot;&nbsp;
              {gateTypeLabels[rejectModal.gate.gate_type] ?? rejectModal.gate.gate_type}
            </p>

            <label
              className="muted"
              style={{ display: "block", marginBottom: 6, fontSize: 13 }}
            >
              拒绝原因
            </label>
            <textarea
              value={rejectModal.reason}
              onChange={(e) =>
                setRejectModal((prev) => ({ ...prev, reason: e.target.value }))
              }
              placeholder="请输入拒绝原因..."
              rows={4}
              style={{
                width: "100%",
                boxSizing: "border-box",
                padding: "8px 12px",
                fontSize: 14,
                borderRadius: 6,
                border: "1px solid var(--border)",
                background: "var(--surface)",
                color: "var(--foreground)",
                resize: "vertical",
                fontFamily: "inherit"
              }}
            />

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: 8,
                marginTop: 16
              }}
            >
              <button
                className="secondaryAction smallAction"
                onClick={() =>
                  setRejectModal({ open: false, gate: null, reason: "" })
                }
              >
                Cancel
              </button>
              <button
                className="primaryAction smallAction"
                style={{
                  background: "#dc2626",
                  borderColor: "#dc2626",
                  color: "#fff"
                }}
                disabled={!rejectModal.reason.trim() || actionLoading}
                onClick={handleReject}
              >
                {actionLoading ? "处理中..." : "Confirm Reject"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
