import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import bodyParser from "body-parser";
import { createHmac } from "node:crypto";
import request from "supertest";
import { AppModule } from "./app.module";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";

function sign(rawBody: string): string {
  return `sha256=${createHmac("sha256", "test_webhook_secret")
    .update(Buffer.from(rawBody))
    .digest("hex")}`;
}

describe("ShipGuard Sprint 1 API", () => {
  let app: INestApplication;
  let store: InMemoryShipGuardStore;

  beforeEach(async () => {
    store = new InMemoryShipGuardStore();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule]
    })
      .overrideProvider(SHIPGUARD_STORE)
      .useValue(store)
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
});
