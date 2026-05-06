# Sprint 7: Template Rules P0 and Alpha Hardening Plan

## Scope

Sprint 7 closes the current MVP P0 gap before Alpha: deterministic built-in
template rules, repository-level settings, rule explanations in reports, basic
health checks, alpha metrics, and an operator runbook.

## In Scope

- Repository settings stored in `repositories.settings`.
- Built-in template rules:
  - `migration_rollback_required`
  - `auth_security_requires_tests`
  - `dependency_manifest_requires_lockfile`
  - `ci_deploy_change_requires_successful_check`
- Rule matches persisted in Evidence Pack v1, converted into report findings,
  summarized in the GitHub Check, and rendered in Report Detail.
- Public `GET /healthz`.
- Internal `GET /api/v1/ops/alpha-metrics`.
- Online compose health checks for `shipguard_api` and `shipguard_web`.

## Out of Scope

- PR comments, auto-fix, auto-merge, GitLab support, full dashboard, natural
  language rules CRUD, or a `team_rules` table.
- Enabling `publish_pr_comment`; the field remains present but cannot be set to
  `true` in Sprint 7.

## Safety Boundary

Online validation may use `YOUR_SERVER_IP`, but only `shipguard_*` resources may
be created, updated, or restarted. Secrets must stay in `.env.local`,
`/opt/shipguard/.env.online`, or server-side secret stores and must not be
written into sprint documents.
