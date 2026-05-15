# Alpha Metrics Record

## Week Of

- Week: 2026-05-06
- Pilot owner: internal validation
- Repositories: `your-username/ShipGuard-Agent`

## Aggregate Metrics

| Metric | Value |
|---|---:|
| PRs analyzed | 2 |
| Jobs succeeded | 4 |
| Jobs failed | 0 |
| Success rate | 1.0 |
| Average completion time | not calculated |
| GitHub Check publish failures | 0 |
| Feedback count | 0 |
| Average human score | pending pilot reviewers |
| High-risk findings accepted | pending pilot reviewers |
| High-risk findings total | 1 |
| Suggestions adopted | pending pilot reviewers |
| Suggestions total | pending pilot reviewers |

## PR Samples

| PR | Type | Report id | Recommendation | Human rating | Adopted? | Notes |
|---|---|---|---|---|---|---|
| `#1` | Low-risk | `report_6891c836ddac2af6f67d27cc` | `safe_to_merge` | pending | pending | Previous E2E PR remains a useful low-risk sample. |
| pending | Missing tests | pending | pending | pending | pending | Needs a real pilot PR after webhook URL is updated. |
| `#2` | Template rule | `report_973553c314ff1000d503a861` | `needs_fix` | pending | pending | `migration_rollback_required` matched once; disabling the rule suppressed the match on rerun. |

## Weekly Decision

- Continue Alpha: yes, after webhook URL is updated and pilot owners are assigned.
- Blockers: GitHub App webhook URL still needs to point at the current API tunnel before real webhook acceptance.
- Next product improvement: collect reviewer feedback on false positives and missing-test suggestions.
- Next reliability improvement: add scheduled backup execution proof for `shipguard_agent`.
