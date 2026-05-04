# Sprint 4 Implementation Log

## 2026-05-04

- Added RED tests for recommendation-to-Check conclusion mapping, Check output
  rendering, Check publisher payloads, Check publish error mapping, manual
  rerun behavior, report APIs, and Report Detail view model normalization.
- Added shared GitHub Check status and conclusion DTOs.
- Added Prisma `github_check_runs` model and migration
  `20260504040000_sprint4_github_check_runs`.
- Added worker Check renderer and GitHub App Check publisher.
- Updated worker processing so a generated report is followed by Check
  publishing before marking the analysis job `succeeded`.
- Added persistence for successful and failed Check publish attempts.
- Updated manual rerun semantics to allow a new job for the same PR/head while
  deduping an already active manual rerun.
- Added API endpoints:
  - `GET /api/v1/reports/{report_id}`
  - `GET /api/v1/reports/{report_id}/github-check`
- Replaced the web report placeholder with a server-rendered Report Detail page
  backed by the API and a manual rerun form.
- Added online compose services:
  - `shipguard_web`
  - `shipguard_cloudflared_web`

## Decisions

- Use native Octokit GitHub App auth via `@octokit/app`, matching the existing
  GitHub App integration.
- Store Check Run IDs as `BigInt` in PostgreSQL and convert to number at API
  boundaries.
- Keep Check output concise and link to the full web report.
- Keep the original `shipguard_cloudflared` API tunnel unchanged and create a
  second tunnel for the web report surface.

## Risks

- GitHub Check publishing requires the GitHub App installation to approve
  `Checks: Read and write`.
- The public web tunnel URL can change, so `SHIPGUARD_PUBLIC_WEB_BASE_URL` must
  be updated before worker validation.
- If web OAuth client secrets are unavailable, online validation can prove the
  report page and Check link loop, but stricter repo-membership authorization
  remains a follow-up hardening item.

