# Sprint 4 Test Record

## Local Verification

Completed on 2026-05-04.

### `prisma:generate`

Initial run without `DATABASE_URL` failed because Prisma config requires the
environment variable before loading the schema.

Re-run command:

```powershell
$env:DATABASE_URL='postgresql://shipguard_app:<redacted>@localhost:55432/shipguard_agent?schema=public'
npx pnpm@10.33.2 prisma:generate
```

Result: passed. Prisma Client v7.8.0 generated.

### `test`

Command:

```powershell
npx pnpm@10.33.2 test
```

Result: passed.

- Test files compiled through `tsconfig.test.json`.
- Node test suites: 11.
- Tests: 30 passed, 0 failed.

### `typecheck`

Command:

```powershell
npx pnpm@10.33.2 typecheck
```

Result: passed.

### `lint`

Command:

```powershell
npx pnpm@10.33.2 lint
```

Result: passed.

### `build`

Initial sandboxed run failed at Next.js page data collection with `spawn EPERM`.
Re-run with the same environment and elevated local process permission.

Command:

```powershell
$env:DATABASE_URL='postgresql://shipguard_app:<redacted>@localhost:55432/shipguard_agent?schema=public'
npx pnpm@10.33.2 build
```

Result: passed.

- Shared, API, and worker TypeScript builds passed.
- Web `next build` passed.
- Routes:
  - `/`
  - `/_not-found`
  - `/reports/[reportId]`
