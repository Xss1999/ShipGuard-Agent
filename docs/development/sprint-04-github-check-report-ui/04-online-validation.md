# Sprint 4 Online Validation

## Scope

Online validation must use only `shipguard_*` resources on `192.168.85.128`.

Allowed Sprint 4 resources:

- `shipguard_postgres`
- `shipguard_redis`
- `shipguard_api`
- `shipguard_worker`
- `shipguard_web`
- `shipguard_cloudflared`
- `shipguard_cloudflared_web`
- `shipguard_net`
- `shipguard_agent`

No non-ShipGuard service may be stopped, restarted, reconfigured, upgraded, or
deleted.

## Planned Steps

1. Run local verification.
2. Read-only server inventory for containers, ports, networks, and DB tables.
3. Confirm GitHub App `Checks` permission is `Read and write` and installation
   permission changes are approved.
4. Rebuild `shipguard_app:online`.
5. Run Prisma migration `20260504040000_sprint4_github_check_runs`.
6. Restart only `shipguard_api`, `shipguard_worker`, and new web services.
7. Capture web cloudflared URL and set `SHIPGUARD_PUBLIC_WEB_BASE_URL`.
8. Trigger PR `synchronize`.
9. Verify:
   - `github_check_runs` has one row for the latest report.
   - GitHub PR shows `ShipGuard Review`.
   - Check `details_url` opens `/reports/{report_id}`.
   - Manual rerun creates or reuses one active manual job and updates the latest
     report/Check after worker completion.

## Results

In progress on 2026-05-04.

## Read-Only Inventory

- Existing ShipGuard containers before Sprint 4 deployment:
  - `shipguard_worker`
  - `shipguard_api`
  - `shipguard_migrate`
  - `shipguard_cloudflared`
  - `shipguard_postgres`
  - `shipguard_redis`
- Non-ShipGuard containers were observed but not modified.
- ShipGuard ports before deployment:
  - API: `3001`
  - PostgreSQL: `55432`
  - Redis: `56379`
- Port `3002` was free and selected for `shipguard_web`.
- Existing ShipGuard network: `shipguard_net`.
- Existing ShipGuard volumes:
  - `shipguard_postgres_data`
  - `shipguard_redis_data`
- Before migration, `github_check_runs` was not present.

## Deployment

- Uploaded current source archive to `/opt/shipguard/shipguard-src.tar`.
- Replaced only `/opt/shipguard/app`.
- Ran migration:
  `20260504040000_sprint4_github_check_runs`.
- Recreated only:
  - `shipguard_api`
  - `shipguard_worker`
  - `shipguard_web`
  - `shipguard_cloudflared_web`
- Kept the existing API webhook tunnel container `shipguard_cloudflared`
  running.
- Public web tunnel:
  `https://harbour-pill-combinations-packing.trycloudflare.com`.
- Updated `/opt/shipguard/.env.online` with
  `SHIPGUARD_PUBLIC_WEB_BASE_URL`. Secret values were not recorded.

## Smoke

- `GET http://127.0.0.1:3001/api/v1/organizations`: `200 OK`.
- `GET http://127.0.0.1:3002/`: `200 OK`.
- `github_check_runs` table exists.

## Manual Rerun Validation

- Pull request: `pr_repo_1227855897_1` (`#1`).
- Manual rerun job:
  `job_pr_repo_1227855897_1_0b7c0b675a6e1267bc8d1787d68aa59eca78c9e0_manual_fadad237_a1f3_433f_93e4_e04d63fa2f33`.
- Generated report:
  `report_47e3e78ae553f2eff348838a`.
- Report page:
  `https://harbour-pill-combinations-packing.trycloudflare.com/reports/report_47e3e78ae553f2eff348838a`.
- Report page HTTP result: `200 OK`.
- Check row was persisted with:
  - status: `publish_failed`
  - details URL: web tunnel report URL above
  - retry count: `1`
- GitHub API error:
  `Resource not accessible by integration`.

## Permission Approval Follow-up

The first manual rerun reached Check publishing but GitHub rejected Check Run
creation:

- Failed report:
  `report_47e3e78ae553f2eff348838a`.
- Check status: `publish_failed`.
- Error summary:
  `Resource not accessible by integration`.

After the GitHub App installation permission change was approved, manual rerun
was executed again.

Successful rerun:

- Manual rerun job:
  `job_pr_repo_1227855897_1_0b7c0b675a6e1267bc8d1787d68aa59eca78c9e0_manual_4260db46_67a8_44bb_b78a_4a35d50e9816`.
- Job status: `succeeded`.
- Context version: `pr_context_v1`.
- Generated report:
  `report_e51da3ba4267f9f76f40287a`.
- PR latest report:
  `pr_repo_1227855897_1 -> report_e51da3ba4267f9f76f40287a`.
- GitHub Check:
  - status: `completed`
  - conclusion: `success`
  - check_run_id: `74226552396`
  - publish_error: `null`
- Report page:
  `https://harbour-pill-combinations-packing.trycloudflare.com/reports/report_e51da3ba4267f9f76f40287a`.
- Report page HTTP result: `200 OK`.
- Report Check API:
  `GET /api/v1/reports/report_e51da3ba4267f9f76f40287a/github-check`
  returned `200 OK`.
