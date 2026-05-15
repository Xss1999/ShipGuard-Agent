# ShipGuard-Agent

<p align="right">
  <a href="./README.md">English</a>
</p>

<p align="center">
  <strong>AI 驱动的 GitHub PR 信任审查系统</strong><br>
  自动分析拉取请求，生成 DeepSeek 驱动的安全审查报告，并通过 GitHub Checks 发布结果
</p>

---

## 目录

- [项目概览](#项目概览)
- [架构总览](#架构总览)
- [核心数据流](#核心数据流)
- [技术栈](#技术栈)
- [项目结构](#项目结构)
- [核心功能](#核心功能)
- [数据模型](#数据模型)
- [部署架构](#部署架构)
- [监控告警](#监控告警)
- [CI/CD](#cicd)
- [本地开发](#本地开发)
- [环境变量](#环境变量)
- [API 接口](#api-接口)
- [许可证](#许可证)

---

## 项目概览

ShipGuard-Agent 是一个基于 GitHub App 的 **PR 智能审查平台**，提供以下核心能力：

- **PR 自动审查** — 接收 GitHub Webhook，自动收集 PR 上下文（diff、文件、CI 状态），调用 DeepSeek LLM 生成安全分析报告
- **GitHub Checks 集成** — 审查结果以 GitHub Check Run 形式直接展示在 PR 页面
- **报告详情页** — 完整的分析报告 UI：风险摘要、发现列表、证据包、ChangeGraph Lite、反馈提交
- **自动合并** — 8 步安全检查（风险等级 → CI 状态 → Findings → 文件路径 → 文件量 → 测试 → 策略 → 冷却窗口）
- **Policy-as-Code** — 策略引擎支持 DSL 条件语法，内置策略模板
- **交付工作流** — 完整的交付编排：计划生成 → 风险评估 → Agent 实现 → 测试生成 → PR 创建 → 人工审查 → 合并 → 发布门禁
- **企业治理** — SSO (SAML/OIDC)、自定义 RBAC、合规报告 (SOC2/ISO27001)、BYO LLM
- **外部 Agent** — 通过 OpenCode CLI 或 DeepSeek API 执行自动修复、测试生成、Bug 修复

---

## 架构总览

![ShipGuard-Agent 架构总览](./docs/assets/shipguard-architecture.png)

```
                         ┌─────────────────────────────────────────┐
                         │            GitHub Platform              │
                         │  Webhooks │ Checks │ PRs │ Issues       │
                         └──────┬─────────────┬────────────────────┘
                                │             │
                    Webhook     ▼             │  Merge/Status API
                   (HMAC)  ┌────────┐         │
                           │  API   │◄────────┘
                           │ (3001) │
                           └───┬────┘
                               │
                    ┌──────────┼──────────┐
                    │          │          │
                    ▼          ▼          ▼
              ┌──────────┐ ┌────────┐ ┌─────────────┐
              │  Worker  │ │  Web   │ │ Agent-Runner │
              │  (3010)  │ │ (3002) │ │   (3011)    │
              └────┬─────┘ └───┬────┘ └──────┬──────┘
                   │            │             │
                   ▼            ▼             ▼
              ┌─────────┐ ┌─────────┐  ┌───────────┐
              │ DeepSeek│ │ 用户浏览器│  │ OpenCode  │
              │   LLM   │ └─────────┘  │    CLI    │
              └─────────┘              └───────────┘
                   │
              ┌────┴────┐
              │PG + Redis│
              │ (共享存储) │
              └─────────┘
```

---

## 核心数据流

![ShipGuard-Agent 核心数据流](./docs/assets/shipguard-core-data-flow.png)

---

## 技术栈

| 层级 | 技术 | 版本 |
|------|------|------|
| **语言** | TypeScript | 5.9.3 (ES2022) |
| **运行时** | Node.js | 24 (Alpine) |
| **API 框架** | NestJS + Express | 11.1 / 5.2 |
| **前端框架** | Next.js + React | 16.2 / 19.2 |
| **ORM** | Prisma | 7.8.0 |
| **数据库** | PostgreSQL | 16 |
| **消息队列** | BullMQ (Redis) | 5.66.0 / 7 |
| **LLM** | DeepSeek API | deepseek-v4-flash |
| **包管理** | pnpm (monorepo) | 10.33.2 |
| **容器** | Docker Compose | — |
| **监控** | Prometheus + Grafana | — |
| **隧道** | Cloudflare Tunnel | — |

---

## 项目结构

```
ShipGuard-Agent/
├── apps/
│   ├── api/                  # NestJS API 网关 + Webhook 接收器
│   ├── web/                  # Next.js 前端 (App Router)
│   ├── worker/               # BullMQ 分析工作进程
│   └── agent-runner/         # 外部 Agent 编排器
├── packages/
│   └── shared/               # 共享类型、枚举、常量
├── prisma/                   # Prisma Schema (40+ 模型)
├── deploy/
│   ├── online/               # 生产 Dockerfile + Compose
│   ├── monitoring/           # Prometheus + Grafana 配置
│   └── scripts/              # 部署脚本 + 入口点
├── scripts/                  # 开发/运维脚本
├── docs/                     # 文档
└── .github/workflows/        # CI + CD GitHub Actions
```

### 四大应用

| 应用 | 包名 | 端口 | 职责 |
|------|------|------|------|
| **API** | `@shipguard/api` | 3001 | GitHub Webhook 接收 + REST API 网关 (14+ 控制器) |
| **Web** | `@shipguard/web` | 3002 | GitHub OAuth 认证 + 报告详情 + 25 个仪表盘页面 |
| **Worker** | `@shipguard/worker` | 3010 | BullMQ 消费者：PR 上下文收集、LLM 分析、GitHub Checks 发布 |
| **Agent Runner** | `@shipguard/agent-runner` | 3011 | 外部 Agent 编排：自动修复、测试生成、Bug 修复 |

---

## 核心功能

### PR 分析流水线

```
GitHub Webhook → API → BullMQ 队列 → Worker
                                      ├── 1. PR 上下文提取 (diff, files, checks)
                                      ├── 2. 安全扫描 (提示注入/密钥检测)
                                      ├── 3. DeepSeek LLM 分析
                                      ├── 4. 生成分析报告 (findings + evidence)
                                      └── 5. 发布 GitHub Check Run
```

### 模块总览

| 模块 | 说明 |
|------|------|
| **Webhooks** | GitHub/Jira/Linear Webhook 接收与 HMAC 签名验证 |
| **Intelligence** | 组织级工程仪表盘：风险热力图、AI 代码影响、Review 压力、健康评分 |
| **Policy Engine** | Policy-as-Code DSL 引擎，支持条件表达式和策略模板 |
| **Auto Merge** | 8 步安全检查 + 冷却窗口，自动合入低风险 PR |
| **Delivery Workflow** | 自治工作流编排：12 步完整交付流水线 |
| **Delivery Graph** | 仓库级交付拓扑图 (DAG)，支持 5 种依赖清单格式 |
| **Autopilot** | 自动推进引擎、回滚控制器、多环境推进、异常检测 |
| **Enterprise** | SSO (SAML/OIDC)、自定义 RBAC、合规报告 (SOC2/ISO27001)、BYO LLM |
| **Releases** | 发布生命周期管理：风险分析、Rollout/Rollback/Monitoring Plans |
| **Bug-to-Fix** | Sentry 错误 → 自动修复流水线 → Draft PR |
| **Tech Debt Radar** | 从分析报告计算技术债热点 |
| **Refactor Planner** | AI 辅助重构规划：阶段拆分、风险路径、兼容边界 |
| **Commands** | `@shipguard re-analyze|status|explain|pause|resume` GitHub 评论命令 |
| **Memory Crystallizer** | 从审查反馈自动生成团队记忆 (风险路径/偏好/测试/Owner) |

### 安全层

- **三层守卫**：RateLimitGuard → InternalApiGuard → RbacGuard
- **HMAC 签名验证**：GitHub Webhook 使用 `X-Hub-Signature-256` (timingSafeEqual)
- **Jira Webhook 鉴权**：独立的 provider 签名验证
- **环境变量启动校验**：Zod schema 验证所有必需的 env vars
- **连接池**：`connection_limit=5&pool_timeout=10` 防止连接泄漏
- **优雅关闭**：`enableShutdownHooks()` 确保连接正确释放

### 前端 (25 个页面)

| 路由 | 页面 |
|------|------|
| `/dashboard` | 仪表盘首页 — 组织/仓库列表、PR 表格 |
| `/dashboard/analytics` | 分析仪表盘 — 风险分布、价值报告 |
| `/dashboard/reports` | 报告列表 — 筛选、排序、游标分页 |
| `/dashboard/intelligence` | 情报仪表盘 — 健康评分、子指标 |
| `/dashboard/policies` | 安全策略 — CRUD + 条件编辑 |
| `/dashboard/delivery-graph` | 交付图 — DAG 可视化、节点详情 |
| `/dashboard/auto-merge` | 自动合入配置 |
| `/dashboard/delivery-workflows` | 交付工作流定义 |
| `/dashboard/autopilot` | 自动驾驶仪表盘 + 审批管理 + 交付分析 |
| `/dashboard/releases` | 发布管理 |
| `/dashboard/rules` | 团队规则编辑器 |
| `/dashboard/memories` | 团队记忆管理 |
| `/dashboard/enterprise` | 企业设置 — SSO/RBAC/LLM 配置 |
| `/dashboard/agent-tasks` | Agent 任务追踪 |
| `/dashboard/audit-logs` | 审计日志 |
| `/dashboard/tech-debt` | 技术债务扫描 |
| `/dashboard/dependencies` | 依赖扫描 |
| `/dashboard/bug-to-fix` | Bug 修复追踪 |
| `/dashboard/plans/[planId]` | 工程计划详情 |
| `/reports/[reportId]` | 分析报告详情 — 完整分析视图 |

**UI 特性**：错误边界 (root + dashboard)、骨架屏加载状态、表单验证、无障碍支持 (ARIA)、响应式布局 (760px 断点)

---

## 数据模型

Prisma Schema 包含 **40+ 模型**，核心域：

- **组织域**：`Organization` → `User` (通过 `OrganizationMember`) — 多租户
- **GitHub 集成**：`GithubInstallation`、`WebhookEvent`、`GithubCheckRun`
- **分析流水线**：`AnalysisJob` → `PullRequestContext` → `AnalysisReport` → `ReportFeedback` / `FindingFeedback`
- **Agent 执行**：`ExternalAgent` → `AgentTask` → `AgentPatch` + `AgentActionLog`
- **交付 OS**：`DeliveryNode` → `DeliveryEdge` (有向图)、`DeliveryWorkflow` → `WorkflowStepExecution`
- **发布管理**：`Release` → `ReleaseReport`、`RolloutPlan`、`RollbackPlan`、`MonitoringPlan`
- **策略引擎**：`Policy` + `PolicyRule`、`AutoMergeConfig` → `AutoMergeLog`
- **企业治理**：`SSOConfig`、`CustomRole` → `RoleAssignment`、`ComplianceReport`
- **知识管理**：`TeamMemory` → `TeamMemoryVersion`、`Rule` → `RuleVersion`
- **运维**：`AuditLog`、`EngineeringPlan`、`DebtRadarSnapshot`

---

## 部署架构

### 生产环境 (11 个容器)

| 服务 | 容器名 | 端口 | 资源限制 | 说明 |
|------|--------|------|---------|------|
| PostgreSQL 16 | `shipguard_postgres` | 55432 | 256M | 主数据库 |
| Redis 7 | `shipguard_redis` | 56379 | — | 队列 + 缓存 (AOF) |
| API | `shipguard_api` | **3001** | 512M | NestJS API |
| Worker | `shipguard_worker` | 3010 (内部) | 512M | 分析工作进程 |
| Agent Runner | `shipguard_agent_runner` | 3011 (内部) | 1024M | 外部 Agent |
| Web | `shipguard_web` | **3002** | 512M | Next.js 前端 |
| Cloudflared (API) | `shipguard_cloudflared` | — | 64M | API Webhook 隧道 |
| Cloudflared (Web) | `shipguard_cloudflared_web` | — | 64M | Web 访问隧道 |
| Prometheus | `shipguard_prometheus` | 9090 (内部) | 256M | 指标采集 |
| Grafana | `shipguard_grafana` | **3003** | 256M | 可视化面板 |

### 快速部署

```bash
# 生产环境
cp deploy/online/env.online.example /opt/shipguard/.env.online
# 编辑 .env.online 填入实际配置
docker compose -f deploy/online/docker-compose.online.yml up -d

# 或使用部署脚本 (离线服务器)
bash deploy/scripts/deploy.sh full
```

---

## 监控告警

### Prometheus 抓取目标

| Target | 端点 | 间隔 |
|--------|------|------|
| API | `shipguard_api:3001/metrics` | 15s |
| Worker | `shipguard_worker:3010/metrics` | 15s |
| Agent Runner | `shipguard_agent_runner:3011/metrics` | 15s |

### Grafana 预置仪表盘

**ShipGuard API Dashboard** 包含：
- API 状态仪表 (gauge)
- HTTP 请求总数 (stat)
- 内存使用时序 (heap_used / RSS)
- 队列深度时序 (analysis / plan_analysis / agent_task)
- CPU 使用率时序

访问：`http://<server>:3003`（匿名只读）

---

## CI/CD

### GitHub Actions

| 工作流 | 触发条件 | 步骤 |
|--------|---------|------|
| **CI** | push/PR 到 `main`/`dev` | Lint → TypeCheck → Test → Build (4 个并行 job) |
| **CD** | push 到 `main` | SSH → git pull → pnpm build → docker compose up → smoke test |

### 本地部署脚本

```bash
bash deploy/scripts/deploy.sh full      # 完整部署（构建镜像 + 迁移 + 启动）
bash deploy/scripts/deploy.sh quick     # 快速重启（不重建镜像）
bash deploy/scripts/deploy.sh web [tar] # Web 增量部署
bash deploy/scripts/deploy.sh rollback  # 回滚到前一个镜像
bash deploy/scripts/deploy.sh status    # 查看所有服务状态
```

---

## 本地开发

### 前置条件

- Node.js 24+
- pnpm 10.33.2+
- Docker (用于 PostgreSQL + Redis)

### 启动步骤

```bash
# 1. 安装依赖
pnpm install

# 2. 启动中间件
docker compose up -d shipguard_postgres shipguard_redis

# 3. 配置环境变量
cp .env.example .env.local
# 编辑 .env.local 填入实际配置

# 4. 生成 Prisma Client
pnpm prisma:generate

# 5. 启动开发服务
pnpm dev:api       # API (http://localhost:3001)
pnpm dev:web       # Web (http://localhost:3000)
pnpm dev:worker    # Worker
```

### 常用命令

```bash
pnpm test          # 运行测试
pnpm lint          # 代码检查
pnpm build         # 构建所有应用
pnpm typecheck     # 类型检查
```

---

## 环境变量

| 变量 | 必需 | 说明 |
|------|------|------|
| `DATABASE_URL` | ✅ | PostgreSQL 连接字符串 |
| `REDIS_URL` | ✅ | Redis 连接字符串 |
| `DEEPSEEK_API_KEY` | ✅ | DeepSeek LLM API Key |
| `GITHUB_APP_ID` | ✅ | GitHub App ID |
| `GITHUB_APP_PRIVATE_KEY` | ✅ | GitHub App 私钥 |
| `GITHUB_APP_TOKEN` | ✅ | GitHub App Token |
| `SESSION_SECRET` | ✅ | Web 会话签名密钥 |
| `SHIPGUARD_ENCRYPTION_KEY` | ✅ | AES-256-GCM 加密密钥 |
| `SHIPGUARD_INTERNAL_TOKEN` | ✅ | API 内部认证 Token |
| `SHIPGUARD_ENCRYPTION_SALT` | ✅ | 加密 Salt |
| `SHIPGUARD_API_CORS_ORIGINS` | ❌ | CORS 允许的来源 (逗号分隔) |
| `JIRA_INSTANCE_URL` | ❌ | Jira Cloud 实例 URL |
| `JIRA_USER_EMAIL` | ❌ | Jira API 邮箱 |
| `JIRA_API_TOKEN` | ❌ | Jira API Token |
| `LINEAR_API_KEY` | ❌ | Linear API Key |
| `SLACK_WEBHOOK_URL` | ❌ | Slack Webhook URL |
| `SENTRY_DSN` | ❌ | Sentry DSN |
| `PROMETHEUS_URL` | ❌ | Prometheus URL |
| `GRAFANA_ADMIN_PASSWORD` | ❌ | Grafana 管理员密码 (生产) |

完整列表见 `.env.example` 和 `deploy/online/env.online.example`。

---

## API 接口

### Webhook

| 方法 | 路径 | 认证 | 说明 |
|------|------|------|------|
| POST | `/webhooks/github` | HMAC 签名 | GitHub Webhook 接收 |
| POST | `/webhooks/jira` | Provider 签名 | Jira Webhook 接收 |

### 核心 API

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/healthz` | 健康检查 (公开) |
| GET | `/metrics` | Prometheus 指标 |
| GET | `/api/v1/organizations` | 组织列表 |
| GET | `/api/v1/orgs/{org_id}/repositories` | 仓库列表 |
| GET/PATCH | `/api/v1/repositories/{repo_id}/settings` | 仓库设置 |
| GET | `/api/v1/repositories/{repo_id}/rules` | 审查规则 |
| GET | `/api/v1/repositories/{repo_id}/pull-requests` | PR 列表 |
| POST | `/api/v1/pull-requests/{pr_id}/analysis-jobs` | 触发分析 |
| GET | `/api/v1/analysis-jobs/{job_id}/report` | 分析报告 |
| GET | `/api/v1/reports/{report_id}` | 报告详情 |
| GET | `/api/v1/ops/alpha-metrics` | Alpha 指标 |

所有 `/api/v1/**` 路由需要 `X-ShipGuard-Internal-Token` 请求头。

---

## 外部集成

| 集成 | 用途 | 配置 |
|------|------|------|
| **GitHub REST API** | Webhook、Merge、Status、PR Files | `GITHUB_APP_*` |
| **Jira Cloud REST v3** | Issue 读取、评论 | `JIRA_*` |
| **Linear GraphQL API** | Issue 读取、评论 | `LINEAR_API_KEY` |
| **DeepSeek LLM** | PR 分析、代码审查 | `DEEPSEEK_API_KEY` |
| **OpenCode CLI** | 外部 Agent 执行 | `OPENCODE_*` |
| **Sentry** | 错误上报 | `SENTRY_DSN` |
| **Slack** | 通知推送 | `SLACK_WEBHOOK_URL` |
| **LaunchDarkly** | 功能开关 | DB 配置 |
| **OIDC/SAML** | 企业 SSO | DB 配置 |

---

## 许可证

本项目基于 [MIT 协议](./LICENSE) 开源。
