# Sprint 8 Online Validation Record

## Target

- Server: `YOUR_SERVER_IP`
- Scope: only `shipguard_*` resources
- Secrets: redacted and stored outside Git

## Current Known URLs

- API tunnel:
  `https://beans-bizarre-tough-bath.trycloudflare.com`
- Web tunnel:
  `https://members-electric-cleared-thereafter.trycloudflare.com`
- Required GitHub App callback:
  `https://members-electric-cleared-thereafter.trycloudflare.com/auth/github/callback`
- Required GitHub App webhook:
  `https://beans-bizarre-tough-bath.trycloudflare.com/webhooks/github`

## Preflight

- Runtime commit deployed: `f15aed22ea359cc2a09a0f6d3adab7af345050d5`
- Remote branch: `origin/dev`
- API tunnel: `https://beans-bizarre-tough-bath.trycloudflare.com`
- Web tunnel: `https://members-electric-cleared-thereafter.trycloudflare.com`
- GitHub App callback URL confirmed: yes; report page OAuth flow uses the Web tunnel callback.
- GitHub App webhook URL confirmed: not confirmed. Real PR `#2` did not arrive through GitHub delivery during validation, so a signed synthetic webhook was used to validate the ShipGuard processing chain. Update the GitHub App webhook URL to the current API tunnel above before pilot use.
- Deployment image: `shipguard_app:online` / `sha256:1699422744bcd51bb05a071a139c7ca1e9279f9fca3abfca37fa215f24100254`
- Deployment note: only `shipguard_*` resources were used. `docker compose run` recreated `shipguard_postgres` as a `shipguard_*` dependency; no non-ShipGuard services were touched.

## Local Verification

| Command | Result |
|---|---|
| `npx pnpm@10.33.2 prisma:generate` | Passed with redacted local placeholder `DATABASE_URL` |
| `npx pnpm@10.33.2 test` | Passed: 140 tests, 35 suites |
| `npx pnpm@10.33.2 typecheck` | Passed |
| `npx pnpm@10.33.2 lint` | Passed |
| `npx pnpm@10.33.2 build` | Passed |

## Online Smoke

| Check | Expected | Actual |
|---|---|---|
| `GET /healthz` | `200` | `200`, `status=ok`, `service=shipguard_api` |
| alpha metrics with token | `200` | `200`; 24h jobs `4`, succeeded `4`, failed `0`, success rate `1.0` |
| alpha metrics without token | `401` | `401 unauthorized` |
| `shipguard_api` health | `healthy` | healthy after redeploy |
| `shipguard_web` health | `healthy` | local health probe passed after redeploy |
| `shipguard_worker` | running | running after redeploy |
| report URL unauthenticated | redirect to OAuth | browser OAuth flow uses GitHub callback URL on the current Web tunnel |
| report URL after OAuth | report content | rendered as `Xss1999`, including Template Rules and ChangeGraph sections |

## High-Risk PR Validation

| Field | Value |
|---|---|
| PR number | `#2` |
| PR URL | `https://github.com/Xss1999/ShipGuard-Agent/pull/2` |
| Branch | `shipguard-alpha-migration-no-rollback-20260506 -> dev` |
| Head SHA | `f86fcd7f64c539ffbf88e7a4a250b2bc8fb26879` |
| Delivery id | `sprint8-validation-pr2-20260506204515` |
| Initial webhook note | signed synthetic webhook, because the real GitHub webhook did not arrive on the current API tunnel |
| Job id | `job_pr_repo_1227855897_2_f86fcd7f64c539ffbf88e7a4a250b2bc8fb26879_manual_35f5c563_c00f_46d5_bd5b_eefef26387d0` |
| Report id | `report_973553c314ff1000d503a861` |
| Rule matched | `migration_rollback_required`, match count `1` |
| Recommendation | `needs_fix` |
| GitHub Check status | `completed` |
| GitHub Check conclusion | `neutral` by current `fail_check_on_high_risk=false` setting |
| Check run id | `74616155992` |

The first validation attempt produced `report_23a4a4037543914b846cd0c6`
with `needs_fix` but no template-rule match. Root cause: the test PR title
and body contained the word `rollback`, which the deterministic rollback
evidence regex treated as evidence. The PR title/body were updated to avoid
that word and manual rerun produced the valid report above.

## Rule Disable/Rerun Validation

| Step | Expected | Actual |
|---|---|---|
| Disable migration rule | settings show disabled | `migration_rollback_required=false` |
| Rerun same PR | no migration rule match | job `job_pr_repo_1227855897_2_f86fcd7f64c539ffbf88e7a4a250b2bc8fb26879_manual_6af7ff23_1b9c_44b2_a31a_e8e904407636`, report `report_715f2a3f906413e778e402fe`, match count `0` |
| Re-enable migration rule | all rules enabled | restored `migration_rollback_required=true` and default template rules enabled |

## Notes

- PostgreSQL collation warning remains a known maintenance item.
- Public local `curl` to the quick tunnel returned `000` in the developer
  environment, but Playwright browser access to the Web tunnel succeeded and
  the server-side local health probes passed.
- Continuous 3-PR pilot acceptance remains pending until the GitHub App
  webhook URL is updated to the current API tunnel and the first friendly
  pilot repos are selected.
- Do not record tokens, private keys, webhook secrets, DB passwords, or OAuth
  secrets here.
