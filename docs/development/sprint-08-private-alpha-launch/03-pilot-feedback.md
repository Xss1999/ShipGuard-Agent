# Pilot Feedback Scorecard

## Per-Report Feedback

Record one row per analyzed PR:

| Field | Value |
|---|---|
| Date | |
| Pilot team | |
| Repository | |
| PR number | |
| Report id | |
| Job id | |
| Recommendation | |
| Human rating | `accurate` / `partially_useful` / `incorrect` |
| Was a suggestion adopted? | `yes` / `no` / `n/a` |
| Was there a false positive? | `yes` / `no` |
| Was there a missed issue? | `yes` / `no` |
| Reviewer notes | |

## Rating Guidance

- `accurate`: recommendation and findings helped the reviewer make a decision.
- `partially_useful`: some evidence was useful, but there was noise or missing
  context.
- `incorrect`: recommendation was misleading, materially wrong, or missed the
  main risk.

## Weekly Alpha Metrics

| Metric | Target | Actual |
|---|---:|---:|
| Analysis success rate | >= 90% | |
| Average human rating | >= 3.5 / 5 | |
| High-risk finding accepted rate | >= 50% | |
| Suggestion adoption rate | >= 25% | |
| GitHub Check publish failure count | 0 | |
| OAuth/report access failures | 0 unresolved | |

## Review Cadence

- Review pilot feedback once per week.
- Classify each issue as product gap, model quality, integration reliability, or
  documentation/onboarding.
- Do not add new automation privileges until Alpha report quality is stable.
