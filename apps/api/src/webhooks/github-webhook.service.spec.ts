import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { GitHubWebhookService } from "./github-webhook.service";
import { InMemoryShipGuardStore } from "../testing/in-memory-shipguard-store";

describe("GitHubWebhookService", () => {
  it("stores installation events idempotently and syncs repositories", async () => {
    const store = new InMemoryShipGuardStore();
    const service = new GitHubWebhookService(store);
    const payload = {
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
    };

    await service.handle({
      eventType: "installation",
      deliveryId: "delivery-1",
      action: "created",
      payload
    });
    const duplicate = await service.handle({
      eventType: "installation",
      deliveryId: "delivery-1",
      action: "created",
      payload
    });

    assert.equal(duplicate.duplicate, true);
    assert.equal(store.webhookEvents.length, 1);
    assert.equal(store.organizations.length, 1);
    assert.equal(store.repositories.length, 1);
  });

  it("creates a queued analysis job when a pull_request.opened webhook arrives", async () => {
    const store = new InMemoryShipGuardStore();
    const service = new GitHubWebhookService(store);

    await service.handle({
      eventType: "pull_request",
      deliveryId: "delivery-pr-1",
      action: "opened",
      payload: {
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
          body: "",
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
      }
    });

    assert.equal(store.pullRequests.length, 1);
    assert.equal(store.analysisJobs.length, 1);
    assert.equal(store.analysisJobs[0]?.status, "queued");
    assert.equal(store.analysisJobs[0]?.headSha, "head456");
  });
});
