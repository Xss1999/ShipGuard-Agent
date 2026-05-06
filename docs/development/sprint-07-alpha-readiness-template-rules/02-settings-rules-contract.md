# Sprint 7 Settings and Rules Contract

## Repository Settings

`GET /api/v1/repositories/{repo_id}/settings` returns normalized settings:

```json
{
  "auto_analyze_pr": true,
  "publish_pr_comment": false,
  "fail_check_on_high_risk": false,
  "ruleset_version": "template_rules_v1",
  "enabled_template_rules": {
    "migration_rollback_required": true,
    "auth_security_requires_tests": true,
    "dependency_manifest_requires_lockfile": true,
    "ci_deploy_change_requires_successful_check": true
  },
  "risk_paths": []
}
```

`PATCH /api/v1/repositories/{repo_id}/settings` merges the request body with the
current JSON settings, then normalizes the result. `publish_pr_comment=true`
returns `400` in Sprint 7.

All `/api/v1/**` endpoints require `X-ShipGuard-Internal-Token`.

## Built-In Rules

`GET /api/v1/repositories/{repo_id}/rules` returns built-in rules and the repo
enabled state. The ruleset version is `template_rules_v1`.

## Evidence Pack Addition

```json
{
  "template_rules": {
    "ruleset_version": "template_rules_v1",
    "enabled_rules": ["migration_rollback_required"],
    "matches": [
      {
        "rule_id": "migration_rollback_required",
        "severity": "high",
        "file_path": "prisma/migrations/example/migration.sql",
        "evidence": "Migration file changed without rollback evidence.",
        "recommendation": "Add rollback plan or explain reversibility."
      }
    ]
  }
}
```

## Recommendation Floors

- `migration_rollback_required`: minimum `needs_fix`.
- `auth_security_requires_tests`: minimum `merge_with_caution`.
- `dependency_manifest_requires_lockfile`: minimum `merge_with_caution`.
- `ci_deploy_change_requires_successful_check`: minimum `merge_with_caution`.

Floors only raise weaker recommendations. They do not downgrade `needs_fix` or
`blocker`.

## Repo Risk Paths

Sprint 7 stores repo-level `risk_paths` in settings. Enabled paths whose `id` or
`name` indicates auth/security are treated as additional inputs for
`auth_security_requires_tests`. Patterns support simple glob matching, including
`*` and `**`.

## Alpha Metrics

`GET /api/v1/ops/alpha-metrics` returns the last 24 hours of basic metrics:

- job totals by status and success rate
- GitHub Check publish failures
- report feedback totals by rating

`GET /healthz` is public and returns API liveness only.
