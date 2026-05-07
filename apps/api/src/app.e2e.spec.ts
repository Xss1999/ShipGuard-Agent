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

const INTERNAL_TOKEN = "test_internal_token";

function sign(rawBody: string): string {
  return `sha256=${createHmac("sha256", "test_webhook_secret")
    .update(Buffer.from(rawBody))
    .digest("hex")}`;
}

describe("ShipGuard Sprint 1 API", () => {
  let app: INestApplication;
  let store: InMemoryShipGuardStore;
  let queue: InMemoryAnalysisQueue;
  let agentTaskQueue: InMemoryAgentTaskQueue;

  beforeEach(async () => {
    process.env.SHIPGUARD_INTERNAL_API_TOKEN = INTERNAL_TOKEN;
    store = new InMemoryShipGuardStore();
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
      .expect(200);

    assert.equal(orgs.body.data[0].name, "acme");
    assert.equal(orgs.body.data[0].slug, "acme");

    await request(app.getHttpServer())
      .get(`/api/v1/orgs/${orgs.body.data[0].id}/repositories`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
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
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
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
      .send({ reason: "manual_rerun", mode: "full" })
      .expect(201)
      .expect(({ body }) => {
        assert.equal(body.data.id, manualJobId);
      });

    assert.equal(queue.jobs.length, 2);

    await request(app.getHttpServer())
      .get(`/api/v1/analysis-jobs/${manualJobId}`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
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
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.id, "report_job_7_head456");
        assert.equal(body.data.summary, "Adds a billing cycle.");
      });

    await request(app.getHttpServer())
      .get("/api/v1/pull-requests/pr_7/latest-report")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.id, "report_job_7_head456");
        assert.equal(body.data.recommendation, "safe_to_merge");
      });

    await request(app.getHttpServer())
      .get("/api/v1/reports/report_job_7_head456/github-check")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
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
      .expect(404)
      .expect(({ body }) => {
        assert.equal(body.error.code, "not_found");
      });

    await request(app.getHttpServer())
      .get("/api/v1/reports/missing")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .expect(404)
      .expect(({ body }) => {
        assert.equal(body.error.code, "not_found");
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
      .send({ publish_pr_comment: true })
      .expect(400)
      .expect(({ body }) => {
        assert.equal(body.error.code, "validation_error");
      });

    await request(app.getHttpServer())
      .patch("/api/v1/repositories/repo_1001/settings")
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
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
      .expect(200)
      .expect(({ body }) => {
        assert.equal(body.data.length, 1);
        assert.equal(body.data[0].id, created.body.data.id);
      });

    store.agentTasks[0]!.status = "completed";

    await request(app.getHttpServer())
      .post(`/api/v1/agent-tasks/${created.body.data.id}/approve`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .expect(201)
      .expect(({ body }) => {
        assert.equal(body.data.status, "approved");
        assert.equal(typeof body.data.approved_at, "string");
      });

    await request(app.getHttpServer())
      .post(`/api/v1/agent-tasks/${created.body.data.id}/reject`)
      .set("X-ShipGuard-Internal-Token", INTERNAL_TOKEN)
      .expect(400)
      .expect(({ body }) => {
        assert.equal(body.error.code, "validation_error");
      });
  });
});
