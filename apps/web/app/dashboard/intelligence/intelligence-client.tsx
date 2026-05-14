"use client";

import { useState, useEffect, useCallback } from "react";
import type { OrgDto } from "../dashboard-api";

/* ---- 情报数据类型 ---- */

interface RiskHeatmapItem {
  moduleName: string;
  riskScore: number;
  findingsCount: number;
  repoId: string;
}

interface RiskHeatmapResponse {
  items: RiskHeatmapItem[];
}

interface AiCodeImpactResponse {
  totalPRs: number;
  aiPRs: number;
  humanPRs: number;
  aiPercent: number;
  humanPercent: number;
}

interface ReviewerPressure {
  reviewerId: string;
  activeReviews: number;
  loadScore: number;
}

interface ReviewPressureResponse {
  reviewers: ReviewerPressure[];
  distribution: string;
}

interface RiskConcentrationItem {
  path: string;
  riskScore: number;
  findingCount: number;
  incidentCount: number;
  affectedRepos: number;
}

interface HealthScoreResponse {
  overallScore: number;
  riskTrend: string;
  aiCodeHealth: number;
  reviewHealth: number;
  concentrationHealth: number;
}

interface SummaryResponse {
  healthScore: HealthScoreResponse;
  heatmap: RiskHeatmapResponse;
  aiCodeImpact: AiCodeImpactResponse;
  reviewPressure: ReviewPressureResponse;
  riskConcentration: RiskConcentrationItem[];
}

/* ---- 辅助函数 ---- */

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

function loadColor(score: number): string {
  if (score <= 30) return "var(--accent)";
  if (score <= 60) return "var(--warning)";
  return "var(--danger)";
}

function fetchIntelligence(orgId: string, endpoint: string): Promise<unknown> {
  const url = `/dashboard/intelligence/api?orgId=${encodeURIComponent(orgId)}&endpoint=${encodeURIComponent(endpoint)}`;
  return fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error(`API ${res.status}`);
      return res.json();
    })
    .then((body) => {
      if (body && typeof body === "object" && "data" in body) return body.data;
      return body;
    });
}

/* ---- 主组件 ---- */

