import Link from "next/link";
import { redirect } from "next/navigation";
import type { PilotPrItemDto, PilotSummaryDto } from "@shipguard/shared";
import { currentSession } from "../../auth/server-session";
import { isAlphaMaintainer } from "../maintainer";
import { fetchPilotPullRequests, fetchPilotSummary } from "./pilot-api";

interface AlphaPilotPageProps {
  searchParams?: Promise<{
    window_hours?: string;
  }>;
}

export default async function AlphaPilotPage({
  searchParams
}: AlphaPilotPageProps) {
  const query = (await searchParams) ?? {};
  const session = await currentSession();
  if (!session) {
    redirect("/auth/github/start?return_to=/alpha/pilot");
  }
  if (!isAlphaMaintainer(session.login)) {
    return renderForbidden(session.login);
  }

  const windowHours = parseWindowHours(query.window_hours);
  const [summary, prs] = await Promise.all([
    fetchPilotSummary(windowHours),
    fetchPilotPullRequests(windowHours)
  ]);

  return (
    <main className="shell opsShell">
      <section className="topbar">
        <div>
          <p className="eyebrow">Alpha Pilot</p>
          <h1>ShipGuard Pilot Operations</h1>
          <p className="muted">
            Signed in as {session.login}. Window: {windowHours} hours.
          </p>
        </div>
        <form action="/auth/logout" method="post">
          <button className="secondaryAction" type="submit">
            Sign out
          </button>
        </form>
      </section>

      <PilotSummary summary={summary} />
      <PilotPrTable items={prs.items} />
    </main>
  );
}

function PilotSummary({ summary }: { summary: PilotSummaryDto }) {
  return (
    <section className="opsMetricGrid" aria-label="Pilot summary">
      <article>
        <span>PRs</span>
        <strong>{summary.prs.total}</strong>
        <small>
          {summary.prs.with_reports} with reports, {summary.prs.with_feedback} with
          feedback
        </small>
      </article>
      <article>
        <span>Success rate</span>
        <strong>{percent(summary.jobs.success_rate)}</strong>
        <small>
          {summary.jobs.succeeded}/{summary.jobs.total} jobs succeeded
        </small>
      </article>
      <article>
        <span>Feedback coverage</span>
        <strong>{percent(summary.feedback.feedback_coverage_rate)}</strong>
        <small>{summary.feedback.total_feedback} feedback records</small>
      </article>
      <article>
        <span>Human score</span>
        <strong>{summary.feedback.average_human_score ?? "n/a"}</strong>
        <small>5 accurate, 3 partial, 1 incorrect</small>
      </article>
      <article>
        <span>High-risk accepted</span>
        <strong>
          {percent(summary.feedback.high_risk_finding_acceptance_rate)}
        </strong>
        <small>
          {summary.feedback.high_risk_accepted_count}/
          {summary.feedback.high_risk_report_count} reports
        </small>
      </article>
      <article>
        <span>Suggestion adoption</span>
        <strong>{percent(summary.feedback.suggestion_adoption_rate)}</strong>
        <small>
          {summary.feedback.adopted_suggestion_count}/
          {summary.feedback.suggestion_report_count} reports
        </small>
      </article>
    </section>
  );
}

function PilotPrTable({ items }: { items: PilotPrItemDto[] }) {
  return (
    <section className="opsPanel">
      <div className="opsPanelHeader">
        <h2>Pilot PRs</h2>
        <span>{items.length} items</span>
      </div>
      {items.length > 0 ? (
        <div className="opsTableWrap">
          <table className="opsTable">
            <thead>
              <tr>
                <th>PR</th>
                <th>Report</th>
                <th>Job</th>
                <th>Check</th>
                <th>Feedback</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.pull_request.id}>
                  <td>
                    <strong>
                      {item.repository.full_name} #{item.pull_request.number}
                    </strong>
                    <span>{item.pull_request.title}</span>
                    <code>{item.pull_request.head_sha ?? "no head sha"}</code>
                  </td>
                  <td>
                    {item.latest_report ? (
                      <>
                        <Link href={`/reports/${item.latest_report.id}`}>
                          {item.latest_report.recommendation}
                        </Link>
                        <span className={`riskBadge risk-${item.latest_report.risk_level}`}>
                          {item.latest_report.risk_level}
                        </span>
                      </>
                    ) : (
                      <span className="muted">No report</span>
                    )}
                  </td>
                  <td>
                    {item.latest_job ? (
                      <>
                        <strong>{item.latest_job.status}</strong>
                        {item.latest_job.error_code ? (
                          <small>{item.latest_job.error_code}</small>
                        ) : null}
                      </>
                    ) : (
                      <span className="muted">No job</span>
                    )}
                  </td>
                  <td>
                    {item.github_check ? (
                      <>
                        <strong>
                          {item.github_check.conclusion ?? item.github_check.status}
                        </strong>
                        {item.github_check.publish_error ? (
                          <small>{item.github_check.publish_error}</small>
                        ) : null}
                      </>
                    ) : (
                      <span className="muted">No check</span>
                    )}
                  </td>
                  <td>
                    <strong>
                      {item.feedback.has_feedback ? "Collected" : "Missing"}
                    </strong>
                    <small>
                      {item.feedback.total} total,{" "}
                      {item.feedback.labels.adopted_suggestion} adopted
                    </small>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">No pilot PRs were found for this window.</p>
      )}
    </section>
  );
}

function renderForbidden(login: string) {
  return (
    <main className="shell opsShell">
      <section className="topbar">
        <div>
          <p className="eyebrow">Access denied</p>
          <h1>Alpha pilot unavailable</h1>
          <p className="muted">{login} is not configured as an alpha maintainer.</p>
        </div>
        <form action="/auth/logout" method="post">
          <button className="secondaryAction" type="submit">
            Sign out
          </button>
        </form>
      </section>
    </main>
  );
}

function parseWindowHours(value: string | undefined): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 168;
  }
  return Math.min(Math.floor(parsed), 24 * 90);
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}
