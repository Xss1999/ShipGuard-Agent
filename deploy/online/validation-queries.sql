SELECT delivery_id, event_type, action, processed_at
FROM webhook_events
ORDER BY created_at DESC
LIMIT 10;

SELECT id, number, title, head_sha, updated_at
FROM pull_requests
ORDER BY updated_at DESC
LIMIT 10;

SELECT id, status, head_sha, context_version, error_code, error_message, finished_at
FROM analysis_jobs
ORDER BY created_at DESC
LIMIT 10;

SELECT id, organization_id, analysis_job_id, head_sha, context_version, is_complete, fetched_at
FROM pull_request_contexts
ORDER BY fetched_at DESC
LIMIT 10;

