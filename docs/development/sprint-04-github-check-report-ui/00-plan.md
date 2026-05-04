# Sprint 4 Plan: GitHub Check and Report UI

## Goal

Publish Sprint 3 analysis reports to GitHub PR Checks and expose a minimal
Report Detail page linked by the Check `details_url`.

## Scope

- Add `github_check_runs` persistence.
- Publish `ShipGuard Review` Check Runs after report generation.
- Add report read API and Check status API.
- Make manual rerun create a fresh job for the current PR head while preventing
  concurrent active manual reruns.
- Render `/reports/{report_id}` with summary, findings, missing tests, changed
  files, CI/check status, unverified areas, and model/prompt metadata.
- Add isolated online `shipguard_web` and `shipguard_cloudflared_web` services.

## Out of Scope

- PR comments.
- Automatic fixes.
- Automatic merge.
- Full dashboard.
- Team rules or ChangeGraph Lite.

## Safety

- Secrets stay in `.env.local` or `/opt/shipguard/.env.online`.
- Online work may only create, update, or restart `shipguard_*` resources.
- The existing API webhook tunnel must not be replaced during Sprint 4.

