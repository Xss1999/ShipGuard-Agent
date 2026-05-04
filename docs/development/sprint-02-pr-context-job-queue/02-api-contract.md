# Sprint 2 API and Queue Contract

## Queue

- Queue name: `shipguard.analysis`
- Job ID: `analysisJob.id`
- Payload:

```json
{
  "analysis_job_id": "job_...",
  "organization_id": "org_...",
  "repository_id": "repo_...",
  "pull_request_id": "pr_...",
  "head_sha": "abc123"
}
```

## APIs

- `GET /api/v1/repositories/{repo_id}/pull-requests`
- `GET /api/v1/pull-requests/{pr_id}`
- `POST /api/v1/pull-requests/{pr_id}/analysis-jobs`
- `GET /api/v1/analysis-jobs/{job_id}`

Manual job request:

```json
{
  "reason": "manual_rerun",
  "mode": "full"
}
```

Analysis job response:

```json
{
  "data": {
    "id": "job_...",
    "status": "queued",
    "head_sha": "abc123",
    "retry_count": 0,
    "started_at": null,
    "finished_at": null,
    "error_code": null,
    "error_message": null,
    "context_version": null
  },
  "meta": {
    "request_id": "req_..."
  }
}
```

## Job State Semantics

- `queued`: stored and waiting for worker processing.
- `running`: worker is fetching PR context.
- `retrying`: retryable GitHub/network failure was recorded; BullMQ may retry.
- `succeeded`: Sprint 2 PR context ingestion completed.
- `failed`: non-retryable error or retry budget exhausted.
- `cancelled`: superseded by a newer PR head SHA.

