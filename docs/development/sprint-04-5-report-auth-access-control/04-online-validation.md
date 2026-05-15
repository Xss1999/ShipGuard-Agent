# Sprint 4.5 Online Validation

## Scope

Online validation must use only `shipguard_*` resources on `YOUR_SERVER_IP`.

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
  - login: `your-username`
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

## OAuth Callback Redirect Fix

Validated on 2026-05-04 after interactive browser login redirected to
`https://localhost:3000/reports/report_e51da3ba4267f9f76f40287a`.

- Root cause:
  - OAuth start used `SHIPGUARD_PUBLIC_WEB_BASE_URL` for GitHub callback URL.
  - OAuth callback success/error redirects used `request.url` as the base.
  - Behind the tunnel/container runtime, `request.url` could resolve to
    `localhost:3000`, producing a browser redirect to a local address.
- Fix:
  - OAuth callback now builds redirects from `SHIPGUARD_PUBLIC_WEB_BASE_URL`
    when configured.
  - Added regression coverage for public web URL redirect construction.
- Local verification:
  - `npx pnpm@10.33.2 test`: 44 tests passed.
  - `npx pnpm@10.33.2 typecheck`: passed.
  - `npx pnpm@10.33.2 lint`: passed.
  - `npx pnpm@10.33.2 build`: passed.
- Online deployment:
  - Full `shipguard_app:online` rebuild was stopped after Docker build hung in
    the ShipGuard-only `pnpm prisma:generate` layer.
  - Deployed a Web-only hotfix image based on the existing
    `shipguard_app:online`, replacing only `apps/web/.next` and
    `apps/web/app/auth`.
  - Retagged the hotfix image as `shipguard_app:online`.
  - Recreated only `shipguard_web`.
  - No non-ShipGuard resources were modified.
- Online verification:
  - OAuth start still redirects to GitHub authorize URL with callback
    `https://harbour-pill-combinations-packing.trycloudflare.com/auth/github/callback`.
  - Callback invalid state redirects to
    `https://harbour-pill-combinations-packing.trycloudflare.com/?auth_error=invalid_state`.
  - Callback GitHub error path redirects to
    `https://harbour-pill-combinations-packing.trycloudflare.com/?auth_error=github`.
  - Running `shipguard_web` build artifacts contain the public web URL helper.

## Remaining Interactive Validation

The previous OAuth configuration blocker is resolved.

Full browser validation was completed with a real GitHub login session.

1. Opened `/reports/report_e51da3ba4267f9f76f40287a`.
2. Completed GitHub OAuth as `your-username`.
3. Confirmed the report renders for `your-username/ShipGuard-Agent`.
4. Triggered `Rerun analysis`.
5. Confirmed manual rerun result:
   - job id:
     `job_pr_test-repo_1_0b7c0b675a6e1267bc8d1787d68aa59eca78c9e0_manual_9ca636e8_3fd5_4628_85f5_b55866f5e0f5`
   - status: `succeeded`
   - retry count: `0`
   - new report id: `report_3de5296da543bede9a546b41`
   - latest PR report id: `report_3de5296da543bede9a546b41`
   - GitHub Check publish status: `completed`
   - GitHub Check conclusion: `success`
