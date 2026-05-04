# Sprint 2.5 Deployment Record

## Deployment Assets

- Compose file: `deploy/online/docker-compose.online.yml`
- Image build file: `deploy/online/Dockerfile`
- Secret template: `deploy/online/env.online.example`
- Validation SQL: `deploy/online/validation-queries.sql`

## Intended Commands

Run from repository root after copying code to the server and creating
`/opt/shipguard/.env.online` with real secrets:

```bash
docker compose -f deploy/online/docker-compose.online.yml build shipguard_api
docker compose -f deploy/online/docker-compose.online.yml up -d shipguard_postgres shipguard_redis
docker compose -f deploy/online/docker-compose.online.yml run --rm shipguard_migrate
docker compose -f deploy/online/docker-compose.online.yml up -d shipguard_api shipguard_worker shipguard_cloudflared
```

## Secrets

Real values must be stored outside Git:

- `/opt/shipguard/.env.online`
- `GITHUB_PRIVATE_KEY`: multiline key represented with escaped `\n`
- `GITHUB_WEBHOOK_SECRET`: same value configured in GitHub App webhook settings
- `GITHUB_APP_ID`: numeric GitHub App ID

## Actual Deployment Evidence

- Deployment not executed from this environment.
- Blocker: SSH port is reachable, but non-interactive SSH authentication is not
  available. The local environment has `ssh.exe`/`scp.exe` only and cannot safely
  provide the root password to an interactive prompt.
- No server files, containers, volumes, networks, or databases were created.
- The deployment assets in this sprint are ready to copy to the server once a
  non-interactive SSH key/session is available.

## Rollback

Only ShipGuard resources may be stopped:

```bash
docker compose -f deploy/online/docker-compose.online.yml stop shipguard_api shipguard_worker shipguard_cloudflared
```

Do not stop or change any non-ShipGuard container or host service.
