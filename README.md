# ShipGuard-Agent

Sprint 1 implements the foundation for the GitHub PR Trust Reviewer MVP:

- `apps/api`: NestJS API and GitHub webhook receiver.
- `apps/web`: Next.js GitHub Connect and report-detail shell.
- `packages/shared`: shared enums and API constants.
- `prisma`: PostgreSQL schema v0 and migration SQL.

## Local Setup

```bash
npx pnpm@10.33.2 install --store-dir .pnpm-store
copy .env.example .env.local
npx pnpm@10.33.2 prisma:generate
npx pnpm@10.33.2 test
```

Use `docker compose up -d shipguard_postgres shipguard_redis` for isolated local middleware. The compose file creates only `shipguard_*` containers, volumes, and networks.

## Sprint 1 APIs

- `POST /webhooks/github`
- `GET /api/v1/organizations`
- `GET /api/v1/orgs/{org_id}/repositories`

GitHub webhook requests must include `X-Hub-Signature-256`, `X-GitHub-Delivery`, and `X-GitHub-Event`.

