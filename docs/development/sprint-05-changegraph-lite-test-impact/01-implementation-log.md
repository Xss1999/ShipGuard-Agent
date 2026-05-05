# Sprint 5 Implementation Log

## Changed Files Summary

| File | Change |
|---|---|
| `packages/shared/src/index.ts` | Added `CHANGEGRAPH_LITE_VERSION`, 10 ChangeGraph DTOs, `change_graph` field on `EvidencePackDto` |
| `prisma/schema.prisma` | Added `PullRequestChangeGraph` model with relations to Organization/Repository/PullRequest/AnalysisJob |
| `prisma/migrations/20260505000000_sprint5_change_graphs/migration.sql` | New migration for `pull_request_change_graphs` table |
| `apps/worker/src/analysis/changegraph-lite.ts` | New: ChangeGraph Lite rules engine (classify, deps, tests, risk paths, signals, guardrail) |
| `apps/worker/src/analysis/changegraph-lite.spec.ts` | New: 36 unit tests covering all ChangeGraph components |
| `apps/worker/src/analysis/analysis-job-processor.ts` | Integrate ChangeGraph generation step between PR context and LLM analysis |
| `apps/worker/src/analysis/analysis-job-processor.spec.ts` | Updated: assert prompt v2 and change graph persistence |
| `apps/worker/src/analysis/evidence-pack.ts` | Added optional `changeGraph` parameter to `buildEvidencePackV1` |
| `apps/worker/src/analysis/llm-analysis-engine.ts` | Bumped prompt versions to v2, updated system prompts, passes changeGraph |
| `apps/worker/src/github/github-check-renderer.ts` | Added ChangeGraph signals section (high-risk paths, risk signals, source without tests) |
| `apps/worker/src/persistence/worker-store.port.ts` | Added `ChangeGraphRecord` type and `saveChangeGraph` method |
| `apps/worker/src/persistence/prisma-worker-store.ts` | Implemented `saveChangeGraph` with upsert |
| `apps/worker/src/testing/in-memory-worker-store.ts` | Added `changeGraphs` array and `saveChangeGraph` implementation |
| `apps/web/app/reports/report-view-model.ts` | Added `ChangeGraphViewModel` and extraction from evidence pack |
| `apps/web/app/reports/[reportId]/page.tsx` | Added `ChangeGraphSection` component rendering file categories, high-risk paths, test mappings, dependency hints, source without tests |
| `docs/development/sprint-05-changegraph-lite-test-impact/` | Sprint 5 documentation |
| `docs/development/README.md` | Added sprint 5 entry |
| `shipguard-agent-docs/06_CHANGEGRAPH_DESIGN.md` | Updated notes |

## Key Design Decisions

1. **Extension resolution checks fileSet**: Rather than guessing file paths from imports, the resolver checks resolved paths against the actual set of changed files.
2. **Guardrail minimum recommendation only**: The deterministic guardrail raises only `safe_to_merge` to `merge_with_caution` under defined conditions; it never downgrades `needs_fix` or `blocker`.
3. **ChangeGraph failure is a worker failure**: If ChangeGraph generation fails, the entire analysis job fails (retryable).

## Migrations Added

- `20260505000000_sprint5_change_graphs`: Creates `pull_request_change_graphs` table with indexes on `organization_id`, `repository_id/head_sha`, `pull_request_id/head_sha`, and unique constraint on `analysis_job_id`.
