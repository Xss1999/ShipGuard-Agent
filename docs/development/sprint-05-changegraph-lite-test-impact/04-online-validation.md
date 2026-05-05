# Sprint 5 Online Validation

## Status: Passed

Validation date: 2026-05-05

Server: `YOUR_SERVER_IP`

Scope: only `shipguard_*` containers, network, volumes, database, and `/opt/shipguard/*` files were inspected or modified.

## Read-only Inventory

Initial `shipguard_*` resource check showed:

- Running: `shipguard_api`, `shipguard_worker`, `shipguard_web`, `shipguard_cloudflared`, `shipguard_cloudflared_web`
- Existing but stopped: `shipguard_postgres`, `shipguard_redis`
- Network: `shipguard_net`
- Volumes: `shipguard_postgres_data`, `shipguard_redis_data`
- Ports in use by ShipGuard: `3001`, `3002`; middleware ports `55432` and `56379` were freed because the middleware containers were stopped

No non-ShipGuard containers, networks, volumes, databases, or system services were changed.

## Deployment Record

Deployed source from local `dev` commit:

- `d993dd0 feat: add changegraph lite test impact`

Deployment steps:

1. Uploaded a Git archive of the current source to `/opt/shipguard/app`.
2. Built `shipguard_app:sprint5-changegraph` from the existing `shipguard_app:online` image plus locally verified build artifacts.
3. Regenerated Prisma Client inside the image with `pnpm prisma:generate`.
4. Tagged the image as `shipguard_app:online`.
5. Started only `shipguard_postgres` and `shipguard_redis` via the ShipGuard compose file.
6. Ran `pnpm prisma:migrate:deploy` against `shipguard_agent`.
7. Recreated only `shipguard_api`, `shipguard_worker`, and `shipguard_web`.

Migration result:

- Applied migration: `20260505000000_sprint5_change_graphs`
- Second deploy check: no pending migrations

## Validation Run

Target PR:

- Repository: `Xss1999/ShipGuard-Agent`
- PR: `#1`
- PR id: `pr_repo_1227855897_1`

Final manual rerun:

- Job id: `job_pr_repo_1227855897_1_0b7c0b675a6e1267bc8d1787d68aa59eca78c9e0_manual_17667634_3f95_404d_93de_74ecaee0172c`
- Final status: `succeeded`
- `context_version`: `pr_context_v1`
- `error_code`: empty
- `error_message`: empty

ChangeGraph result:

- Table: `pull_request_change_graphs`
- `graph_version`: `changegraph_lite_v1`
- File classifications: `2`
- High-risk paths: `0`
- Risk signals: `0`

Report result:

- Report id: `report_161ebbee3a8efebd5a6a9afc`
- `evidence_pack.change_graph.version`: `changegraph_lite_v1`
- `pull_requests.latest_report_id` points to this report
- Internal report API returned `changegraph_lite_v1`

GitHub Check result:

- `github_check_runs.status`: `completed`
- `github_check_runs.conclusion`: `success`
- `check_run_id`: present
- `publish_error`: empty

Web smoke:

- Unauthenticated local web request to `/reports/report_161ebbee3a8efebd5a6a9afc` returned `307`
- Redirect target: `/auth/github/start?return_to=/reports/report_161ebbee3a8efebd5a6a9afc`
- This confirms Sprint 4.5 report auth gating remained active after Sprint 5 deploy.

## Issue Found And Fixed During Validation

First online rerun after migration failed with:

- `error_code`: `llm_analysis_error`
- Error summary: `Cannot read properties of undefined (reading 'upsert')`

Root cause:

- The hotfix image copied the new Prisma schema and worker code, but initially did not regenerate Prisma Client. The deployed worker therefore used a client generated before `pull_request_change_graphs` existed.

Fix:

- Updated the deployment image build to run `pnpm prisma:generate` after copying the new Prisma schema.
- Rebuilt and retagged only `shipguard_app:*`.
- Recreated only `shipguard_api`, `shipguard_worker`, and `shipguard_web`.
- Re-ran validation successfully.

## Notes

- The existing online PR `#1` changed two low-risk files, so the online run did not exercise high-risk guardrail escalation.
- High-risk path matching and the `safe_to_merge -> merge_with_caution` guardrail are covered by the local unit test suite.
- No secrets, access tokens, webhook secrets, private keys, or internal API tokens were written to this document.
