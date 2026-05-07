# Sprint 8.6 Pilot Review Record

## Reviewer Feedback

| PR | Report id | Rating | Labels | Notes |
|---|---|---|---|---|
| `#2` | `report_c1d955d962502204dd7dbea2` | `accurate` | `useful_missing_test`, `adopted_suggestion` | High-risk template-rule report retained `needs_fix`; latest Check conclusion remained neutral because repo setting does not fail high-risk checks. |
| `#3` | `report_f35942983686c4bba9cab147` | `accurate` | none | Low-risk report used as baseline feedback coverage sample. |
| `#4` | `report_4827c0216150404d294a7cbf` | `partially_useful` | `useful_missing_test` | Missing-test style feedback sample. |

## Go/No-Go Inputs

| Metric | Value |
|---|---|
| Feedback coverage | Latest pilot PR feedback coverage: `3/4`; all report-window coverage: `0.3333` because historical reports are included in the 168h window. |
| Average human score | `4.6` |
| High-risk accepted rate | `0.25` across all high-risk reports in the 168h window. |
| Suggestion adoption rate | `0.1429` across all reports with missing-test suggestions in the 168h window. |
| Open reliability blockers | Quick tunnel URLs rotated; GitHub App callback/webhook must be updated to the current URLs before real browser OAuth and webhook tests. |
