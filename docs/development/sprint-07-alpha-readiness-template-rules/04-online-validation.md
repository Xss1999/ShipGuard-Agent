# Sprint 7 Online Validation

## Target

- Server: `192.168.85.128`
- Resource boundary: only `shipguard_*`
- Secrets: stored outside Git and redacted from this document

## Status

Partial pass on 2026-05-06.

Completed:

- Deployed commit `ef76e43`.
- Rebuilt image `shipguard_app:online`.
- Started/validated `shipguard_postgres` and `shipguard_redis`.
- Recreated only ShipGuard app services required by compose dependencies:
  `shipguard_api`, `shipguard_worker`, `shipguard_web`.
- Verified `/healthz`, internal alpha metrics, settings API, rules API, Web
  liveness, manual rerun queue/worker/report/check path, and settings
  disable/reenable flow.

Blocked:

- Full browser OAuth validation requires updating the GitHub App callback URL to
  the current Web quick tunnel:
  `https://members-electric-cleared-thereafter.trycloudflare.com/auth/github/callback`.
  The previously configured callback URL used an older quick tunnel.

## Preflight Checklist

- Confirm `dev` has the Sprint 7 commit.
- Confirm only `shipguard_*` containers are updated or restarted.
- Confirm `/opt/shipguard/.env.online` contains required secrets, with no
  plaintext copied into this file.
- Confirm current GitHub App webhook and OAuth callback URLs match active
  cloudflared URLs.

## Validation Steps

1. Deploy updated `shipguard_app:online` image and run migrations if needed.
2. Restart only `shipguard_api`, `shipguard_worker`, and `shipguard_web`.
3. Verify public API liveness:

   ```bash
   curl -fsS http://127.0.0.1:3001/healthz
   ```

4. Verify internal alpha metrics with `X-ShipGuard-Internal-Token`.
5. Create or update a test PR with a database migration and no rollback plan.
6. Confirm the report contains `migration_rollback_required`.
7. Confirm the recommendation is at least `needs_fix`.
8. Disable the migration rule in repo settings and rerun analysis.
9. Confirm the disabled rule no longer matches.

## Evidence To Record

- Commit SHA:
- API container image:
- Worker container image:
- Web container image:
- PR number:
- Job ID:
- Report ID:
- GitHub Check run ID:
- Cloudflared API URL:
- Cloudflared Web URL:

All tokens, keys, webhook secrets, and DB passwords must remain redacted.

## Read-Only Inventory

Initial inventory showed:

- Running `shipguard_*`: `shipguard_api`, `shipguard_worker`,
  `shipguard_web`, `shipguard_cloudflared`, `shipguard_cloudflared_web`
- Stopped before deploy: `shipguard_postgres`, `shipguard_redis`
- Other non-ShipGuard containers existed and were not modified.
- Network: `shipguard_net`
- Volumes: `shipguard_postgres_data`, `shipguard_redis_data`
- ShipGuard ports: `3001`, `3002`; middleware ports `55432` and `56379` were
  restored when the ShipGuard middleware containers were started.

## Deployment Record

- Source commit: `ef76e43 feat: add sprint 7 template rules alpha hardening`
- Uploaded archive: `/opt/shipguard/shipguard-sprint7.tar`
- Extracted app path: `/opt/shipguard/app`
- Image rebuilt: `shipguard_app:online`
- Migration command: `pnpm prisma:migrate:deploy`
- Migration result: no new Sprint 7 migration required
- Restarted/recreated ShipGuard app services only.

Current quick tunnel URLs from ShipGuard cloudflared logs:

- API: `https://beans-bizarre-tough-bath.trycloudflare.com`
- Web: `https://members-electric-cleared-thereafter.trycloudflare.com`

`/opt/shipguard/.env.online` was updated with the current non-secret
`SHIPGUARD_PUBLIC_WEB_BASE_URL`. Secrets were not recorded.

## Smoke Results

- `GET /healthz`: `200`, service `shipguard_api`
- `GET /api/v1/ops/alpha-metrics`: `200`
  - Jobs in last 24h: `4`
  - Succeeded: `3`
  - Failed: `1`
  - Success rate: `0.75`
  - GitHub Check publish failures: `0`
  - Feedback total: `2`
- `GET /api/v1/repositories/repo_1227855897/settings` without internal token:
  `401`
- Same settings endpoint with internal token: `200`, ruleset
  `template_rules_v1`
- `GET /api/v1/repositories/repo_1227855897/rules`: `200`, all four built-in
  rules enabled
- `shipguard_api` health: `healthy`
- `shipguard_web` health: `healthy`
- Public report URL:
  `https://members-electric-cleared-thereafter.trycloudflare.com/reports/report_ecff6700a25046fc482bbae6`
  returned `307` to `/auth/github/start`

## Manual Rerun Validation

- PR: `#1`
- Pull request id: `pr_repo_1227855897_1`
- Job id:
  `job_pr_repo_1227855897_1_0b7c0b675a6e1267bc8d1787d68aa59eca78c9e0_manual_0a00eb02_f1e0_499c_a5df_cd94625b4b14`
- Final status: `succeeded`
- Retry count: `0`
- Report id: `report_6891c836ddac2af6f67d27cc`
- Recommendation: `safe_to_merge`
- Risk level: `low`
- Template rule matches: `0` because PR `#1` does not contain migration,
  auth/security, dependency manifest, or CI/deploy changes
- GitHub Check status: `completed`
- GitHub Check conclusion: `success`
- GitHub Check run id: `74537612670`

## Settings Toggle Validation

- Disabled `migration_rollback_required` through the settings API: returned
  `migration_rollback_required=false`
- Rules endpoint reflected `enabled=false`
- Re-enabled all built-in template rules afterward
- Final settings check confirmed all four built-in rules enabled

## Notes

- A database collation version warning was observed from PostgreSQL. It is
  pre-existing operational maintenance noise and was not changed in this sprint.
- Docker Compose emitted a warning when invoked without shell environment
  interpolation for `SHIPGUARD_POSTGRES_PASSWORD`. The existing Postgres
  container was started, not recreated with a new password. Future operator
  commands should pass the online env file or export the value before compose
  operations.
- The full migration-rule PR E2E was not performed because no new GitHub test PR
  with migration changes was created in this validation window. The deterministic
  migration rule behavior is covered by local tests.
