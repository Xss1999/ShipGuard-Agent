import Link from "next/link";
import { redirect } from "next/navigation";
import { currentSession } from "../../auth/server-session";
import {
  apiGet,
  type OrgDto,
  type RiskSummaryDto,
  type FindingBreakdownDto,
  type ValueReportDto
} from "../dashboard-api";
import { AnalyticsClient } from "./analytics-client";

export default async function AnalyticsPage() {
  const session = await currentSession();
  if (!session) redirect("/auth/github/start?return_to=/dashboard/analytics");

  const orgs = await apiGet<OrgDto[]>("/api/v1/organizations", session.login, session.githubId);
  const org = orgs[0];

  let riskSummary: RiskSummaryDto | null = null;
  let findingBreakdown: FindingBreakdownDto | null = null;
  let valueReport: ValueReportDto | null = null;

  if (org) {
    try {
      [riskSummary, findingBreakdown, valueReport] = await Promise.all([
        apiGet<RiskSummaryDto>(`/api/v1/orgs/${org.id}/analytics/risk-summary`, session.login, session.githubId),
        apiGet<FindingBreakdownDto>(`/api/v1/orgs/${org.id}/analytics/finding-breakdown`, session.login, session.githubId),
        apiGet<ValueReportDto>(`/api/v1/orgs/${org.id}/analytics/value-report`, session.login, session.githubId)
      ]);
    } catch {
      // analytics may not have data yet
    }
  }

  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <p className="eyebrow">Analytics</p>
          <h1>ShipGuard Analytics</h1>
          <p className="muted">
            {org ? `${org.name} · ${session.login}` : session.login}
          </p>
        </div>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <Link href="/dashboard" className="secondaryAction smallAction">Dashboard</Link><Link href="/dashboard/rules" className="secondaryAction smallAction">Rules</Link><Link href="/dashboard/memories" className="secondaryAction smallAction">Memory</Link><Link href="/dashboard/analytics" className="secondaryAction smallAction">Analytics</Link><Link href="/dashboard/reports" className="secondaryAction smallAction">Reports</Link><Link href="/dashboard/members" className="secondaryAction smallAction">Members</Link><Link href="/dashboard/settings" className="secondaryAction smallAction">Settings</Link><Link href="/dashboard/audit-logs" className="secondaryAction smallAction">Audit Log</Link><Link href="/dashboard/agent-tasks" className="secondaryAction smallAction">Agent Tasks</Link><Link href="/dashboard/releases" className="secondaryAction smallAction">Releases</Link><Link href="/dashboard/intelligence" className="secondaryAction smallAction">Intelligence</Link><Link href="/dashboard/policies" className="secondaryAction smallAction">Policies</Link><Link href="/dashboard/enterprise" className="secondaryAction smallAction">Enterprise</Link><Link href="/dashboard/delivery-graph" className="secondaryAction smallAction">Delivery Graph</Link><Link href="/dashboard/auto-merge" className="secondaryAction smallAction">Auto Merge</Link><Link href="/dashboard/delivery-workflows" className="secondaryAction smallAction">Workflows</Link><Link href="/dashboard/autopilot" className="secondaryAction smallAction">Autopilot</Link>
          <form action="/auth/logout" method="post">
            <button className="secondaryAction smallAction" type="submit">Sign out</button>
          </form>
        </div>
      </section>

      {!org ? (
        <p className="muted" style={{ marginTop: 24 }}>No organization found.</p>
      ) : (
        <>
          {!riskSummary ? (
            <p className="muted" style={{ marginTop: 24 }}>No analytics data available yet. Reports will appear after PRs are analyzed.</p>
          ) : (
            <>
              <RiskSection summary={riskSummary} />
              <FindingSection breakdown={findingBreakdown} />
              <ValueSection report={valueReport} />
            </>
          )}
          <AnalyticsClient orgId={org.id} login={session.login} />
        </>
      )}
    </main>
  );
}

