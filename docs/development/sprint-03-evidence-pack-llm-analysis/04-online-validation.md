# Sprint 3 Online Validation

## Scope

Online validation uses only `shipguard_*` resources on `192.168.85.128`.

Allowed resources:

- `shipguard_postgres`
- `shipguard_redis`
- `shipguard_api`
- `shipguard_worker`
- `shipguard_cloudflared`
- `shipguard_net`
- `shipguard_agent`

No non-ShipGuard service may be stopped, restarted, reconfigured, upgraded, or
deleted.

## Planned Steps

1. Confirm local `dev` is clean and verified.
2. Run read-only server inventory for Docker containers, ports, networks, and
   ShipGuard database state.
3. Update `/opt/shipguard/.env.online` with DeepSeek settings. Secret values are
   not recorded here.
4. Rebuild `shipguard_app:online`.
5. Run Prisma migration against `shipguard_agent`.
6. Restart only `shipguard_api` and `shipguard_worker`.
7. Trigger PR `#1` or a new test PR with `pull_request.synchronize`.
8. Verify:
   - `analysis_jobs.status = succeeded`
   - `analysis_reports` has one report for the job
   - `pull_requests.latest_report_id` points to the report
   - latest report API returns unified JSON

## Results

Completed on 2026-05-04.

## Read-Only Inventory

- Host: `192.168.85.128`.
- Existing ShipGuard containers before deployment:
  - `shipguard_worker`
  - `shipguard_api`
  - `shipguard_cloudflared`
  - `shipguard_postgres`
  - `shipguard_redis`
- Non-ShipGuard containers were observed but not modified.
- ShipGuard ports:
  - API: `3001`
  - PostgreSQL: `55432`
  - Redis: `56379`
- ShipGuard network: `shipguard_net`.
- ShipGuard volumes:
  - `shipguard_postgres_data`
  - `shipguard_redis_data`
- Existing DB tables before Sprint 3 migration did not include
  `analysis_reports`.

## Deployment

- Uploaded current source archive to `/opt/shipguard/shipguard-src.tar`.
- Replaced only `/opt/shipguard/app`.
- Updated `/opt/shipguard/.env.online` with DeepSeek configuration. Secret
  values are not recorded.
- Rebuilt `shipguard_app:online`.
- Ran Prisma migration:
  `20260504030000_sprint3_analysis_reports`.
- Recreated only:
  - `shipguard_api`
  - `shipguard_worker`
- `shipguard_postgres`, `shipguard_redis`, and non-ShipGuard containers were not
  restarted.

## Smoke

- `analysis_reports` table exists.
- `GET http://127.0.0.1:3001/api/v1/organizations`: `200 OK`.
- `shipguard_api` and `shipguard_worker` were running after restart.

## GitHub E2E

- Test PR: `#1`.
- Test branch: `shipguard-e2e-pr-opened-20260504`.
- Trigger commit: `0b7c0b675a6e1267bc8d1787d68aa59eca78c9e0`.
- GitHub delivery:
  `5f021dc0-4786-11f1-963b-784ac63b4b93`.
- Event: `pull_request.synchronize`.
- Processed at: `2026-05-04 06:56:29.557+00`.

Database result:

- Analysis job:
  `job_pr_repo_1227855897_1_0b7c0b675a6e1267bc8d1787d68aa59eca78c9e0`.
- Job status: `succeeded`.
- Context version: `pr_context_v1`.
- Report:
  `report_1cce66e2760f2573596b3ab8`.
- Report risk level: `low`.
- Report recommendation: `safe_to_merge`.
- PR latest report:
  `pr_repo_1227855897_1 -> report_1cce66e2760f2573596b3ab8`.

API result:

- `GET /api/v1/analysis-jobs/{job_id}/report`: `200 OK`.
- `GET /api/v1/pull-requests/pr_repo_1227855897_1/latest-report`: `200 OK`.
- API response model info:
  - provider: `deepseek`
  - interface: `openai_compatible`
  - model: `deepseek-v4-flash`
  - base URL: `https://api.deepseek.com/v1`

## Notes

- A temporary local worktree was used to push the E2E trigger commit to the test
  PR branch, then removed.
- A temporary local Python dependency directory was used only for password-based
  SSH automation, then removed.
