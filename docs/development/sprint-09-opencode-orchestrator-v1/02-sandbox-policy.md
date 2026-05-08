# Sandbox Policy

## Defaults

- Sandbox root: `/tmp/shipguard-agent-runs/{agent_task_id}`.
- Optional local repository mirror root: `AGENT_LOCAL_REPOSITORY_ROOT`.
  If `owner/repo` exists under this root, runner copies that source into the
  sandbox and initializes a base git commit instead of cloning GitHub.
  Online Docker deployments must mount this root into `shipguard_agent_runner`
  as read-only.
- Max runtime: `900` seconds.
- Max patch size: `262144` bytes.
- OpenCode is invoked as `opencode run --format json --agent shipguard-patch
  --model ${OPENCODE_MODEL} "<task prompt>"`.
- The project provides `.opencode/agents/shipguard-patch.md` so the CLI uses a
  constrained patch-generation agent instead of falling back to OpenCode's
  default agent.
- Child process receives only minimal runtime variables plus OpenCode settings
  and the LLM provider key required by OpenCode, for example
  `DEEPSEEK_API_KEY`.
- Child process receives no ShipGuard DB URL, Redis URL, GitHub private key,
  webhook secret, internal API token, or session secret.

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
