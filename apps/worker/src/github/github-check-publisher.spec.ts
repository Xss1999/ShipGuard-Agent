import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { GITHUB_CHECK_NAME } from "@shipguard/shared";
import {
  GitHubCheckPublishError,
  mapGithubCheckPublishError,
  NoopGithubCheckPublisher,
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

  it("preserves neutral conclusion in payloads", () => {
    const input = {
      owner: "acme",
      repo: "billing-service",
      headSha: "head789",
      reportId: "report_2",
      detailsUrl: "https://shipguard.example/reports/report_2",
      conclusion: "neutral" as const,
      output: {
        title: "ShipGuard Analysis",
        summary: "Needs review",
        text: "Details"
      }
    };

    const createReq = toCreateCheckRunRequest(input);
    assert.equal(createReq.conclusion, "neutral");
    assert.equal(createReq.external_id, "report_2");

    const updateReq = toUpdateCheckRunRequest(5678, input);
    assert.equal(updateReq.check_run_id, 5678);
    assert.equal(updateReq.conclusion, "neutral");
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

  it("maps 404 to non-retryable not_found error", () => {
    const notFound = mapGithubCheckPublishError({
      status: 404,
      message: "Repository not found"
    });
    assert.equal(notFound.code, "github_check_not_found");
    assert.equal(notFound.retryable, false);
  });

  it("maps 429 (rate limit) to retryable error", () => {
    const rateLimited = mapGithubCheckPublishError({
      status: 429,
      message: "API rate limit exceeded"
    });
    assert.equal(rateLimited.code, "github_check_retryable_error");
    assert.equal(rateLimited.retryable, true);
  });

  it("maps 401 to non-retryable forbidden error", () => {
    const unauthorized = mapGithubCheckPublishError({
      status: 401,
      message: "Bad credentials"
    });
    assert.equal(unauthorized.code, "github_check_forbidden");
    assert.equal(unauthorized.retryable, false);
  });

  it("maps unknown non-500 status to provider error", () => {
    const unknown = mapGithubCheckPublishError({
      status: 422,
      message: "Validation failed"
    });
    assert.equal(unknown.code, "github_check_provider_error");
    assert.equal(unknown.retryable, false);
  });

  it("maps network errors (no status) to retryable", () => {
    const network = mapGithubCheckPublishError(new Error("connect ECONNREFUSED"));
    assert.equal(network.code, "github_check_network_error");
    assert.equal(network.retryable, true);
  });

  it("passes through existing GitHubCheckPublishError unchanged", () => {
    const existing = new GitHubCheckPublishError("custom_code", "custom message", true);
    const result = mapGithubCheckPublishError(existing);
    assert.strictEqual(result, existing);
    assert.equal(result.code, "custom_code");
    assert.equal(result.retryable, true);
  });
});

describe("NoopGithubCheckPublisher", () => {
  it("returns a neutral completed check with id 0", async () => {
    const publisher = new NoopGithubCheckPublisher();
    const result = await publisher.publish();
    assert.deepEqual(result, {
      checkRunId: 0,
      status: "completed",
      conclusion: "neutral"
    });
  });

  it("always returns checkRunId 0 and neutral conclusion", async () => {
    const publisher = new NoopGithubCheckPublisher();
    const result = await publisher.publish();
    assert.equal(result.conclusion, "neutral");
    assert.equal(result.checkRunId, 0);
    assert.equal(result.status, "completed");
  });
});
