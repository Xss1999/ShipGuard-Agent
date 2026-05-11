import { notFound, redirect } from "next/navigation";
import { currentSession } from "../../auth/server-session";
import {
  authorizeReportAccess,
  approveAgentTask,
  createAgentTask,
  fetchReportAgentTasks,
  fetchReport,
  fetchFeedbackSummary,
  ReportApiError,
  rejectAgentTask,
  requestManualRerun,
  submitFeedback
} from "../report-api";
import type { AgentTaskDto, AgentTaskType } from "@shipguard/shared";
import { buildReportViewModel, ChangeGraphViewModel } from "../report-view-model";
import { ReportSessionTracker } from "./report-session-tracker";

const REPORT_FEEDBACK_LABEL_VALUES = [
  "false_positive",
  "missed_risk",
  "useful_missing_test",
  "adopted_suggestion"
] as const;

interface ReportPageProps {
  params: Promise<{
    reportId: string;
  }>;
  searchParams?: Promise<{
    rerun_job?: string;
    agent_task?: string;
    agent_task_transition?: string;
  }>;
}

export default async function ReportPage({
  params,
  searchParams
}: ReportPageProps) {
  const { reportId } = await params;
  const query = (await searchParams) ?? {};
  const session = await currentSession();
  if (!session) {
    redirect(loginUrl(reportId));
  }

  const report = await loadReportOrThrow(reportId);
  const access = await loadAccessOrForbidden(reportId, session.login);
  if (!access) {
    return renderForbidden();
  }

  const viewModel = buildReportViewModel(report);
  const feedbackSummary = await loadFeedbackSummary(reportId);
  const agentTasks = await loadAgentTasks(reportId);

  return (
    <main className="shell reportShell">
      <ReportSessionTracker reportId={report.id} />
      <section className="reportHeader">
        <div>
          <p className="eyebrow">Report Detail</p>
          <h1>{viewModel.repositoryFullName}</h1>
          <p className="muted">
            PR{" "}
            {viewModel.pullRequestNumber
              ? `#${viewModel.pullRequestNumber}`
              : viewModel.pullRequestId}
            {" · "}
            {viewModel.pullRequestTitle}
          </p>
          <p className="muted">Signed in as {session.login}</p>
        </div>
        <div className="reportActions">
          <span className={`riskBadge risk-${viewModel.riskLevel}`}>
            {viewModel.riskLevel}
          </span>
          <form action={rerunAnalysis}>
            <input type="hidden" name="reportId" value={viewModel.reportId} />
            <input
              type="hidden"
              name="pullRequestId"
              value={viewModel.pullRequestId}
            />
            <button className="primaryAction" type="submit">
              Rerun analysis
            </button>
          </form>
          <form action="/auth/logout" method="post">
            <button className="secondaryAction" type="submit">
              Sign out
            </button>
          </form>
        </div>
      </section>

      {query.rerun_job ? (
        <p className="notice">Queued manual analysis job {query.rerun_job}.</p>
      ) : null}

      {query.agent_task ? (
        <p className="notice">Queued agent task {query.agent_task}.</p>
      ) : null}

      {query.agent_task_transition ? (
        <p className="notice">Updated agent task {query.agent_task_transition}.</p>
      ) : null}

      <section className="reportLayout">
        <div className="reportMain">
          <section>
            <h2>Summary</h2>
            <p>{viewModel.summary}</p>
          </section>

          <section>
            <h2>Findings</h2>
            {viewModel.findings.length > 0 ? (
              <div className="stack">
                {viewModel.findings.map((finding, index) => (
                  <article className="findingItem" key={finding.id ?? `${finding.title}-${index}`}>
                    <div className="itemHeader">
                      <strong>{finding.title}</strong>
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        {(finding as any).category ? (
                          <span className={`categoryBadge cat-${(finding as any).category}`}>
                            {(finding as any).category}
                          </span>
                        ) : null}
                        <span>{finding.severity}</span>
                        {typeof (finding as any).confidence === "number" ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--muted)" }}>
                            <span className="confidenceBar">
                              <span className="confidenceBarFill" style={{ width: `${Math.round((finding as any).confidence * 100)}%` }} />
                            </span>
                            {Math.round((finding as any).confidence * 100)}%
                          </span>
                        ) : null}
                        {finding.id ? (
                          <code style={{ fontSize: 10, color: "var(--muted)", cursor: "pointer" }} title="Click to copy" onClick={() => navigator.clipboard?.writeText(finding.id)}>
                            {finding.id.slice(0, 16)}…
                          </code>
                        ) : null}
                      </div>
                    </div>
                    <p>{finding.description}</p>
                    {finding.file_path ? (
                      <code className="inlineCode">{finding.file_path}</code>
                    ) : null}
                    {Array.isArray((finding as any).source_refs) && (finding as any).source_refs.length > 0 ? (
                      <div style={{ marginTop: 4 }}>
                        {(finding as any).source_refs.map((ref: any, ri: number) => (
                          <code key={ri} className="inlineCode" style={{ fontSize: 12, marginRight: 8 }}>
                            {ref.path}{ref.start_line != null ? `:${ref.start_line}${ref.end_line != null ? `-${ref.end_line}` : ""}` : ""}
                          </code>
                        ))}
                      </div>
                    ) : null}
                    {finding.recommendation ? (
                      <p className="muted">{finding.recommendation}</p>
                    ) : null}
                    <form action={requestAgentTask} className="inlineForm">
                      <input type="hidden" name="reportId" value={viewModel.reportId} />
                      <input type="hidden" name="taskType" value="implement_fix" />
                      <input type="hidden" name="sourceType" value="finding" />
                      <input type="hidden" name="sourceIndex" value={index} />
                      <input
                        type="hidden"
                        name="instructions"
                        value="Generate a focused patch suggestion for this finding."
                      />
                      <button className="secondaryAction smallAction" type="submit">
                        Request agent fix
                      </button>
                    </form>
                  </article>
                ))}
              </div>
            ) : (
              <p className="muted">No findings were reported.</p>
            )}
          </section>

          <section>
            <h2>Missing Tests</h2>
            {viewModel.missingTests.length > 0 ? (
              <ul className="detailList">
                {viewModel.missingTests.map((missingTest, index) => (
                  <li key={`${missingTest.area}-${index}`}>
                    <strong>{missingTest.area}</strong>
                    <span>{missingTest.suggested_test}</span>
                    <small>{missingTest.reason}</small>
                    <form action={requestAgentTask} className="inlineForm">
                      <input type="hidden" name="reportId" value={viewModel.reportId} />
                      <input type="hidden" name="taskType" value="add_test" />
                      <input type="hidden" name="sourceType" value="missing_test" />
                      <input type="hidden" name="sourceIndex" value={index} />
                      <input
                        type="hidden"
                        name="instructions"
                        value="Generate a focused test patch for this missing-test suggestion."
                      />
                      <button className="secondaryAction smallAction" type="submit">
                        Request test patch
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No missing test suggestions were reported.</p>
            )}
          </section>

          {viewModel.templateRules ? (
            <section>
              <h2>Template Rules</h2>
              {viewModel.templateRules.matches.length > 0 ? (
                <div className="stack">
                  {viewModel.templateRules.matches.map((match, index) => (
                    <article
                      className="findingItem"
                      key={`${field(match, "rule_id", "rule")}-${index}`}
                    >
                      <div className="itemHeader">
                        <strong>{field(match, "rule_id", "template rule")}</strong>
                        <span>{field(match, "severity", "medium")}</span>
                      </div>
                      <p>{field(match, "evidence", "Rule matched.")}</p>
                      <code className="inlineCode">
                        {field(match, "file_path", "unknown")}
                      </code>
                      <p className="muted">
                        {field(match, "recommendation", "Review this rule match.")}
                      </p>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="muted">No template rules matched.</p>
              )}
            </section>
          ) : null}

          <section>
            <h2>Feedback</h2>
            {feedbackSummary ? (
              <p className="muted">
                {feedbackSummary.total} feedback(s):{" "}
                {feedbackSummary.ratings.accurate} accurate,{" "}
                {feedbackSummary.ratings.partially_useful} partially useful,{" "}
                {feedbackSummary.ratings.incorrect} incorrect
              </p>
            ) : null}
            <form action={submitReportFeedback} className="feedbackForm">
              <input type="hidden" name="reportId" value={viewModel.reportId} />
              <div className="feedbackRatingGroup">
                <label>
                  <input type="radio" name="rating" value="accurate" required />{" "}
                  Accurate
                </label>
                <label>
                  <input type="radio" name="rating" value="partially_useful" />{" "}
                  Partially useful
                </label>
                <label>
                  <input type="radio" name="rating" value="incorrect" /> Incorrect
                </label>
              </div>
              <div className="feedbackLabelGrid">
                {REPORT_FEEDBACK_LABEL_VALUES.map((label) => (
                  <label key={label}>
                    <input type="checkbox" name="labels" value={label} />{" "}
                    {formatFeedbackLabel(label)}
                  </label>
                ))}
              </div>
              <textarea
                name="comment"
                placeholder="Optional comment (max 2000 characters)"
                maxLength={2000}
                rows={3}
              />
              <button className="primaryAction" type="submit">
                Submit feedback
              </button>
            </form>
          </section>

          <AgentTaskSection reportId={viewModel.reportId} tasks={agentTasks} />

          <section>
            <h2>Changed Files</h2>
            {viewModel.changedFiles.length > 0 ? (
              <ul className="fileList">
                {viewModel.changedFiles.map((file, index) => (
                  <li key={`${field(file, "path", "file")}-${index}`}>
                    <code>{field(file, "path", "unknown")}</code>
                    <span>{field(file, "status", "changed")}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No changed files were captured.</p>
            )}
          </section>
        </div>

        <aside className="sidePanel">
          <h2>Analysis Metadata</h2>
          <dl>
            <dt>Recommendation</dt>
            <dd>{viewModel.recommendation}</dd>
            <dt>Branch</dt>
            <dd>{viewModel.branchLabel}</dd>
            <dt>Head SHA</dt>
            <dd>{viewModel.headSha ?? "n/a"}</dd>
            <dt>Generated</dt>
            <dd>{formatDate(viewModel.generatedAt)}</dd>
            <dt>Model</dt>
            <dd>{viewModel.modelLabel}</dd>
            <dt>Prompts</dt>
            <dd>{viewModel.promptLabel}</dd>
            <dt>Schema</dt>
            <dd>{report.evidence_pack_version}</dd>
            {viewModel.templateRules ? (
              <>
                <dt>Ruleset</dt>
                <dd>{viewModel.templateRules.rulesetVersion}</dd>
              </>
            ) : null}
          </dl>

          <h2>Verified Checks</h2>
          {viewModel.verifiedChecks.length > 0 ? (
            <ul className="compactList">
              {viewModel.verifiedChecks.map((check, index) => (
                <li key={`${field(check, "name", "check")}-${index}`}>
                  <span>{field(check, "name", "unnamed check")}</span>
                  <strong>
                    {field(check, "conclusion", field(check, "status", "unknown"))}
                  </strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No external checks were captured.</p>
          )}

          {viewModel.changeGraph ? (
            <ChangeGraphSection cg={viewModel.changeGraph} />
          ) : null}

          <h2>Unverified Areas</h2>
          {viewModel.unverifiedAreas.length > 0 ? (
            <ul className="compactList">
              {viewModel.unverifiedAreas.map((area, index) => (
                <li key={`${field(area, "type", "area")}-${index}`}>
                  <span>{field(area, "type", "unverified")}</span>
                  <strong>{field(area, "file_path", "unknown")}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No unverified areas were captured.</p>
          )}
        </aside>
      </section>
    </main>
  );
}

async function rerunAnalysis(formData: FormData): Promise<void> {
  "use server";

  const pullRequestId = String(formData.get("pullRequestId") ?? "");
  const reportId = String(formData.get("reportId") ?? "");
  const session = await currentSession();
  if (!session) {
    redirect(loginUrl(reportId));
  }
  await fetchReport(reportId);
  await authorizeReportAccess(reportId, session.login);
  const job = await requestManualRerun(pullRequestId);
  redirect(`/reports/${reportId}?rerun_job=${encodeURIComponent(job.id)}`);
}

async function requestAgentTask(formData: FormData): Promise<void> {
  "use server";

  const reportId = String(formData.get("reportId") ?? "");
  const taskType = normalizeAgentTaskType(String(formData.get("taskType") ?? ""));
  const sourceType = String(formData.get("sourceType") ?? "");
  const sourceIndex = Number(formData.get("sourceIndex") ?? 0);
  const instructions = String(formData.get("instructions") ?? "").trim();
  const session = await currentSession();
  if (!session) {
    redirect(loginUrl(reportId));
  }
  await fetchReport(reportId);
  await authorizeReportAccess(reportId, session.login);
  const task = await createAgentTask({
    reportId,
    taskType,
    source: {
      type: sourceType,
      index: Number.isFinite(sourceIndex) ? sourceIndex : 0
    },
    instructions
  });
  redirect(`/reports/${reportId}?agent_task=${encodeURIComponent(task.id)}`);
}

async function approveAgentTaskAction(formData: FormData): Promise<void> {
  "use server";

  await transitionAgentTaskAction(formData, "approve");
}

async function rejectAgentTaskAction(formData: FormData): Promise<void> {
  "use server";

  await transitionAgentTaskAction(formData, "reject");
}

async function transitionAgentTaskAction(
  formData: FormData,
  transition: "approve" | "reject"
): Promise<void> {
  const reportId = String(formData.get("reportId") ?? "");
  const taskId = String(formData.get("taskId") ?? "");
  const session = await currentSession();
  if (!session) {
    redirect(loginUrl(reportId));
  }
  await fetchReport(reportId);
  await authorizeReportAccess(reportId, session.login);
  const task =
    transition === "approve"
      ? await approveAgentTask(taskId)
      : await rejectAgentTask(taskId);
  redirect(
    `/reports/${reportId}?agent_task_transition=${encodeURIComponent(task.id)}`
  );
}

async function loadReportOrThrow(reportId: string) {
  try {
    return await fetchReport(reportId);
  } catch (error) {
    if (error instanceof ReportApiError && error.status === 404) {
      notFound();
    }
    throw error;
  }
}

async function loadAccessOrForbidden(
  reportId: string,
  githubLogin: string
): Promise<boolean> {
  try {
    await authorizeReportAccess(reportId, githubLogin);
    return true;
  } catch (error) {
    if (error instanceof ReportApiError && error.status === 403) {
      return false;
    }
    if (error instanceof ReportApiError && error.status === 404) {
      notFound();
    }
    throw error;
  }
}

function renderForbidden() {
  return (
    <main className="shell reportShell">
      <section className="reportHeader">
        <div>
          <p className="eyebrow">Access denied</p>
          <h1>Report unavailable</h1>
          <p className="muted">
            Your GitHub account does not have access to this repository.
          </p>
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

function loginUrl(reportId: string): string {
  return `/auth/github/start?return_to=${encodeURIComponent(`/reports/${reportId}`)}`;
}

function field(
  record: Record<string, unknown>,
  key: string,
  fallback: string
): string {
  const value = record[key];
  if (typeof value === "string" && value.trim() !== "") {
    return value;
  }
  if (typeof value === "number") {
    return String(value);
  }
  return fallback;
}

async function loadFeedbackSummary(reportId: string) {
  try {
    return await fetchFeedbackSummary(reportId);
  } catch {
    return null;
  }
}

async function loadAgentTasks(reportId: string): Promise<AgentTaskDto[]> {
  try {
    return await fetchReportAgentTasks(reportId);
  } catch {
    return [];
  }
}

async function submitReportFeedback(formData: FormData): Promise<void> {
  "use server";

  const reportId = String(formData.get("reportId") ?? "");
  const rating = String(formData.get("rating") ?? "");
  const comment = String(formData.get("comment") ?? "").trim() || undefined;
  const labels = formData
    .getAll("labels")
    .map((label) => String(label))
    .filter((label) =>
      (REPORT_FEEDBACK_LABEL_VALUES as readonly string[]).includes(label)
    );
  const session = await currentSession();
  if (!session) {
    redirect(loginUrl(reportId));
  }

  await authorizeReportAccess(reportId, session.login);
  await submitFeedback(reportId, session.login, rating, comment, labels);
  redirect(`/reports/${reportId}`);
}

function formatFeedbackLabel(label: string): string {
  return label
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("en-US");
}

function normalizeAgentTaskType(value: string): AgentTaskType {
  if (
    value === "add_test" ||
    value === "implement_fix" ||
    value === "docs_update" ||
    value === "refactor" ||
    value === "dependency_update"
  ) {
    return value;
  }
  return "add_test";
}

function AgentTaskSection({
  reportId,
  tasks
}: {
  reportId: string;
  tasks: AgentTaskDto[];
}) {
  return (
    <section>
      <h2>Agent Tasks</h2>
      {tasks.length > 0 ? (
        <div className="stack">
          {tasks.map((task) => (
            <article className="agentTaskItem" key={task.id}>
              <div className="itemHeader">
                <strong>{task.task_type}</strong>
                <span>{task.status}</span>
              </div>
              <p className="muted">{task.instructions}</p>
              <code className="inlineCode">{task.id}</code>

              {task.patch ? (
                <div className="agentTaskBlock">
                  <strong>Patch suggestion</strong>
                  <ul className="fileList">
                    {task.patch.changed_files.map((file) => (
                      <li key={file}>
                        <code>{file}</code>
                        <span>changed</span>
                      </li>
                    ))}
                  </ul>
                  <p>{task.patch.explanation}</p>
                  <p className="muted">
                    Confidence{" "}
                    {task.patch.confidence === null
                      ? "n/a"
                      : task.patch.confidence.toFixed(2)}
                  </p>
                  {task.patch.known_limitations.length > 0 ? (
                    <div>
                      <strong>Known limitations</strong>
                      <ul className="compactList">
                        {task.patch.known_limitations.map((lim, i) => (
                          <li key={`lim-${i}`}>{lim}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <details>
                    <summary>View patch diff</summary>
                    <pre className="patchDiff">{task.patch.patch}</pre>
                  </details>
                </div>
              ) : null}

              {task.verification ? (
                <div className="agentTaskBlock">
                  <strong>Verification: {task.verification.status}</strong>
                  <ul className="compactList">
                    {task.verification.steps.map((step) => (
                      <li key={step.name}>
                        <span>{step.name}</span>
                        <strong>{step.status}</strong>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {task.error_message ? (
                <p className="muted">{task.error_message}</p>
              ) : null}

              {task.status === "completed" ? (
                <div className="reportActions">
                  <form action={approveAgentTaskAction}>
                    <input type="hidden" name="reportId" value={reportId} />
                    <input type="hidden" name="taskId" value={task.id} />
                    <button className="primaryAction" type="submit">
                      Approve
                    </button>
                  </form>
                  <form action={rejectAgentTaskAction}>
                    <input type="hidden" name="reportId" value={reportId} />
                    <input type="hidden" name="taskId" value={task.id} />
                    <button className="secondaryAction" type="submit">
                      Reject
                    </button>
                  </form>
                </div>
              ) : task.status === "verification_failed" ? (
                <form action={rejectAgentTaskAction}>
                  <input type="hidden" name="reportId" value={reportId} />
                  <input type="hidden" name="taskId" value={task.id} />
                  <button className="secondaryAction" type="submit">
                    Reject
                  </button>
                </form>
              ) : null}
            </article>
          ))}
        </div>
      ) : (
        <p className="muted">No external agent tasks have been requested.</p>
      )}
    </section>
  );
}

function ChangeGraphSection({
  cg
}: {
  cg: ChangeGraphViewModel;
}) {
  const fileCategoryCounts = cg.fileClassifications.reduce<Record<string, number>>(
    (acc, f) => {
      const category = field(f, "category", "unknown");
      acc[category] = (acc[category] ?? 0) + 1;
      return acc;
    },
    {}
  );

  const highRiskPaths = cg.highRiskPaths;
  const testMappings = cg.testMappings;
  const dependencyEdges = cg.dependencyEdges;
  const sourceWithoutTests = cg.testSignals.filter(
    (s) => field(s, "signal", "") === "source_without_test"
  );

  return (
    <>
      <h2>ChangeGraph Lite</h2>

      <h3>File Categories</h3>
      <ul className="compactList">
        {Object.entries(fileCategoryCounts).map(([cat, count]) => (
          <li key={cat}>
            <span>{cat}</span>
            <strong>{count}</strong>
          </li>
        ))}
      </ul>

      {highRiskPaths.length > 0 ? (
        <>
          <h3>High-Risk Paths</h3>
          <ul className="compactList">
            {highRiskPaths.map((match, i) => (
              <li key={`hr-${i}`}>
                <span>{field(match, "category", "high-risk")}</span>
                <code>{field(match, "file_path", "unknown")}</code>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {testMappings.length > 0 ? (
        <>
          <h3>Test Mappings</h3>
          <ul className="compactList">
            {testMappings.slice(0, 10).map((m, i) => (
              <li key={`tm-${i}`}>
                <code>{field(m, "source_file", "")}</code>
                <span>→</span>
                <code>{field(m, "test_file", "")}</code>
              </li>
            ))}
            {testMappings.length > 10 ? (
              <li className="muted">... and {testMappings.length - 10} more</li>
            ) : null}
          </ul>
        </>
      ) : null}

      {dependencyEdges.length > 0 ? (
        <>
          <h3>Dependency Hints</h3>
          <ul className="compactList">
            {dependencyEdges.slice(0, 10).map((e, i) => (
              <li key={`de-${i}`}>
                <code>{field(e, "source_file", "")}</code>
                <span>→</span>
                <code>{field(e, "target_file", "")}</code>
                <small>{field(e, "dependency_type", "")}</small>
              </li>
            ))}
            {dependencyEdges.length > 10 ? (
              <li className="muted">... and {dependencyEdges.length - 10} more</li>
            ) : null}
          </ul>
        </>
      ) : null}

      {sourceWithoutTests.length > 0 ? (
        <>
          <h3>Source Without Tests</h3>
          <ul className="compactList">
            {sourceWithoutTests.slice(0, 5).map((s, i) => (
              <li key={`swt-${i}`}>
                <code>{field(s, "source_file", "unknown")}</code>
              </li>
            ))}
            {sourceWithoutTests.length > 5 ? (
              <li className="muted">
                ... and {sourceWithoutTests.length - 5} more
              </li>
            ) : null}
          </ul>
        </>
      ) : null}
    </>
  );
}

