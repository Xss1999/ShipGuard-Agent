"use client";

import { useState, useEffect } from "react";
import type {
  OrgDto,
  DeliveryMetricsDto,
  BottleneckAnalysisDto,
  RecommendationsResponseDto,
  TrendsDto,
  WeeklyReportDto,
  RecommendationDto
} from "../../dashboard-api";

/* 内部 API 代理，绕过 CORS 调用同域 API Route */
async function apiProxy(action: string, orgId: string): Promise<unknown> {
  const params = new URLSearchParams({ action, orgId });
  const res = await fetch(`/dashboard/autopilot/analytics/api?${params}`);
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? "请求失败");
  return json.data ?? json;
}

/* 优先级标签映射 */
const priorityLabels: Record<string, string> = {
  critical: "严重",
  high: "高",
  medium: "中",
  low: "低"
};

const priorityColors: Record<string, { bg: string; text: string }> = {
  critical: { bg: "#fecaca", text: "#991b1b" },
  high: { bg: "#fed7aa", text: "#9a3412" },
  medium: { bg: "#fef08a", text: "#854d0e" },
  low: { bg: "#bbf7d0", text: "#166534" }
};

export function AutopilotAnalyticsClient({ orgs, login }: { orgs: OrgDto[]; login: string }) {
  const [selectedOrgId, setSelectedOrgId] = useState<string>(orgs[0]?.id ?? "");
  const [metrics, setMetrics] = useState<DeliveryMetricsDto | null>(null);
  const [bottlenecks, setBottlenecks] = useState<BottleneckAnalysisDto | null>(null);
  const [recommendations, setRecommendations] = useState<RecommendationsResponseDto | null>(null);
  const [trends, setTrends] = useState<TrendsDto | null>(null);
  const [weeklyReport, setWeeklyReport] = useState<WeeklyReportDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<"overview" | "bottlenecks" | "recommendations" | "trends">("overview");

  /* 组织变化时拉取全部分析数据 */
  const loadAnalytics = (orgId: string) => {
    if (!orgId) return;
    setLoading(true);
    setError("");
    setMetrics(null);
    setBottlenecks(null);
    setRecommendations(null);
    setTrends(null);
    setWeeklyReport(null);

    Promise.all([
      apiProxy("metrics", orgId)
        .then((r) => setMetrics(r as DeliveryMetricsDto))
        .catch(() => null),
      apiProxy("bottlenecks", orgId)
        .then((r) => setBottlenecks(r as BottleneckAnalysisDto))
        .catch(() => null),
      apiProxy("recommendations", orgId)
        .then((r) => setRecommendations(r as RecommendationsResponseDto))
        .catch(() => null),
      apiProxy("trends", orgId)
        .then((r) => setTrends(r as TrendsDto))
        .catch(() => null),
      apiProxy("weeklyReport", orgId)
        .then((r) => setWeeklyReport(r as WeeklyReportDto))
        .catch(() => null)
    ])
      .catch((e) => setError(e instanceof Error ? e.message : "数据加载失败"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadAnalytics(selectedOrgId);
  }, [selectedOrgId]);

  /* 渲染组织选择器 */
  const renderOrgSelector = () => {
    if (orgs.length <= 1) return null;
    return (
      <div className="opsPanel">
        <div className="opsPanelHeader">
          <h2>组织选择</h2>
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
    );
  };

  /* 渲染 Tab 导航 */
  const renderTabs = () => {
    const tabs: Array<{ key: typeof activeTab; label: string }> = [
      { key: "overview", label: "概览" },
      { key: "bottlenecks", label: "瓶颈分析" },
      { key: "recommendations", label: "优化建议" },
      { key: "trends", label: "趋势" }
    ];

    return (
      <div style={{ marginTop: 16, display: "flex", gap: 8, flexWrap: "wrap" }}>
        {tabs.map((tab) => (
          <button
            key={tab.key}
            className={
              activeTab === tab.key
                ? "primaryAction smallAction"
                : "secondaryAction smallAction"
            }
            onClick={() => setActiveTab(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </div>
    );
  };

  /* ======================== 概览 Tab ======================== */
  const renderOverview = () => {
    if (!metrics) {
      return (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 40, textAlign: "center" }}>
            <p className="muted">暂无交付指标数据</p>
          </div>
        </div>
      );
    }

    /* 将 metrics.metrics 对象展开为卡片 */
    const metricEntries = metrics.metrics && typeof metrics.metrics === "object"
      ? Object.entries(metrics.metrics as Record<string, unknown>)
      : [];

    return (
      <div style={{ marginTop: 16 }}>
        {/* 指标卡片网格 */}
        {metricEntries.length > 0 && (
          <div className="opsPanel">
            <div className="opsPanelHeader">
              <h2>关键交付指标</h2>
            </div>
            <div className="opsMetricGrid" style={{ padding: "12px 24px 24px" }}>
              {metricEntries.map(([key, value]) => (
                <article key={key} style={{ padding: 16, background: "var(--bg-secondary, #f9fafb)", borderRadius: 8, border: "1px solid var(--border, #e5e7eb)" }}>
                  <p className="muted" style={{ margin: 0, fontSize: 13, textTransform: "capitalize" }}>
                    {key.replace(/_/g, " ")}
                  </p>
                  <p style={{ margin: "4px 0 0", fontSize: 24, fontWeight: 700 }}>
                    {typeof value === "number" ? value.toLocaleString() : String(value ?? "-")}
                  </p>
                </article>
              ))}
            </div>
          </div>
        )}

        {/* 时间范围信息 */}
        {metrics.time_range && (
          <div className="opsPanel" style={{ marginTop: 16 }}>
            <div className="opsPanelHeader">
              <h2>数据时段</h2>
            </div>
            <div style={{ padding: "12px 24px 24px" }}>
              <p className="muted">
                {metrics.time_range.from} ~ {metrics.time_range.to}
              </p>
              {metrics.generated_at && (
                <p className="muted">生成时间: {new Date(metrics.generated_at).toLocaleString()}</p>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  /* ======================== 瓶颈分析 Tab ======================== */
  const renderBottlenecks = () => {
    if (!bottlenecks) {
      return (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 40, textAlign: "center" }}>
            <p className="muted">暂无瓶颈分析数据</p>
          </div>
        </div>
      );
    }

    /* 按 avg_duration_hours 降序排列瓶颈列表 */
    const sortedBottlenecks = [...bottlenecks.bottlenecks].sort(
      (a, b) => b.avg_duration_hours - a.avg_duration_hours
    );

    /* 计算最大时长用于条形图比例 */
    const maxDuration = Math.max(
      ...bottlenecks.step_durations.map((s) => s.p95_hours),
      1
    );

    return (
      <div style={{ marginTop: 16 }}>
        {/* 瓶颈列表 */}
        <div className="opsPanel">
          <div className="opsPanelHeader">
            <h2>瓶颈列表</h2>
          </div>
          {sortedBottlenecks.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center" }}>
              <p className="muted">暂无瓶颈</p>
            </div>
          ) : (
            <div className="opsTableWrap">
              <table className="opsTable">
                <thead>
                  <tr>
                    <th>步骤</th>
                    <th>平均耗时 (小时)</th>
                    <th>频率</th>
                    <th>优化建议</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedBottlenecks.map((item, idx) => {
                    const isHigh = item.avg_duration_hours > 2;
                    return (
                      <tr key={idx}>
                        <td><strong>{item.step_name}</strong></td>
                        <td style={{ color: isHigh ? "var(--danger, #dc2626)" : "inherit" }}>
                          {item.avg_duration_hours.toFixed(2)}
                        </td>
                        <td>{item.frequency}</td>
                        <td className="muted">{item.recommendation}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* 步骤耗时分布 */}
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div className="opsPanelHeader">
            <h2>步骤耗时分布</h2>
          </div>
          {bottlenecks.step_durations.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center" }}>
              <p className="muted">暂无步骤耗时数据</p>
            </div>
          ) : (
            <div className="opsTableWrap">
              <table className="opsTable">
                <thead>
                  <tr>
                    <th>步骤</th>
                    <th>平均 (h)</th>
                    <th>P50 (h)</th>
                    <th>P95 (h)</th>
                    <th>数量</th>
                    <th>分布</th>
                  </tr>
                </thead>
                <tbody>
                  {bottlenecks.step_durations.map((item, idx) => {
                    const barWidth = Math.round((item.p95_hours / maxDuration) * 100);
                    return (
                      <tr key={idx}>
                        <td><strong>{item.step_name}</strong></td>
                        <td>{item.avg_hours.toFixed(2)}</td>
                        <td>{item.p50_hours.toFixed(2)}</td>
                        <td>{item.p95_hours.toFixed(2)}</td>
                        <td>{item.count}</td>
                        <td>
                          <div
                            style={{
                              width: `${Math.max(barWidth, 4)}%`,
                              height: 12,
                              background: "var(--primary, #2563eb)",
                              borderRadius: 4,
                              minWidth: 4
                            }}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  };

  /* ======================== 优化建议 Tab ======================== */
  const renderRecommendations = () => {
    /* 合并来自 recommendations 和 weeklyReport 的建议 */
    const allRecs: RecommendationDto[] = [
      ...(recommendations?.recommendations ?? []),
      ...(weeklyReport?.recommendations ?? [])
    ];

    if (allRecs.length === 0) {
      return (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 40, textAlign: "center" }}>
            <p className="muted">暂无优化建议</p>
          </div>
        </div>
      );
    }

    /* 按优先级排序 */
    const priorityOrder: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
    const sortedRecs = [...allRecs].sort(
      (a, b) => (priorityOrder[a.priority] ?? 99) - (priorityOrder[b.priority] ?? 99)
    );

    return (
      <div style={{ marginTop: 16 }}>
        <div className="opsPanel">
          <div className="opsPanelHeader">
            <h2>优化建议 ({sortedRecs.length})</h2>
          </div>
          <div style={{ padding: "0 24px 24px" }}>
            {sortedRecs.map((rec, idx) => {
              const colors = priorityColors[rec.priority] ?? { bg: "#e5e7eb", text: "#374151" };
              return (
                <article
                  key={idx}
                  style={{
                    marginTop: idx > 0 ? 16 : 0,
                    padding: 20,
                    background: "var(--bg-secondary, #f9fafb)",
                    borderRadius: 8,
                    border: "1px solid var(--border, #e5e7eb)"
                  }}
                >
                  {/* 优先级标签 + 标题 */}
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                    <span
                      style={{
                        display: "inline-block",
                        padding: "2px 10px",
                        borderRadius: 12,
                        fontSize: 12,
                        fontWeight: 600,
                        background: colors.bg,
                        color: colors.text
                      }}
                    >
                      {priorityLabels[rec.priority] ?? rec.priority}
                    </span>
                    <strong style={{ fontSize: 16 }}>{rec.title}</strong>
                  </div>

                  {/* 描述 */}
                  <p className="muted" style={{ margin: "0 0 12px" }}>{rec.description}</p>

                  {/* 当前 vs 建议 */}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 8 }}>
                    <div style={{ padding: 12, background: "#fef2f2", borderRadius: 6 }}>
                      <p className="muted" style={{ margin: 0, fontSize: 12 }}>当前</p>
                      <p style={{ margin: "4px 0 0", fontWeight: 600, color: "var(--danger, #dc2626)" }}>
                        {rec.current_value}
                      </p>
                    </div>
                    <div style={{ padding: 12, background: "#f0fdf4", borderRadius: 6 }}>
                      <p className="muted" style={{ margin: 0, fontSize: 12 }}>建议</p>
                      <p style={{ margin: "4px 0 0", fontWeight: 600, color: "var(--success, #16a34a)" }}>
                        {rec.suggested_value}
                      </p>
                    </div>
                  </div>

                  {/* 影响描述 */}
                  {rec.impact && (
                    <p className="muted" style={{ margin: "12px 0 0", fontSize: 13 }}>
                      预期影响: {rec.impact}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </div>

        {/* 周报概要（如有） */}
        {weeklyReport?.summary && typeof weeklyReport.summary === "object" && Object.keys(weeklyReport.summary).length > 0 && (
          <div className="opsPanel" style={{ marginTop: 16 }}>
            <div className="opsPanelHeader">
              <h2>周报概要</h2>
            </div>
            <div style={{ padding: "12px 24px 24px" }}>
              <pre className="patchDiff" style={{ maxHeight: 300 }}>
                {JSON.stringify(weeklyReport.summary, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </div>
    );
  };

  /* ======================== 趋势 Tab ======================== */
  const renderTrends = () => {
    if (!trends) {
      return (
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div style={{ padding: 40, textAlign: "center" }}>
            <p className="muted">暂无趋势数据</p>
          </div>
        </div>
      );
    }

    return (
      <div style={{ marginTop: 16 }}>
        {/* 回滚趋势 */}
        <div className="opsPanel">
          <div className="opsPanelHeader">
            <h2>回滚趋势</h2>
            {trends.days && <span className="muted">近 {trends.days} 天</span>}
          </div>
          {trends.rollback_trend.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center" }}>
              <p className="muted">暂无回滚数据</p>
            </div>
          ) : (
            <div className="opsTableWrap">
              <table className="opsTable">
                <thead>
                  <tr>
                    <th>日期</th>
                    <th>回滚次数</th>
                  </tr>
                </thead>
                <tbody>
                  {trends.rollback_trend.map((item, idx) => (
                    <tr key={idx}>
                      <td>{item.date}</td>
                      <td>
                        <span className={`riskBadge ${item.count > 3 ? "risk-critical" : item.count > 0 ? "risk-medium" : "risk-low"}`}>
                          {item.count}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* 步骤耗时趋势 */}
        <div className="opsPanel" style={{ marginTop: 16 }}>
          <div className="opsPanelHeader">
            <h2>步骤耗时趋势</h2>
          </div>
          {trends.step_durations.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center" }}>
              <p className="muted">暂无步骤耗时数据</p>
            </div>
          ) : (
            <div className="opsTableWrap">
              <table className="opsTable">
                <thead>
                  <tr>
                    <th>步骤</th>
                    <th>平均 (h)</th>
                    <th>P50 (h)</th>
                    <th>P95 (h)</th>
                    <th>数量</th>
                  </tr>
                </thead>
                <tbody>
                  {trends.step_durations.map((item, idx) => (
                    <tr key={idx}>
                      <td><strong>{item.step_name}</strong></td>
                      <td>{item.avg_hours.toFixed(2)}</td>
                      <td>{item.p50_hours.toFixed(2)}</td>
                      <td>{item.p95_hours.toFixed(2)}</td>
                      <td>{item.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  };

  /* ======================== 主渲染 ======================== */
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
      {renderOrgSelector()}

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

      {!loading && (
        <>
          {renderTabs()}
          {activeTab === "overview" && renderOverview()}
          {activeTab === "bottlenecks" && renderBottlenecks()}
          {activeTab === "recommendations" && renderRecommendations()}
          {activeTab === "trends" && renderTrends()}
        </>
      )}
    </div>
  );
}
