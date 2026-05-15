"use client";

import { useState, useEffect } from "react";
import type { OrgDto, RiskHeatmapDto, RiskHeatmapItemDto } from "../dashboard-api";

interface HeatmapResponse {
  data: RiskHeatmapDto;
}

function riskColor(score: number): string {
  if (score >= 70) return "var(--accent)";
  if (score >= 40) return "var(--warning)";
  return "var(--danger)";
}

function riskLabel(score: number): string {
  if (score >= 70) return "低风险";
  if (score >= 40) return "中风险";
  return "高风险";
}

function riskClass(score: number): string {
  if (score >= 70) return "risk-low";
  if (score >= 40) return "risk-medium";
  return "risk-critical";
}

export function DependenciesClient({ orgs, login }: { orgs: OrgDto[]; login: string }) {
  const [selectedOrgId, setSelectedOrgId] = useState<string>(orgs[0]?.id ?? "");
  const [heatmap, setHeatmap] = useState<RiskHeatmapDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadHeatmap = (orgId: string) => {
    if (!orgId) return;
    setLoading(true);
    setError("");
    setHeatmap(null);
    fetch(`/dashboard/dependencies/api?orgId=${encodeURIComponent(orgId)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`API ${res.status}`);
        return res.json();
      })
      .then((json: HeatmapResponse) => setHeatmap(json.data))
      .catch((err) => setError(err instanceof Error ? err.message : "加载失败"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadHeatmap(selectedOrgId);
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
          <h2>依赖风险扫描</h2>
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

      {/* 风险热力图表格 */}
      {heatmap && !loading && heatmap.items.length > 0 && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div className="opsPanelHeader">
            <h2>依赖风险概览 ({heatmap.items.length} 个组件)</h2>
            <span className="muted">生成时间: {new Date(heatmap.generated_at).toLocaleString()}</span>
          </div>
          <div className="opsTableWrap">
            <table className="opsTable">
              <thead>
                <tr>
                  <th>组件/服务</th>
                  <th>仓库</th>
                  <th>风险评分</th>
                  <th>风险趋势</th>
                  <th>发现数量</th>
                  <th>风险等级</th>
                  <th>最近事件</th>
                </tr>
              </thead>
              <tbody>
                {heatmap.items.map((item: RiskHeatmapItemDto) => (
                  <tr key={`${item.repo_id}-${item.module_name}`}>
                    <td>
                      <strong>{item.module_name}</strong>
                    </td>
                    <td className="muted">{item.repo_name}</td>
                    <td>
                      <span style={{ fontWeight: 700, color: riskColor(item.risk_score), fontSize: 16 }}>
                        {Math.round(item.risk_score)}
                      </span>
                    </td>
                    <td>
                      <span className={`riskBadge ${item.risk_trend === "increasing" ? "risk-critical" : item.risk_trend === "decreasing" ? "risk-low" : "risk-medium"}`}>
                        {item.risk_trend === "increasing" ? "上升" : item.risk_trend === "decreasing" ? "下降" : "稳定"}
                      </span>
                    </td>
                    <td>{item.findings_count}</td>
                    <td>
                      <span className={`riskBadge ${riskClass(item.risk_score)}`}>
                        {riskLabel(item.risk_score)}
                      </span>
                    </td>
                    <td className="muted">
                      {item.last_incident_at ? new Date(item.last_incident_at).toLocaleString() : "无"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {heatmap && !loading && heatmap.items.length === 0 && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 40, textAlign: "center" }}>
            <p className="muted">暂无依赖风险数据。</p>
          </div>
        </div>
      )}

      {!heatmap && !loading && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 40, textAlign: "center" }}>
            <p className="muted">请选择一个组织查看依赖扫描结果。</p>
          </div>
        </div>
      )}
    </div>
  );
}
