# Sandbox Policy

## Defaults

- Sandbox root: `/tmp/shipguard-agent-runs/{agent_task_id}`.
- Max runtime: `900` seconds.
- Max patch size: `262144` bytes.
- Child process receives no ShipGuard DB URL, Redis URL, GitHub private key,
  webhook secret, internal API token, session secret, or DeepSeek API key.

## Forbidden Patch Targets

- `.env`, `.env.*`, and files under `.secrets/`.
- Private keys, PEM files, and credential files.
- Production deployment secrets or server config.

## Verification

The runner stores verification results for:

- `git diff --check`
- `git apply --check`
- `pnpm test` when the target repo has `pnpm-lock.yaml` and a test script

Any secret-like patch content or forbidden path change fails verification before
human approval.
