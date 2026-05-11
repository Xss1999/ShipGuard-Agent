# DevOps 与部署

## 1. P0 部署目标

P0 部署应简单、可靠、可观测。

建议优先使用托管服务，避免过早自建复杂基础设施。

## 2. 推荐架构

- API service；
- worker service；
- PostgreSQL；
- Redis / queue；
- object storage optional；
- logging；
- metrics；
- secrets manager。

## 3. 环境

```text
development
staging
production
```

## 4. CI/CD

Pipeline：

```text
lint
unit test
type check
integration test
build image
migration check
deploy staging
smoke test
manual approval
deploy production
```

## 5. Secrets

必须使用 secrets manager。

敏感项：

- GitHub App private key；
- webhook secret；
- database URL；
- LLM API key；
- session secret；
- OAuth client secret。

不得写入日志。

## 6. Database Migration

要求：

- migration versioned；
- rollback strategy；
- staging first；
- backup before production migration；
- schema changes reviewed。

## 7. Worker Scaling

Analysis worker 可水平扩展。

控制：

- max concurrent jobs；
- per repo rate limit；
- model cost budget；
- GitHub API rate limit handling。

## 8. Rate Limits

需要处理：

- GitHub API rate limit；
- LLM provider rate limit；
- internal API rate limit；
- webhook burst。

## 9. Deployment Safety

- health check；
- readiness check；
- graceful shutdown；
- queue draining；
- rollback；
- feature flags for new analysis pipeline。

## 10. P0 Runbook

见 `29_OBSERVABILITY_RUNBOOK.md`。
