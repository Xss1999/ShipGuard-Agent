# Sprint 2.5 Deployment Record

## Deployment Assets

- Compose file: `deploy/online/docker-compose.online.yml`
- Image build file: `deploy/online/Dockerfile`
- cloudflared image build file: `deploy/online/Dockerfile.cloudflared`
- Secret template: `deploy/online/env.online.example`
- Validation SQL: `deploy/online/validation-queries.sql`
- PostgreSQL, Redis, Node base image, npm registry, and cloudflared image can be
  overridden with `SHIPGUARD_POSTGRES_IMAGE`, `SHIPGUARD_REDIS_IMAGE`,
  `SHIPGUARD_NODE_IMAGE`, `SHIPGUARD_NPM_REGISTRY`, and
  `SHIPGUARD_CLOUDFLARED_IMAGE` in `/opt/shipguard/.env.online`.
- Default online Node base image: `node:24-alpine`.
- Default online npm registry: `https://registry.npmmirror.com`.
- Default cloudflared image: locally built `shipguard_cloudflared:online` from
  the official Cloudflare release binary.

## Intended Commands

Run from repository root after copying code to the server and creating
`/opt/shipguard/.env.online` with real secrets:

```bash
docker compose --env-file /opt/shipguard/.env.online -f deploy/online/docker-compose.online.yml build shipguard_api
docker compose --env-file /opt/shipguard/.env.online -f deploy/online/docker-compose.online.yml build shipguard_cloudflared
docker compose --env-file /opt/shipguard/.env.online -f deploy/online/docker-compose.online.yml up -d shipguard_postgres shipguard_redis
docker compose --env-file /opt/shipguard/.env.online -f deploy/online/docker-compose.online.yml run --rm shipguard_migrate
docker compose --env-file /opt/shipguard/.env.online -f deploy/online/docker-compose.online.yml up -d shipguard_api shipguard_worker
docker compose --env-file /opt/shipguard/.env.online -f deploy/online/docker-compose.online.yml up -d --no-deps shipguard_cloudflared
```

## Secrets

Real values must be stored outside Git:

- `/opt/shipguard/.env.online`
- `GITHUB_PRIVATE_KEY`: multiline key represented with escaped `\n`
- `GITHUB_WEBHOOK_SECRET`: same value configured in GitHub App webhook settings
- `GITHUB_APP_ID`: numeric GitHub App ID

## Actual Deployment Evidence

- Deployment executed on 2026-05-04.
- Source files were copied to `/opt/shipguard/app`.
- Server secret file was created at `/opt/shipguard/.env.online` with mode
  `600`; values are not recorded in Git.
- GitHub App private key was supplied from local
  `shipguard-agent.2026-05-03.private-key.pem` and written to
  `/opt/shipguard/.env.online` with escaped newlines. The key content is not
  recorded.
- PostgreSQL and Redis started successfully:
  - `shipguard_postgres`: image `pgvector/pgvector:pg16`, port `55432`.
  - `shipguard_redis`: image `redis:7-alpine`, port `56379`.
- First API image build attempt with `node:24-bookworm-slim` timed out while
  pulling a Docker Hub layer.
- `node:24-alpine` pulled successfully in approximately 23 seconds and became
  the online default base image.
- Second API image build attempt stalled in `pnpm install` with no active
  network connection. It was terminated.
- Online build was updated to use `SHIPGUARD_NPM_REGISTRY`, defaulting to
  `https://registry.npmmirror.com`; subsequent `pnpm install` completed in
  approximately 11 seconds.
- API image build completed successfully:
  - Image: `shipguard_app:online`
  - Image ID prefix: `c2a2098a286d`
- Prisma migration ran successfully against `shipguard_agent`:
  - `20260504000000_sprint1_schema`
  - `20260504010000_sprint2_pr_context`
- API and worker started successfully:
  - `shipguard_api`
  - `shipguard_worker`
- Pulling the upstream `cloudflare/cloudflared:2025.11.1` Docker image stalled.
  The stuck ShipGuard compose process was terminated.
- A local `shipguard_cloudflared:online` image was built from `node:24-alpine`
  by downloading the official Cloudflare `2025.11.1` release binary from GitHub.
- `shipguard_cloudflared` started successfully and created a quick tunnel:
  - `https://engine-provide-remove-cons.trycloudflare.com`

## Current Configuration Gap

- `GITHUB_PRIVATE_KEY` is set on the server.
- `GITHUB_APP_ID` was updated on the server to the real numeric GitHub App ID:
  `3592721`.
- `GITHUB_WEBHOOK_SECRET` was updated on the server with the provided value. The
  value is not recorded.
- `shipguard_api` and `shipguard_worker` were force-recreated with
  `--no-deps` so the updated environment was loaded without touching PostgreSQL,
  Redis, cloudflared, or non-ShipGuard services.
- Signed webhook smoke now succeeds through the public tunnel.
- GitHub App credentials are valid and can list the installed repository
  `your-username/ShipGuard-Agent`.
- GitHub sent a real `ping` delivery after the webhook URL and secret were
  updated in GitHub settings; ShipGuard verified and stored it.
- GitHub App registration now reports `pull_request` subscription and PR-related
  read permissions, but the existing installation still needs to approve the new
  permissions before PR context E2E can run.
- The existing installation was later approved and reported the expected
  PR-related permissions/events.
- The first real `pull_request.opened` delivery reached ShipGuard but returned
  `500` before the PR-sync fallback fix because the database had no
  `github_installations` row yet.
- A code fix was deployed so PR webhooks also upsert a minimal installation from
  the PR payload before syncing the repository and PR.
- A follow-up commit to the same PR branch triggered
  `pull_request.synchronize`; ShipGuard processed it successfully, queued the
  analysis job, and stored PR context.
- Redelivery of the successful `synchronize` delivery returned `202` from
  GitHub, and ShipGuard retained one webhook event, one analysis job, and one PR
  context for the PR/head.

## Rollback

Only ShipGuard resources may be stopped:

```bash
docker compose --env-file /opt/shipguard/.env.online -f deploy/online/docker-compose.online.yml stop shipguard_api shipguard_worker shipguard_cloudflared
```

Do not stop or change any non-ShipGuard container or host service.
