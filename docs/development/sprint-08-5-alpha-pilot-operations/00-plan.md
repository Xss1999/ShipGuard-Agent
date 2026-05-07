# Sprint 8.5: Alpha Pilot Operations Closure Plan

## Summary

Sprint 8.5 closes the remaining Alpha launch gap from Sprint 8: replace
synthetic webhook validation with real GitHub webhook delivery, run the first
three real PR samples, and prove the minimum backup and operational alert
workflow.

## Boundaries

- Only operate on `shipguard_*` resources on `YOUR_SERVER_IP`.
- Keep secrets in `/opt/shipguard/.env.online` or GitHub settings only.
- Do not add PR comments, dashboard, natural-language rules CRUD, Team Memory,
  auto-fix, or auto-merge in this sprint.
- Use synthetic webhook only as a diagnostic fallback, never as the primary
  Alpha acceptance evidence.

## Current Runtime URLs

- API tunnel:
  `https://bibliographic-screensaver-solomon-anywhere.trycloudflare.com`
- Web tunnel:
  `https://cigarettes-proudly-forth-phoenix.trycloudflare.com`
- Required GitHub App webhook URL:
  `https://bibliographic-screensaver-solomon-anywhere.trycloudflare.com/webhooks/github`
- Required GitHub App callback URL:
  `https://cigarettes-proudly-forth-phoenix.trycloudflare.com/auth/github/callback`

## Completion Criteria

- Local regression commands pass.
- GitHub App real webhook delivery reaches `webhook_events`.
- At least three real PR reports are generated from real GitHub webhook events.
- Duplicate delivery is idempotent.
- Report Detail OAuth and GitHub Check details links use the current Web tunnel.
- `shipguard_agent` backup and restore dry-run are recorded.
- Alpha metrics and alert smoke are recorded.
- Go/no-go review states whether Sprint 9 P1 work may start.

## Local Verification

| Command | Result |
|---|---|
| `npx pnpm@10.33.2 prisma:generate` | Passed |
| `npx pnpm@10.33.2 test` | Passed: 140 tests, 35 suites |
| `npx pnpm@10.33.2 typecheck` | Passed |
| `npx pnpm@10.33.2 lint` | Passed |
| `npx pnpm@10.33.2 build` | Passed |
