#!/bin/bash
# =============================================================================
# wait-for-redis.sh — 等待 Redis 就绪后再启动服务
#
# Usage:
#   wait-for-redis.sh [redis_host] [redis_port] [max_retries]
#
# 环境变量:
#   SHIPGUARD_REDIS_HOST — Redis 主机名（默认 shipguard_redis）
#   SHIPGUARD_REDIS_PORT — Redis 端口（默认 6379）
#
# Alpine 兼容: 优先使用 bash /dev/tcp，回退到 redis-cli ping
# =============================================================================
set -e

HOST="${1:-${SHIPGUARD_REDIS_HOST:-shipguard_redis}}"
PORT="${2:-${SHIPGUARD_REDIS_PORT:-6379}}"
MAX_RETRIES="${3:-30}"
RETRY_INTERVAL="${4:-2}"

echo "[wait-for-redis] Waiting for Redis at ${HOST}:${PORT}..."

for i in $(seq 1 "$MAX_RETRIES"); do
  # 方式 1: bash 内置 /dev/tcp（Alpine 安装了 bash 支持此功能）
  if timeout 3 bash -c "echo >/dev/tcp/${HOST}/${PORT}" 2>/dev/null; then
    echo "[wait-for-redis] Redis is ready! (attempt $i/$MAX_RETRIES)"
    exit 0
  fi

  # 方式 2: redis-cli ping（Redis 官方镜像有 redis-cli）
  if command -v redis-cli >/dev/null 2>&1; then
    if redis-cli -h "$HOST" -p "$PORT" ping 2>/dev/null | grep -q PONG; then
      echo "[wait-for-redis] Redis is ready (redis-cli)! (attempt $i/$MAX_RETRIES)"
      exit 0
    fi
  fi

  echo "[wait-for-redis]   Attempt $i/$MAX_RETRIES failed, retrying in ${RETRY_INTERVAL}s..."
  sleep "$RETRY_INTERVAL"
done

echo "[wait-for-redis] ERROR: Redis not available after $MAX_RETRIES attempts" >&2
exit 1
