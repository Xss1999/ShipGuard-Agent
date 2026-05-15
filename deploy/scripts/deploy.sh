#!/usr/bin/env bash
# =============================================================================
# ShipGuard-Agent 本地 CD 部署脚本
# =============================================================================
# 用途：在无外网访问的 CentOS 7 服务器上执行本地持续交付
#
# 用法：
#   ./deploy.sh full                     完整部署（重建镜像 + 迁移 + 启动）
#   ./deploy.sh quick                    快速部署（仅重启所有服务）
#   ./deploy.sh web [source_tar_path]    仅 Web 增量部署
#   ./deploy.sh rollback                 回滚到上一个镜像版本
#   ./deploy.sh status                   查看部署状态
#
# 可选参数：
#   --env-file <path>      覆盖默认 env 文件 (默认: /opt/shipguard/.env.online)
#   --compose-file <path>  覆盖默认 compose 文件 (默认: deploy/online/docker-compose.online.yml)
#
# 设计约束：
#   - 不走 GitHub Actions / CI 平台（服务器无法访问 github.com）
#   - 不依赖外网（Docker 镜像提前预载）
#   - Web 容器使用增量构建（不删除 .next，避免丢失 Turbopack runtime chunks）
#   - API 使用 tsc 编译（不用 esbuild，避免 NestJS DI 问题）
# =============================================================================

set -euo pipefail

# ---- 颜色定义 ----------------------------------------------------------------
readonly CLR_RESET='\033[0m'
readonly CLR_GREEN='\033[0;32m'
readonly CLR_RED='\033[0;31m'
readonly CLR_YELLOW='\033[0;33m'
readonly CLR_BOLD='\033[1m'
readonly CLR_DIM='\033[2m'

# ---- 默认配置 ----------------------------------------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"

DEFAULT_ENV_FILE="/opt/shipguard/.env.online"
DEFAULT_COMPOSE_FILE="${PROJECT_ROOT}/deploy/online/docker-compose.online.yml"
DEPLOY_LOG="/var/log/shipguard-deploy.log"
HEALTH_TIMEOUT=60
WEB_CONTAINER="shipguard_web"
API_CONTAINER="shipguard_api"
IMAGE_NAME="shipguard_app:online"
IMAGE_PREVIOUS="shipguard_app:online-previous"

# ---- 运行时变量（可被命令行参数覆盖）-----------------------------------------
ENV_FILE="${DEFAULT_ENV_FILE}"
COMPOSE_FILE="${DEFAULT_COMPOSE_FILE}"
COMMAND=""
SOURCE_TAR=""

# ---- 工具函数 ----------------------------------------------------------------

log() {
    local level="$1"; shift
    local msg="$*"
    local timestamp
    timestamp="$(date '+%Y-%m-%d %H:%M:%S')"
    echo -e "${timestamp} [${level}] ${msg}" | tee -a "${DEPLOY_LOG}" >&2
}

info()  { log "INFO"  "$@"; }
warn()  { log "WARN"  "${CLR_YELLOW}$*${CLR_RESET}"; }
error() { log "ERROR" "${CLR_RED}$*${CLR_RESET}"; }
ok()    { echo -e "${CLR_GREEN}✅ $*${CLR_RESET}"; }
fail()  { echo -e "${CLR_RED}❌ $*${CLR_RESET}"; }
warn_mark()  { echo -e "${CLR_YELLOW}⚠️  $*${CLR_RESET}"; }

die() {
    error "FATAL: $*"
    exit 1
}

# 查找 docker-compose 命令（兼容 v1 / v2）
detect_compose_cmd() {
    if command -v docker-compose &>/dev/null; then
        echo "docker-compose"
    elif docker compose version &>/dev/null 2>&1; then
        echo "docker compose"
    else
        die "未找到 docker-compose 或 docker compose 命令"
    fi
}

COMPOSE_CMD="$(detect_compose_cmd)"
readonly COMPOSE_CMD

compose() {
    ${COMPOSE_CMD} -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" "$@"
}

# 记录当前部署事件
deploy_event() {
    local event="$1"; shift
    echo "$(date '+%Y-%m-%d %H:%M:%S') | ${event} | $*" >> "${DEPLOY_LOG}"
}

# ---- 预检 --------------------------------------------------------------------

