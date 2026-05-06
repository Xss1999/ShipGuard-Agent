# Sprint 8: Private Alpha Launch Plan

## Summary

Sprint 8 turns the current MVP into a Private Alpha that 2-3 friendly teams can
try continuously. This sprint prioritizes launch readiness, real online
validation, operator runbooks, and pilot feedback collection over new P1 product
features.

## Scope

In scope:

- Close the Sprint 7 online loop with current cloudflared URLs.
- Validate GitHub OAuth against the active Web tunnel.
- Validate one real high-risk template-rule PR.
- Prepare pilot onboarding, feedback scorecard, and success metric records.
- Harden operator docs for backup, restore, troubleshooting, and tunnel
  rotation.

Out of scope:

- PR comments.
- Full Dashboard.
- Natural-language rules CRUD.
- Team Memory auto-learning.
- Auto-fix or auto-merge.

## Current Alpha Targets

- Server: `YOUR_SERVER_IP`
- Resource boundary: only `shipguard_*`
- Current Web tunnel:
  `https://members-electric-cleared-thereafter.trycloudflare.com`
- Required GitHub App callback URL:
  `https://members-electric-cleared-thereafter.trycloudflare.com/auth/github/callback`

## Completion Criteria

- Local regression commands pass.
- Online `/healthz` and alpha metrics pass.
- Report Detail OAuth opens a real report after login.
- A migration-without-rollback PR produces a `migration_rollback_required`
  finding and at least `needs_fix`.
- The same rule can be disabled, rerun, and re-enabled.
- At least three real PR reports are recorded in the Alpha metric template.
