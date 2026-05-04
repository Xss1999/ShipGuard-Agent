# Sprint 2 Implementation Log

## Decisions

- Use BullMQ with queue name `shipguard.analysis`.
- Use `analysisJob.id` as the BullMQ `jobId` for webhook/manual enqueue
  idempotency.
- Treat `analysis_jobs.succeeded` in Sprint 2 as "PR context fetched and stored";
  report generation remains a later sprint.
- Preserve large/binary/missing file patches as `unverified_areas` instead of
  failing the worker.

## Change Log

- Pending: document each implementation commit after verification.

## Risks

- GitHub App credentials and webhook secrets are required for online validation.
- Redis connectivity is required for live queue processing.
- GitHub API rate limits must be classified as retryable worker failures.

