#!/usr/bin/env bash
set -euo pipefail

# Run on 192.168.85.128 only after confirming it will not conflict with other projects.
# This script creates only shipguard_* resources.

docker network create shipguard_net 2>/dev/null || true

docker volume create shipguard_postgres_data >/dev/null
docker volume create shipguard_redis_data >/dev/null

docker run -d \
  --name shipguard_postgres \
  --network shipguard_net \
  -e POSTGRES_DB=shipguard_agent \
  -e POSTGRES_USER=shipguard_app \
  -e POSTGRES_PASSWORD="${SHIPGUARD_POSTGRES_PASSWORD:?set SHIPGUARD_POSTGRES_PASSWORD}" \
  -p 55432:5432 \
  -v shipguard_postgres_data:/var/lib/postgresql/data \
  postgres:16

docker run -d \
  --name shipguard_redis \
  --network shipguard_net \
  -p 56379:6379 \
  -v shipguard_redis_data:/data \
  redis:7 redis-server --appendonly yes

