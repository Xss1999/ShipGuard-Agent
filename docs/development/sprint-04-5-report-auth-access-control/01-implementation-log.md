# Sprint 4.5 Implementation Log

## 2026-05-04

- Added RED tests for internal API token enforcement, GitHub repository
  permission mapping, web session signing, OAuth state/PKCE helpers, and internal
  Web API client headers.
- Added global API guard for `/api/v1/**`; webhooks remain governed by GitHub
  webhook signature verification.
- Added `POST /api/v1/authz/report-access` and GitHub App installation-token
  permission checker.
- Added report access context lookup to persistence ports and Prisma/in-memory
  stores.
- Added audit log writes for report access allowed/denied and manual rerun.
- Added GitHub OAuth web routes:
  - `/auth/github/start`
  - `/auth/github/callback`
  - `/auth/logout`
- Added signed session cookie helpers that store GitHub identity only and no
  access token.
- Updated Report Detail so unauthenticated users enter OAuth, unauthorized users
  see a generic 403 state, and rerun rechecks authorization.
- Updated env examples with internal API token and public web URL.

## Decisions

- Use GitHub App user OAuth only for identity. Do not persist user access tokens.
- Use GitHub App installation token for repo membership checks through the
  collaborator permission endpoint.
- Treat `read`, `triage`, `write`, `maintain`, and `admin` as sufficient access.
- Fail closed in production if `SHIPGUARD_INTERNAL_API_TOKEN` or
  `SESSION_SECRET` is missing.

## Risks

- Online OAuth validation requires the GitHub App callback URL to match the
  current cloudflared web tunnel.
- The cloudflared web tunnel is temporary; if it changes, update both
  `SHIPGUARD_PUBLIC_WEB_BASE_URL` and the GitHub App callback URL.

