# Sprint 3 Test Record

## RED Tests

Command:

```powershell
$env:npm_config_cache='.npm-cache'; npx pnpm@10.33.2 test
```

Initial result: failed as expected before implementation.

Representative failures:

- `EVIDENCE_PACK_VERSION` was not exported.
- `evidence-pack`, `llm-analysis-engine`, and DeepSeek gateway modules were
  missing.
- worker store did not expose persisted reports.
- report API endpoints were missing.

## GREEN Tests

Command:

```powershell
$env:npm_config_cache='.npm-cache'; npx pnpm@10.33.2 test
```

Result after implementation: passed.

Summary:

- 24 tests.
- 8 suites.
- 24 passed.
- 0 failed.

## Full Local Verification

Commands:

```powershell
$env:npm_config_cache='.npm-cache'
$env:DATABASE_URL='postgresql://shipguard_app:placeholder@localhost:55432/shipguard_agent?schema=public'
npx pnpm@10.33.2 prisma:generate
npx pnpm@10.33.2 test
npx pnpm@10.33.2 typecheck
npx pnpm@10.33.2 lint
npx pnpm@10.33.2 build
```

Results:

- `prisma:generate`: passed.
- `test`: passed, 24 tests, 0 failures.
- `typecheck`: passed.
- `lint`: passed.
- `build`: passed outside the sandbox.

Build note:

- `build` failed once inside the sandbox at the Next.js page data phase with
  `spawn EPERM`.
- The same command passed outside the sandbox. This matches the Sprint 2.5
  sandbox-only Next.js worker limitation.

## Notes

- API e2e tests override `PrismaService` because the AppModule creates the real
  provider even when the store provider is replaced with the in-memory store.
- DeepSeek gateway tests use a fake fetcher and do not call the real network.
