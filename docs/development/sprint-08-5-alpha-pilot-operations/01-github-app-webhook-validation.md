# GitHub App Webhook Validation

## Required Settings

| Setting | Value |
|---|---|
| Webhook URL | `https://bibliographic-screensaver-solomon-anywhere.trycloudflare.com/webhooks/github` |
| Callback URL | `https://cigarettes-proudly-forth-phoenix.trycloudflare.com/auth/github/callback` |
| Events | Pull request, Installation target |
| Secrets | Configured outside Git, redacted in docs |

## Validation Log

| Time | Action | Result |
|---|---|---|
| 2026-05-07 | Checked current cloudflared URLs | API/Web tunnels rotated from Sprint 8 values |
| 2026-05-07 | Started `shipguard_postgres` and `shipguard_redis` | Both healthy |
| 2026-05-07 | Updated `/opt/shipguard/.env.online` public Web base URL | Set to current Web tunnel |
| 2026-05-07 | Recreated `shipguard_api`, `shipguard_worker`, `shipguard_web` | Health checks passed |
| 2026-05-07 | Updated GitHub App webhook config through `/app/hook/config` | `200`; URL changed from old API tunnel to current API tunnel |
| 2026-05-07 | Checked Report OAuth start | GitHub returned `Invalid Redirect URI`; callback URL still needs GitHub App UI update |
| 2026-05-07 | Rechecked Report Detail after callback URL update | Passed; report rendered on current Web tunnel as `Signed in as your-username` |

## Real Delivery Records

| Delivery id | Event | PR | Received at | Processed at | Notes |
|---|---|---|---|---|---|
| `f0df9e00-49ae-11f1-8ce7-d3778276bd7f` | `pull_request.synchronize` | `#2` | `2026-05-07 00:51:54.938+00` | `2026-05-07 00:51:55.081+00` | High-risk migration PR |
| `fec9c810-49ae-11f1-921b-0288cd9e8722` | `pull_request.opened` | `#3` | `2026-05-07 00:52:18.565+00` | `2026-05-07 00:52:18.625+00` | Low-risk docs PR |
| `ffab7580-49ae-11f1-9561-b3d09a1f8916` | `pull_request.opened` | `#4` | `2026-05-07 00:52:19.906+00` | `2026-05-07 00:52:19.925+00` | Missing-tests PR |
| `00a12020-49af-11f1-961f-4ed2a3dc94ff` | `pull_request.edited` | `#4` | `2026-05-07 00:52:21.626+00` | `2026-05-07 00:52:21.628+00` | Non-analyzable edit event stored and processed |

## Duplicate Delivery Check

| Delivery id | Expected | Actual |
|---|---|---|
| `ffab7580-49ae-11f1-9561-b3d09a1f8916` | Redelivery does not create duplicate event/job/report | Redelivery accepted by GitHub with `202`; DB counts remained `webhook_events=1`, PR #4 job count `1`, PR #4 report count `1` |

## Blockers

- The webhook URL is updated and real delivery is passing.
- The GitHub App callback URL is updated and Report Detail OAuth is passing on
  the current Web tunnel.
