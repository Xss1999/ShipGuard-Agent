# Sprint 7 Implementation Log

## 2026-05-06

- Added Sprint 7 repository settings contract in `@shipguard/shared`.
- Added API endpoints for repository settings and built-in template rule list.
- Added public API health check and internal alpha metrics endpoint.
- Added deterministic worker template rule engine with recommendation floors.
- Extended Evidence Pack v1 with `template_rules`.
- Converted template rule matches into report findings.
- Added GitHub Check Markdown section for template rule matches.
- Added Report Detail view model and page rendering for template rule matches.
- Added online Docker Compose health checks for API and Web containers.

## Decisions

- `repositories.settings` remains a JSON field. No new Prisma table is used for
  Sprint 7.
- Template rules are deterministic guardrails. The LLM sees the matches as
  evidence, but the worker enforces the recommendation floor after LLM output.
- `publish_pr_comment=true` is rejected during settings normalization because PR
  comments remain outside Sprint 7.

## Risks

- Alpha metrics are intentionally basic and use recent database state. They are
  suitable for smoke monitoring, not long-term observability.
- Cloudflared quick tunnel URLs can rotate; operators must update GitHub App
  URLs and online env values when that happens.
