"use client";

import { useState, useEffect } from "react";
import { fetchHealthScore, type HealthScoreDto } from "../dashboard-api";

const CATEGORY_LABELS: Record<string, string> = {
  risk_score: "风险评分",
  review_health: "Review 健康度",
  ai_adoption: "AI 采纳率",
  incident_rate: "事故率"
};

const CATEGORY_ORDER = ["risk_score", "review_health", "ai_adoption", "incident_rate"];

export function AnalyticsClient({ orgId, login }: { orgId: string; login: string }) {
  const [healthScore, setHealthScore] = useState<HealthScoreDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    fetchHealthScore(orgId)
      .then((score) => setHealthScore(score))
      .catch((err) => {
        console.error("Failed to fetch health score:", err);
        setError("无法加载健康评分数据");
      })
      .finally(() => setLoading(false));
  }, [orgId]);

  if (loading) {
    return (
      <section className="opsPanel" style={{ marginTop: 16 }}>
        <p className="muted" style={{ padding: 24 }}>加载健康评分中...</p>
      </section>
    );
  }

  if (error || !healthScore) {
    return (
      <section className="opsPanel" style={{ marginTop: 16 }}>
        <p className="muted" style={{ padding: 24 }}>{error ?? "暂无健康评分数据"}</p>
      </section>
    );
  }

  const getScoreColor = (score: number) => {
    if (score >= 80) return "#16a34a";
    if (score >= 60) return "#f59e0b";
    return "#dc2626";
  };

  const getScoreLabel = (score: number) => {
    if (score >= 80) return "健康";
    if (score >= 60) return "一般";
    return "需关注";
  };

  return (
    <section className="opsPanel" style={{ marginTop: 16 }}>
      <div className="opsPanelHeader">
        <h3>工程健康评分</h3>
        <span style={{ fontSize: 12, color: "var(--muted)" }}>
          来自 Intelligence · {healthScore.generated_at ? new Date(healthScore.generated_at).toLocaleString() : "—"}
        </span>
      </div>

      {/* 整体评分 */}
      <div style={{ padding: 24, textAlign: "center" }}>
        <div
          style={{
            width: 160,
            height: 160,
            borderRadius: "50%",
            border: `6px solid ${getScoreColor(healthScore.overall)}`,
            display: "inline-flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            background: "var(--bg)"
          }}
        >
          <span style={{ fontSize: 48, fontWeight: 700, color: getScoreColor(healthScore.overall) }}>
            {healthScore.overall}
          </span>
          <span style={{ fontSize: 14, fontWeight: 600, color: getScoreColor(healthScore.overall) }}>
            {getScoreLabel(healthScore.overall)}
          </span>
        </div>
        <p className="muted" style={{ marginTop: 12, fontSize: 13 }}>
          综合评分反映了工程安全、Review 效率、AI 采纳和事故率等维度
        </p>
      </div>

      {/* 分类明细表 */}
      <div className="opsTableWrap" style={{ padding: "0 16px 16px" }}>
        <table className="opsTable">
          <thead>
            <tr>
              <th>维度</th>
              <th>评分</th>
              <th>状态</th>
            </tr>
          </thead>
          <tbody>
            {CATEGORY_ORDER.map((key) => {
              const scoreMap: Record<string, number> = {
                risk_score: healthScore.risk_score,
                review_health: healthScore.review_health,
                ai_adoption: healthScore.ai_adoption,
                incident_rate: healthScore.incident_rate,
              };
              const score = scoreMap[key] ?? 0;
              return (
                <tr key={key}>
                  <td>
                    <strong>{CATEGORY_LABELS[key] ?? key}</strong>
                  </td>
                  <td>
                    <span style={{ fontWeight: 600, color: getScoreColor(score) }}>
                      {score}
                    </span>
                  </td>
                  <td>
                    <span
                      className={`riskBadge ${score >= 80 ? "risk-low" : score >= 60 ? "risk-medium" : "risk-high"}`}
                    >
                      {getScoreLabel(score)}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
