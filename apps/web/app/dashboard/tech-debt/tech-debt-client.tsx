"use client";

import { useState, useEffect } from "react";
import type { OrgDto, HealthScoreDto } from "../dashboard-api";

interface HealthResponse {
  data: HealthScoreDto;
}

function healthColor(score: number): string {
  if (score >= 70) return "var(--accent)";
  if (score >= 40) return "var(--warning)";
  return "var(--danger)";
}

function healthLabel(score: number): string {
  if (score >= 70) return "健康";
  if (score >= 40) return "警告";
  return "危险";
}

export function TechDebtClient({ orgs, login }: { orgs: OrgDto[]; login: string }) {
  const [selectedOrgId, setSelectedOrgId] = useState<string>(orgs[0]?.id ?? "");
  const [health, setHealth] = useState<HealthScoreDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadHealth = (orgId: string) => {
    if (!orgId) return;
    setLoading(true);
    setError("");
    setHealth(null);
    fetch(`/dashboard/tech-debt/api?orgId=${encodeURIComponent(orgId)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`API ${res.status}`);
        return res.json();
      })
      .then((json: HealthResponse) => setHealth(json.data))
      .catch((err) => setError(err instanceof Error ? err.message : "加载失败"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadHealth(selectedOrgId);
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

  /* 构建分类指标行 */
  const categories = health
    ? [
        { label: "综合评分", value: Math.round(health.overall), icon: "📊" },
        { label: "风险评分", value: Math.round(health.risk_score), icon: "⚠️" },
        { label: "审查健康度", value: Math.round(health.review_health), icon: "👁️" },
        { label: "AI 采纳率", value: Math.round(health.ai_adoption), icon: "🤖" },
        { label: "事件发生率", value: Math.round(health.incident_rate), icon: "🔥" }
      ]
    : [];

  return (
    <div style={{ marginTop: 24 }}>
      {/* 组织选择器 */}
      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h2>技术债务指标</h2>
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

      {/* 健康评分概览卡片 */}
      {health && !loading && (
        <>
          <div className="opsPanel" style={{ marginTop: 16 }}>
            <div className="opsPanelHeader">
              <h2>工程健康评分</h2>
              <span className={`riskBadge ${health.overall >= 70 ? "risk-low" : health.overall >= 40 ? "risk-medium" : "risk-critical"}`}>
                {healthLabel(health.overall)}
              </span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 32, padding: "16px 0 8px" }}>
              <div style={{
                width: 120, height: 120, borderRadius: "50%",
                border: `6px solid ${healthColor(health.overall)}`,
                display: "flex", flexDirection: "column",
                alignItems: "center", justifyContent: "center", flexShrink: 0
              }}>
                <span style={{ fontSize: 36, fontWeight: 800, lineHeight: 1, color: healthColor(health.overall) }}>
                  {Math.round(health.overall)}
                </span>
                <span className="muted" style={{ fontSize: 12, marginTop: 4, fontWeight: 700 }}>综合评分</span>
              </div>
              <div style={{ fontSize: 12, color: "var(--muted)" }}>
                <p>组织 ID: {health.org_id}</p>
                <p>生成时间: {new Date(health.generated_at).toLocaleString()}</p>
              </div>
            </div>
          </div>

          {/* 分类指标表格 */}
          <div className="opsPanel" style={{ marginTop: 16 }}>
            <div className="opsPanelHeader">
              <h2>技术债务分类</h2>
            </div>
            <div className="opsTableWrap">
              <table className="opsTable">
                <thead>
                  <tr>
                    <th>类别</th>
                    <th>评分</th>
                    <th>健康状态</th>
                    <th>进度条</th>
                  </tr>
                </thead>
                <tbody>
                  {categories.map((cat) => (
                    <tr key={cat.label}>
                      <td><strong>{cat.icon} {cat.label}</strong></td>
                      <td>
                        <span style={{ fontWeight: 700, color: healthColor(cat.value), fontSize: 18 }}>
                          {cat.value}
                        </span>
                      </td>
                      <td>
                        <span className={`riskBadge ${cat.value >= 70 ? "risk-low" : cat.value >= 40 ? "risk-medium" : "risk-critical"}`}>
                          {healthLabel(cat.value)}
                        </span>
                      </td>
                      <td>
                        <div className="confidenceBar" style={{ width: 120 }}>
                          <div
                            className="confidenceBarFill"
                            style={{ width: `${Math.min(cat.value, 100)}%`, background: healthColor(cat.value) }}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {!health && !loading && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 40, textAlign: "center" }}>
            <p className="muted">暂无技术债务数据。请确保组织已安装 ShipGuard 并启用分析。</p>
          </div>
        </div>
      )}
    </div>
  );
}
