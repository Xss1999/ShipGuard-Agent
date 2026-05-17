import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import bodyParser from "body-parser";
import { createHmac } from "node:crypto";
import request from "supertest";
import { EVIDENCE_PACK_VERSION } from "@shipguard/shared";
import { AppModule } from "./app.module";
import { ANALYSIS_QUEUE } from "./queues/analysis-queue.port";
import { AGENT_TASK_QUEUE } from "./queues/agent-task-queue.port";
import { SHIPGUARD_STORE } from "./persistence/shipguard-store.port";
import { PrismaService } from "./persistence/prisma/prisma.service";
import { InMemoryAnalysisQueue } from "./testing/in-memory-analysis-queue";
import { InMemoryAgentTaskQueue } from "./testing/in-memory-agent-task-queue";
import { InMemoryShipGuardStore } from "./testing/in-memory-shipguard-store";
import {
  GITHUB_REPO_PERMISSION_CHECKER,
  GithubRepoPermissionChecker
} from "./authz/github-repo-permission-checker";
import {
  RATE_LIMITER,
  RATE_LIMIT_CONFIGS,
  TieredRateLimitConfigs
} from "./common/rate-limit.guard";
import { SlidingWindowRateLimiter } from "./common/sliding-window-rate-limiter";

const INTERNAL_TOKEN = "test_internal_token";
const INTERNAL_USER_ID = "user_internal_owner";

function sign(rawBody: string): string {
  return `sha256=${createHmac("sha256", "test_webhook_secret")
    .update(Buffer.from(rawBody))
    .digest("hex")}`;
}

function grantInternalOwner(store: InMemoryShipGuardStore, orgId = "org_acme"): void {
  if (!store.users.some((user) => user.id === INTERNAL_USER_ID)) {
    store.users.push({
      id: INTERNAL_USER_ID,
      email: "internal-owner@example.test",
      name: "Internal Owner",
      avatarUrl: null,
      provider: "github",
      providerUserId: "internal-owner"
    });
  }
  if (!store.organizationMembers.some((member) => member.organizationId === orgId && member.userId === INTERNAL_USER_ID)) {
    const now = new Date();
    store.organizationMembers.push({
      id: `member_${orgId}_${INTERNAL_USER_ID}`,
      organizationId: orgId,
      userId: INTERNAL_USER_ID,
      role: "owner",
      userEmail: "internal-owner@example.test",
      userName: "Internal Owner",
      userAvatarUrl: null,
      createdAt: now,
      updatedAt: now
    });
  }
}

