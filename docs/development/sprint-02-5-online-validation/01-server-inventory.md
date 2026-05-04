# Sprint 2.5 Server Inventory

## Target

- Host: `YOUR_SERVER_IP`
- SSH user: `root`
- Allowed resource prefix: `shipguard_`

## Local Port Preflight

Commands:

```powershell
Test-NetConnection YOUR_SERVER_IP -Port 22
Test-NetConnection YOUR_SERVER_IP -Port 55432
Test-NetConnection YOUR_SERVER_IP -Port 56379
Test-NetConnection YOUR_SERVER_IP -Port 3001
```

Results:

- `22`: `TcpTestSucceeded=True`
- `55432`: `TcpTestSucceeded=False`
- `56379`: `TcpTestSucceeded=False`
- `3001`: `TcpTestSucceeded=False`

## SSH Read-Only Inventory

Executed on 2026-05-04 with password-based SSH automation. Commands were
read-only before creating ShipGuard resources:

```bash
docker ps --format '{{.Names}}\t{{.Image}}\t{{.Ports}}'
docker network ls --format '{{.Name}}'
docker volume ls --format '{{.Name}}'
ss -lntp
```

Results:

- Local tools available: `ssh.exe`, `scp.exe`.
- Local tools not available: `sshpass`, `plink`, `pscp`.
- Batch-mode SSH failed, then password SSH automation was used for read-only
  inventory.
- Docker: `Docker version 26.1.4`
- Docker Compose: `v2.27.1`
- `git`: not installed on the server.
- `tar`: available.

Existing non-ShipGuard containers observed and left untouched:

- `ai-gen-os-frontend-1`
- `ai-gen-os-backend-1`
- `ai-gen-os-temporal-1`
- `ai-gen-os-redis-1`
- `ai-gen-os-browser-render-1`
- `ai-gen-os-postgres-1`
- `ai-gen-os-qdrant-1`
- `redis`
- `mysql`

Existing non-ShipGuard listening ports observed:

- `22`
- `3000`
- `3306`
- `6379`
- `127.0.0.1:8000`

ShipGuard ports were available before deployment:

- `55432`
- `56379`
- `3001`

Existing non-ShipGuard Docker networks observed and left untouched:

- `ai-gen-os_default`
- `bridge`
- `docker-redis_default`
- `hm-net`
- `host`
- `none`

Existing non-ShipGuard Docker volumes observed and left untouched:

- `ai-gen-os_postgres_data`
- `ai-gen-os_qdrant_data`
- `ai-gen-os_redis_data`
- one anonymous volume

## Safety Notes

- No server mutation happened before this inventory was recorded.
- Existing non-ShipGuard resources must be left untouched.
- Only `shipguard_*` containers, images, network, volumes, database, and files
  under `/opt/shipguard` were created or modified.
- No non-ShipGuard container, network, volume, database, or host service was
  stopped, restarted, reconfigured, or deleted.

## ShipGuard Resources After Deployment

- Containers:
  - `shipguard_postgres`: healthy, image `pgvector/pgvector:pg16`, port
    `55432:5432`.
  - `shipguard_redis`: healthy, image `redis:7-alpine`, port `56379:6379`.
  - `shipguard_api`: running, image `shipguard_app:online`, port `3001:3001`.
  - `shipguard_worker`: running, image `shipguard_app:online`.
  - `shipguard_cloudflared`: running, image `shipguard_cloudflared:online`.
- Network: `shipguard_net`.
- Volumes: `shipguard_postgres_data`, `shipguard_redis_data`.
- Database: `shipguard_agent`.
