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
| Real OpenCode invocation | runner starts `opencode run` in sandbox | Passed with `OPENCODE_ENABLED=true`, `OPENCODE_MODEL=deepseek/deepseek-v4-flash`, and local mirror fallback |
| OpenCode timeout cleanup | timeout records failure and leaves no agent process | Passed with temporary 30s timeout: task ended `opencode_timeout`, no `opencode` process remained |
| Fake or real OpenCode run stores patch | completed | Not yet passed online; OpenCode CLI timed out before producing a patch |
| Verification rejects forbidden patch | verification_failed | Covered locally; not run online with real OpenCode disabled |
| Report Detail approval | approved/rejected stored only | UI deployed; full browser approval deferred until a completed OpenCode task exists |
| GitHub side effects | no branch, draft PR, commit, comment, merge | Confirmed by design; Sprint 9 runner only stores patch suggestions |
| OpenCode preflight | CLI installed and model visible | `opencode 1.14.40`; `deepseek/deepseek-v4-flash` listed |

## Deployment Notes

- Uploaded source archive to `/opt/shipguard/shipguard-sprint9-src.tar`.
- Built `shipguard_app:online` from `/opt/shipguard/app.sprint9-staging`.
- Applied migration `20260507090000_sprint9_agent_orchestrator`.
- Replaced `/opt/shipguard/app` after successful image build and migration.
- Restarted only `shipguard_*` services and added `shipguard_agent_runner`.
- Added non-secret OpenCode defaults to `/opt/shipguard/.env.online` because
  they were missing; no auth secret was configured or documented.
- Follow-up: runner sandbox now passes the DeepSeek provider key to OpenCode
  while still withholding ShipGuard DB/Redis/GitHub private key/internal token.
- Enabled real OpenCode execution online:
  - `OPENCODE_ENABLED=true`
  - `OPENCODE_MODEL=deepseek/deepseek-v4-flash`
  - `OPENCODE_MAX_RUNTIME_SECONDS=900` restored after short timeout validation
  - `AGENT_LOCAL_REPOSITORY_ROOT=/opt/shipguard/agent-local-repos`
- Added a read-only local mirror mount for `shipguard_agent_runner` because
  the server/container cannot reliably reach GitHub over HTTPS.
- Added `.opencode/agents/shipguard-patch.md`; online action logs no longer
  show OpenCode falling back because the `shipguard-patch` agent is missing.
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
- Real OpenCode validation task:
  `agent_task_report_f35942983686c4bba9cab147_add_test_1ddc912808a8f3a05835ee1fd1f6826b72332a92_2fe046ac_c698_435c_9bcc_6ee4a49202bb`.
  It entered `running`, invoked the CLI, then timed out during short 30s
  validation as `opencode_timeout`; process cleanup passed.
