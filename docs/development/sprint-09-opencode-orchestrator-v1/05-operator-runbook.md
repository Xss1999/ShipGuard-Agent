# Sprint 9 Operator Runbook

## Configure OpenCode

1. Set `OPENCODE_ENABLED=false` for smoke deployment.
2. Place OpenCode auth under `/opt/shipguard/opencode-home` or a server secret.
3. Set `OPENCODE_MODEL` and `OPENCODE_ENABLED=true`.
4. Restart only `shipguard_agent_runner`.

## Deploy / Rollback

1. Build `shipguard_app:online` from the staged source.
2. Run `shipguard_migrate` before restarting API/worker/web/runner.
3. Restart only `shipguard_*` containers.
4. If the runner misbehaves, set `OPENCODE_ENABLED=false` and restart only
   `shipguard_agent_runner`.
5. Roll back the application directory using the latest
   `/opt/shipguard/app.before-sprint9-*` backup, then rebuild/restart
   `shipguard_*` services. Database migration rollback is manual and should be
   avoided unless explicitly approved.

## Troubleshooting

- `queued` tasks stay queued: check `shipguard_agent_runner` logs and Redis.
- `failed`: inspect redacted `agent_action_logs`.
- `verification_failed`: inspect `sandbox_runs.verification_steps` and patch
  policy failures.
- Never copy secrets into docs, logs, or issue comments.
