# Sprint 3: Evidence Pack v1 And DeepSeek LLM Analysis

## Summary

Sprint 3 extends the Sprint 2 PR context worker path with Evidence Pack v1 and
basic LLM analysis. After a worker fetches PR context, it builds a structured
evidence pack, runs the PR Summary, Risk Finding, and Missing Test agents, stores
an analysis report, and marks the job `succeeded`.

Sprint 3 does not publish GitHub Checks, write PR comments, call external coding
agents, auto-fix code, or auto-merge.

## LLM Provider

- Provider: DeepSeek.
- Interface: OpenAI-compatible chat completions.
- Base URL: `https://api.deepseek.com/v1`.
- Model: `deepseek-v4-flash`.
- Secret variable: `DEEPSEEK_API_KEY`.

`DEEPSEEK_API_KEY` must only be stored in `.env.local`, server secret files, or
`/opt/shipguard/.env.online`. It must not be committed or written into sprint
docs.

## Deliverables

- Prisma model and migration for `analysis_reports`.
- Shared Evidence Pack, finding, missing test, and report DTO types.
- Worker `LlmGateway`, DeepSeek implementation, deterministic mock gateway, and
  LLM analysis engine.
- Worker flow: PR context fetch -> Evidence Pack -> LLM report -> job succeeded.
- API endpoints:
  - `GET /api/v1/analysis-jobs/{job_id}/report`
  - `GET /api/v1/pull-requests/{pr_id}/latest-report`
- Stage documentation under this directory.

## Safety Boundary

- Do not log full raw diffs or secret-like content.
- Do not commit `.env.local`, private keys, webhook secrets, database passwords,
  access tokens, or DeepSeek API keys.
- Online validation may use `192.168.85.128`, but only `shipguard_*` resources
  may be created, updated, or restarted.
