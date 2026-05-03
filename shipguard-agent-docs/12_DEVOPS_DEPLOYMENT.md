# DevOps、部署与运维设计

## 1. 部署目标

ShipGuard 需要支持快速迭代和稳定分析任务，部署目标包括：

- staging / production 环境隔离；
- 后端、前端、worker 可独立扩缩容；
- webhook 高可靠接收；
- 分析任务可重试；
- LLM 调用可观测；
- 支持后续企业私有化部署。

## 2. 推荐基础设施

MVP 可采用：

- Docker；
- Kubernetes 或 Render / Fly.io / Railway / ECS；
- PostgreSQL；
- Redis；
- Object storage 可选；
- Sentry；
- OpenTelemetry；
- Grafana / Prometheus。

## 3. 服务划分

```text
shipguard-web        # Next.js minimal report detail, later dashboard
shipguard-api        # REST API + webhook API
shipguard-worker     # analysis workers
shipguard-scheduler  # scheduled jobs
postgres             # primary DB
redis                # queue/cache
```

## 4. 环境划分

### 4.1 local

用于开发：

- docker-compose；
- local PostgreSQL；
- local Redis；
- webhook 通过 ngrok / cloudflared；
- 使用测试 GitHub App。

### 4.2 staging

用于集成测试：

- 独立 GitHub App；
- 独立 DB；
- 独立模型 key；
- 使用测试 repo；
- 可接真实试点但需标记。

### 4.3 production

用于正式客户：

- 生产 GitHub App；
- 加密 secrets；
- 自动备份；
- 监控告警；
- 严格权限。

## 5. 配置项

示例 `.env`：

```env
NODE_ENV=production
DATABASE_URL=postgres://...
REDIS_URL=redis://...
GITHUB_APP_ID=...
GITHUB_PRIVATE_KEY=...
GITHUB_WEBHOOK_SECRET=...
SESSION_SECRET=...
LLM_PROVIDER=openai
LLM_API_KEY=...
DEFAULT_MODEL=...
SENTRY_DSN=...
REPORT_CONTEXT_RETENTION_DAYS=30
```

敏感配置必须放入 secret manager。

## 6. CI/CD 流程

```mermaid
flowchart TD
    A[Push to main] --> B[Install Dependencies]
    B --> C[Lint]
    C --> D[Unit Tests]
    D --> E[Integration Tests]
    E --> F[Build Docker Images]
    F --> G[Run DB Migration Check]
    G --> H[Deploy to Staging]
    H --> I[Smoke Test]
    I --> J[Manual Approval]
    J --> K[Deploy to Production]
```

## 7. 数据库迁移

规则：

- 使用 migration tool；
- 每个 migration PR 必须包含 rollback plan；
- staging 先跑；
- production 迁移前备份；
- 大表变更采用 expand-contract 模式。

Expand-contract 示例：

1. 添加 nullable 新字段；
2. 代码同时支持旧字段和新字段；
3. 后台 backfill；
4. 切换读取新字段；
5. 删除旧字段。

## 8. Worker 扩缩容

Worker 类型：

- webhook event processor；
- PR analysis worker；
- repository indexer；
- report publisher；
- evaluation worker。

扩缩容指标：

- queue depth；
- job latency；
- CPU；
- memory；
- LLM rate limit；
- GitHub API rate limit。

## 9. 任务重试策略

| 错误类型 | 策略 |
|---|---|
| GitHub API 5xx | 指数退避重试 |
| GitHub rate limit | 延迟到 reset 后重试 |
| LLM 5xx | 重试 + fallback model |
| JSON schema invalid | repair + retry |
| 权限不足 | 不重试，标记 failed |
| repo deleted | 不重试，禁用 repo |
| stale head_sha | 取消旧 job，不发布 check |

## 10. 可观测性

### 10.1 Metrics

- `webhook_events_total`；
- `webhook_signature_failures_total`；
- `analysis_jobs_total`；
- `analysis_job_duration_seconds`；
- `analysis_job_failures_total`；
- `analysis_jobs_cancelled_total`；
- `llm_requests_total`；
- `llm_tokens_total`；
- `llm_cost_usd_total`；
- `github_api_requests_total`；
- `github_api_rate_limit_remaining`；
- `check_run_publish_failures_total`；
- `check_run_publish_retries_total`；
- `stale_check_publish_prevented_total`。

### 10.2 Logs

日志字段：

```json
{
  "request_id": "req_123",
  "organization_id": "org_123",
  "repository_id": "repo_123",
  "job_id": "job_123",
  "head_sha": "abc123",
  "level": "info",
  "message": "analysis job completed",
  "duration_ms": 120000
}
```

### 10.3 Traces

Trace span：

- webhook receive；
- enqueue job；
- fetch PR；
- build context；
- static analysis；
- LLM call；
- rule engine；
- report generation；
- publish check。
- persist check_run status。

## 11. 告警策略

P0 告警：

- webhook 5xx > 5%；
- analysis job failure > 20%；
- production DB unavailable；
- GitHub Check 发布失败 > 30%；
- stale head_sha 发布防护失效 > 0；
- 多租户权限异常。

P1 告警：

- LLM provider error > 20%；
- queue latency > 10 分钟；
- GitHub rate limit exhausted；
- report generation latency > 15 分钟。

## 12. 备份与恢复

- PostgreSQL 每日备份；
- 生产备份保留 30 天；
- 每季度恢复演练；
- migration 前手动备份；
- Redis 队列任务可从 DB 状态恢复。

## 13. 回滚策略

### 13.1 应用回滚

- 保留最近 5 个镜像；
- 部署失败自动回滚；
- health check 必须通过；
- rollback 后重新运行 smoke test。

### 13.2 数据库回滚

- 小变更使用 down migration；
- 大变更使用 expand-contract，避免直接 rollback；
- 数据破坏性变更需要恢复备份。

## 14. 本地开发 docker-compose 示例

```yaml
version: '3.8'
services:
  postgres:
    image: postgres:16
    environment:
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: shipguard
    ports:
      - "5432:5432"
  redis:
    image: redis:7
    ports:
      - "6379:6379"
  api:
    build: .
    command: npm run dev:api
    env_file: .env.local
    depends_on:
      - postgres
      - redis
    ports:
      - "3001:3001"
  web:
    build: .
    command: npm run dev:web
    env_file: .env.local
    ports:
      - "3000:3000"
```

## 15. 私有化部署准备

Enterprise 版本需要支持：

- Helm chart；
- air-gapped 模式；
- 自带 PostgreSQL；
- 自带 Redis；
- 自带 LLM provider；
- 禁止外部网络；
- 本地日志和审计；
- 离线 license。
