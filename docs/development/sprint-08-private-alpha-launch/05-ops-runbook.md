# Private Alpha Operations Runbook

## Daily Smoke

```bash
docker ps --filter 'name=shipguard_'
curl -fsS http://127.0.0.1:3001/healthz
curl -fsS \
  -H "X-ShipGuard-Internal-Token: <redacted>" \
  http://127.0.0.1:3001/api/v1/ops/alpha-metrics
docker logs --tail 120 shipguard_api
docker logs --tail 120 shipguard_worker
```

## Backup

Run before major deploys or pilot onboarding:

```bash
mkdir -p /opt/shipguard/backups
docker exec shipguard_postgres pg_dump \
  -U shipguard_app \
  -d shipguard_agent \
  --format=custom \
  --file=/tmp/shipguard_agent_alpha.dump
docker cp shipguard_postgres:/tmp/shipguard_agent_alpha.dump \
  /opt/shipguard/backups/shipguard_agent_alpha_$(date +%Y%m%d_%H%M%S).dump
```

## Restore Drill

Use only against an explicitly chosen ShipGuard restore target:

```bash
docker cp /opt/shipguard/backups/<backup>.dump \
  shipguard_postgres:/tmp/shipguard_agent_restore.dump
docker exec shipguard_postgres pg_restore \
  -U shipguard_app \
  -d shipguard_agent \
  --clean \
  --if-exists \
  /tmp/shipguard_agent_restore.dump
```

Do not run restore against a shared or non-ShipGuard database.

## API Troubleshooting

1. Check health: `docker inspect --format '{{.State.Health.Status}}' shipguard_api`
2. Read logs: `docker logs --tail 200 shipguard_api`
3. Confirm env file exists: `/opt/shipguard/.env.online`
4. Confirm DB connection from API container if health remains unhealthy.
5. Restart only ShipGuard API after diagnosis:

   ```bash
   docker compose --env-file /opt/shipguard/.env.online \
     -f /opt/shipguard/app/deploy/online/docker-compose.online.yml \
     up -d --force-recreate shipguard_api
   ```

## Worker Troubleshooting

1. Check worker logs: `docker logs --tail 200 shipguard_worker`
2. Check Redis container health.
3. Check recent `analysis_jobs` statuses.
4. For stuck jobs, collect job id, status, retry count, `error_code`, and
   `error_message` before any manual intervention.

## Cloudflared Rotation

1. Read current URLs from `shipguard_cloudflared*` logs.
2. Update GitHub App webhook URL for API tunnel.
3. Update GitHub App callback URL for Web tunnel.
4. Update `SHIPGUARD_PUBLIC_WEB_BASE_URL` in `/opt/shipguard/.env.online`.
5. Restart only `shipguard_web` and `shipguard_worker`.
6. Verify unauthenticated report redirect and OAuth callback.
