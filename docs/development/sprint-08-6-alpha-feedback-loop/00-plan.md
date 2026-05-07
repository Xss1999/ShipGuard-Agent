# Sprint 8.6: Alpha Pilot Feedback Loop Plan

## Summary

Sprint 8.6 turns the Alpha pilot from a working technical demo into a feedback
loop. The sprint adds internal ops aggregation APIs, a minimal maintainer-only
pilot page, feedback labels, and pilot metrics that support go/no-go decisions.

## Scope

- Add internal ops APIs for pilot PRs, feedback, and summary.
- Add `/alpha/pilot` for maintainers.
- Keep all `/api/v1/ops/**` endpoints protected by internal token.
- Keep pilot teams using GitHub PRs and report links as their main workflow.

Out of scope:

- Full Dashboard.
- PR comments.
- Natural-language rules CRUD.
- Auto-fix or auto-merge.
- New GitHub permissions.

## Completion Criteria

- Local verification commands pass.
- Maintainer can open `/alpha/pilot`.
- Non-maintainer sees 403.
- Feedback labels are accepted and visible in pilot metrics.
- Online pilot page shows PR `#2`, `#3`, and `#4`.
- Pilot summary can be used for the next go/no-go review.
