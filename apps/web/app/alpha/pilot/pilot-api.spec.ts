import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { fetchPilotPullRequests, fetchPilotSummary } from "./pilot-api";

describe("Pilot API client", () => {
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

  it("sends the internal token when loading pilot ops data", async () => {
    process.env.SHIPGUARD_INTERNAL_API_TOKEN = "internal_secret";
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({
          data: String(url).includes("pilot-prs")
            ? { window_hours: 168, items: [] }
            : {
                window_hours: 168,
                prs: { total: 0, with_reports: 0, with_feedback: 0 },
                jobs: {
                  total: 0,
                  succeeded: 0,
                  failed: 0,
                  running: 0,
                  queued: 0,
                  success_rate: 0
                },
                github_checks: { publish_failed: 0 },
                feedback: {
                  total_reports: 0,
                  reports_with_feedback: 0,
                  feedback_coverage_rate: 0,
                  total_feedback: 0,
                  ratings: { accurate: 0, partially_useful: 0, incorrect: 0 },
                  average_human_score: null,
                  labels: {
                    false_positive: 0,
                    missed_risk: 0,
                    useful_missing_test: 0,
                    adopted_suggestion: 0
                  },
                  high_risk_report_count: 0,
                  high_risk_accepted_count: 0,
                  high_risk_finding_acceptance_rate: 0,
                  suggestion_report_count: 0,
                  adopted_suggestion_count: 0,
                  suggestion_adoption_rate: 0
                }
              }
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as typeof fetch;

    await fetchPilotPullRequests(168);
    await fetchPilotSummary(168);

    assert.equal(calls.length, 2);
    for (const call of calls) {
      assert.equal(
        new Headers(call.init?.headers).get("X-ShipGuard-Internal-Token"),
        "internal_secret"
      );
      assert.match(call.url, /window_hours=168/);
    }
  });
});
