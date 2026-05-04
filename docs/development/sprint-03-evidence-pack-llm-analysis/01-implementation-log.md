# Sprint 3 Implementation Log

## 2026-05-04

- Added RED tests for Evidence Pack v1 mapping and schema validation.
- Added RED tests for DeepSeek OpenAI-compatible JSON gateway behavior.
- Added RED worker tests for context plus report success, LLM schema failure,
  and cancelled job behavior.
- Added RED API tests for job report and latest PR report endpoints.
- Added Prisma `analysis_reports` model and migration
  `20260504030000_sprint3_analysis_reports`.
- Added shared constants and DTOs:
  - `EVIDENCE_PACK_VERSION = evidence_pack_v1`
  - `RiskLevel`
  - `MergeRecommendation`
  - Evidence Pack, finding, missing test, and report DTOs
- Added worker modules:
  - `evidence-pack.ts`
  - `llm-analysis-engine.ts`
  - `llm-gateway.ts`
  - `deepseek-llm-gateway.ts`
  - `deterministic-llm-gateway.ts`
- Updated worker persistence to save reports and update
  `pull_requests.latest_report_id` only for the current PR `head_sha`.
- Updated worker success semantics: Sprint 3 `succeeded` means PR context and
  report generation both completed.
- Added report read methods and endpoints to the API.

## Decisions

- Use native `fetch` for the DeepSeek OpenAI-compatible gateway instead of adding
  another SDK dependency.
- Keep tests deterministic by injecting `DeterministicLlmGateway` or a fake
  fetcher.
- Store LLM raw outputs as the three agent JSON outputs, not the full request
  prompt or full diff log.

## Risks

- Real DeepSeek validation can fail for account, quota, rate limit, or model
  availability reasons. If that happens, record the provider error and keep mock
  validation as the deterministic acceptance baseline.
- Large diffs are currently passed through Evidence Pack v1. Future sprints
  should add truncation and secret scanning before wider production use.
