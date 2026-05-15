"use client";

import { useState, useEffect } from "react";
import type { OrgDto, DeliveryWorkflowDto, WorkflowDefinitionDto } from "../dashboard-api";

interface WorkflowListItem {
  id: string;
  org_id: string;
  repo_id: string | null;
  definition_id: string;
  source_type: string;
  source_id: string;
  status: string;
  current_step: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  step_count: number;
}

interface ListResponse {
  data: { items: WorkflowListItem[]; next_cursor: string | null; has_more: boolean };
}

interface DetailResponse {
  data: DeliveryWorkflowDto;
}

interface DefsResponse {
  data: { items: WorkflowDefinitionDto[] };
}

async function apiPost<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : "{}"
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? "请求失败");
  return json;
}

const statusLabels: Record<string, string> = {
  pending: "等待中",
  running: "运行中",
  waiting_approval: "等待审批",
  approved: "已审批",
  completed: "已完成",
  cancelled: "已取消",
  failed: "失败"
};

const stepStatusLabels: Record<string, string> = {
  pending: "等待中",
  running: "运行中",
  waiting_approval: "等待审批",
  completed: "已完成",
  failed: "失败",
  skipped: "已跳过"
};

export function DeliveryWorkflowsClient({ orgs, login }: { orgs: OrgDto[]; login: string }) {
  const [selectedOrgId, setSelectedOrgId] = useState<string>(orgs[0]?.id ?? "");
  const [workflows, setWorkflows] = useState<WorkflowListItem[]>([]);
  const [definitions, setDefinitions] = useState<WorkflowDefinitionDto[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedWorkflow, setExpandedWorkflow] = useState<DeliveryWorkflowDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState("");

  /* 加载工作流列表 */
  const loadWorkflows = (orgId: string) => {
    if (!orgId) return;
    setLoading(true);
    setError("");
    setWorkflows([]);
    setExpandedId(null);
    setExpandedWorkflow(null);

    Promise.all([
      apiPost<ListResponse>(
        `/dashboard/delivery-workflows/api?action=listWorkflows&orgId=${encodeURIComponent(orgId)}`
      )
        .then((r) => setWorkflows(r.data?.items ?? []))
        .catch((e) => setError(e instanceof Error ? e.message : "加载失败")),
      apiPost<DefsResponse>(
        `/dashboard/delivery-workflows/api?action=definitions&orgId=${encodeURIComponent(orgId)}`
      )
        .then((r) => setDefinitions(r.data?.items ?? []))
        .catch(() => null)
    ]).finally(() => setLoading(false));
  };

  useEffect(() => {
    loadWorkflows(selectedOrgId);
  }, [selectedOrgId]);

  /* 展开/收起工作流详情 */
  async function toggleExpand(workflowId: string) {
    if (expandedId === workflowId) {
      setExpandedId(null);
      setExpandedWorkflow(null);
      return;
    }
    setExpandedId(workflowId);
    setDetailLoading(true);
    setExpandedWorkflow(null);
    try {
      const res = await apiPost<DetailResponse>(
        `/dashboard/delivery-workflows/api?action=getWorkflow&workflowId=${encodeURIComponent(workflowId)}`
      );
      setExpandedWorkflow(res.data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "加载详情失败");
      setExpandedId(null);
    } finally {
      setDetailLoading(false);
    }
  }

  /* 审批步骤 */
  async function handleApprove(workflowId: string, step: string) {
    setError("");
    try {
      await apiPost(
        `/dashboard/delivery-workflows/api?action=approveStep&workflowId=${encodeURIComponent(workflowId)}&step=${encodeURIComponent(step)}`,
        { approved: true, approver_id: login }
      );
      /* 刷新 */
      toggleExpand(workflowId).then(() => loadWorkflows(selectedOrgId));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "审批失败");
    }
  }

  /* 取消工作流 */
  async function handleCancel(workflowId: string) {
    if (!confirm("确认取消此工作流？")) return;
    setError("");
    try {
      await apiPost(
        `/dashboard/delivery-workflows/api?action=cancelWorkflow&workflowId=${encodeURIComponent(workflowId)}`,
        { reason: "手动取消" }
      );
      loadWorkflows(selectedOrgId);
      setExpandedId(null);
      setExpandedWorkflow(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "取消失败");
    }
  }

  /* 恢复工作流 */
  async function handleResume(workflowId: string) {
    setError("");
    try {
      await apiPost(
        `/dashboard/delivery-workflows/api?action=resumeWorkflow&workflowId=${encodeURIComponent(workflowId)}`
      );
      /* 刷新 */
      toggleExpand(workflowId).then(() => loadWorkflows(selectedOrgId));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "恢复失败");
    }
  }

  const defMap = new Map(definitions.map((d) => [d.id, d]));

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
          <h2>交付工作流</h2>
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

      {/* 工作流列表 */}
      {!loading && workflows.length > 0 && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div className="opsPanelHeader">
            <h2>工作流列表 ({workflows.length})</h2>
          </div>
          <div className="opsTableWrap">
            <table className="opsTable">
              <thead>
                <tr>
                  <th>定义 ID</th>
                  <th>来源类型</th>
                  <th>状态</th>
                  <th>当前步骤</th>
                  <th>步骤数</th>
                  <th>创建时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {workflows.map((wf) => (
                  <tr key={wf.id} style={{ cursor: "pointer" }} onClick={() => toggleExpand(wf.id)}>
                    <td>
                      <strong>{wf.definition_id}</strong>
                      {defMap.has(wf.definition_id) && (
                        <small className="muted">{defMap.get(wf.definition_id)!.name}</small>
                      )}
                    </td>
                    <td>{wf.source_type}</td>
                    <td>
                      <span className={`riskBadge ${wf.status === "completed" ? "risk-low" : wf.status === "failed" ? "risk-critical" : "risk-medium"}`}>
                        {statusLabels[wf.status] ?? wf.status}
                      </span>
                    </td>
                    <td>{wf.current_step ?? "-"}</td>
                    <td>{wf.step_count}</td>
                    <td className="muted">{new Date(wf.created_at).toLocaleString()}</td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          className="secondaryAction smallAction"
                          onClick={() => toggleExpand(wf.id)}
                        >
                          {expandedId === wf.id ? "收起" : "详情"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 展开的详情 */}
      {detailLoading && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 24, textAlign: "center" }}>
            <p className="muted">加载详情中...</p>
          </div>
        </div>
      )}

      {expandedWorkflow && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div className="opsPanelHeader">
            <h2>工作流详情</h2>
            <div style={{ display: "flex", gap: 8 }}>
              {expandedWorkflow.status === "waiting_approval" && (
                <button
                  className="secondaryAction smallAction"
                  onClick={() => {
                    if (expandedWorkflow.current_step) {
                      handleApprove(expandedWorkflow.id, expandedWorkflow.current_step);
                    }
                  }}
                >
                  审批当前步骤
                </button>
              )}
              {(expandedWorkflow.status === "running" || expandedWorkflow.status === "pending") && (
                <button
                  className="deleteAction smallAction"
                  onClick={() => handleCancel(expandedWorkflow.id)}
                >
                  取消工作流
                </button>
              )}
              {expandedWorkflow.status === "cancelled" && (
                <button
                  className="primaryAction smallAction"
                  onClick={() => handleResume(expandedWorkflow.id)}
                >
                  恢复工作流
                </button>
              )}
            </div>
          </div>

          <ul className="detailList" style={{ marginTop: 12 }}>
            {expandedWorkflow.steps.map((step, idx) => (
              <li key={step.id ?? idx}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                  <strong>{step.step_name}</strong>
                  <span className={`riskBadge ${step.status === "completed" ? "risk-low" : step.status === "failed" ? "risk-critical" : step.status === "waiting_approval" ? "risk-medium" : ""}`}>
                    {stepStatusLabels[step.status] ?? step.status}
                  </span>
                </div>
                <div style={{ display: "flex", gap: 16, marginTop: 4 }}>
                  <small className="muted">可信度: <strong>{step.confidence}</strong></small>
                  {step.approved_by && <small className="muted">审批人: {step.approved_by}</small>}
                  {step.approved_at && <small className="muted">审批时间: {new Date(step.approved_at).toLocaleString()}</small>}
                  {step.error && <small style={{ color: "var(--danger)" }}>错误: {step.error}</small>}
                </div>
                {step.evidence && Object.keys(step.evidence).length > 0 && (
                  <pre className="patchDiff" style={{ maxHeight: 160, marginTop: 8 }}>
                    {JSON.stringify(step.evidence, null, 2)}
                  </pre>
                )}
                {step.status === "waiting_approval" && (
                  <div style={{ marginTop: 8 }}>
                    <button
                      className="primaryAction smallAction"
                      onClick={() => handleApprove(expandedWorkflow.id, step.step_name)}
                    >
                      审批通过
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!loading && workflows.length === 0 && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 40, textAlign: "center" }}>
            <p className="muted">暂无交付工作流。</p>
          </div>
        </div>
      )}
    </div>
  );
}
