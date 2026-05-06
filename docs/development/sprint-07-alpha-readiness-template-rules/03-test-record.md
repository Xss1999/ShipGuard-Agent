# Sprint 7 Test Record

## Local Verification

Date: 2026-05-06

Command:

```powershell
npx pnpm@10.33.2 test
```

Result:

- Passed: 140
- Failed: 0

Coverage added:

- Repository settings normalization defaults and validation.
- Internal token protection for settings, rules, and alpha metrics.
- Public `/healthz`.
- Template rule matcher behavior.
- Template rule recommendation floors.
- Worker report persistence with template rule evidence.
- GitHub Check Markdown rule summary.
- Report Detail view model template rule extraction.

## Full Verification

Date: 2026-05-06

Commands:

```powershell
npx pnpm@10.33.2 prisma:generate
npx pnpm@10.33.2 test
npx pnpm@10.33.2 typecheck
npx pnpm@10.33.2 lint
npx pnpm@10.33.2 build
```

Results:

- `prisma:generate`: passed with a redacted local placeholder `DATABASE_URL`.
- `test`: passed, 140 tests.
- `typecheck`: passed.
- `lint`: passed.
- `build`: passed, including Next.js Report Detail route build.
