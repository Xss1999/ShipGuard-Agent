#!/bin/bash
# =============================================================================
# docker-entrypoint.sh — 容器入口包装器
#
# 在启动服务前先等待 Redis 就绪，然后 exec 到原始命令。
#
# Usage (in docker-compose):
#   command: ["bash", "/app/deploy/scripts/docker-entrypoint.sh", "pnpm", "--filter", "@shipguard/worker", "start"]
#
# 环境变量:
#   SHIPGUARD_REDIS_HOST — Redis 主机名（默认 shipguard_redis）
#   SHIPGUARD_REDIS_PORT — Redis 端口（默认 6379）
#   SKIP_REDIS_WAIT — 设为 1 跳过等待（调试用）
# =============================================================================
set -e

if [ "${SKIP_REDIS_WAIT:-0}" != "1" ]; then
  /app/deploy/scripts/wait-for-redis.sh
fi

echo "[docker-entrypoint] Starting: $*"
exec "$@"
