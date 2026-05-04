import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import bodyParser from "body-parser";
import { createHmac } from "node:crypto";
import request from "supertest";
import { AppModule } from "./app.module";
import { ANALYSIS_QUEUE } from "./queues/analysis-queue.port";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { InMemoryAnalysisQueue } from "./testing/in-memory-analysis-queue";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";

function sign(rawBody: string): string {
  return `sha256=${createHmac("sha256", "test_webhook_secret")
    .update(Buffer.from(rawBody))
    .digest("hex")}`;
}

describe("ShipGuard Sprint 1 API", () => {
  let app: INestApplication;
  let store: InMemoryShipGuardStore;
  let queue: InMemoryAnalysisQueue;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    queue = new InMemoryAnalysisQueue();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule]
    })
      .overrideProvider(SHIPGUARD_STORE)
      .useValue(store)
      .overrideProvider(ANALYSIS_QUEUE)
      .useValue(queue)
      .compile();

    app = moduleRef.createNestApplication();
    app.use(
      bodyParser.json({
        verify: (req, _res, buf) => {
          (req as { rawBody?: Buffer }).rawBody = Buffer.from(buf);
        }
      })
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it("accepts a signed installation webhook and exposes synced repositories", async () => {
    const payload = JSON.stringify({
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

    await request(app.getHttpServer())
      .post("/webhooks/github")
      .set("X-GitHub-Event", "installation")
      .set("X-GitHub-Delivery", "delivery-1")
      .set("X-Hub-Signature-256", sign(payload))
      .set("Content-Type", "application/json")
      .send(payload)
      .expect(201)
      .expect(({ body }) => {
        assert.deepEqual(body.data, {
          received: true,
          delivery_id: "delivery-1"
        });
        assert.equal(typeof body.meta.request_id, "string");
      });

    const orgs = await request(app.getHttpServer())
      .get("/api/v1/organizations")
      .expect(200);

    assert.equal(orgs.body.data[0].name, "acme");
    assert.equal(orgs.body.data[0].slug, "acme");

    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgs.body.data[0].id}/repositories`)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.length, 1);
        assert.equal(body.data[0].provider, "github");
        assert.equal(body.data[0].owner, "acme");
        assert.equal(body.data[0].name, "billing-service");
        assert.equal(body.data[0].full_name, "acme/billing-service");
      });
  });

  it("rejects unsigned GitHub webhooks", async () => {
    await request(app.getHttpServer())
      .post("/webhooks/github")
      .set("X-GitHub-Event", "installation")
      .set("X-GitHub-Delivery", "delivery-unsigned")
      .send({ action: "created" })
      .expect(401)
      .expect(({ body }) => {
        assert.equal(body.error.code, "unauthorized");
      });
  });

  it("lists PRs, exposes analysis jobs, and deduplicates manual reruns", async () => {
    const payload = JSON.stringify({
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

    await request(app.getHttpServer())
      .post("/webhooks/github")
      .set("X-GitHub-Event", "pull_request")
      .set("X-GitHub-Delivery", "delivery-pr-api-1")
      .set("X-Hub-Signature-256", sign(payload))
      .set("Content-Type", "application/json")
      .send(payload)
      .expect(201);

    assert.equal(queue.jobs.length, 1);
    assert.equal(queue.jobs[0]?.jobId, store.analysisJobs[0]?.id);

    await request(app.getHttpServer())
      .get(`/api/v1/repositories/${store.repositories[0]?.id}/pull-requests`)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.length, 1);
        assert.equal(body.data[0].provider_pr_number, 7);
        assert.equal(body.data[0].title, "Add monthly billing cycle");
        assert.equal(body.data[0].author, "alice");
        assert.equal(body.data[0].head_sha, "head456");
      });

    await request(app.getHttpServer())
      .get(`/api/v1/pull-requests/${store.pullRequests[0]?.id}`)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.id, store.pullRequests[0]?.id);
        assert.equal(body.data.repository_id, store.repositories[0]?.id);
        assert.equal(body.data.number, 7);
        assert.equal(body.data.base_branch, "main");
        assert.equal(body.data.head_branch, "feature/billing-cycle");
      });

    await request(app.getHttpServer())
      .post(`/api/v1/pull-requests/${store.pullRequests[0]?.id}/analysis-jobs`)
      .send({ reason: "manual_rerun", mode: "full" })
      .expect(201)
      .expect(({ body }) => {
        assert.equal(body.data.id, store.analysisJobs[0]?.id);
        assert.equal(body.data.status, "queued");
        assert.equal(body.data.head_sha, "head456");
        assert.equal(body.data.retry_count, 0);
        assert.equal(body.data.context_version, null);
      });

    assert.equal(queue.jobs.length, 1);

    await request(app.getHttpServer())
      .get(`/api/v1/analysis-jobs/${store.analysisJobs[0]?.id}`)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.id, store.analysisJobs[0]?.id);
        assert.equal(body.data.status, "queued");
        assert.equal(body.data.error_code, null);
      });
  });
});
