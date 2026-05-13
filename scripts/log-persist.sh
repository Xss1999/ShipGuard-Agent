#!/bin/bash
# ShipGuard 日志持久化脚本
# 将 docker logs 输出持久化到文件，支持日志轮转
# 用法: nohup bash scripts/log-persist.sh > /dev/null 2>&1 &

LOG_DIR="${LOG_DIR:-/var/log/shipguard}"
MAX_LOG_SIZE="${MAX_LOG_SIZE:-100M}"   # 单文件最大 100MB
MAX_LOG_FILES="${MAX_LOG_FILES:-10}"   # 保留 10 个轮转文件
CONTAINERS="shipguard_api shipguard_worker shipguard_agent_runner shipguard_web"

mkdir -p "$LOG_DIR"

echo "[$(date -Iseconds)] Log persist started. LOG_DIR=$LOG_DIR"

for CONTAINER in $CONTAINERS; do
  LOG_FILE="${LOG_DIR}/${CONTAINER}.log"

  # 后台跟踪容器日志到文件
  # --since 0s 确保只获取新日志
  (
    while true; do
      docker logs -f --since 0s "$CONTAINER" >> "$LOG_FILE" 2>&1
      echo "[$(date -Iseconds)] ${CONTAINER}: log stream disconnected, reconnecting in 5s..."
      sleep 5
    done
  ) &

  echo "[$(date -Iseconds)] Started log capture for ${CONTAINER} -> ${LOG_FILE}"
done

# 设置 logrotate 配置
cat > /etc/logrotate.d/shipguard <<EOF
${LOG_DIR}/*.log {
    daily
    rotate ${MAX_LOG_FILES}
    maxsize ${MAX_LOG_SIZE}
    compress
    delaycompress
    missingok
    notifempty
    copytruncate
}
EOF

echo "[$(date -Iseconds)] Logrotate configured at /etc/logrotate.d/shipguard"

# 保持脚本运行
wait
