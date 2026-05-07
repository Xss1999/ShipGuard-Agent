# ShipGuard Development Records

This directory stores implementation records by sprint. Each sprint keeps its
plan, API notes, test evidence, and online validation notes together.

## Sprints

- `sprint-02-pr-context-job-queue/`: PR context ingestion, BullMQ queue, worker,
  and analysis job state transitions.
- `sprint-02-5-online-validation/`: online validation using `shipguard_*`
  server resources and a real GitHub App test repository.
- `sprint-03-evidence-pack-llm-analysis/`: Evidence Pack v1, DeepSeek
  OpenAI-compatible LLM analysis, persisted reports, and report read APIs.
- `sprint-04-github-check-report-ui/`: GitHub Check publishing, report detail
  web page, and manual rerun refresh loop.
- `sprint-04-5-report-auth-access-control/`: GitHub OAuth, report access
  control, internal API token protection, and repo membership checks.
- `sprint-05-changegraph-lite-test-impact/`: ChangeGraph Lite engine, file
  classification, dependency extraction, test mapping, high-risk path matching,
  recommendation guardrail, enriched evidence pack, and enhanced report UI.
- `sprint-06-security-feedback-evaluation/`: Prompt injection detection,
  secret redaction, report feedback API and UI, benchmark v0 evaluation
  harness, and prompt v3 with injection-aware language.
- `sprint-07-alpha-readiness-template-rules/`: Built-in template rules,
  repository settings, rule evidence in reports and Checks, health checks,
  alpha metrics, and operator runbook.
- `sprint-08-private-alpha-launch/`: Private Alpha launch checklist, pilot
  onboarding, feedback scorecards, online validation record, backup/restore
  runbook, and incident template.
- `sprint-08-5-alpha-pilot-operations/`: Real webhook validation, first pilot
  PR run records, backup/restore proof, alpha metrics, and go/no-go review.
  Friendly-team usage tutorial:
  `sprint-08-5-alpha-pilot-operations/06-friendly-team-usage-guide.md`.
- `sprint-08-6-alpha-feedback-loop/`: Alpha pilot feedback loop, internal pilot
  operations view, feedback metrics contract, and online validation notes.
- `sprint-09-opencode-orchestrator-v1/`: OpenCode CLI external agent task
  protocol, sandbox runner, stored patch suggestions, and human approval gate.
