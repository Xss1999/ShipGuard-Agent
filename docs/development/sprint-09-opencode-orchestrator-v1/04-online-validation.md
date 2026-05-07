# Sprint 9 Online Validation

## Target

- Server: `YOUR_SERVER_IP`
- Resource boundary: only `shipguard_*`
- Secrets: redacted

## Checks

| Check | Expected | Actual |
|---|---|---|
| Server inventory | only `shipguard_*` touched | Confirmed running `shipguard_api`, `shipguard_web`, `shipguard_worker`, `shipguard_postgres`, `shipguard_redis`, cloudflared containers |
| Migration | `agent_tasks` and `sandbox_runs` exist | Passed, Sprint 9 migration applied |
| `shipguard_agent_runner` smoke with `OPENCODE_ENABLED=false` | running or exits cleanly with disabled mode | Passed, container running and logs show disabled mode |
| API health | `/healthz` returns 200 | Passed |
| Create agent task from report | queued | Passed with `report_f35942983686c4bba9cab147`; task was queued then cancelled for smoke cleanup |
| Fake or real OpenCode run stores patch | completed | Not run online; OpenCode remains disabled until auth/model are configured |
| Verification rejects forbidden patch | verification_failed | Covered locally; not run online with real OpenCode disabled |
| Report Detail approval | approved/rejected stored only | UI deployed; full browser approval deferred until a completed OpenCode task exists |
| GitHub side effects | no branch, draft PR, commit, comment, merge | Confirmed by design; Sprint 9 runner only stores patch suggestions |

## Deployment Notes

- Uploaded source archive to `/opt/shipguard/shipguard-sprint9-src.tar`.
- Built `shipguard_app:online` from `/opt/shipguard/app.sprint9-staging`.
- Applied migration `20260507090000_sprint9_agent_orchestrator`.
- Replaced `/opt/shipguard/app` after successful image build and migration.
- Restarted only `shipguard_*` services and added `shipguard_agent_runner`.
- Added non-secret OpenCode defaults to `/opt/shipguard/.env.online` because
  they were missing; no auth secret was configured or documented.
- Cloudflared quick tunnel URLs rotated after restart:
  - API webhook tunnel: `https://estimates-sharing-gary-card.trycloudflare.com`
  - Web tunnel: `https://slots-jake-executed-rings.trycloudflare.com`
- Updated `/opt/shipguard/.env.online` `SHIPGUARD_PUBLIC_WEB_BASE_URL` to the
  current Web tunnel. GitHub App callback/webhook URLs must be updated in the
  GitHub App settings before the next OAuth/webhook E2E run.

## Smoke IDs

- Report used for API smoke: `report_f35942983686c4bba9cab147`
- Agent task smoke: `agent_task_report_f35942983686c4bba9cab147_add_test_...`
  was created as `queued` and then cancelled.
