# Evidence Pack And Report Contract

## Evidence Pack v1

Version: `evidence_pack_v1`.

Top-level fields:

- `version`
- `organization_id`
- `repository`
- `pull_request`
- `context`
- `files`
- `ci`
- `unverified_areas`
- `fetch_errors`

`files.changed_files` and `files.diff_chunks` come from
`pull_request_contexts`. Binary, large, or missing-patch files remain in
`unverified_areas` and do not fail the worker by themselves.

## LLM Agents

Prompt versions:

- `summary`: `summary_v1`
- `risk_findings`: `risk_finding_v1`
- `missing_tests`: `missing_test_v1`

The DeepSeek gateway requests JSON mode and validates the returned JSON before
persistence. Invalid JSON or schema output is retryable. Auth and permission
errors are not expected to recover without configuration changes.

## Report

Stored in `analysis_reports`.

Required fields:

- `organization_id`
- `repository_id`
- `pull_request_id`
- `analysis_job_id`
- `head_sha`
- `evidence_pack_version`
- `summary`
- `risk_level`
- `recommendation`
- `findings`
- `missing_tests`
- `evidence_pack`
- `prompt_versions`
- `model_info`
- `raw_outputs`
- `validation_errors`
- `generated_at`

Constraints:

- `analysis_job_id` is unique.
- `organization_id` is required for tenant isolation.
- `pull_requests.latest_report_id` is updated only when the persisted report
  matches the PR's current `head_sha`.

## API

`GET /api/v1/analysis-jobs/{job_id}/report`

Returns the report for one analysis job.

`GET /api/v1/pull-requests/{pr_id}/latest-report`

Returns the latest report attached to the PR.

Both endpoints use the existing unified JSON envelope. Missing reports return the
unified `404 not_found` response.
