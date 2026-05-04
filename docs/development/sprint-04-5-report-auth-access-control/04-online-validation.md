# Sprint 4.5 Online Validation

## Scope

Online validation must use only `shipguard_*` resources on `192.168.85.128`.

Allowed resources:

- `shipguard_api`
- `shipguard_web`
- `shipguard_worker` if needed
- `shipguard_cloudflared_web`
- `shipguard_postgres`
- `shipguard_redis`
- `shipguard_net`
- `shipguard_agent`

No non-ShipGuard container, network, volume, database, or service may be
stopped, restarted, upgraded, or reconfigured.

## Planned Steps

1. Confirm local verification passes.
2. Read-only inventory for ShipGuard containers, ports, and env presence.
3. Ensure `/opt/shipguard/.env.online` has:
   - `SHIPGUARD_INTERNAL_API_TOKEN`
   - `SESSION_SECRET`
   - `GITHUB_CLIENT_ID`
   - `GITHUB_CLIENT_SECRET`
   - `SHIPGUARD_PUBLIC_WEB_BASE_URL`
4. Configure GitHub App callback URL:
   `${SHIPGUARD_PUBLIC_WEB_BASE_URL}/auth/github/callback`.
5. Deploy only ShipGuard API/Web changes.
6. Verify direct report API without token returns `401`.
7. Verify unauthenticated Report Detail redirects to GitHub OAuth.
8. Verify authorized GitHub user opens report and can rerun analysis.
9. Verify denied user receives 403 or simulate denied authz if a second GitHub
   account is unavailable.

## Results

Validated in part on 2026-05-04.

## Read-Only Inventory

- Running ShipGuard containers:
  - `shipguard_api`
  - `shipguard_web`
  - `shipguard_worker`
  - `shipguard_cloudflared`
  - `shipguard_cloudflared_web`
  - `shipguard_postgres`
  - `shipguard_redis`
- Non-ShipGuard containers were not modified.
- Existing `SHIPGUARD_PUBLIC_WEB_BASE_URL` and `SESSION_SECRET` were present.
- `SHIPGUARD_INTERNAL_API_TOKEN` was missing and was generated server-side.
- `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` were missing during the first
  validation pass.

## Deployment

- Uploaded current source archive to `/opt/shipguard/shipguard-src.tar`.
- Replaced only `/opt/shipguard/app`.
- Built new `shipguard_app:online` through temporary `shipguard_build_probe`
  using only `shipguard_*` resources.
- Recreated only:
  - `shipguard_api`
  - `shipguard_web`
- No database migration was needed for Sprint 4.5.

## OAuth Configuration Follow-Up

Validated on 2026-05-04 after GitHub OAuth values were provided.

- Updated only `/opt/shipguard/.env.online`.
- Configured:
  - `GITHUB_CLIENT_ID`: configured, value redacted.
  - `GITHUB_CLIENT_SECRET`: configured, value redacted.
- GitHub App callback URL:
  - `https://harbour-pill-combinations-packing.trycloudflare.com/auth/github/callback`
- Restarted ShipGuard web service through Docker Compose:
  - requested service: `shipguard_web`
  - compose also recreated `shipguard_api` as a ShipGuard dependency.
- Running ShipGuard containers after restart:
  - `shipguard_web`
  - `shipguard_api`
  - `shipguard_worker`
  - `shipguard_cloudflared_web`
  - `shipguard_cloudflared`
  - `shipguard_postgres`
  - `shipguard_redis`
- No non-ShipGuard resources were modified.

## Smoke and Security Checks

- Direct public API read without internal token:
  - `GET /api/v1/reports/report_e51da3ba4267f9f76f40287a`
  - result: `401 unauthorized`
- Internal token report read:
  - same endpoint
  - result: `200 OK`
- Unauthenticated web report:
  - `GET /reports/report_e51da3ba4267f9f76f40287a`
  - result: `307` redirect to
    `/auth/github/start?return_to=%2Freports%2Freport_e51da3ba4267f9f76f40287a`
- Report access allowed:
  - login: `Xss1999`
  - permission: `admin`
  - result: `201`, `allowed: true`
- Report access denied simulation:
  - login: `shipguard-no-such-user-404`
  - result: `403 forbidden`
- OAuth start:
  - `GET /auth/github/start?return_to=%2Freports%2Freport_e51da3ba4267f9f76f40287a`
  - result: `307` redirect to GitHub OAuth authorize URL.
  - callback URL in redirect matched configured callback URL.
  - OAuth cookies were set with `Secure`, `HttpOnly`, and `SameSite=Lax`.
- Unauthenticated web report after OAuth configuration:
  - `GET /reports/report_e51da3ba4267f9f76f40287a`
  - result: `307` redirect to
    `/auth/github/start?return_to=%2Freports%2Freport_e51da3ba4267f9f76f40287a`
- Direct internal API protection after OAuth configuration:
  - no `X-ShipGuard-Internal-Token`: `401`
  - server-side internal token: `200`
  - report id: `report_e51da3ba4267f9f76f40287a`
  - recommendation: `safe_to_merge`
  - risk level: `low`

## Remaining Interactive Validation

The previous OAuth configuration blocker is resolved.

Full browser validation still requires a real GitHub login session:

1. Open `/reports/report_e51da3ba4267f9f76f40287a`.
2. Complete GitHub OAuth as a user with repository access.
3. Confirm the report renders.
4. Trigger `Rerun analysis`.
5. Confirm the new job succeeds and the latest report/check refreshes.
