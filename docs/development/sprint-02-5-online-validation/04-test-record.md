# Sprint 2.5 Test Record

## Local Regression

- `npx pnpm@10.33.2 prisma:generate`: passed.
- `npx pnpm@10.33.2 test`: passed, 16 tests, 0 failures.
- `npx pnpm@10.33.2 typecheck`: passed.
- `npx pnpm@10.33.2 lint`: passed.
- `npx pnpm@10.33.2 build`: passed.

Rerun notes on 2026-05-04:

- Local `npx` initially failed writing the global npm cache at
  `D:\nodejs\node_cache`; rerun used repository-local `.npm-cache`.
- Local `prisma:generate` required a shell-scoped `DATABASE_URL` placeholder; no
  `.env` file was written.
- Local `build` failed once in the sandbox with Next.js worker `spawn EPERM`;
  the same command passed outside the sandbox. The server Docker build also
  passed.

## Server Smoke

Commands:

```bash
curl -s http://127.0.0.1:3001/api/v1/organizations
docker logs --tail 120 shipguard_worker
docker exec shipguard_postgres psql -U shipguard_app -d shipguard_agent -f /opt/shipguard/validation-queries.sql
```

Results:

- `shipguard_postgres`: running and healthy.
- `shipguard_redis`: running and healthy.
- `shipguard_api`: running on port `3001`.
- `shipguard_worker`: running.
- `shipguard_cloudflared`: running.
- After updating GitHub App configuration, `shipguard_api` and
  `shipguard_worker` were force-recreated with `--no-deps` and restarted
  successfully.
- `curl http://127.0.0.1:3001/api/v1/organizations` returned `200 OK` with
  unified JSON:

```json
{"data":[],"meta":{"request_id":"a4da83a2-641c-4604-8f18-beefa5410d70"}}
```

- `docker exec shipguard_redis redis-cli ping`: `PONG`.
- PostgreSQL table count after migration: `10`.
- Sprint 2 key table counts before GitHub E2E:
  - `webhook_events=0`
  - `pull_requests=0`
  - `analysis_jobs=0`
  - `pull_request_contexts=0`
- Public tunnel smoke through
  `https://engine-provide-remove-cons.trycloudflare.com/api/v1/organizations`
  returned `200 OK` with unified JSON:

```json
{"data":[],"meta":{"request_id":"02e6e1bb-359a-4048-ac1b-cb9a12ed3e81"}}
```

- Public webhook smoke without a valid signature returned `401 Unauthorized`:

```json
{"error":{"code":"unauthorized","message":"Invalid GitHub webhook signature","details":{}},"meta":{"request_id":"af7cebe9-4182-4f43-ac72-71b03b0171e9"}}
```

- Public webhook smoke with a valid HMAC signature and delivery
  `smoke-signed-20260504-0454` returned `201` on repeated requests:

```json
{"data":{"received":true,"delivery_id":"smoke-signed-20260504-0454"},"meta":{"request_id":"4e0f2934-0ab8-4099-bef3-30cd8e4e7049"}}
```

- Duplicate delivery verification for `smoke-signed-20260504-0454`:
  `db_delivery_count_processed=1|true`.
- After updating the GitHub App webhook URL and secret in GitHub settings,
  ShipGuard received and processed a real GitHub `ping` delivery:
  `ec95ab9e-4776-11f1-9db2-78fd8784bafb`.
- Recent `webhook_events` showed:

```text
ec95ab9e-4776-11f1-9db2-78fd8784bafb|ping||2026-05-04 05:05:53.975+00
smoke-signed-20260504-0454|ping||2026-05-04 04:55:54.464+00
```

## GitHub App Auth Probe

- `GET /app` through `@octokit/app` in `shipguard_api` succeeded.
- App identity:
  - `app_id=3592721`
  - `app_slug=shipguard-agent`
  - `app_name=ShipGuard-Agent`
- `GET /app/installations` returned one installation:
  - Installation account: `Xss1999`
  - Installation id: recorded in server output but not needed for docs.
  - Installed repository: `Xss1999/ShipGuard-Agent`
- Current permissions returned by GitHub:

```json
{"contents":"write","metadata":"read"}
```

- Current subscribed webhook events returned by GitHub: none.
- `GET /app/hook/config` returned `404`, so the server-side App credentials
  cannot update the App webhook URL/configuration directly.
- Re-probe after updating webhook URL/secret still returned the same permissions
  and no subscribed events, so PR E2E remains blocked on GitHub App permissions
  and event subscriptions.
- Re-probe after updating permissions/events showed the App registration has the
  expected PR-related permissions and `pull_request` event, but the existing
  installation has not approved the new permissions yet:
  - App permissions:
    `{"checks":"read","contents":"write","metadata":"read","pull_requests":"read","statuses":"read"}`
  - App events: `pull_request`
  - Installation permissions:
    `{"contents":"write","metadata":"read"}`
  - `GET /repos/Xss1999/ShipGuard-Agent/pulls` with the installation token
    returned `403 Resource not accessible by integration`; accepted permissions
    header: `pull_requests=read`.

## Blockers

- Local Docker CLI is not installed, so `docker compose ... config` could not be
  run locally.
- Local `curl.exe` failed to access the tunnel because Schannel could not acquire
  credentials in this environment; server-side `curl` against the same public
  URL succeeded.
- Real GitHub App PR E2E remains blocked until the GitHub App webhook URL,
  webhook events, and repository permissions are approved for the existing
  installation, then a test repository PR event is triggered.

## Build/Deploy Issues Resolved

- `node:24-bookworm-slim` pull stalled; online Dockerfile now defaults to
  `node:24-alpine`.
- `pnpm install` stalled on the default registry; online Docker build now accepts
  `SHIPGUARD_NPM_REGISTRY` and uses `https://registry.npmmirror.com` for this
  server.
- Pulling the upstream cloudflared image stalled; deployment now builds
  `shipguard_cloudflared:online` from the official Cloudflare release binary.