function RiskSection({ summary }: { summary: RiskSummaryDto }) {
  const total = summary.total_reports;
  const levels = [
    { key: "low", color: "var(--accent)" },
    { key: "medium", color: "var(--warning)" },
    { key: "high", color: "var(--danger)" },
    { key: "critical", color: "#7f1d1d" }
  ];

  return (
    <section className="opsPanel" style={{ marginTop: 24 }}>
      <h2>Risk Distribution</h2>
      <p className="muted">{total} reports in the last {summary.period_hours} hours</p>
      <div style={{ marginTop: 16 }}>
        {levels.map((level) => {
          const count = summary.risk_distribution[level.key] ?? 0;
          const pct = total > 0 ? (count / total) * 100 : 0;
          return (
            <div key={level.key} style={{ marginBottom: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <strong style={{ textTransform: "capitalize" }}>{level.key}</strong>
                <span>{count} ({pct.toFixed(1)}%)</span>
              </div>
              <div
                style={{
                  height: 24,
                  background: "#eef2f7",
                  borderRadius: 4,
                  overflow: "hidden"
                }}
              >
                <div
                  style={{
                    height: "100%",
                    width: `${pct}%`,
                    background: level.color,
                    borderRadius: 4,
                    transition: "width 0.3s"
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <h3 style={{ marginTop: 24 }}>Merge Recommendations</h3>
      <div className="compactList" style={{ marginTop: 8 }}>
        {Object.entries(summary.recommendation_distribution).map(([rec, count]) => (
          <li key={rec}>
            <strong style={{ textTransform: "capitalize" }}>{rec.replace(/_/g, " ")}</strong>
            <span>{count}</span>
          </li>
        ))}
      </div>
    </section>
  );
}

function FindingSection({ breakdown }: { breakdown: FindingBreakdownDto | null }) {
  if (!breakdown) return null;

  return (
    <section className="opsPanel" style={{ marginTop: 16 }}>
      <h2>Finding Breakdown</h2>

      <h3>By Severity</h3>
      <div className="opsMetricGrid" style={{ marginTop: 8 }}>
        {Object.entries(breakdown.by_severity).map(([severity, count]) => (
          <article key={severity}>
            <span className={`riskBadge risk-${severity}`}>{severity}</span>
            <strong>{count}</strong>
          </article>
        ))}
      </div>

      <h3 style={{ marginTop: 24 }}>By Category</h3>
      <div className="compactList" style={{ marginTop: 8 }}>
        {Object.entries(breakdown.by_category)
          .sort(([, a], [, b]) => b - a)
          .map(([category, count]) => (
            <li key={category}>
              <strong style={{ textTransform: "capitalize" }}>{category.replace(/_/g, " ")}</strong>
              <span>{count}</span>
            </li>
          ))}
      </div>

      {breakdown.top_files.length > 0 && (
        <>
          <h3 style={{ marginTop: 24 }}>Top Files with Findings</h3>
          <div className="compactList" style={{ marginTop: 8 }}>
            {breakdown.top_files.slice(0, 10).map((file) => (
              <li key={file.path}>
                <code>{file.path}</code>
                <span>{file.count} findings</span>
              </li>
            ))}
          </div>
        </>
      )}

      <p style={{ marginTop: 16 }}>
        <strong>False Positive Rate:</strong>{" "}
        {(breakdown.false_positive_rate * 100).toFixed(1)}%
      </p>
    </section>
  );
}

function ValueSection({ report }: { report: ValueReportDto | null }) {
  if (!report) return null;

  return (
    <section className="opsPanel" style={{ marginTop: 16 }}>
      <h2>Value Report</h2>
      <div className="opsMetricGrid" style={{ marginTop: 12 }}>
        <article>
          <span>Total Reports</span>
          <strong>{report.total_reports}</strong>
        </article>
        <article>
          <span>PRs Analyzed</span>
          <strong>{report.total_prs_analyzed}</strong>
        </article>
        <article>
          <span>Feedback Rate</span>
          <strong>{(report.report_feedback_rate * 100).toFixed(1)}%</strong>
        </article>
        <article>
          <span>Rules Configured</span>
          <strong>{report.rules_configured}</strong>
        </article>
        <article>
          <span>Active Memories</span>
          <strong>{report.memories_active}</strong>
        </article>
        <article>
          <span>Report Open Rate</span>
          <strong>{(report.open_rate * 100).toFixed(1)}%</strong>
        </article>
        <article>
          <span>Avg. Session Duration</span>
          <strong>{Math.round(report.avg_session_duration_seconds)}s</strong>
        </article>
        <article>
          <span>Total Sessions</span>
          <strong>{report.total_sessions}</strong>
        </article>
      </div>

      {report.high_risk_pr_trend.length > 0 && (
        <>
          <h3 style={{ marginTop: 24 }}>High-Risk PR Trend</h3>
          <div className="opsTableWrap" style={{ marginTop: 8 }}>
            <table className="opsTable">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>High-Risk PRs</th>
                </tr>
              </thead>
              <tbody>
                {report.high_risk_pr_trend.map((item) => (
                  <tr key={item.date}>
                    <td>{new Date(item.date).toLocaleDateString()}</td>
                    <td>{item.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
