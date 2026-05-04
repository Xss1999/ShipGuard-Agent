# Sprint 2.5 Test Record

## Local Regression

- `npx pnpm@10.33.2 prisma:generate`: passed.
- `npx pnpm@10.33.2 test`: passed, 16 tests, 0 failures.
- `npx pnpm@10.33.2 typecheck`: passed.
- `npx pnpm@10.33.2 lint`: passed.
- `npx pnpm@10.33.2 build`: passed.

## Server Smoke

Commands:

```bash
curl -s http://127.0.0.1:3001/api/v1/organizations
docker logs --tail 120 shipguard_worker
docker exec shipguard_postgres psql -U shipguard_app -d shipguard_agent -f /opt/shipguard/validation-queries.sql
```

Results:

- Not executed. Server deployment was blocked before container startup.

## Blockers

- Local Docker CLI is not installed, so `docker compose ... config` could not be
  run locally.
- SSH batch mode to `root@YOUR_SERVER_IP` failed with permission denied.
- Only read-only TCP checks were completed; no server-side Docker inventory or
  deployment was executed.
