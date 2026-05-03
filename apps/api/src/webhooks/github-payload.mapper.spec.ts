import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  mapInstallationCreatedPayload,
  mapPullRequestPayload
} from "./github-payload.mapper";

describe("GitHub payload mapping", () => {
  it("maps installation.created payloads into organization, installation, and repositories", () => {
    const mapped = mapInstallationCreatedPayload({
      action: "created",
      installation: {
        id: 42,
        account: { login: "acme", type: "Organization" },
        permissions: { contents: "read", checks: "write" },
        repository_selection: "selected"
      },
      repositories: [
        {
          id: 1001,
          full_name: "acme/billing-service",
          name: "billing-service",
          owner: { login: "acme" },
          default_branch: "main",
          language: "TypeScript"
        }
      ]
    });

    assert.equal(mapped.organization.slug, "acme");
    assert.equal(mapped.installation.providerInstallationId, 42);
    assert.equal(mapped.repositories.length, 1);
    assert.equal(mapped.repositories[0]?.providerRepoId, 1001);
    assert.equal(mapped.repositories[0]?.fullName, "acme/billing-service");
    assert.equal(mapped.repositories[0]?.owner, "acme");
    assert.equal(mapped.repositories[0]?.name, "billing-service");
  });

  it("maps pull_request.opened payloads into repository, pull request, and queued job", () => {
    const mapped = mapPullRequestPayload({
      action: "opened",
      installation: { id: 42 },
      repository: {
        id: 1001,
        full_name: "acme/billing-service",
        name: "billing-service",
        owner: { login: "acme" },
        default_branch: "main",
        language: "TypeScript"
      },
      pull_request: {
        id: 2002,
        number: 7,
        title: "Add monthly billing cycle",
        body: "Implements billing cycle support",
        user: { login: "alice" },
        state: "open",
        base: { ref: "main", sha: "base123" },
        head: { ref: "feature/billing-cycle", sha: "head456" },
        changed_files: 3,
        additions: 120,
        deletions: 8,
        created_at: "2026-05-04T01:00:00Z",
        updated_at: "2026-05-04T01:01:00Z"
      }
    });

    assert.equal(mapped.pullRequest.providerPrId, 2002);
    assert.equal(mapped.pullRequest.headSha, "head456");
    assert.deepEqual(
      {
        status: mapped.analysisJob.status,
        triggerType: mapped.analysisJob.triggerType,
        mode: mapped.analysisJob.mode,
        headSha: mapped.analysisJob.headSha
      },
      {
        status: "queued",
        triggerType: "webhook",
        mode: "full",
        headSha: "head456"
      }
    );
  });
});
