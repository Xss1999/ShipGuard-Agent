# Alpha Runbook

## Daily Smoke Check

1. Check container state:

   ```bash
   docker ps --filter 'name=shipguard_'
   ```

2. Check API liveness:

   ```bash
   curl -fsS http://127.0.0.1:3001/healthz
   ```

3. Check internal alpha metrics:

   ```bash
   curl -fsS \
     -H "X-ShipGuard-Internal-Token: <redacted>" \
     http://127.0.0.1:3001/api/v1/ops/alpha-metrics
   ```

4. Check recent worker logs:

   ```bash
   docker logs --tail 120 shipguard_worker
   ```

## Cloudflared URL Rotation

If the quick tunnel URL changes:

1. Update GitHub App webhook URL to the API tunnel:
   `https://<api-tunnel>/webhooks/github`.
2. Update GitHub App callback URL to the Web tunnel:
   `https://<web-tunnel>/auth/github/callback`.
3. Update `SHIPGUARD_PUBLIC_WEB_BASE_URL` in `/opt/shipguard/.env.online`.
4. Restart only `shipguard_worker` and `shipguard_web`.
5. Trigger a PR synchronize event and confirm the Check details URL opens the
   authenticated report.

## Docker Compose Operations

When operating the online compose file, export the online environment or pass it
explicitly so interpolation values such as `SHIPGUARD_POSTGRES_PASSWORD` are not
treated as empty:

```bash
cd /opt/shipguard/app
docker compose --env-file /opt/shipguard/.env.online \
  -f deploy/online/docker-compose.online.yml ps
```

Do not recreate `shipguard_postgres` unless the password and volume plan have
been checked first.

## Rollback

1. Identify the previous known-good image tag or Git commit.
2. Rebuild or redeploy only `shipguard_*` services.
3. Do not alter non-ShipGuard containers, volumes, networks, or system services.
4. Verify `/healthz`, worker logs, and one report fetch after rollback.

## Rule Operations

- Keep all built-in rules enabled for Alpha unless validating the disable path.
- `publish_pr_comment` must stay `false`.
- Use repo settings PATCH only through the internal API or Web server-side flows.
