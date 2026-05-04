import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { GITHUB_CHECK_NAME } from "@shipguard/shared";
import {
  GitHubCheckPublishError,
  mapGithubCheckPublishError,
  toCreateCheckRunRequest,
  toUpdateCheckRunRequest
} from "./github-check-publisher";

describe("GitHub Check publisher", () => {
  it("builds create and update Check Run payloads", () => {
    const input = {
      owner: "acme",
      repo: "billing-service",
      headSha: "head456",
      reportId: "report_1",
      detailsUrl: "https://shipguard.example/reports/report_1",
      conclusion: "success" as const,
      output: {
        title: GITHUB_CHECK_NAME,
        summary: "Summary",
        text: "Full text"
      }
    };

    assert.deepEqual(toCreateCheckRunRequest(input), {
      owner: "acme",
      repo: "billing-service",
      name: GITHUB_CHECK_NAME,
      head_sha: "head456",
      details_url: "https://shipguard.example/reports/report_1",
      external_id: "report_1",
      status: "completed",
      conclusion: "success",
      output: {
        title: GITHUB_CHECK_NAME,
        summary: "Summary",
        text: "Full text"
      }
    });

    assert.deepEqual(toUpdateCheckRunRequest(1234, input), {
      owner: "acme",
      repo: "billing-service",
      check_run_id: 1234,
      details_url: "https://shipguard.example/reports/report_1",
      external_id: "report_1",
      status: "completed",
      conclusion: "success",
      output: {
        title: GITHUB_CHECK_NAME,
        summary: "Summary",
        text: "Full text"
      }
    });
  });

  it("maps retryable and non-retryable GitHub Check errors", () => {
    const retryable = mapGithubCheckPublishError({
      status: 500,
      message: "GitHub unavailable"
    });
    assert.ok(retryable instanceof GitHubCheckPublishError);
    assert.equal(retryable.code, "github_check_retryable_error");
    assert.equal(retryable.retryable, true);

    const forbidden = mapGithubCheckPublishError({
      status: 403,
      message: "Resource not accessible by integration"
    });
    assert.equal(forbidden.code, "github_check_forbidden");
    assert.equal(forbidden.retryable, false);
  });
});
