# Feedback Metrics Contract

## Internal Ops APIs

All endpoints require `X-ShipGuard-Internal-Token`.

- `GET /api/v1/ops/pilot-prs?window_hours=168`
- `GET /api/v1/ops/pilot-feedback?window_hours=168`
- `GET /api/v1/ops/pilot-summary?window_hours=168`

Invalid or missing `window_hours` uses `168`.

## Pilot PR Item

Each item includes:

- repository id and full name
- PR id, number, title, state, author, head SHA
- latest report id, risk level, recommendation, generated timestamp
- latest job id, status, error code, and error message
- GitHub Check id, status, conclusion, details URL, publish error
- feedback summary and whether feedback is present

## Pilot Feedback Summary

Summary includes:

- total reports
- reports with feedback
- feedback coverage rate
- rating counts
- average human score using `accurate=5`, `partially_useful=3`, `incorrect=1`
- false positive count
- missed risk count
- useful missing test count
- adopted suggestion count
- high-risk report count
- high-risk accepted count
- high-risk accepted rate
- suggestion adoption rate

## Feedback Labels

Supported labels:

- `false_positive`
- `missed_risk`
- `useful_missing_test`
- `adopted_suggestion`
