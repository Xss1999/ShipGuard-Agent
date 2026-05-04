# Sprint 4.5 Plan: Report Auth and Access Control

## Goal

Protect Report Detail and sensitive API routes before Sprint 5. Report pages
must require GitHub OAuth login and repository access, and Web-to-API calls must
use an internal token.

## Scope

- GitHub App OAuth login for the web app.
- Signed, HttpOnly session cookie with GitHub identity only.
- Internal API token guard for `/api/v1/**`.
- Report access check endpoint backed by GitHub repository permissions.
- Report page and rerun button gated by session plus repo membership.
- Audit logs for report access and manual rerun.

## Out of Scope

- Sprint 5 rules, ChangeGraph Lite, PR comments, auto-fix, auto-merge, full
  dashboard, and user/team management UI.

## Safety

- OAuth code, session secret, internal API token, GitHub private key, and user
  access token must never be logged or committed.
- Online validation may only touch `shipguard_*` resources.