preflight() {
    info "执行预检..."

    # 检查 docker 守护进程
    if ! docker info &>/dev/null; then
        die "Docker 守护进程未运行或无权限访问；请确认 docker 已启动"
    fi

    # 检查 env file
    if [[ ! -f "${ENV_FILE}" ]]; then
        die "env 文件不存在: ${ENV_FILE}"
    fi

    # 检查 compose file
    if [[ ! -f "${COMPOSE_FILE}" ]]; then
        die "compose 文件不存在: ${COMPOSE_FILE}"
    fi

    # 确保日志目录可写
    local log_dir
    log_dir="$(dirname "${DEPLOY_LOG}")"
    if [[ ! -d "${log_dir}" ]]; then
        mkdir -p "${log_dir}" 2>/dev/null || die "无法创建日志目录: ${log_dir}"
    fi

    ok "预检通过"
}

# ---- 健康检查 ----------------------------------------------------------------

# 轮询 HTTP 端点直到返回 200 或超时
wait_for_http() {
    local url="$1"
    local name="$2"
    local timeout="${3:-${HEALTH_TIMEOUT}}"
    local elapsed=0
    local interval=2

    info "等待 ${name} 就绪 (${url}) ..."
    while [[ ${elapsed} -lt ${timeout} ]]; do
        if curl -sf --max-time 3 "${url}" &>/dev/null; then
            ok "${name} 就绪 (${elapsed}s)"
            return 0
        fi
        sleep "${interval}"
        elapsed=$((elapsed + interval))
        echo -n "." >&2
    done
    echo "" >&2
    fail "${name} 超时 (${timeout}s)"
    return 1
}

# 等待容器状态变为 healthy
wait_for_healthy() {
    local container="$1"
    local name="$2"
    local timeout="${3:-${HEALTH_TIMEOUT}}"
    local elapsed=0
    local interval=3

    info "等待容器 ${name} (${container}) 变为 healthy ..."
    while [[ ${elapsed} -lt ${timeout} ]]; do
        local state
        state="$(docker inspect -f '{{.State.Health.Status}}' "${container}" 2>/dev/null || echo "missing")"
        case "${state}" in
            healthy)
                ok "${name} healthy (${elapsed}s)"
                return 0
                ;;
            starting)
                sleep "${interval}"
                elapsed=$((elapsed + interval))
                echo -n "." >&2
                ;;
            *)
                # 容器可能未启动或未定义 healthcheck
                sleep "${interval}"
                elapsed=$((elapsed + interval))
                echo -n "." >&2
                ;;
        esac
    done
    echo "" >&2
    fail "${name} 未在 ${timeout}s 内变为 healthy"
    return 1
}

# ---- 命令：status ------------------------------------------------------------

cmd_status() {
    echo ""
    echo -e "${CLR_BOLD}========== ShipGuard 部署状态 ==========${CLR_RESET}"
    echo ""

    # 容器状态表
    printf "  %-30s %-15s %s\n" "CONTAINER" "STATUS" "HEALTH"
    printf "  %-30s %-15s %s\n" "---------" "------" "------"

    local containers=(
        shipguard_postgres
        shipguard_redis
        shipguard_api
        shipguard_web
        shipguard_worker
        shipguard_agent_runner
        shipguard_cloudflared
        shipguard_cloudflared_web
    )

    local all_ok=true
    for c in "${containers[@]}"; do
        local status health
        status="$(docker inspect -f '{{.State.Status}}' "${c}" 2>/dev/null || echo "N/A")"
        health="$(docker inspect -f '{{.State.Health.Status}}' "${c}" 2>/dev/null || echo "N/A")"

        local status_color="${CLR_GREEN}"
        [[ "${status}" != "running" ]] && status_color="${CLR_RED}" && all_ok=false

        local health_color="${CLR_GREEN}"
        [[ "${health}" != "healthy" && "${health}" != "N/A" ]] && health_color="${CLR_YELLOW}"

        printf "  %-30s ${status_color}%-15s${CLR_RESET} ${health_color}%s${CLR_RESET}\n" \
            "${c}" "${status}" "${health}"
    done

    echo ""

    # 健康检查端点
    echo -e "${CLR_BOLD}--- 健康检查端点 ---${CLR_RESET}"
    if curl -sf --max-time 3 "http://localhost:3001/healthz" &>/dev/null; then
        ok "API  healthz  http://localhost:3001/healthz"
    else
        fail "API  healthz  http://localhost:3001/healthz"
        all_ok=false
    fi

    if curl -sf --max-time 3 "http://localhost:3002/" &>/dev/null; then
        ok "Web  healthz  http://localhost:3002/  (redirect → auth)"
    else
        fail "Web  healthz  http://localhost:3002/"
        all_ok=false
    fi

    echo ""

    # 最近日志（每个服务最后 5 行）
    echo -e "${CLR_BOLD}--- 最近日志 (tail -5) ---${CLR_RESET}"
    for c in "${containers[@]:0:4}"; do   # 只显示核心 4 个
        echo -e "  ${CLR_DIM}${c}:${CLR_RESET}"
        docker logs --tail 5 "${c}" 2>&1 | sed 's/^/    /' || echo "    (无日志)"
    done

    echo ""
    deploy_event "status" "all_ok=${all_ok}"

    if [[ "${all_ok}" == "true" ]]; then
        ok "所有服务正常"
    else
        warn_mark "部分服务异常，请检查上述输出"
    fi
}

