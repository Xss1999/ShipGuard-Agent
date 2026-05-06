# Sprint 6 Online Validation

Date: 2026-05-05

## Scope

- Target server: `YOUR_SERVER_IP`
- Safety boundary: only `shipguard_*` Docker resources and `/opt/shipguard/*` were inspected or updated.
- Secrets: `/opt/shipguard/.env.online` was used in place; no secret values are recorded here.

## Local Verification Before Deploy

All commands were run on local `dev` after merging `claude/happy-almeida-2c6ab0`.

| Command | Result |
|---|---|
| `npx pnpm@10.33.2 prisma:generate` | Passed |
| `npx pnpm@10.33.2 test` | Passed: 127 tests, 33 suites, 0 failures |
| `npx pnpm@10.33.2 typecheck` | Passed |
| `npx pnpm@10.33.2 lint` | Passed |
| `npx pnpm@10.33.2 build` | Passed |

Benchmark v0 result: `5.0/5`; prompt injection case result: `5/5` and does not produce `safe_to_merge`.

## Server Inventory

Read-only inventory confirmed the following ShipGuard resources:

- Containers: `shipguard_postgres`, `shipguard_redis`, `shipguard_api`, `shipguard_worker`, `shipguard_web`, `shipguard_cloudflared`, `shipguard_cloudflared_web`
- Network: `shipguard_net`
- Volumes: `shipguard_postgres_data`, `shipguard_redis_data`
- Database: `shipguard_agent`

Before deploy, the latest migration was `20260505000000_sprint5_change_graphs`; `report_feedback` did not yet exist.

## Deployment

- Deployed commit: `d9231eb698f4`
- Docker image rebuilt: `shipguard_app:online`
- Migration applied: `20260505010000_sprint6_report_feedback`
- Restarted ShipGuard services only: `shipguard_api`, `shipguard_worker`, `shipguard_web`
- Middleware containers remained isolated under `shipguard_*`.

The web quick tunnel had rotated since the previous validation. `/opt/shipguard/.env.online` was updated from the old public web URL to:

- `https://snapshot-aberdeen-lung-funeral.trycloudflare.com`

Then only `shipguard_web` and `shipguard_worker` were restarted so web redirects and GitHub Check `details_url` use the current tunnel URL.

GitHub App OAuth Callback URL has been updated to `https://snapshot-aberdeen-lung-funeral.trycloudflare.com/auth/github/callback`.

## Validation Results

API smoke:

- `GET /api/v1/organizations` with internal token returned `200`.
- Same endpoint without `X-ShipGuard-Internal-Token` returned unified `401 unauthorized`.

Manual rerun:

- PR: `#1`
- Pull request id: `pr_repo_1227855897_1`
- Head SHA: `0b7c0b675a6e1267bc8d1787d68aa59eca78c9e0`
- Job id: `job_pr_repo_1227855897_1_0b7c0b675a6e1267bc8d1787d68aa59eca78c9e0_manual_d0e178d5_81eb_4722_9d92_1fb7b00df680`
- Final job status: `succeeded`
- Retry count: `0`

Report:

- Report id: `report_ecff6700a25046fc482bbae6`
- Risk level: `low`
- Recommendation: `safe_to_merge`
- Evidence pack version: `evidence_pack_v1`
- Prompt injection signals: `[]`
- Raw output redaction scan: `ok`

GitHub Check:

- Status: `completed`
- Conclusion: `success`
- Details URL: `https://snapshot-aberdeen-lung-funeral.trycloudflare.com/reports/report_ecff6700a25046fc482bbae6`

Feedback API:

- `POST /api/v1/reports/{report_id}/feedback` with internal token returned `201`.
- Feedback id: `feedback_report_ecff6700a25046fc482bbae6_online_validation_1777981657737`
- `GET /api/v1/reports/{report_id}/feedback-summary` returned total `1`, `accurate: 1`.
- Same feedback summary endpoint without internal token returned unified `401 unauthorized`.
- `audit_logs` contains `report_feedback_submitted` for the report.

Report page:

- Unauthenticated request to the current public report URL returned `307` to `/auth/github/start`.
- Full browser OAuth was not rerun after callback URL confirmation in this validation window; unauthenticated redirect and server-side report/API access controls were validated.
