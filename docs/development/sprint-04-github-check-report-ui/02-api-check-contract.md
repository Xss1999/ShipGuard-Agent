# Sprint 4 API and Check Contract

## GitHub Check

- Name: `ShipGuard Review`
- Status: `completed`
- `details_url`: `${SHIPGUARD_PUBLIC_WEB_BASE_URL}/reports/{report_id}`
- `external_id`: `{report_id}`

## Recommendation Mapping

| Report recommendation | GitHub Check conclusion |
| --- | --- |
| `safe_to_merge` | `success` |
| `merge_with_caution` | `neutral` |
| `needs_fix` | `neutral` |
| `blocker` | `failure` |

## Check Output

The Check output contains a concise Markdown summary:

- Summary.
- Risk level.
- Recommendation.
- Top findings.
- Missing tests.
- Verified checks.
- Unverified areas.
- Link to the full Report Detail page.

Full Evidence Pack data remains in the ShipGuard Report Detail API/page.

## API

### `GET /api/v1/reports/{report_id}`

Returns the Sprint 3 `AnalysisReportDto`.

### `GET /api/v1/reports/{report_id}/github-check`

Returns:

```json
{
  "data": {
    "id": "check_...",
    "organization_id": "org_...",
    "repository_id": "repo_...",
    "pull_request_id": "pr_...",
    "analysis_job_id": "job_...",
    "analysis_report_id": "report_...",
    "head_sha": "abc123",
    "check_run_id": 1234,
    "status": "completed",
    "conclusion": "success",
    "details_url": "https://example.trycloudflare.com/reports/report_...",
    "publish_error": null,
    "retry_count": 0,
    "published_at": "2026-05-04T00:00:00.000Z"
  },
  "meta": {
    "request_id": "req_..."
  }
}
```

### `POST /api/v1/pull-requests/{pr_id}/analysis-jobs`

Manual rerun creates a fresh queued job for the latest PR head unless one active
manual rerun for the same PR/head already exists. A duplicate active rerun
returns the existing job and does not enqueue a second queue entry.

## Web

### `GET /reports/{report_id}`

Server-rendered Report Detail page. It reads the API through
`SHIPGUARD_API_INTERNAL_URL` when configured, otherwise falls back to
`SHIPGUARD_API_BASE_URL`, `NEXT_PUBLIC_API_BASE_URL`, then `localhost:3001`.