# ---- 命令：full --------------------------------------------------------------

cmd_full() {
    echo ""
    echo -e "${CLR_BOLD}========== ShipGuard 完整部署 ==========${CLR_RESET}"
    echo ""
    deploy_event "full" "开始完整部署"

    # 1. 保存当前镜像用于回滚
    if docker image inspect "${IMAGE_NAME}" &>/dev/null; then
        info "保存当前镜像为回滚版本: ${IMAGE_PREVIOUS}"
        docker tag "${IMAGE_NAME}" "${IMAGE_PREVIOUS}" || warn "无法保存回滚镜像（继续执行）"
    else
        warn "当前没有 shipguard_app:online 镜像，跳过回滚保存"
    fi

    # 2. 优雅停止所有服务（保留容器）
    info "停止所有服务..."
    compose stop || die "停止服务失败"

    # 3. 构建镜像
    info "构建 Docker 镜像 (shipguard_app:online)..."
    compose build --no-cache || die "Docker 镜像构建失败"
    ok "镜像构建完成"

    # 4. 运行数据库迁移
    info "运行数据库迁移..."
    compose run --rm shipguard_migrate || die "数据库迁移失败"
    ok "数据库迁移完成"

    # 5. 启动所有服务
    info "启动所有服务..."
    compose up -d || die "启动服务失败"

    # 6. 等待健康检查
    echo ""
    local health_ok=true
    wait_for_healthy "shipguard_postgres" "Postgres" 60 || health_ok=false
    wait_for_healthy "shipguard_redis"    "Redis"    30 || health_ok=false
    wait_for_healthy "shipguard_api"      "API"      60 || health_ok=false
    wait_for_healthy "shipguard_web"      "Web"      60 || health_ok=false

    # 7. 验证端点
    echo ""
    local verify_ok=true
    wait_for_http "http://localhost:3001/healthz" "API healthz" 30 || verify_ok=false
    wait_for_http "http://localhost:3002/"         "Web home"   30 || verify_ok=false

    echo ""
    deploy_event "full" "health_ok=${health_ok} verify_ok=${verify_ok}"

    if [[ "${health_ok}" == "true" && "${verify_ok}" == "true" ]]; then
        ok "完整部署成功！"
    elif [[ "${health_ok}" == "false" ]]; then
        error "部署完成但健康检查失败，请运行 ./deploy.sh status 排查"
    else
        warn_mark "部署完成但端点验证失败，服务可能仍在启动中"
    fi
}

# ---- 命令：quick -------------------------------------------------------------

cmd_quick() {
    echo ""
    echo -e "${CLR_BOLD}========== ShipGuard 快速重启 ==========${CLR_RESET}"
    echo ""
    deploy_event "quick" "快速重启"

    # 1. 停止所有服务
    info "停止所有服务..."
    compose stop || die "停止服务失败"

    # 2. 启动所有服务
    info "启动所有服务..."
    compose up -d || die "启动服务失败"

    # 3. 等待健康检查
    echo ""
    wait_for_healthy "shipguard_postgres" "Postgres" 60 || true
    wait_for_healthy "shipguard_redis"    "Redis"    30 || true
    wait_for_healthy "shipguard_api"      "API"      60 || true
    wait_for_healthy "shipguard_web"      "Web"      60 || true

    # 4. 验证端点
    echo ""
    wait_for_http "http://localhost:3001/healthz" "API healthz" 30 || true
    wait_for_http "http://localhost:3002/"         "Web home"   30 || true

    echo ""
    ok "快速重启完成"
}

