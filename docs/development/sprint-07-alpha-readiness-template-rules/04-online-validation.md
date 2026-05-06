# Sprint 7 Online Validation

## Target

- Server: `YOUR_SERVER_IP`
- Resource boundary: only `shipguard_*`
- Secrets: stored outside Git and redacted from this document

## Preflight Checklist

- Confirm `dev` has the Sprint 7 commit.
- Confirm only `shipguard_*` containers are updated or restarted.
- Confirm `/opt/shipguard/.env.online` contains required secrets, with no
  plaintext copied into this file.
- Confirm current GitHub App webhook and OAuth callback URLs match active
  cloudflared URLs.

## Validation Steps

1. Deploy updated `shipguard_app:online` image and run migrations if needed.
2. Restart only `shipguard_api`, `shipguard_worker`, and `shipguard_web`.
3. Verify public API liveness:

   ```bash
   curl -fsS http://127.0.0.1:3001/healthz
   ```

4. Verify internal alpha metrics with `X-ShipGuard-Internal-Token`.
5. Create or update a test PR with a database migration and no rollback plan.
6. Confirm the report contains `migration_rollback_required`.
7. Confirm the recommendation is at least `needs_fix`.
8. Disable the migration rule in repo settings and rerun analysis.
9. Confirm the disabled rule no longer matches.

## Evidence To Record

- Commit SHA:
- API container image:
- Worker container image:
- Web container image:
- PR number:
- Job ID:
- Report ID:
- GitHub Check run ID:
- Cloudflared API URL:
- Cloudflared Web URL:

All tokens, keys, webhook secrets, and DB passwords must remain redacted.