export function IntelligenceClient({ orgs, login }: { orgs: OrgDto[]; login: string }) {
  const [selectedOrgId, setSelectedOrgId] = useState<string>(orgs[0]?.id ?? "");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 各个端点数据
  const [healthScore, setHealthScore] = useState<HealthScoreResponse | null>(null);
  const [heatmap, setHeatmap] = useState<RiskHeatmapResponse | null>(null);
  const [aiCodeImpact, setAiCodeImpact] = useState<AiCodeImpactResponse | null>(null);
  const [reviewPressure, setReviewPressure] = useState<ReviewPressureResponse | null>(null);
  const [riskConcentration, setRiskConcentration] = useState<RiskConcentrationItem[] | null>(null);

  const loadAll = useCallback((orgId: string) => {
    if (!orgId) return;
    setLoading(true);
    setError(null);
    setHealthScore(null);
    setHeatmap(null);
    setAiCodeImpact(null);
    setReviewPressure(null);
    setRiskConcentration(null);

    const endpoints = [
      { key: "health", fn: fetchIntelligence(orgId, "health-score").then((d) => setHealthScore(d as HealthScoreResponse)) },
      { key: "heatmap", fn: fetchIntelligence(orgId, "risk-heatmap").then((d) => setHeatmap(d as RiskHeatmapResponse)) },
      { key: "ai", fn: fetchIntelligence(orgId, "ai-code-impact").then((d) => setAiCodeImpact(d as AiCodeImpactResponse)) },
      { key: "pressure", fn: fetchIntelligence(orgId, "review-pressure").then((d) => setReviewPressure(d as ReviewPressureResponse)) },
      { key: "concentration", fn: fetchIntelligence(orgId, "risk-concentration").then((d) => setRiskConcentration(d as RiskConcentrationItem[])) }
    ];

    Promise.all(endpoints.map((e) => e.fn.catch((err) => {
      console.error(`Failed to load ${e.key}:`, err);
      return null;
    })))
      .catch((err) => setError(err instanceof Error ? err.message : "加载失败"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (selectedOrgId) loadAll(selectedOrgId);
  }, [selectedOrgId, loadAll]);

  /* ---- 渲染 ---- */

  if (orgs.length === 0) {
    return (
      <section className="opsPanel" style={{ marginTop: 24 }}>
        <div style={{ padding: 40, textAlign: "center" }}>
          <h2>未找到组织</h2>
          <p className="muted">请先安装 ShipGuard GitHub App。</p>
        </div>
      </section>
    );
  }

  return (
    <div style={{ marginTop: 24 }}>
      {/* 组织选择器 */}
      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h2>情报仪表盘</h2>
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

      {/* 加载状态 */}
      {loading && (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 60, textAlign: "center" }}>
            <p className="muted" style={{ fontSize: 16 }}>正在加载情报数据...</p>
          </div>
        </div>
      )}

      {/* 错误状态 */}
      {error && !loading && (
        <div className="notice" style={{ marginTop: 16 }}>
          <strong>加载失败：</strong>{error}
        </div>
      )}

      {/* 数据面板 */}
      {!loading && !error && (
        <>
          {/* 健康评分 */}
          {healthScore && <HealthScoreGauge health={healthScore} />}

          {/* 双列布局: AI Code Impact + Review Pressure */}
          <div className="intelGrid">
            {aiCodeImpact && <AiCodeImpactPanel data={aiCodeImpact} />}
            {reviewPressure && <ReviewPressurePanel data={reviewPressure} />}
          </div>

          {/* 风险热力图 */}
          {heatmap && heatmap.items.length > 0 && <RiskHeatmapTable items={heatmap.items} />}

          {/* 风险集中度 */}
          {riskConcentration && riskConcentration.length > 0 && (
            <RiskConcentrationPanel items={riskConcentration} />
          )}

          {/* 空数据提示 */}
          {!healthScore && !heatmap && !aiCodeImpact && !reviewPressure && !riskConcentration && (
            <div className="opsPanel" style={{ marginTop: 16 }}>
              <div style={{ padding: 40, textAlign: "center" }}>
                <p className="muted">暂无情报数据。请确保组织已安装 ShipGuard 并启用分析。</p>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ===== 健康评分仪表 ===== */

function HealthScoreGauge({ health }: { health: HealthScoreResponse }) {
  const score = Math.round(health.overallScore);
  const color = healthColor(score);
  const label = healthLabel(score);

  return (
    <div className="opsPanel" style={{ marginTop: 16 }}>
      <div className="opsPanelHeader">
        <h2>健康评分</h2>
        <span>{label}</span>
      </div>
      <div className="intelHealthGauge">
        <div className="intelGaugeCircle" style={{ borderColor: color }}>
          <span className="intelGaugeNumber" style={{ color }}>{score}</span>
          <span className="intelGaugeLabel">综合评分</span>
        </div>
        <div className="intelHealthSubs">
          <HealthSubMetric label="AI 代码健康" value={Math.round(health.aiCodeHealth)} />
          <HealthSubMetric label="审查健康" value={Math.round(health.reviewHealth)} />
          <HealthSubMetric label="集中度健康" value={Math.round(health.concentrationHealth)} />
          <div className="intelSubItem">
            <span className="intelSubLabel">风险趋势</span>
            <span className="intelSubValue muted">{health.riskTrend}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function HealthSubMetric({ label, value }: { label: string; value: number }) {
  const color = healthColor(value);
  return (
    <div className="intelSubItem">
      <span className="intelSubLabel">{label}</span>
      <div className="intelMiniBar">
        <div className="intelMiniBarFill" style={{ width: `${value}%`, background: color }} />
      </div>
      <span className="intelSubValue" style={{ color }}>{value}</span>
    </div>
  );
}

/* ===== AI 代码影响面板 ===== */

function AiCodeImpactPanel({ data }: { data: AiCodeImpactResponse }) {
  const aiPct = Math.round(data.aiPercent);
  const humanPct = Math.round(data.humanPercent);

  return (
    <div className="opsPanel">
      <div className="opsPanelHeader">
        <h2>AI 代码影响</h2>
        <span>{data.totalPRs} 个 PR</span>
      </div>
      <div style={{ display: "grid", gap: 16, marginTop: 12 }}>
        <BarRow
          label="AI 生成"
          value={aiPct}
          count={data.aiPRs}
          color="var(--accent)"
          max={100}
        />
        <BarRow
          label="人工编写"
          value={humanPct}
          count={data.humanPRs}
          color="var(--muted)"
          max={100}
        />
      </div>
    </div>
  );
}

/* ===== 审查压力面板 ===== */

function ReviewPressurePanel({ data }: { data: ReviewPressureResponse }) {
  const maxLoad = Math.max(1, ...data.reviewers.map((r) => r.loadScore));

  return (
    <div className="opsPanel">
      <div className="opsPanelHeader">
        <h2>审查压力</h2>
        <span>{data.reviewers.length} 名审查者</span>
      </div>
      <div style={{ display: "grid", gap: 12, marginTop: 12 }}>
        {data.reviewers.map((r) => (
          <BarRow
            key={r.reviewerId}
            label={r.reviewerId}
            value={r.loadScore}
            count={r.activeReviews}
            suffix="个活跃审查"
            color={loadColor(r.loadScore)}
            max={maxLoad}
          />
        ))}
      </div>
    </div>
  );
}

/* ===== 通用柱状行 ===== */

function BarRow({
  label,
  value,
  count,
  suffix,
  color,
  max
}: {
  label: string;
  value: number;
  count: number;
  suffix?: string;
  color: string;
  max: number;
}) {
  const pct = max > 0 ? Math.min((value / max) * 100, 100) : 0;
  return (
    <div className="intelBarRow">
      <div className="intelBarLabel">
        <span>{label}</span>
        <span className="muted" style={{ fontSize: 12 }}>
          {count}{suffix ? ` ${suffix}` : ""}
        </span>
      </div>
      <div className="intelBarWrap">
        <div
          className="intelBarFill"
          style={{ width: `${pct}%`, background: color }}
        />
      </div>
      <span className="intelBarValue" style={{ color }}>{Math.round(value)}</span>
    </div>
  );
}

/* ===== 风险热力图表格 ===== */

function RiskHeatmapTable({ items }: { items: RiskHeatmapItem[] }) {
  return (
    <div className="opsPanel" style={{ marginTop: 16 }}>
      <div className="opsPanelHeader">
        <h2>风险热力图</h2>
        <span>{items.length} 个模块</span>
      </div>
      <div className="opsTableWrap">
        <table className="opsTable">
          <thead>
            <tr>
              <th>模块</th>
              <th>风险评分</th>
              <th>发现数量</th>
              <th>风险等级</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={`${item.repoId}-${item.moduleName}`}>
                <td>
                  <strong>{item.moduleName}</strong>
                </td>
                <td>
                  <span style={{ fontWeight: 700, color: healthColor(item.riskScore) }}>
                    {Math.round(item.riskScore)}
                  </span>
                </td>
                <td>{item.findingsCount}</td>
                <td>
                  <span className={`riskBadge ${riskClass(item.riskScore)}`}>
                    {riskLabel(item.riskScore)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ===== 风险集中度面板 ===== */

function RiskConcentrationPanel({ items }: { items: RiskConcentrationItem[] }) {
  return (
    <div className="opsPanel" style={{ marginTop: 16 }}>
      <div className="opsPanelHeader">
        <h2>风险集中度</h2>
        <span>{items.length} 个热点</span>
      </div>
      <ul className="detailList" style={{ marginTop: 8 }}>
        {items.map((item, idx) => (
          <li key={idx}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <code style={{ fontSize: 13, fontWeight: 600 }}>{item.path}</code>
              <span className={`riskBadge ${riskClass(item.riskScore)}`}>
                {riskLabel(item.riskScore)}
              </span>
            </div>
            <div style={{ display: "flex", gap: 16, marginTop: 4 }}>
              <small className="muted">风险评分: <strong style={{ color: healthColor(item.riskScore) }}>{Math.round(item.riskScore)}</strong></small>
              <small className="muted">发现: {item.findingCount}</small>
              <small className="muted">事件: {item.incidentCount}</small>
              <small className="muted">影响仓库: {item.affectedRepos}</small>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