describe("ShipGuard Sprint 1 API", () => {
  let app: INestApplication;
  let store: InMemoryShipGuardStore;
  let queue: InMemoryAnalysisQueue;
  let agentTaskQueue: InMemoryAgentTaskQueue;

  beforeEach(async () => {
    process.env.SHIPGUARD_INTERNAL_API_TOKEN = INTERNAL_TOKEN;
    store = new InMemoryShipGuardStore();
    grantInternalOwner(store);
    queue = new InMemoryAnalysisQueue();
    agentTaskQueue = new InMemoryAgentTaskQueue();
    const permissionChecker: GithubRepoPermissionChecker = {
      async getPermission({ githubLogin }) {
        return githubLogin === "alice"
          ? {
              allowed: true,
              permission: "read",
              roleName: "read"
            }
          : {
              allowed: false,
              permission: "none",
              roleName: "none"
            };
      }
    };
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule]
    })
      .overrideProvider(SHIPGUARD_STORE)
      .useValue(store)
      .overrideProvider(ANALYSIS_QUEUE)
      .useValue(queue)
      .overrideProvider(AGENT_TASK_QUEUE)
      .useValue(agentTaskQueue)
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(GITHUB_REPO_PERMISSION_CHECKER)
      .useValue(permissionChecker)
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
    delete process.env.SHIPGUARD_INTERNAL_API_TOKEN;
  });

  it("requires the internal API token for API routes while leaving webhooks signed by GitHub", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/organizations")
      .expect(401)
      .expect(({ body }) => {
        assert.equal(body.error.code, "unauthorized");
      });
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
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(200);

    assert.equal(orgs.body.data[0].name, "acme");
    assert.equal(orgs.body.data[0].slug, "acme");

    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgs.body.data[0].id}/repositories`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.items.length, 1);
        assert.equal(body.data.items[0].provider, "github");
        assert.equal(body.data.items[0].owner, "acme");
        assert.equal(body.data.items[0].name, "billing-service");
        assert.equal(body.data.items[0].full_name, "acme/billing-service");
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

  it("exposes healthz without internal token", async () => {
    await request(app.getHttpServer())
      .get("/healthz")
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.status, "ok");
        assert.equal(body.data.service, "shipguard_api");
      });
  });

  it("lists PRs, exposes analysis jobs, and creates one active manual rerun", async () => {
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
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.items.length, 1);
        assert.equal(body.data.items[0].provider_pr_number, 7);
        assert.equal(body.data.items[0].title, "Add monthly billing cycle");
        assert.equal(body.data.items[0].author, "alice");
        assert.equal(body.data.items[0].head_sha, "head456");
      });

    await request(app.getHttpServer())
      .get(`/api/v1/pull-requests/${store.pullRequests[0]?.id}`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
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
      .expect(401);

    assert.equal(queue.jobs.length, 1);

    await request(app.getHttpServer())
      .post(`/api/v1/pull-requests/${store.pullRequests[0]?.id}/analysis-jobs`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .send({ reason: "manual_rerun", mode: "full" })
      .expect(201)
      .expect(({ body }) => {
        assert.notEqual(body.data.id, store.analysisJobs[0]?.id);
        assert.equal(body.data.status, "queued");
        assert.equal(body.data.head_sha, "head456");
        assert.equal(body.data.retry_count, 0);
        assert.equal(body.data.context_version, null);
      });

    assert.equal(queue.jobs.length, 2);
    const manualJobId = store.analysisJobs[1]?.id;
    assert.equal(queue.jobs[1]?.jobId, manualJobId);

    await request(app.getHttpServer())
      .post(`/api/v1/pull-requests/${store.pullRequests[0]?.id}/analysis-jobs`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .send({ reason: "manual_rerun", mode: "full" })
      .expect(201)
      .expect(({ body }) => {
        assert.equal(body.data.id, manualJobId);
      });

    assert.equal(queue.jobs.length, 2);

    await request(app.getHttpServer())
      .get(`/api/v1/analysis-jobs/${manualJobId}`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.id, manualJobId);
        assert.equal(body.data.status, "queued");
        assert.equal(body.data.error_code, null);
      });
  });

  it("exposes job reports and the latest PR report", async () => {
    store.organizations.push({
      id: "org_acme",
      name: "acme",
      slug: "acme"
    });
    store.repositories.push({
      id: "repo_1001",
      organizationId: "org_acme",
      githubInstallationId: "inst_42",
      provider: "github",
      providerRepoId: 1001,
      owner: "acme",
      name: "billing-service",
      fullName: "acme/billing-service",
      defaultBranch: "main",
      isActive: true
    });
    store.installations.push({
      id: "inst_42",
      organizationId: "org_acme",
      providerInstallationId: 42,
      accountLogin: "acme",
      accountType: "Organization",
      permissions: { metadata: "read", checks: "write" },
      repositorySelection: "selected"
    });
    store.pullRequests.push({
      id: "pr_7",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      provider: "github",
      providerPrId: 2002,
      number: 7,
      title: "Add monthly billing cycle",
      state: "open",
      baseBranch: "main",
      headBranch: "feature/billing-cycle",
      headSha: "head456",
      latestReportId: "report_job_7_head456"
    });
    store.analysisJobs.push({
      id: "job_7_head456",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_7",
      triggerType: "webhook",
      mode: "full",
      status: "succeeded",
      priority: 100,
      headSha: "head456",
      retryCount: 0
    });
    store.reports.push({
      id: "report_job_7_head456",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_7",
      analysisJobId: "job_7_head456",
      headSha: "head456",
      evidencePackVersion: EVIDENCE_PACK_VERSION,
      summary: "Adds a billing cycle.",
      riskLevel: "low",
      recommendation: "safe_to_merge",
      findings: [],
      missingTests: [],
      evidencePack: { version: EVIDENCE_PACK_VERSION },
      promptVersions: { summary: "summary_v1" },
      modelInfo: { provider: "mock", model: "deterministic" },
      rawOutputs: {},
      validationErrors: [],
      uncertaintyNotes: [],
      generatedAt: new Date("2026-05-04T02:00:00Z")
    });
    store.githubCheckRuns.push({
      id: "check_report_job_7_head456",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_7",
      analysisJobId: "job_7_head456",
      analysisReportId: "report_job_7_head456",
      headSha: "head456",
      checkRunId: 1234,
      status: "completed",
      conclusion: "success",
      detailsUrl: "https://shipguard.example/reports/report_job_7_head456",
      publishError: null,
      retryCount: 0,
      publishedAt: new Date("2026-05-04T02:01:00Z")
    });

    await request(app.getHttpServer())
      .get("/api/v1/analysis-jobs/job_7_head456/report")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.id, "report_job_7_head456");
        assert.equal(body.data.analysis_job_id, "job_7_head456");
        assert.equal(body.data.evidence_pack_version, EVIDENCE_PACK_VERSION);
        assert.equal(body.data.risk_level, "low");
      });

    await request(app.getHttpServer())
      .get("/api/v1/reports/report_job_7_head456")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.id, "report_job_7_head456");
        assert.equal(body.data.summary, "Adds a billing cycle.");
      });

    await request(app.getHttpServer())
      .get("/api/v1/pull-requests/pr_7/latest-report")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.id, "report_job_7_head456");
        assert.equal(body.data.recommendation, "safe_to_merge");
      });

    await request(app.getHttpServer())
      .get("/api/v1/reports/report_job_7_head456/github-check")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.analysis_report_id, "report_job_7_head456");
        assert.equal(body.data.check_run_id, 1234);
        assert.equal(body.data.conclusion, "success");
        assert.equal(
          body.data.details_url,
          "https://shipguard.example/reports/report_job_7_head456"
        );
      });

    await request(app.getHttpServer())
      .post("/api/v1/reports/report_job_7_head456/feedback")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .send({
        github_login: "alice",
        rating: "partially_useful",
        labels: ["false_positive", "unknown_label", "adopted_suggestion"]
      })
      .expect(201)
      .expect(({ body }) => {
        assert.deepEqual(body.data.labels, [
          "false_positive",
          "adopted_suggestion"
        ]);
      });

    await request(app.getHttpServer())
      .post("/api/v1/authz/report-access")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .send({
        report_id: "report_job_7_head456",
        github_login: "alice"
      })
      .expect(201)
      .expect(({ body }) => {
        assert.equal(body.data.allowed, true);
        assert.equal(body.data.permission, "read");
        assert.equal(body.data.role_name, "read");
      });

    await request(app.getHttpServer())
      .post("/api/v1/authz/report-access")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .send({
        report_id: "report_job_7_head456",
        github_login: "mallory"
      })
      .expect(403)
      .expect(({ body }) => {
        assert.equal(body.error.code, "forbidden");
      });

    assert.equal(
      store.auditLogs.some((entry) => entry.action === "report_access_allowed"),
      true
    );
    assert.equal(
      store.auditLogs.some((entry) => entry.action === "report_access_denied"),
      true
    );

    await request(app.getHttpServer())
      .get("/api/v1/analysis-jobs/missing/report")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(403)
      .expect(({ body }) => {
        assert.equal(body.error.code, "forbidden");
      });

    await request(app.getHttpServer())
      .get("/api/v1/reports/missing")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(403)
      .expect(({ body }) => {
        assert.equal(body.error.code, "forbidden");
      });
  });

  it("reads and updates repository settings and lists template rules", async () => {
    store.organizations.push({
      id: "org_acme",
      name: "acme",
      slug: "acme"
    });
    store.repositories.push({
      id: "repo_1001",
      organizationId: "org_acme",
      provider: "github",
      providerRepoId: 1001,
      owner: "acme",
      name: "billing-service",
      fullName: "acme/billing-service",
      defaultBranch: "main",
      isActive: true,
      settings: {}
    });

    await request(app.getHttpServer())
      .get("/api/v1/repositories/repo_1001/settings")
      .expect(401);

    await request(app.getHttpServer())
      .get("/api/v1/repositories/repo_1001/settings")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.auto_analyze_pr, true);
        assert.equal(body.data.publish_pr_comment, false);
        assert.equal(body.data.ruleset_version, "template_rules_v1");
        assert.equal(
          body.data.enabled_template_rules.migration_rollback_required,
          true
        );
      });

    await request(app.getHttpServer())
      .patch("/api/v1/repositories/repo_1001/settings")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .send({ publish_pr_comment: true })
      .expect(400)
      .expect(({ body }) => {
        assert.equal(body.error.code, "validation_error");
      });

    await request(app.getHttpServer())
      .patch("/api/v1/repositories/repo_1001/settings")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .send({
        enabled_template_rules: {
          migration_rollback_required: false
        },
        risk_paths: [
          {
            id: "risk_billing",
            name: "Billing",
            patterns: ["services/billing/**"],
            severity: "high",
            enabled: true
          }
        ]
      })
      .expect(200)
      .expect(({ body }) => {
        assert.equal(
          body.data.enabled_template_rules.migration_rollback_required,
          false
        );
        assert.equal(body.data.risk_paths[0].id, "risk_billing");
      });

    await request(app.getHttpServer())
      .get("/api/v1/repositories/repo_1001/rules")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        const migrationRule = body.data.find(
          (rule: { id: string }) => rule.id === "migration_rollback_required"
        );
        assert.equal(migrationRule.enabled, false);
        assert.equal(migrationRule.source, "builtin");
        assert.equal(migrationRule.ruleset_version, "template_rules_v1");
      });
  });

  it("returns alpha metrics through the internal API only", async () => {
    store.organizations.push({
      id: "org_acme",
      name: "acme",
      slug: "acme"
    });
    store.repositories.push({
      id: "repo_1001",
      organizationId: "org_acme",
      provider: "github",
      providerRepoId: 1001,
      owner: "acme",
      name: "billing-service",
      fullName: "acme/billing-service",
      defaultBranch: "main",
      isActive: true
    });
    store.pullRequests.push({
      id: "pr_7",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      provider: "github",
      providerPrId: 2002,
      number: 7,
      title: "Add billing",
      state: "open",
      baseBranch: "main",
      headBranch: "feature/billing"
    });
    store.analysisJobs.push(
      {
        id: "job_succeeded",
        organizationId: "org_acme",
        repositoryId: "repo_1001",
        pullRequestId: "pr_7",
        triggerType: "manual",
        mode: "full",
        status: "succeeded",
        priority: 100,
        retryCount: 0,
        createdAt: new Date()
      },
      {
        id: "job_failed",
        organizationId: "org_acme",
        repositoryId: "repo_1001",
        pullRequestId: "pr_7",
        triggerType: "manual",
        mode: "full",
        status: "failed",
        priority: 100,
        retryCount: 0,
        errorCode: "github_check_forbidden",
        createdAt: new Date()
      }
    );
    store.githubCheckRuns.push({
      id: "check_1",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_7",
      analysisJobId: "job_failed",
      analysisReportId: "report_1",
      headSha: "head456",
      checkRunId: null,
      status: "publish_failed",
      conclusion: null,
      detailsUrl: "https://shipguard.example/reports/report_1",
      publishError: "Checks permission is read-only",
      retryCount: 0,
      publishedAt: null
    });
    store.feedback.push({
      id: "feedback_1",
      report_id: "report_1",
      github_login: "alice",
      rating: "accurate",
      comment: null,
      labels: [],
      created_at: new Date().toISOString()
    });

    await request(app.getHttpServer())
      .get("/api/v1/ops/alpha-metrics")
      .expect(401);

    await request(app.getHttpServer())
      .get("/api/v1/ops/alpha-metrics")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.window_hours, 24);
        assert.equal(body.data.jobs.total, 2);
        assert.equal(body.data.jobs.succeeded, 1);
        assert.equal(body.data.jobs.failed, 1);
        assert.equal(body.data.jobs.success_rate, 0.5);
        assert.equal(body.data.github_checks.publish_failed, 1);
        assert.equal(body.data.feedback.total, 1);
      });
  });

  it("returns pilot PR and feedback summaries through the internal API only", async () => {
    const now = new Date();
    store.organizations.push({
      id: "org_acme",
      name: "acme",
      slug: "acme"
    });
    store.repositories.push({
      id: "repo_1001",
      organizationId: "org_acme",
      provider: "github",
      providerRepoId: 1001,
      owner: "acme",
      name: "billing-service",
      fullName: "acme/billing-service",
      defaultBranch: "main",
      isActive: true
    });
    store.pullRequests.push(
      {
        id: "pr_7",
        organizationId: "org_acme",
        repositoryId: "repo_1001",
        provider: "github",
        providerPrId: 2002,
        number: 7,
        title: "Add auth migration",
        state: "open",
        baseBranch: "main",
        headBranch: "feature/auth-migration",
        headSha: "head456",
        latestReportId: "report_7",
        updatedAt: now
      },
      {
        id: "pr_8",
        organizationId: "org_acme",
        repositoryId: "repo_1001",
        provider: "github",
        providerPrId: 2003,
        number: 8,
        title: "Docs update",
        state: "open",
        baseBranch: "main",
        headBranch: "docs/update",
        headSha: "head789",
        updatedAt: now
      }
    );
    store.analysisJobs.push(
      {
        id: "job_7",
        organizationId: "org_acme",
        repositoryId: "repo_1001",
        pullRequestId: "pr_7",
        triggerType: "webhook",
        mode: "full",
        status: "succeeded",
        priority: 100,
        headSha: "head456",
        retryCount: 0,
        createdAt: now
      },
      {
        id: "job_8_failed",
        organizationId: "org_acme",
        repositoryId: "repo_1001",
        pullRequestId: "pr_8",
        triggerType: "webhook",
        mode: "full",
        status: "failed",
        priority: 100,
        headSha: "head789",
        retryCount: 0,
        errorCode: "github_rate_limit",
        createdAt: now
      }
    );
    store.reports.push({
      id: "report_7",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_7",
      analysisJobId: "job_7",
      headSha: "head456",
      evidencePackVersion: EVIDENCE_PACK_VERSION,
      summary: "Auth migration without rollback.",
      riskLevel: "high",
      recommendation: "needs_fix",
      findings: [],
      missingTests: [
        {
          area: "Rollback",
          reason: "Migration has no rollback plan.",
          suggested_test: "Add rollback validation."
        }
      ],
      evidencePack: { version: EVIDENCE_PACK_VERSION },
      promptVersions: {},
      modelInfo: {},
      rawOutputs: {},
      validationErrors: [],
      uncertaintyNotes: [],
      generatedAt: now
    });
    store.githubCheckRuns.push({
      id: "check_7",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_7",
      analysisJobId: "job_7",
      analysisReportId: "report_7",
      headSha: "head456",
      checkRunId: 4321,
      status: "completed",
      conclusion: "failure",
      detailsUrl: "https://shipguard.example/reports/report_7",
      publishError: null,
      retryCount: 0,
      publishedAt: now
    });
    store.feedback.push(
      {
        id: "feedback_1",
        report_id: "report_7",
        github_login: "alice",
        rating: "accurate",
        comment: null,
        labels: ["useful_missing_test", "adopted_suggestion"],
        created_at: now.toISOString()
      },
      {
        id: "feedback_2",
        report_id: "report_7",
        github_login: "bob",
        rating: "partially_useful",
        comment: "Good catch",
        labels: ["missed_risk"],
        created_at: now.toISOString()
      }
    );

    await request(app.getHttpServer())
      .get("/api/v1/ops/pilot-prs")
      .expect(401);

    await request(app.getHttpServer())
      .get("/api/v1/ops/pilot-prs?window_hours=invalid")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.window_hours, 168);
        assert.equal(body.data.items.length, 2);
        const pr7 = body.data.items.find(
          (item: { pull_request: { id: string } }) =>
            item.pull_request.id === "pr_7"
        );
        assert.equal(pr7.repository.full_name, "acme/billing-service");
        assert.equal(pr7.latest_job.status, "succeeded");
        assert.equal(pr7.latest_report.recommendation, "needs_fix");
        assert.equal(pr7.github_check.conclusion, "failure");
        assert.equal(pr7.feedback.has_feedback, true);
        assert.equal(pr7.feedback.labels.adopted_suggestion, 1);
      });

    await request(app.getHttpServer())
      .get("/api/v1/ops/pilot-feedback?window_hours=168")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.total_reports, 1);
        assert.equal(body.data.reports_with_feedback, 1);
        assert.equal(body.data.feedback_coverage_rate, 1);
        assert.equal(body.data.ratings.accurate, 1);
        assert.equal(body.data.ratings.partially_useful, 1);
        assert.equal(body.data.average_human_score, 4);
        assert.equal(body.data.labels.useful_missing_test, 1);
        assert.equal(body.data.high_risk_finding_acceptance_rate, 1);
        assert.equal(body.data.suggestion_adoption_rate, 1);
      });

    await request(app.getHttpServer())
      .get("/api/v1/ops/pilot-summary?window_hours=168")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.prs.total, 2);
        assert.equal(body.data.prs.with_reports, 1);
        assert.equal(body.data.prs.with_feedback, 1);
        assert.equal(body.data.jobs.total, 2);
        assert.equal(body.data.jobs.success_rate, 0.5);
        assert.equal(body.data.feedback.total_feedback, 2);
      });
  });

  it("creates, lists, and transitions stored external agent tasks", async () => {
    const now = new Date("2026-05-07T03:00:00Z");
    store.organizations.push({
      id: "org_acme",
      name: "acme",
      slug: "acme"
    });
    store.repositories.push({
      id: "repo_1001",
      organizationId: "org_acme",
      githubInstallationId: "inst_42",
      provider: "github",
      providerRepoId: 1001,
      owner: "acme",
      name: "billing-service",
      fullName: "acme/billing-service",
      defaultBranch: "main",
      isActive: true
    });
    store.installations.push({
      id: "inst_42",
      organizationId: "org_acme",
      providerInstallationId: 42,
      accountLogin: "acme",
      accountType: "Organization",
      permissions: { metadata: "read" },
      repositorySelection: "selected"
    });
    store.pullRequests.push({
      id: "pr_7",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      provider: "github",
      providerPrId: 2002,
      number: 7,
      title: "Add billing",
      state: "open",
      baseBranch: "main",
      headBranch: "feature/billing",
      headSha: "head456",
      latestReportId: "report_7"
    });
    store.analysisJobs.push({
      id: "job_7",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_7",
      triggerType: "webhook",
      mode: "full",
      status: "succeeded",
      priority: 100,
      headSha: "head456",
      retryCount: 0,
      createdAt: now
    });
    store.reports.push({
      id: "report_7",
      organizationId: "org_acme",
      repositoryId: "repo_1001",
      pullRequestId: "pr_7",
      analysisJobId: "job_7",
      headSha: "head456",
      evidencePackVersion: EVIDENCE_PACK_VERSION,
      summary: "Missing test report.",
      riskLevel: "medium",
      recommendation: "merge_with_caution",
      findings: [],
      missingTests: [
        {
          area: "Billing",
          reason: "No billing tests changed.",
          suggested_test: "Add a billing regression test."
        }
      ],
      evidencePack: { version: EVIDENCE_PACK_VERSION },
      promptVersions: {},
      modelInfo: {},
      rawOutputs: {},
      validationErrors: [],
      uncertaintyNotes: [],
      generatedAt: now
    });

    await request(app.getHttpServer())
      .post("/api/v1/agent-tasks")
      .send({
        report_id: "report_7",
        task_type: "add_test",
        source: { type: "missing_test", index: 0 },
        instructions: "Generate a focused test patch."
      })
      .expect(401);

    const created = await request(app.getHttpServer())
      .post("/api/v1/agent-tasks")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .send({
        report_id: "report_7",
        task_type: "add_test",
        source: { type: "missing_test", index: 0 },
        instructions: "Generate a focused test patch."
      })
      .expect(201);

    assert.equal(created.body.data.provider, "opencode_cli");
    assert.equal(created.body.data.status, "queued");
    assert.equal(created.body.data.task_type, "add_test");
    assert.equal(created.body.data.report_id, "report_7");
    assert.equal(created.body.data.head_sha, "head456");
    assert.equal(created.body.data.patch, null);
    assert.equal(agentTaskQueue.jobs.length, 1);
    assert.equal(agentTaskQueue.jobs[0]?.jobId, created.body.data.id);

    await request(app.getHttpServer())
      .post("/api/v1/agent-tasks")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .send({
        report_id: "report_7",
        task_type: "add_test",
        source: { type: "missing_test", index: 0 },
        instructions: "Generate a focused test patch."
      })
      .expect(201)
      .expect(({ body }) => {
        assert.equal(body.data.id, created.body.data.id);
      });
    assert.equal(agentTaskQueue.jobs.length, 1);

    await request(app.getHttpServer())
      .get(`/api/v1/reports/report_7/agent-tasks`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.items.length, 1);
        assert.equal(body.data.items[0].id, created.body.data.id);
      });

    store.agentTasks[0]!.status = "completed";

    await request(app.getHttpServer())
      .post(`/api/v1/agent-tasks/${created.body.data.id}/approve`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(201)
      .expect(({ body }) => {
        assert.equal(body.data.status, "approved");
        assert.equal(typeof body.data.approved_at, "string");
      });

    await request(app.getHttpServer())
      .post(`/api/v1/agent-tasks/${created.body.data.id}/reject`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", INTERNAL_USER_ID)
      .expect(400)
      .expect(({ body }) => {
        assert.equal(body.error.code, "validation_error");
      });
  });
});

describe("Rate limiting", () => {
  let app: INestApplication;

  const tightConfigs: TieredRateLimitConfigs = {
    apiRead: { windowMs: 1000, maxRequests: 3 },
    apiWrite: { windowMs: 1000, maxRequests: 3 },
    webhook: { windowMs: 1000, maxRequests: 2 }
  };

  beforeEach(async () => {
    process.env.SHIPGUARD_INTERNAL_API_TOKEN = INTERNAL_TOKEN;
    const limiter = new SlidingWindowRateLimiter(tightConfigs.apiRead);
    const store = new InMemoryShipGuardStore();
    const queue = new InMemoryAnalysisQueue();
    const agentTaskQueue = new InMemoryAgentTaskQueue();
    const permissionChecker: GithubRepoPermissionChecker = {
      async getPermission() {
        return { allowed: true, permission: "read", roleName: "read" };
      }
    };

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule]
    })
      .overrideProvider(SHIPGUARD_STORE)
      .useValue(store)
      .overrideProvider(ANALYSIS_QUEUE)
      .useValue(queue)
      .overrideProvider(AGENT_TASK_QUEUE)
      .useValue(agentTaskQueue)
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(GITHUB_REPO_PERMISSION_CHECKER)
      .useValue(permissionChecker)
      .overrideProvider(RATE_LIMITER)
      .useValue(limiter)
      .overrideProvider(RATE_LIMIT_CONFIGS)
      .useValue(tightConfigs)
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
    delete process.env.SHIPGUARD_INTERNAL_API_TOKEN;
  });

  it("returns 429 when API rate limit is exceeded", async () => {
    for (let i = 0; i < 3; i++) {
      await request(app.getHttpServer())
        .get("/api/v1/organizations")
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .expect(200);
    }

    await request(app.getHttpServer())
      .get("/api/v1/organizations")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .expect(429)
      .expect(({ body }) => {
        assert.equal(body.error.code, "rate_limited");
      });
  });

  it("returns 429 when webhook rate limit is exceeded", async () => {
    const payload = JSON.stringify({
      action: "created",
      installation: {
        id: 99,
        account: { login: "ratelimited", type: "Organization" },
        permissions: {},
        repository_selection: "selected"
      },
      repositories: []
    });

    for (let i = 0; i < 2; i++) {
      await request(app.getHttpServer())
        .post("/webhooks/github")
        .set("X-GitHub-Event", "installation")
        .set("X-GitHub-Delivery", `delivery-rl-${i}`)
        .set("X-Hub-Signature-256", sign(payload))
        .set("Content-Type", "application/json")
        .send(payload)
        .expect(201);
    }

    await request(app.getHttpServer())
      .post("/webhooks/github")
      .set("X-GitHub-Event", "installation")
      .set("X-GitHub-Delivery", "delivery-rl-excess")
      .set("X-Hub-Signature-256", sign(payload))
      .set("Content-Type", "application/json")
      .send(payload)
      .expect(429)
      .expect(({ body }) => {
        assert.equal(body.error.code, "rate_limited");
      });
  });

  it("does not rate-limit healthz endpoint", async () => {
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer())
        .get("/healthz")
        .expect(200);
    }
  });
});

describe("Multi-tenant RBAC", () => {
  let app: INestApplication;
  let store: InMemoryShipGuardStore;

  const OWNER_USER_ID = "user_github_100";
  const VIEWER_USER_ID = "user_github_200";
  const ORG_ID = "org_acme";

  function createTestApp(): Promise<INestApplication> {
    store = new InMemoryShipGuardStore();
    const queue = new InMemoryAnalysisQueue();
    const agentTaskQueue = new InMemoryAgentTaskQueue();
    const permissionChecker: GithubRepoPermissionChecker = {
      async getPermission() {
        return { allowed: true, permission: "read", roleName: "read" };
      }
    };

    return Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SHIPGUARD_STORE).useValue(store)
      .overrideProvider(ANALYSIS_QUEUE).useValue(queue)
      .overrideProvider(AGENT_TASK_QUEUE).useValue(agentTaskQueue)
      .overrideProvider(PrismaService).useValue({})
      .overrideProvider(GITHUB_REPO_PERMISSION_CHECKER).useValue(permissionChecker)
      .overrideProvider(RATE_LIMITER).useValue(new SlidingWindowRateLimiter({ windowMs: 60000, maxRequests: 1000 }))
      .overrideProvider(RATE_LIMIT_CONFIGS).useValue({
        api: { windowMs: 60000, maxRequests: 1000 },
        webhook: { windowMs: 60000, maxRequests: 1000 }
      })
      .compile()
      .then((moduleRef) => {
        const nestApp = moduleRef.createNestApplication();
        nestApp.use(bodyParser.json({
          verify: (req: any, _res: any, buf: Buffer) => { req.rawBody = Buffer.from(buf); }
        }));
        return nestApp;
      });
  }

  beforeEach(async () => {
    process.env.SHIPGUARD_INTERNAL_API_TOKEN = INTERNAL_TOKEN;
    app = await createTestApp();
    await app.init();

    store.organizations.push({ id: ORG_ID, name: "acme", slug: "acme" });
    store.users.push(
      { id: OWNER_USER_ID, email: "owner@test.com", name: "Owner", avatarUrl: null, provider: "github", providerUserId: "100" },
      { id: VIEWER_USER_ID, email: "viewer@test.com", name: "Viewer", avatarUrl: null, provider: "github", providerUserId: "200" }
    );
    store.organizationMembers.push(
      { id: `member_${ORG_ID}_${OWNER_USER_ID}`, organizationId: ORG_ID, userId: OWNER_USER_ID, role: "owner", userEmail: "owner@test.com", userName: "Owner", userAvatarUrl: null, createdAt: new Date(), updatedAt: new Date() },
      { id: `member_${ORG_ID}_${VIEWER_USER_ID}`, organizationId: ORG_ID, userId: VIEWER_USER_ID, role: "viewer", userEmail: "viewer@test.com", userName: "Viewer", userAvatarUrl: null, createdAt: new Date(), updatedAt: new Date() }
    );
  });

  afterEach(async () => {
    await app.close();
    delete process.env.SHIPGUARD_INTERNAL_API_TOKEN;
  });

  it("returns user-scoped organizations with real roles", async () => {
    await request(app.getHttpServer())
      .get("/api/v1/organizations")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.length, 1);
        assert.equal(body.data[0].id, ORG_ID);
        assert.equal(body.data[0].role, "owner");
      });

    await request(app.getHttpServer())
      .get("/api/v1/organizations")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", VIEWER_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data[0].role, "viewer");
      });
  });

  it("lists organization members", async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${ORG_ID}/members`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.length, 2);
        assert.equal(body.data[0].role, "owner");
        assert.equal(body.data[1].role, "viewer");
      });
  });

  it("adds a new member as viewer by default", async () => {
    const newUserId = "user_github_300";
    store.users.push({ id: newUserId, email: "new@test.com", name: "New", avatarUrl: null, provider: "github", providerUserId: "300" });

    await request(app.getHttpServer())
      .post(`/api/v1/orgs/${ORG_ID}/members`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .send({ user_id: newUserId })
      .expect(201)
      .expect(({ body }) => {
        assert.equal(body.data.role, "viewer");
        assert.equal(body.data.user_id, newUserId);
      });
  });

  it("updates a member role", async () => {
    await request(app.getHttpServer())
      .patch(`/api/v1/orgs/${ORG_ID}/members/member_${ORG_ID}_${VIEWER_USER_ID}`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .send({ role: "admin" })
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.role, "admin");
      });
  });

  it("removes a member", async () => {
    await request(app.getHttpServer())
      .delete(`/api/v1/orgs/${ORG_ID}/members/member_${ORG_ID}_${VIEWER_USER_ID}`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.removed, true);
      });

    const members = await store.listOrganizationMembers(ORG_ID);
    assert.equal(members.length, 1);
    assert.equal(members[0].role, "owner");
  });

  it("prevents removing the last owner", async () => {
    await request(app.getHttpServer())
      .delete(`/api/v1/orgs/${ORG_ID}/members/member_${ORG_ID}_${OWNER_USER_ID}`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .expect(403);
  });

  it("prevents changing your own role", async () => {
    await request(app.getHttpServer())
      .patch(`/api/v1/orgs/${ORG_ID}/members/member_${ORG_ID}_${OWNER_USER_ID}`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .send({ role: "admin" })
      .expect(403);
  });

  it("requires user identity for RBAC-protected endpoints", async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${ORG_ID}/members`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .expect(403);
  });

  it("rejects non-member access to RBAC-protected endpoints", async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${ORG_ID}/members`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", "user_github_999")
      .expect(403);
  });

  it("auto-joins user to all orgs on upsert", async () => {
    store.organizations.push({ id: "org_beta", name: "beta", slug: "beta" });

    await request(app.getHttpServer())
      .post("/api/v1/users/upsert")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .send({
        provider: "github",
        provider_user_id: "400",
        email: "auto@test.com",
        name: "AutoJoin"
      })
      .expect(201);

    const user = store.users.find((u) => u.email === "auto@test.com");
    assert.ok(user);

    const acmeMembership = await store.getOrganizationMember(ORG_ID, user.id);
    assert.ok(acmeMembership);
    assert.equal(acmeMembership.role, "viewer");

    const betaMembership = await store.getOrganizationMember("org_beta", user.id);
    assert.ok(betaMembership);
    assert.equal(betaMembership.role, "viewer");
  });

  it("viewer cannot invite members", async () => {
    const newUserId = "user_github_300";
    store.users.push({ id: newUserId, email: "new@test.com", name: "New", avatarUrl: null, provider: "github", providerUserId: "300" });

    await request(app.getHttpServer())
      .post(`/api/v1/orgs/${ORG_ID}/members`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", VIEWER_USER_ID)
      .send({ user_id: newUserId })
      .expect(403);
  });

  it("viewer cannot update member roles", async () => {
    await request(app.getHttpServer())
      .patch(`/api/v1/orgs/${ORG_ID}/members/member_${ORG_ID}_${OWNER_USER_ID}`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", VIEWER_USER_ID)
      .send({ role: "viewer" })
      .expect(403);
  });

  it("viewer can list members", async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${ORG_ID}/members`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", VIEWER_USER_ID)
      .expect(200);
  });
});

describe("Rules Editor API", () => {
  let app: INestApplication;
  let store: InMemoryShipGuardStore;

  const OWNER_USER_ID = "user_github_100";
  const VIEWER_USER_ID = "user_github_200";
  const ORG_ID = "org_acme";

  beforeEach(async () => {
    process.env.SHIPGUARD_INTERNAL_API_TOKEN = INTERNAL_TOKEN;
    store = new InMemoryShipGuardStore();
    const queue = new InMemoryAnalysisQueue();
    const agentTaskQueue = new InMemoryAgentTaskQueue();
    const permissionChecker: GithubRepoPermissionChecker = {
      async getPermission() {
        return { allowed: true, permission: "read", roleName: "read" };
      }
    };

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SHIPGUARD_STORE).useValue(store)
      .overrideProvider(ANALYSIS_QUEUE).useValue(queue)
      .overrideProvider(AGENT_TASK_QUEUE).useValue(agentTaskQueue)
      .overrideProvider(PrismaService).useValue({})
      .overrideProvider(GITHUB_REPO_PERMISSION_CHECKER).useValue(permissionChecker)
      .overrideProvider(RATE_LIMITER).useValue(new SlidingWindowRateLimiter({ windowMs: 60000, maxRequests: 1000 }))
      .overrideProvider(RATE_LIMIT_CONFIGS).useValue({
        api: { windowMs: 60000, maxRequests: 1000 },
        webhook: { windowMs: 60000, maxRequests: 1000 }
      })
      .compile();

    app = moduleRef.createNestApplication();
    app.use(bodyParser.json({
      verify: (req: any, _res: any, buf: Buffer) => { req.rawBody = Buffer.from(buf); }
    }));
    await app.init();

    store.organizations.push({ id: ORG_ID, name: "acme", slug: "acme" });
    store.users.push(
      { id: OWNER_USER_ID, email: "owner@test.com", name: "Owner", avatarUrl: null, provider: "github", providerUserId: "100" },
      { id: VIEWER_USER_ID, email: "viewer@test.com", name: "Viewer", avatarUrl: null, provider: "github", providerUserId: "200" }
    );
    store.organizationMembers.push(
      { id: `member_${ORG_ID}_${OWNER_USER_ID}`, organizationId: ORG_ID, userId: OWNER_USER_ID, role: "admin", userEmail: "owner@test.com", userName: "Owner", userAvatarUrl: null, createdAt: new Date(), updatedAt: new Date() },
      { id: `member_${ORG_ID}_${VIEWER_USER_ID}`, organizationId: ORG_ID, userId: VIEWER_USER_ID, role: "viewer", userEmail: "viewer@test.com", userName: "Viewer", userAvatarUrl: null, createdAt: new Date(), updatedAt: new Date() }
    );
  });

  afterEach(async () => {
    await app.close();
    delete process.env.SHIPGUARD_INTERNAL_API_TOKEN;
  });

  it("creates a rule and lists it", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/orgs/${ORG_ID}/rules`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .send({
        name: "Payment idempotency",
        description: "Payment changes must include idempotency tests",
        content: "Payment-related changes must include idempotency tests",
        severity: "high"
      })
      .expect(201)
      .expect(({ body }) => {
        assert.equal(body.data.name, "Payment idempotency");
        assert.equal(body.data.severity, "high");
        assert.equal(body.data.current_version, 1);
        assert.equal(body.data.latest_content, "Payment-related changes must include idempotency tests");
        assert.equal(body.data.enabled, true);
      });

    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${ORG_ID}/rules`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.length, 1);
        assert.equal(body.data[0].name, "Payment idempotency");
      });
  });

  it("gets a single rule by ID", async () => {
    const created = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${ORG_ID}/rules`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .send({ name: "Test rule", description: "desc", content: "content" })
      .expect(201);

    await request(app.getHttpServer())
      .get(`/api/v1/rules/${created.body.data.id}`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.id, created.body.data.id);
        assert.equal(body.data.name, "Test rule");
      });
  });

  it("updates a rule and creates a new version", async () => {
    const created = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${ORG_ID}/rules`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .send({ name: "Test rule", description: "desc", content: "v1 content" })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/v1/rules/${created.body.data.id}`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .send({ content: "v2 content", severity: "critical" })
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.current_version, 2);
        assert.equal(body.data.latest_content, "v2 content");
        assert.equal(body.data.severity, "critical");
      });
  });

  it("disables a rule", async () => {
    const created = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${ORG_ID}/rules`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .send({ name: "Test rule", description: "desc", content: "content" })
      .expect(201);

    await request(app.getHttpServer())
      .patch(`/api/v1/rules/${created.body.data.id}`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .send({ enabled: false })
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.enabled, false);
      });
  });

  it("tests a rule against file paths", async () => {
    const created = await request(app.getHttpServer())
      .post(`/api/v1/orgs/${ORG_ID}/rules`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .send({
        name: "Auth rule",
        description: "Auth changes need tests",
        content: "auth",
        scope: { path_patterns: ["src/auth/**"] }
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/rules/${created.body.data.id}/test`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", OWNER_USER_ID)
      .send({
        file_paths: ["src/auth/login.ts", "src/utils/helper.ts"],
        diff: "added auth module"
      })
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.matched_files.length, 1);
        assert.equal(body.data.matched_files[0], "src/auth/login.ts");
        assert.equal(body.data.total_files_tested, 2);
      });
  });

  it("viewer cannot create rules", async () => {
    await request(app.getHttpServer())
      .post(`/api/v1/orgs/${ORG_ID}/rules`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", VIEWER_USER_ID)
      .send({ name: "Test", description: "desc", content: "content" })
      .expect(403);
  });

  it("viewer can read rules", async () => {
    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${ORG_ID}/rules`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .set("X-ShipGuard-User-Id", VIEWER_USER_ID)
      .expect(200);
  });

  describe("Team Memory API", () => {
    it("creates a team memory and lists it", async () => {
      await request(app.getHttpServer())
        .post(`/api/v1/orgs/${ORG_ID}/memories`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .set("X-ShipGuard-User-Id", OWNER_USER_ID)
        .send({
          memory_type: "review_preference",
          content: "Always require at least 2 reviewers for payment-related changes"
        })
        .expect(201)
        .expect(({ body }) => {
          assert.equal(body.data.memory_type, "review_preference");
          assert.equal(body.data.status, "active");
          assert.equal(body.data.confidence, 1.0);
          assert.equal(body.data.current_version, 1);
        });

      await request(app.getHttpServer())
        .get(`/api/v1/orgs/${ORG_ID}/memories`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .set("X-ShipGuard-User-Id", OWNER_USER_ID)
        .expect(200)
        .expect(({ body }) => {
          assert.equal(body.data.length, 1);
          assert.equal(body.data[0].memory_type, "review_preference");
        });
    });

    it("gets a single memory by ID", async () => {
      const created = await request(app.getHttpServer())
        .post(`/api/v1/orgs/${ORG_ID}/memories`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .set("X-ShipGuard-User-Id", OWNER_USER_ID)
        .send({ memory_type: "risk_path", content: "src/payment/** is high-risk" })
        .expect(201);

      await request(app.getHttpServer())
        .get(`/api/v1/memories/${created.body.data.id}`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .set("X-ShipGuard-User-Id", OWNER_USER_ID)
        .expect(200)
        .expect(({ body }) => {
          assert.equal(body.data.id, created.body.data.id);
          assert.equal(body.data.memory_type, "risk_path");
        });
    });

    it("updates a memory and creates a new version", async () => {
      const created = await request(app.getHttpServer())
        .post(`/api/v1/orgs/${ORG_ID}/memories`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .set("X-ShipGuard-User-Id", OWNER_USER_ID)
        .send({ memory_type: "module_note", content: "v1 note" })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/api/v1/memories/${created.body.data.id}`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .set("X-ShipGuard-User-Id", OWNER_USER_ID)
        .send({ content: "v2 note updated", confidence: 0.85 })
        .expect(200)
        .expect(({ body }) => {
          assert.equal(body.data.current_version, 2);
          assert.equal(body.data.confidence, 0.85);
        });
    });

    it("disables a memory", async () => {
      const created = await request(app.getHttpServer())
        .post(`/api/v1/orgs/${ORG_ID}/memories`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .set("X-ShipGuard-User-Id", OWNER_USER_ID)
        .send({ memory_type: "rule", content: "some rule" })
        .expect(201);

      await request(app.getHttpServer())
        .patch(`/api/v1/memories/${created.body.data.id}`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .set("X-ShipGuard-User-Id", OWNER_USER_ID)
        .send({ status: "disabled" })
        .expect(200)
        .expect(({ body }) => {
          assert.equal(body.data.status, "disabled");
        });
    });

    it("viewer cannot create memories", async () => {
      await request(app.getHttpServer())
        .post(`/api/v1/orgs/${ORG_ID}/memories`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .set("X-ShipGuard-User-Id", VIEWER_USER_ID)
        .send({ memory_type: "rule", content: "test" })
        .expect(403);
    });

    it("viewer can list memories", async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/orgs/${ORG_ID}/memories`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .set("X-ShipGuard-User-Id", VIEWER_USER_ID)
        .expect(200);
    });

    it("filters memories by type", async () => {
      await request(app.getHttpServer())
        .post(`/api/v1/orgs/${ORG_ID}/memories`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .set("X-ShipGuard-User-Id", OWNER_USER_ID)
        .send({ memory_type: "owner_mapping", content: "Alice owns payment module" })
        .expect(201);

      await request(app.getHttpServer())
        .get(`/api/v1/orgs/${ORG_ID}/memories?memory_type=owner_mapping`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .set("X-ShipGuard-User-Id", OWNER_USER_ID)
        .expect(200)
        .expect(({ body }) => {
          assert.equal(body.data.length, 1);
          assert.equal(body.data[0].memory_type, "owner_mapping");
        });
    });
  });

  describe("Finding Feedback API", () => {
    const FF_REPORT_ID = "report_ff_test";

    beforeEach(() => {
      store.reports.push({
        id: FF_REPORT_ID,
        organizationId: ORG_ID,
        repositoryId: "repo_1",
        pullRequestId: "pr_1",
        analysisJobId: "job_ff_test",
        headSha: "abc123",
        evidencePackVersion: "evidence_pack_v1" as any,
        summary: "Test report",
        riskLevel: "medium" as any,
        recommendation: "merge_with_caution" as any,
        findings: [
          { severity: "high", title: "Missing rollback", description: "Migration has no rollback", file_path: "db/migrate.ts", evidence: "no down()", recommendation: "Add rollback" },
          { severity: "low", title: "Unused import", description: "Unused import found", file_path: "src/utils.ts", evidence: "import { unused }", recommendation: "Remove import" }
        ] as any,
        missingTests: [],
        evidencePack: {} as any,
        promptVersions: {},
        modelInfo: {},
        rawOutputs: {},
        validationErrors: [],
        uncertaintyNotes: [],
        generatedAt: new Date()
      });
    });

    it("submits finding feedback for a report finding", async () => {
      await request(app.getHttpServer())
        .post(`/api/v1/reports/${FF_REPORT_ID}/findings/0/feedback`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .send({
          feedback: "useful",
          finding_title: "Missing rollback",
          comment: "Good catch"
        })
        .expect(201)
        .expect(({ body }) => {
          assert.equal(body.data.feedback, "useful");
          assert.equal(body.data.finding_index, 0);
          assert.equal(body.data.report_id, FF_REPORT_ID);
        });
    });

    it("rejects invalid feedback labels", async () => {
      await request(app.getHttpServer())
        .post(`/api/v1/reports/${FF_REPORT_ID}/findings/0/feedback`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .send({ feedback: "amazing" })
        .expect(404);
    });

    it("returns finding feedback summary", async () => {
      await request(app.getHttpServer())
        .post(`/api/v1/reports/${FF_REPORT_ID}/findings/1/feedback`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .send({
          feedback: "false_positive",
          finding_title: "Unused import"
        })
        .expect(201);

      await request(app.getHttpServer())
        .get(`/api/v1/reports/${FF_REPORT_ID}/finding-feedback-summary`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .expect(200)
        .expect(({ body }) => {
          assert.equal(body.data.total, 1);
          assert.equal(body.data.by_feedback.false_positive, 1);
        });
    });

    it("returns 404 for non-existent report", async () => {
      await request(app.getHttpServer())
        .post("/api/v1/reports/nonexistent/findings/0/feedback")
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .send({ feedback: "useful", finding_title: "test" })
        .expect(404);
    });
  });

  describe("Analytics API", () => {
    beforeEach(() => {
      store.reports.push({
        id: "report_analytics_1",
        organizationId: ORG_ID,
        repositoryId: "repo_1",
        pullRequestId: "pr_analytics_1",
        analysisJobId: "job_analytics_1",
        headSha: "sha_analytics_1",
        evidencePackVersion: "evidence_pack_v1" as any,
        summary: "High risk PR",
        riskLevel: "high" as any,
        recommendation: "needs_fix" as any,
        findings: [
          { severity: "high", title: "SQL injection", description: "Unsanitized input", file_path: "src/db/query.ts", evidence: "string concat", recommendation: "Use parameterized query" },
          { severity: "medium", title: "Missing test", description: "No test for new function", file_path: "src/utils/helper.ts", evidence: "no test file", recommendation: "Add unit test" }
        ] as any,
        missingTests: [],
        evidencePack: {} as any,
        promptVersions: {},
        modelInfo: {},
        rawOutputs: {},
        validationErrors: [],
        uncertaintyNotes: [],
        generatedAt: new Date()
      });
    });

    it("returns risk summary for organization", async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/orgs/${ORG_ID}/analytics/risk-summary`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .set("X-ShipGuard-User-Id", OWNER_USER_ID)
        .expect(200)
        .expect(({ body }) => {
          assert.equal(body.data.total_prs >= 0, true);
          assert.equal(typeof body.data.risk_distribution, "object");
          assert.equal(typeof body.data.recommendation_distribution, "object");
          assert.equal(body.data.risk_distribution.high >= 1, true);
          assert.equal(body.data.blocker_pr_count >= 0, true);
        });
    });

    it("returns finding breakdown for organization", async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/orgs/${ORG_ID}/analytics/finding-breakdown`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .set("X-ShipGuard-User-Id", OWNER_USER_ID)
        .expect(200)
        .expect(({ body }) => {
          assert.equal(body.data.total_findings >= 2, true);
          assert.equal(typeof body.data.by_severity, "object");
          assert.equal(body.data.by_severity.high >= 1, true);
          assert.equal(Array.isArray(body.data.top_files), true);
          assert.equal(typeof body.data.finding_feedback_rate, "number");
        });
    });

    it("returns value report for organization", async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/orgs/${ORG_ID}/analytics/value-report`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .set("X-ShipGuard-User-Id", OWNER_USER_ID)
        .expect(200)
        .expect(({ body }) => {
          assert.equal(body.data.total_reports >= 1, true);
          assert.equal(typeof body.data.report_feedback_rate, "number");
          assert.equal(Array.isArray(body.data.high_risk_pr_trend), true);
          assert.equal(typeof body.data.rules_configured, "number");
          assert.equal(typeof body.data.memories_active, "number");
        });
    });

    it("viewer can view analytics", async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/orgs/${ORG_ID}/analytics/risk-summary`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .set("X-ShipGuard-User-Id", VIEWER_USER_ID)
        .expect(200);
    });

    it("non-member cannot view analytics", async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/orgs/${ORG_ID}/analytics/risk-summary`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .set("X-ShipGuard-User-Id", "user_nonmember")
        .expect(403);
    });

    it("respects window_hours parameter", async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/orgs/${ORG_ID}/analytics/risk-summary?window_hours=1`)
        .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
        .set("X-ShipGuard-User-Id", OWNER_USER_ID)
        .expect(200);
    });
  });
});
