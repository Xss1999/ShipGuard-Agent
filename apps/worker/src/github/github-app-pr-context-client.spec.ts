import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mapGitHubContextResponses } from "./github-app-pr-context-client";

describe("mapGitHubContextResponses", () => {
  it("normalizes GitHub PR files, patches, check runs, and commit statuses", () => {
    const mapped = mapGitHubContextResponses({
      pullRequest: {
        id: 2002,
        number: 7,
        title: "Add monthly billing cycle",
        body: "Implements billing",
        state: "open",
        user: { login: "alice" },
        base: { ref: "main", sha: "base123" },
        head: { ref: "feature/billing", sha: "head456" }
      },
      files: [
        {
          filename: "src/billing.ts",
          status: "modified",
          additions: 10,
          deletions: 2,
          changes: 12,
          patch: "@@ patch"
        },
        {
          filename: "dist/billing.bin",
          status: "modified",
          additions: 0,
          deletions: 0,
          changes: 0
        }
      ],
      checkRuns: [
        {
          id: 1,
          name: "test",
          status: "completed",
          conclusion: "success",
          html_url: "https://github.example/check"
        }
      ],
      commitStatuses: [
        {
          id: 2,
          context: "ci",
          state: "success",
          target_url: "https://github.example/status"
        }
      ]
    });

    assert.equal(mapped.prMetadata.title, "Add monthly billing cycle");
    assert.equal(mapped.changedFiles.length, 2);
    assert.equal(mapped.diffChunks.length, 1);
    assert.equal(mapped.diffChunks[0]?.file_path, "src/billing.ts");
    assert.equal(mapped.checkRuns[0]?.name, "test");
    assert.equal(mapped.commitStatuses[0]?.context, "ci");
    assert.equal(mapped.unverifiedAreas.length, 1);
    assert.equal(mapped.unverifiedAreas[0]?.file_path, "dist/billing.bin");
  });
});

