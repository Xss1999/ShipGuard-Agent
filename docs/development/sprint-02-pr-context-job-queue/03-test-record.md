# Sprint 2 Test Record

## Local Commands

```powershell
$env:DATABASE_URL='postgresql://shipguard_app:CHANGE_ME_DB_PASSWORD@YOUR_SERVER_IP:5432/shipguard_agent?schema=public'
npx pnpm@10.33.2 prisma:generate
npx pnpm@10.33.2 test
npx pnpm@10.33.2 typecheck
npx pnpm@10.33.2 lint
npx pnpm@10.33.2 build
```

## Results

- `npx pnpm@10.33.2 prisma:generate`: passed.
- `npx pnpm@10.33.2 test`: passed, 16 tests, 0 failures.
- `npx pnpm@10.33.2 typecheck`: passed.
- `npx pnpm@10.33.2 lint`: passed.
- `npx pnpm@10.33.2 build`: passed.

## Failure Notes

- Initial Sprint 2 tests failed because queue, API, worker, and GitHub context
  modules did not exist yet. This was the expected TDD red phase.
- A later test run failed because the webhook controller still constructed the
  webhook service without the queue dependency; fixed by injecting and passing
  `ANALYSIS_QUEUE`.
- BullMQ was initially constructed during test module startup and attempted to
  connect to local Redis. Fixed by lazily creating the queue on first enqueue.
- Worker build initially failed because `@shipguard/shared` resolved to source
  outside `apps/worker/src`; fixed with `apps/worker/tsconfig.build.json`.
