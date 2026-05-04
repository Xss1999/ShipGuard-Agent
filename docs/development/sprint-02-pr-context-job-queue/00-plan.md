# Sprint 2: PR Context and Job Queue

## Goal

Move Sprint 1 webhook-created analysis jobs into an executable queue. A PR
webhook should create or reuse one analysis job per PR/head SHA, enqueue it in
Redis/BullMQ, let a worker fetch GitHub PR context, persist that context, and
advance the job state.

## In Scope

- `apps/worker` TypeScript worker application.
- BullMQ queue named `shipguard.analysis`.
- PR context fetch for metadata, changed files, diff patches, check runs, and
  commit statuses.
- API endpoints for pull request list/detail, manual analysis job creation, and
  analysis job detail.
- `pull_request_contexts` database table and Prisma model.
- Documentation, local verification records, and optional isolated online
  validation notes.

## Out of Scope

- LLM analysis.
- Report generation.
- GitHub Check Run publishing.
- PR comments.
- Automatic code fixes or merges.
- GitLab integration.

## Safety Rules

- Development happens directly on `dev`.
- Secrets stay in `.env.local` or server secrets and are never committed.
- Server testing on `192.168.85.128` may use only `shipguard_*` resources.
- Do not stop, restart, reconfigure, or upgrade non-ShipGuard services.

