# Sprint 9: OpenCode Agent Orchestrator v1 Plan

## Summary

Sprint 9 introduces the first P3 orchestration loop: ShipGuard can create an
external agent task from a report finding or missing-test suggestion, enqueue it
for a dedicated runner, store the generated patch and verification results, and
show the output for human approval.

## Boundaries

- First provider: `opencode_cli`.
- Patch delivery: stored in ShipGuard only.
- No branch creation, draft PR, PR comment, merge, deploy, migration execution,
  or production config mutation.
- Report Detail is the first human approval surface.

## Validation

Local validation must run `prisma:generate`, `test`, `typecheck`, `lint`, and
`build`. Online validation may deploy `shipguard_agent_runner` with
`OPENCODE_ENABLED=false` first, then enable it after OpenCode auth is configured
on the server.
