import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  authorizeReportAccess,
  approveAgentTask,
  createAgentTask,
  fetchReportAgentTasks,
  fetchReport,
  rejectAgentTask,
  requestManualRerun,
  submitFeedback
} from "./report-api";

describe("Report API client", () => {
  const originalFetch = globalThis.fetch;
  const originalToken = process.env.SHIPGUARD_INTERNAL_API_TOKEN;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalToken === undefined) {
      delete process.env.SHIPGUARD_INTERNAL_API_TOKEN;
    } else {
      process.env.SHIPGUARD_INTERNAL_API_TOKEN = originalToken;
    }
  });

  it("sends the internal API token for report reads, access checks, and reruns", async () => {
    process.env.SHIPGUARD_INTERNAL_API_TOKEN = "internal_secret";
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({
          data:
            String(url).includes("authz/report-access")
              ? { allowed: true, permission: "read", role_name: "read" }
              : String(url).includes("analysis-jobs")
                ? { id: "job_1", status: "queued", head_sha: "abc", retry_count: 0 }
                : { id: "report_1" }
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    await fetchReport("report_1");
    await authorizeReportAccess("report_1", "alice");
    await requestManualRerun("pr_1");

    assert.equal(calls.length, 3);
    for (const call of calls) {
      assert.equal(
        new Headers(call.init?.headers).get("X-ShipGuard-Internal-Token"),
        "internal_secret"
      );
    }
  });

  it("submits feedback labels with the internal API token", async () => {
    process.env.SHIPGUARD_INTERNAL_API_TOKEN = "internal_secret";
    let captured: { url: string; init?: RequestInit } | null = null;
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      captured = { url: String(url), init };
      return new Response(
        JSON.stringify({
          data: {
            id: "feedback_1",
            report_id: "report_1",
            github_login: "alice",
            rating: "accurate",
            comment: null,
            labels: ["adopted_suggestion"],
            created_at: "2026-05-07T00:00:00.000Z"
          }
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    await submitFeedback("report_1", "alice", "accurate", undefined, [
      "adopted_suggestion"
    ]);

    assert.ok(captured);
    const call = captured as { url: string; init?: RequestInit };
    assert.equal(
      new Headers(call.init?.headers).get("X-ShipGuard-Internal-Token"),
      "internal_secret"
    );
    assert.deepEqual(JSON.parse(String(call.init?.body)).labels, [
      "adopted_suggestion"
    ]);
  });

  it("creates, lists, and transitions agent tasks with the internal API token", async () => {
    process.env.SHIPGUARD_INTERNAL_API_TOKEN = "internal_secret";
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({
          data: String(url).includes("/agent-tasks/report_1")
            ? []
            : {
                id: "agent_task_1",
                provider: "opencode_cli",
                status: String(url).includes("/approve")
                  ? "approved"
                  : String(url).includes("/reject")
                    ? "rejected"
                    : "queued",
                task_type: "add_test",
                report_id: "report_1",
                pull_request_id: "pr_1",
                repository_id: "repo_1",
                head_sha: "abc",
                source: { type: "missing_test", index: 0 },
                instructions: "Generate a test.",
                patch: null,
                verification: null,
                error_code: null,
                error_message: null,
                approved_at: null,
                rejected_at: null,
                cancelled_at: null,
                created_at: null,
                updated_at: null
              }
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    await createAgentTask({
      reportId: "report_1",
      taskType: "add_test",
      source: { type: "missing_test", index: 0 },
      instructions: "Generate a test."
    });
    await fetchReportAgentTasks("report_1");
    await approveAgentTask("agent_task_1");
    await rejectAgentTask("agent_task_1");

    assert.equal(calls.length, 4);
    for (const call of calls) {
      assert.equal(
        new Headers(call.init?.headers).get("X-ShipGuard-Internal-Token"),
        "internal_secret"
      );
    }
    assert.equal(
      JSON.parse(String(calls[0]?.init?.body)).task_type,
      "add_test"
    );
  });
});
