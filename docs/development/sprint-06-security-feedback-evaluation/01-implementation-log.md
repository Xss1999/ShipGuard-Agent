# Sprint 6 Implementation Log

## Changed Files Summary

| File | Change |
|---|---|
| `packages/shared/src/index.ts` | Added `PromptInjectionSignalDto`, `SecuritySignalsDto`, `ReportFeedbackRating`, `ReportFeedbackDto`, `ReportFeedbackSummaryDto`, `CreateReportFeedbackInput`, `security` field on `EvidencePackDto` |
| `prisma/schema.prisma` | Added `ReportFeedback` model with full relations |
| `prisma/migrations/20260505010000_sprint6_report_feedback/` | New migration for `report_feedback` table |
| `apps/worker/src/security/prompt-injection-detector.ts` | New: 15 injection patterns, `detectPromptInjection()`, `buildDiffText()` |
| `apps/worker/src/security/prompt-injection-detector.spec.ts` | New: 12 tests for injection detection |
| `apps/worker/src/security/redaction.ts` | New: 15 redaction patterns for secrets, `redactSecrets()`, `redactRecord()`, `redactJsonStringify()` |
| `apps/worker/src/security/redaction.spec.ts` | New: 10 tests for redaction |
| `apps/worker/src/analysis/evidence-pack.ts` | Added `security` parameter to `buildEvidencePackV1` |
| `apps/worker/src/analysis/llm-analysis-engine.ts` | Bumped prompts to v3 with injection-aware language, added `security` parameter |
| `apps/worker/src/analysis/analysis-job-processor.ts` | Integrated injection detection + raw output redaction |
| `apps/worker/src/analysis/analysis-job-processor.spec.ts` | Updated prompt version assertion to v3 |
| `apps/worker/src/analysis/benchmark/benchmark-fixtures.ts` | New: 5 benchmark cases |
| `apps/worker/src/analysis/benchmark/benchmark.spec.ts` | New: benchmark harness (7 tests) |
| `apps/api/src/persistence/shipguard-store.port.ts` | Added `createReportFeedback`, `getReportFeedbackSummary` methods + DTO exports |
| `apps/api/src/persistence/prisma/prisma-shipguard-store.ts` | Implemented feedback methods |
| `apps/api/src/report-feedback.controller.ts` | New: POST /api/v1/reports/{id}/feedback, GET feedback-summary |
| `apps/api/src/app.module.ts` | Registered `ReportFeedbackController` |
| `apps/api/src/testing/in-memory-shipguard-store.ts` | Added feedback store methods |
| `apps/web/app/reports/report-api.ts` | Added `submitFeedback()`, `fetchFeedbackSummary()` |
| `apps/web/app/reports/[reportId]/page.tsx` | Added feedback form UI + server action |

## Key Design Decisions

1. **Bearer pattern before generic auth-header**: The `Bearer` pattern is processed before the generic `authorization|auth` pattern, and the latter uses negative lookahead `(?!Bearer\b)` to avoid double-matching.
2. **Injection detection is deterministic**: No LLM used for injection detection — pattern matching only, ensuring reliable baseline.
3. **Redaction before persistence**: `raw_outputs` are redacted via `redactRecord()` before being saved to `analysis_reports`.
4. **Feedback is web-server-mediated**: The Web app calls the internal API with the OAuth-authenticated user's `github_login`; the API trusts the internal token.

## Migrations Added

- `20260505010000_sprint6_report_feedback`: Creates `report_feedback` table with indexes on `organization_id` and `analysis_report_id`.
