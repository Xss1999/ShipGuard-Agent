# Sprint 2.5 Online Validation Plan

## Goal

Run a real Sprint 2 deployment loop on `YOUR_SERVER_IP` using only
`shipguard_*` resources. The validation target is: GitHub PR webhook received,
analysis job queued, worker stores PR context, job reaches `succeeded`, and a
redelivered webhook does not duplicate work.

## Scope

- ShipGuard-only Docker resources:
  - `shipguard_postgres`
  - `shipguard_redis`
  - `shipguard_api`
  - `shipguard_worker`
  - `shipguard_migrate`
  - `shipguard_cloudflared`
  - `shipguard_net`
  - `shipguard_postgres_data`
  - `shipguard_redis_data`
- Real GitHub App webhook validation against a test repository.
- Sanitized documentation of commands, delivery IDs, PR numbers, and results.

## Safety Rules

- Do not stop, restart, upgrade, delete, or reconfigure non-ShipGuard services.
- Before changing the server, run read-only checks for Docker, ports, existing
  containers, networks, volumes, and database exposure.
- Store real secrets only in `/opt/shipguard/.env.online` or server secrets.
- Never commit private keys, webhook secrets, access tokens, database passwords,
  or cloudflared tunnel tokens.

## Current Local Baseline

- Branch: `dev`
- Latest pushed baseline before online deployment execution: `4f225fa`
- Local regression before authoring deployment assets:
  - `npx pnpm@10.33.2 prisma:generate`: passed
  - `npx pnpm@10.33.2 test`: passed, 16 tests
  - `npx pnpm@10.33.2 typecheck`: passed
  - `npx pnpm@10.33.2 lint`: passed
  - `npx pnpm@10.33.2 build`: passed
