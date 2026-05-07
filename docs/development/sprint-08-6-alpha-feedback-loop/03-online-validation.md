# Sprint 8.6 Online Validation

## Target

- Server: `YOUR_SERVER_IP`
- Resource boundary: only `shipguard_*`
- Secrets: redacted

## Validation

| Check | Expected | Actual |
|---|---|---|
| `/healthz` | `200` | `200`, `status=ok`, `service=shipguard_api` |
| `/api/v1/ops/alpha-metrics` with token | `200` | Covered by existing endpoint; pilot summary used for Sprint 8.6 validation. |
| `/api/v1/ops/pilot-summary` with token | `200` | `200`; PRs `4`, with reports `4`, with latest-report feedback `3`; jobs `17`, succeeded `15`, failed `2`, success rate `0.8823`. |
| `/api/v1/ops/pilot-summary` without token | `401` | `401` |
| `/alpha/pilot` as maintainer | PR list renders | Rendered with signed maintainer session; page includes `ShipGuard Pilot Operations`, `Pilot PRs`, `Collected`, and `Missing`. |
| `/alpha/pilot` as non-maintainer | 403 page | Rendered `Access denied` / `Alpha pilot unavailable`. |
| `/alpha/pilot` unauthenticated | OAuth redirect | `307` to `/auth/github/start?return_to=/alpha/pilot`. |
| Report feedback labels | metrics update | Submitted labels for PR `#2/#3/#4` latest reports. Summary labels: `useful_missing_test=2`, `adopted_suggestion=1`, `false_positive=0`, `missed_risk=0`. |
| Post-URL-sync smoke | Web/API still healthy | After GitHub App URL sync, `/alpha/pilot` unauthenticated still redirects to OAuth, `/healthz` returns `200`, and pilot summary returns PRs `4` with latest-report feedback `3`. |

## Deployment

- Runtime image: `shipguard_app:online` / `sha256:e315b2edf5df9b5b928cff1852b8422e92465922b1299b3fe256eb37b7544903`
- Updated server env keys: `ALPHA_MAINTAINER_LOGINS` configured, `SHIPGUARD_PUBLIC_WEB_BASE_URL` updated.
- Rebuilt/restarted only `shipguard_*` services. Compose also recreated `shipguard_redis` as a ShipGuard dependency; no non-ShipGuard resources were touched.

## Current Quick Tunnel URLs

- API tunnel: `https://ancient-settled-abilities-tract.trycloudflare.com`
- Web tunnel: `https://showing-procurement-husband-jaguar.trycloudflare.com`
- Required GitHub App callback URL after this deployment: `https://showing-procurement-husband-jaguar.trycloudflare.com/auth/github/callback`
- Required GitHub App webhook URL after this deployment: `https://ancient-settled-abilities-tract.trycloudflare.com/webhooks/github`
- GitHub App URL sync: confirmed by user after deployment.

Because quick tunnel URLs can rotate on restart, future deployments must repeat
this GitHub App URL sync before browser OAuth or real webhook validation.
