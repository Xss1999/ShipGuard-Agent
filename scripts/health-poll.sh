#!/bin/bash
# ShipGuard 健康检查轮询脚本
# 每 5 分钟检查 /healthz/detail，异常时记录告警
# 用法: nohup bash scripts/health-poll.sh > /var/log/shipguard-health.log 2>&1 &

API_URL="${API_URL:-http://localhost:3001}"
POLL_INTERVAL="${POLL_INTERVAL:-300}"  # 5 分钟
LOG_FILE="${LOG_FILE:-/var/log/shipguard-health-alerts.log}"

echo "[$(date -Iseconds)] Health poll started. API_URL=$API_URL INTERVAL=${POLL_INTERVAL}s"

while true; do
  RESPONSE=$(curl -sf "${API_URL}/healthz/detail" 2>/dev/null)
  EXIT_CODE=$?

  TIMESTAMP=$(date -Iseconds)

  if [ $EXIT_CODE -ne 0 ]; then
    echo "[${TIMESTAMP}] CRITICAL: API unreachable (curl exit code ${EXIT_CODE})" | tee -a "$LOG_FILE"
    sleep "$POLL_INTERVAL"
    continue
  fi

  # 提取 status 字段
  STATUS=$(echo "$RESPONSE" | grep -o '"status":"[^"]*"' | head -1 | cut -d'"' -f4)

  if [ "$STATUS" = "degraded" ] || [ "$STATUS" = "error" ]; then
    echo "[${TIMESTAMP}] ALERT: API status=${STATUS} response=${RESPONSE}" | tee -a "$LOG_FILE"
  elif [ -z "$STATUS" ]; then
    echo "[${TIMESTAMP}] WARNING: Could not parse status from response" | tee -a "$LOG_FILE"
  else
    echo "[${TIMESTAMP}] OK: status=${STATUS}"
  fi

  sleep "$POLL_INTERVAL"
done
