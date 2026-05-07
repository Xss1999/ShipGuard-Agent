# Sprint 8.6 Test Record

## Local Verification

| Command | Result |
|---|---|
| `npx pnpm@10.33.2 prisma:generate` | Passed with local placeholder `DATABASE_URL`; Prisma client generated. |
| `npx pnpm@10.33.2 test` | Passed: 146 tests. |
| `npx pnpm@10.33.2 typecheck` | Passed. |
| `npx pnpm@10.33.2 lint` | Passed. |
| `npx pnpm@10.33.2 build` | Passed after removing a runtime shared-package import from the Report page. |

## Focused Tests

| Area | Result |
|---|---|
| Ops pilot API aggregation | Covered by API e2e test for PR list, feedback summary, summary, invalid window fallback, and internal-token guard. |
| Maintainer gate | Covered by unit test for case-insensitive allow list, production fail-closed behavior, and local/test fallback. |
| Feedback labels | Covered by API e2e filtering test and Web API client request-body test. |
| Pilot page view model | Covered by typecheck/build; online browser validation pending. |