# ---- 命令：web ---------------------------------------------------------------

cmd_web() {
    echo ""
    echo -e "${CLR_BOLD}========== ShipGuard Web 增量部署 ==========${CLR_RESET}"
    echo ""

    # 检查 web 容器是否存在且运行
    if ! docker inspect "${WEB_CONTAINER}" &>/dev/null; then
        die "Web 容器 ${WEB_CONTAINER} 不存在"
    fi

    deploy_event "web" "开始 Web 增量部署 source_tar=${SOURCE_TAR:-none}"

    # 如果提供了源码 tar，则复制到容器并增量构建
    if [[ -n "${SOURCE_TAR}" ]]; then
        if [[ ! -f "${SOURCE_TAR}" ]]; then
            die "源码 tar 文件不存在: ${SOURCE_TAR}"
        fi

        info "复制源码 tar 到 Web 容器..."
        docker cp "${SOURCE_TAR}" "${WEB_CONTAINER}:/tmp/shipguard-source.tar" || die "docker cp 失败"

        info "在容器内解压源码并增量构建..."
        # 注意：不删除 .next 目录（保留 Turbopack runtime chunks）
        docker exec "${WEB_CONTAINER}" bash -c '
            set -euo pipefail
            cd /app

            # 解压源码覆盖已有文件
            tar -xf /tmp/shipguard-source.tar --overwrite 2>/dev/null || tar -xf /tmp/shipguard-source.tar

            # 确保依赖是最新的（增量安装）
            pnpm install --frozen-lockfile --reporter=append-only || true

            # 先构建 shared 包（Web 依赖它）
            echo "[deploy] 构建 @shipguard/shared ..."
            pnpm --filter "@shipguard/shared" build || {
                echo "[deploy] WARN: shared 构建失败，尝试继续..."
            }

            # 增量构建 Web（不删除 .next）
            echo "[deploy] 增量构建 @shipguard/web (保留 .next) ..."
            pnpm --filter "@shipguard/web" build || {
                echo "[deploy] ERROR: Web 构建失败"
                exit 1
            }

            # 清理临时文件
            rm -f /tmp/shipguard-source.tar
            echo "[deploy] Web 增量构建完成"
        ' || die "容器内构建失败"
    else
        info "未提供源码 tar，跳过构建，仅重启 Web 容器"
    fi

    # 重启 Web 容器
    info "重启 Web 容器..."
    compose restart "${WEB_CONTAINER}" || die "重启 ${WEB_CONTAINER} 失败"

    # 等待健康检查
    echo ""
    wait_for_healthy "${WEB_CONTAINER}" "Web" 60 || true
    wait_for_http "http://localhost:3002/" "Web home" 30 || true

    echo ""
    ok "Web 增量部署完成"
}

# ---- 命令：rollback ----------------------------------------------------------

cmd_rollback() {
    echo ""
    echo -e "${CLR_BOLD}========== ShipGuard 回滚 ==========${CLR_RESET}"
    echo ""

    if ! docker image inspect "${IMAGE_PREVIOUS}" &>/dev/null; then
        die "回滚镜像不存在: ${IMAGE_PREVIOUS}（可能未执行过 full 部署）"
    fi

    deploy_event "rollback" "开始回滚至 ${IMAGE_PREVIOUS}"

    # 显示回滚目标
    local prev_digest
    prev_digest="$(docker image inspect -f '{{.Id}}' "${IMAGE_PREVIOUS}" 2>/dev/null || echo "unknown")"
    info "回滚至镜像: ${IMAGE_PREVIOUS} (${prev_digest})"

    # 1. 停止所有服务
    info "停止所有服务..."
    compose stop || die "停止服务失败"

    # 2. 重新标记镜像
    info "切换镜像标签: ${IMAGE_PREVIOUS} → ${IMAGE_NAME}"
    docker tag "${IMAGE_PREVIOUS}" "${IMAGE_NAME}" || die "镜像重新标记失败"

    # 3. 运行数据库迁移（如果 schema 有变化，回滚后可能需要）
    info "运行数据库迁移（确保 schema 兼容）..."
    compose run --rm shipguard_migrate || warn "数据库迁移失败（如果 schema 不兼容请手动处理）"

    # 4. 启动所有服务
    info "启动所有服务..."
    compose up -d || die "启动服务失败"

    # 5. 等待健康检查
    echo ""
    wait_for_healthy "shipguard_postgres" "Postgres" 60 || true
    wait_for_healthy "shipguard_redis"    "Redis"    30 || true
    wait_for_healthy "shipguard_api"      "API"      60 || true
    wait_for_healthy "shipguard_web"      "Web"      60 || true

    # 6. 验证端点
    echo ""
    wait_for_http "http://localhost:3001/healthz" "API healthz" 30 || true
    wait_for_http "http://localhost:3002/"         "Web home"   30 || true

    echo ""
    deploy_event "rollback" "回滚完成"
    ok "回滚完成（镜像: ${IMAGE_PREVIOUS})"
}

