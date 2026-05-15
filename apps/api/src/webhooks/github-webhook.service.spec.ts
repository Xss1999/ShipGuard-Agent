import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { GitHubWebhookService } from "./github-webhook.service";
import { InMemoryAnalysisQueue } from "../testing/in-memory-analysis-queue";
import { InMemoryShipGuardStore } from "../testing/in-memory-shipguard-store";

describe("GitHubWebhookService", () => {
  it("stores installation events idempotently and syncs repositories", async () => {
    const store = new InMemoryShipGuardStore();
    const service = new GitHubWebhookService(store, new InMemoryAnalysisQueue());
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
    const queue = new InMemoryAnalysisQueue();
    const service = new GitHubWebhookService(store, queue);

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
    assert.equal(queue.jobs.length, 1);
    assert.equal(queue.jobs[0]?.jobId, store.analysisJobs[0]?.id);
  });

  it("syncs a minimal installation from a pull_request webhook when installation.created was not received", async () => {
    const store = new InMemoryShipGuardStore();
    const queue = new InMemoryAnalysisQueue();
    const service = new GitHubWebhookService(store, queue);

    await service.handle({
      eventType: "pull_request",
      deliveryId: "delivery-pr-installation-fallback",
      action: "opened",
      payload: {
        action: "opened",
        installation: { id: 129304242 },
        repository: {
          id: 823,
          full_name: "test-user/ShipGuard-Agent",
          name: "ShipGuard-Agent",
          owner: { login: "test-user", type: "User" },
          default_branch: "dev",
          language: "TypeScript"
        },
        pull_request: {
          id: 9001,
          number: 1,
          title: "ShipGuard Sprint 2.5 E2E PR trigger",
          body: "",
          user: { login: "test-user" },
          state: "open",
          base: { ref: "dev", sha: "base123" },
          head: {
            ref: "shipguard-e2e-pr-opened-20260504",
            sha: "head456"
          },
          changed_files: 1,
          additions: 3,
          deletions: 0,
          created_at: "2026-05-04T06:04:00Z",
          updated_at: "2026-05-04T06:04:00Z"
        }
      }
    });

    assert.equal(store.installations.length, 1);
    assert.equal(store.installations[0]?.providerInstallationId, 129304242);
    assert.equal(store.installations[0]?.accountLogin, "test-user");
    assert.equal(store.installations[0]?.accountType, "User");
    assert.equal(
      store.repositories[0]?.githubInstallationId,
      store.installations[0]?.id
    );
    assert.equal(store.pullRequests.length, 1);
    assert.equal(store.analysisJobs.length, 1);
  });

  it("does not enqueue a duplicate delivery", async () => {
    const store = new InMemoryShipGuardStore();
    const queue = new InMemoryAnalysisQueue();
    const service = new GitHubWebhookService(store, queue);
    const payload = pullRequestPayload("opened", "head456");

    await service.handle({
      eventType: "pull_request",
      deliveryId: "delivery-pr-duplicate",
      action: "opened",
      payload
    });
    await service.handle({
      eventType: "pull_request",
      deliveryId: "delivery-pr-duplicate",
      action: "opened",
      payload
    });

    assert.equal(store.webhookEvents.length, 1);
    assert.equal(store.analysisJobs.length, 1);
    assert.equal(queue.jobs.length, 1);
  });

  it("reuses the same PR/head job and cancels older head jobs", async () => {
    const store = new InMemoryShipGuardStore();
    const queue = new InMemoryAnalysisQueue();
    const service = new GitHubWebhookService(store, queue);

    await service.handle({
      eventType: "pull_request",
      deliveryId: "delivery-pr-head-1",
      action: "opened",
      payload: pullRequestPayload("opened", "head456")
    });
    await service.handle({
      eventType: "pull_request",
      deliveryId: "delivery-pr-head-2",
      action: "synchronize",
      payload: pullRequestPayload("synchronize", "head456")
    });
    await service.handle({
      eventType: "pull_request",
      deliveryId: "delivery-pr-head-3",
      action: "synchronize",
      payload: pullRequestPayload("synchronize", "head789")
    });

    assert.equal(store.analysisJobs.length, 2);
    assert.equal(queue.jobs.length, 2);
    assert.equal(store.analysisJobs[0]?.status, "cancelled");
    assert.equal(store.analysisJobs[0]?.supersededByJobId, store.analysisJobs[1]?.id);
    assert.equal(store.analysisJobs[1]?.status, "queued");
    assert.equal(store.analysisJobs[1]?.headSha, "head789");
  });
});

function pullRequestPayload(action: string, headSha: string): unknown {
  return {
    action,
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
      head: { ref: "feature/billing-cycle", sha: headSha },
      changed_files: 3,
      additions: 120,
      deletions: 8,
      created_at: "2026-05-04T01:00:00Z",
      updated_at: "2026-05-04T01:01:00Z"
    }
  };
}
