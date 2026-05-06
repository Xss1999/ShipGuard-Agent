# Private Alpha Launch Checklist

## GitHub App

- [ ] Webhook URL points to the current API tunnel:
  `https://beans-bizarre-tough-bath.trycloudflare.com/webhooks/github`
- [x] Callback URL points to the current Web tunnel:
  `https://members-electric-cleared-thereafter.trycloudflare.com/auth/github/callback`
- [x] Webhook secret matches `/opt/shipguard/.env.online`
- [x] Permissions are still limited to the MVP set:
  Pull requests read, Checks read/write, Commit statuses read, Metadata read,
  Contents read
- [x] Events include Pull request and Installation target

## Server

- [x] Only `shipguard_*` resources are changed
- [x] `shipguard_postgres` is healthy
- [x] `shipguard_redis` is healthy
- [x] `shipguard_api` is healthy
- [x] `shipguard_web` is healthy
- [x] `shipguard_worker` is running
- [x] `/healthz` returns `200`
- [x] `/api/v1/ops/alpha-metrics` returns `200` with internal token
- [x] `/api/v1/ops/alpha-metrics` returns `401` without internal token

## Product Flow

- [x] Unauthenticated report URL redirects to `/auth/github/start`
- [x] GitHub OAuth callback returns to the original report URL
- [x] Authorized user can view report content
- [x] Manual rerun creates a queued job and ends in `succeeded`
- [x] GitHub Check updates with the latest report link
- [x] Migration PR without valid rollback evidence produces `migration_rollback_required`
- [x] Disabling `migration_rollback_required` suppresses the match on rerun
- [x] Rule is re-enabled after validation

## Pilot Readiness

- [ ] Pilot repo owner has received install instructions
- [ ] Pilot reviewer has the report reading guide
- [ ] Feedback form/process has been shared
- [ ] Alpha metrics record is created for the pilot repo
- [ ] Incident contact and rollback owner are assigned

## Open Before Pilot

- Update the GitHub App webhook URL to the current API tunnel.
- Select 2-3 friendly pilot repositories and owners.
- Complete the first 3-PR pilot acceptance set after real webhook delivery is confirmed.