# ---- 帮助信息 ----------------------------------------------------------------

cmd_help() {
    cat <<'EOF'

ShipGuard-Agent 本地 CD 部署脚本
==================================

用法:  ./deploy.sh <command> [options]

命令:
  full                    完整部署（重建镜像 → 迁移 → 启动 → 验证）
  quick                   快速部署（仅重启服务，不重建镜像）
  web [source_tar_path]   仅 Web 增量部署（可选：提供源码 tar 进行增量构建）
  rollback                回滚到上一个镜像版本 (shipguard_app:online-previous)
  status                  查看所有容器状态和健康检查结果

可选参数:
  --env-file <path>       覆盖默认 env 文件
                          默认: /opt/shipguard/.env.online
  --compose-file <path>   覆盖默认 compose 文件
                          默认: deploy/online/docker-compose.online.yml

示例:
  ./deploy.sh full
  ./deploy.sh quick
  ./deploy.sh web ./dist/source.tar.gz
  ./deploy.sh rollback
  ./deploy.sh status
  ./deploy.sh full --env-file /opt/shipguard/.env.staging

日志:
  所有操作日志写入: /var/log/shipguard-deploy.log

EOF
}

# ---- 参数解析 ----------------------------------------------------------------

parse_args() {
    while [[ $# -gt 0 ]]; do
        case "$1" in
            full|quick|rollback|status|help)
                COMMAND="$1"
                shift
                ;;
            web)
                COMMAND="web"
                shift
                # 检查下一个参数是否是 tar 路径（不以 -- 开头）
                if [[ $# -gt 0 && ! "$1" =~ ^-- ]]; then
                    SOURCE_TAR="$1"
                    shift
                fi
                ;;
            --env-file)
                shift
                if [[ $# -eq 0 ]]; then
                    die "--env-file 需要跟一个路径参数"
                fi
                ENV_FILE="$1"
                shift
                ;;
            --compose-file)
                shift
                if [[ $# -eq 0 ]]; then
                    die "--compose-file 需要跟一个路径参数"
                fi
                COMPOSE_FILE="$1"
                shift
                ;;
            -h|--help)
                COMMAND="help"
                shift
                ;;
            *)
                die "未知参数: $1（使用 --help 查看帮助）"
                ;;
        esac
    done

    if [[ -z "${COMMAND}" ]]; then
        cmd_help
        exit 0
    fi
}

# ---- 主入口 ------------------------------------------------------------------

main() {
    parse_args "$@"

    # 确保日志文件存在
    touch "${DEPLOY_LOG}" 2>/dev/null || {
        echo "WARN: 无法写入日志文件 ${DEPLOY_LOG}，日志仅输出到终端" >&2
    }

    deploy_event "start" "command=${COMMAND} env_file=${ENV_FILE} compose_file=${COMPOSE_FILE}"

    case "${COMMAND}" in
        full)
            preflight
            cmd_full
            ;;
        quick)
            preflight
            cmd_quick
            ;;
        web)
            preflight
            cmd_web
            ;;
        rollback)
            preflight
            cmd_rollback
            ;;
        status)
            cmd_status
            ;;
        help)
            cmd_help
            ;;
        *)
            die "未知命令: ${COMMAND}"
            ;;
    esac

    deploy_event "end" "command=${COMMAND} exit_code=0"
    echo ""
}

main "$@"
