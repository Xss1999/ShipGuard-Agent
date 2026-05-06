# ShipGuard-Agent

ShipGuard is a GitHub App based PR trust reviewer. The current dev branch
contains the GitHub webhook ingestion flow, PR context worker, DeepSeek-backed
analysis reports, GitHub Checks, authenticated report detail pages, feedback,
ChangeGraph Lite, prompt-injection/secret hardening, and Sprint 7 Alpha
readiness template rules.

- `apps/api`: NestJS API and GitHub webhook receiver.
- `apps/worker`: BullMQ worker for PR context, evidence packs, analysis, and
  GitHub Check publishing.
- `apps/web`: Next.js GitHub OAuth and report-detail UI.
- `packages/shared`: shared enums and API constants.
- `prisma`: PostgreSQL schema and migrations.

## Local Setup

```bash
npx pnpm@10.33.2 install --store-dir .pnpm-store
copy .env.example .env.local
npx pnpm@10.33.2 prisma:generate
npx pnpm@10.33.2 test
```

Use `docker compose up -d shipguard_postgres shipguard_redis` for isolated local middleware. The compose file creates only `shipguard_*` containers, volumes, and networks.

## Core APIs

- `POST /webhooks/github`
- `GET /api/v1/organizations`
- `GET /api/v1/orgs/{org_id}/repositories`
- `GET /api/v1/repositories/{repo_id}/settings`
- `PATCH /api/v1/repositories/{repo_id}/settings`
- `GET /api/v1/repositories/{repo_id}/rules`
- `GET /api/v1/repositories/{repo_id}/pull-requests`
- `GET /api/v1/pull-requests/{pr_id}`
- `POST /api/v1/pull-requests/{pr_id}/analysis-jobs`
- `GET /api/v1/analysis-jobs/{job_id}`
- `GET /api/v1/analysis-jobs/{job_id}/report`
- `GET /api/v1/pull-requests/{pr_id}/latest-report`
- `GET /api/v1/reports/{report_id}`
- `GET /api/v1/ops/alpha-metrics`
- `GET /healthz`

GitHub webhook requests must include `X-Hub-Signature-256`, `X-GitHub-Delivery`, and `X-GitHub-Event`.

All `/api/v1/**` routes require `X-ShipGuard-Internal-Token`; `/webhooks/github`
uses GitHub HMAC verification, and `/healthz` is public liveness only.

## Sprint 7 Template Rules

Repository settings live in `repositories.settings` JSON. The built-in ruleset
version is `template_rules_v1` and includes:

- `migration_rollback_required`
- `auth_security_requires_tests`
- `dependency_manifest_requires_lockfile`
- `ci_deploy_change_requires_successful_check`

Template rule matches are stored in Evidence Pack v1, converted into report
findings, summarized in GitHub Checks, and shown on the Report Detail page.

