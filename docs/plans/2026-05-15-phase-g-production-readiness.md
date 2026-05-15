# Phase G — 生产就绪与质量提升

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 ShipGuard-Agent 从功能完整的原型提升到生产就绪状态——修复部署阻断问题、补齐测试覆盖、建立 CD 流水线、完善监控体系。

**Architecture:** 以 Phase F 完成的 34/34 路线图任务为基础，聚焦四个维度：部署可靠性（修复循环依赖 + 完整镜像重建）、测试质量（覆盖率 20%→50%）、持续交付（CD 流水线）、可观测性（监控告警）。

**Tech Stack:** NestJS 11, Next.js 16, React 19, Prisma 7, BullMQ, PostgreSQL, Redis, Docker Compose, GitHub Actions

---

## 当前状态

### 已完成 ✅
- Phase A-E (T01-T34) 全部完成
- Phase F (F01-F34) 全部完成并推送
- 53 张 Prisma 表, 279+ API 端点, 18 个前端页面
- 服务器部署运行中: API(3001) + Web(3002) + Worker + Agent-Runner + Postgres + Redis
- healthz/detail: API ✅, DB ✅, Redis ✅

### 阻断问题 🔴
1. **app.module.ts 循环依赖** — 当前容器运行旧版 app.module.js（不含 Autopilot），新版 app.module.js 启动时 NestJS 报 CircularDependencyException
2. **version 字段返回 "unknown"** — package.json version 未被读取
3. **Agent-Runner / Worker 无健康检查端点**

### 质量差距 🟡
4. **测试覆盖率 ~20%** — API ~16%, Worker ~33%, Agent-Runner ~9%
5. **无 CD 流水线** — 所有部署为手动操作
6. **无生产监控** — 无 Prometheus metrics 暴露, 无告警
7. **无集成测试** — 仅有单元测试, 无端到端验证

---

## Wave 1: 修复部署阻断（最高优先级）

> **目标**: 让所有模块（包括 Autopilot）在同一个容器内正常启动
> **预计工作量**: M (2-3 天)
> **依赖**: 无

### G01: 修复 app.module.ts 循环依赖

**问题**: `dist/app.module.js` 启动时 NestJS 报 CircularDependencyException。根因是 AppModule 直接注册了 80+ 个 provider, 其中存在双向依赖（如 MetricsStore ↔ HttpMetricsInterceptor）。

**实现**:

1. **分析循环依赖路径**:
   - 在本地运行 `npx nest start` 查看完整错误堆栈
   - 使用 `@nestjs/core` 的 `forwardRef()` 包装双向依赖的模块
   - 将大型 AppModule 拆分为功能子模块

2. **模块拆分策略**:
   - `AutopilotModule` 已存在（包含 autopilot 子目录下所有 controller/service）
   - 新建 `ObservabilityModule` — 包含 MetricsStore + HttpMetricsInterceptor + PrometheusClient + SentryClient + ObservabilityService
   - 新建 `WorkflowModule` — 包含 WorkflowEngineService + 所有 step handlers
   - 新建 `IntelligenceModule` — 包含 IntelligenceService + IntelligenceController
   - 新建 `EnterpriseModule` — 包含 SSO/RBAC/LLM/Compliance 服务
   - 新建 `IntegrationModule` — 包含 GitHub/Jira/Linear source providers + webhooks
   - `AppModule` 仅注册子模块（imports），不直接注册 provider

3. **验证**:
   - `npx nest build api` 编译成功
   - `node apps/api/dist/main.js` 启动无错误
   - 访问 `/healthz/detail` 返回所有模块状态

**涉及文件**:
- 修改: `apps/api/src/app.module.ts` — 拆分为子模块导入
- 新建: `apps/api/src/observability/observability.module.ts`
- 新建: `apps/api/src/intelligence/intelligence.module.ts`
- 新建: `apps/api/src/enterprise/enterprise.module.ts`
- 新建: `apps/api/src/integrations/integrations.module.ts`
- 新建: `apps/api/src/delivery-workflow/workflow.module.ts`
- 修改: `apps/api/src/autopilot/autopilot.module.ts` — 确保自包含

**验收**: `npx nest start` 启动成功，所有 279+ 端点可访问，Autopilot 端点返回正确响应

### G02: 修复 version 字段 + 完善健康检查

**问题**: `/healthz/detail` 返回 `"version": "unknown"`

**实现**:

1. 在 `health.controller.ts` 中读取 package.json version:
   ```typescript
   import { version } from '../package.json';
   // 或使用 process.env.npm_package_version
   ```
2. Worker 和 Agent-Runner 各添加 `/healthz` 端点:
   - Worker: 在 `apps/worker/src/main.ts` 添加 NestJS health module 或简单的 HTTP 端点
   - Agent-Runner: 同理

3. Docker healthcheck 配置:
   ```yaml
   healthcheck:
     test: ["CMD", "node", "-e", "fetch('http://localhost:3001/healthz').then(r=>r.json()).then(d=>{if(d.data?.status!=='ok')process.exit(1)})"]
     interval: 30s
     timeout: 10s
     retries: 3
   ```

**涉及文件**:
- 修改: `apps/api/src/health.controller.ts`
- 修改: `apps/worker/src/main.ts`
- 修改: `apps/agent-runner/src/main.ts`
- 修改: `deploy/online/docker-compose.online.yml`

**验收**: `/healthz/detail` 返回正确版本号；`docker ps` 显示所有容器 healthy

### G03: 重建 Docker 镜像并完整部署验证

**问题**: 当前容器镜像是旧版代码，手动打补丁方式不可持续

**实现**:

1. 更新 `deploy/online/Dockerfile` (或创建新 Dockerfile):
   - 基于 `node:24-alpine`
   - 复制全部源码
   - `pnpm install --frozen-lockfile`
   - `pnpm build` (API + Worker + Agent-Runner)
   - `pnpm build:web` (Next.js)

2. 更新 `deploy/scripts/deploy.sh`:
   - 支持完整镜像构建（`--build` 参数）
   - 支持增量更新（默认，仅重启）
   - 构建后自动健康检查

3. 端到端验证:
   - 所有 API 端点返回 200（非 404）
   - Autopilot 端点: config, gates, environments, rollbacks, analytics
   - Web 页面: 所有 18 个 dashboard 页面可访问
   - 数据库连接正常，Redis 连接正常

**涉及文件**:
- 新建/修改: `deploy/online/Dockerfile`
- 修改: `deploy/scripts/deploy.sh`
- 修改: `deploy/online/docker-compose.online.yml`

**验收**: 一条命令 `deploy/scripts/deploy.sh --build` 完成从代码到运行的完整部署

---

## Wave 2: 测试覆盖率提升

> **目标**: 测试覆盖率从 ~20% 提升到 ≥50%
> **预计工作量**: L (5-8 天)
> **依赖**: Wave 1 完成（确保所有模块可正常加载）

### G04: API Controller 集成测试

**问题**: API controller 测试覆盖率 ~16%，大部分端点无测试

**实现**:

1. 建立 API 测试基础设施:
   - 使用 `@nestjs/testing` 的 `Test.createTestingModule`
   - 创建共享的 `createTestApp()` 辅助函数
   - Mock: PrismaService, Redis (ioredis-mock), BullMQ queues

2. 优先覆盖的核心 controller 测试:
   - `repositories.controller.ts` — CRUD + settings
   - `pull-requests.controller.ts` — list + detail + analysis trigger
   - `reports.controller.ts` — list + detail + feedback
   - `rules.controller.ts` — list + create + update
   - `autopilot.controller.ts` — gates + config (F30)
   - `rollback-api.controller.ts` — list + trigger (F31)
   - `promotion-api.controller.ts` — environments + promote (F32)
   - `analytics-api.controller.ts` — metrics + bottlenecks (F33)

3. 每个 controller 测试至少覆盖:
   - 成功响应（200/201）
   - 参数校验失败（400）
   - 未找到（404）
   - 权限不足（403）

**涉及文件**:
- 新建: `apps/api/test/` 目录下对应测试文件
- 新建: `apps/api/test/helpers/test-app.factory.ts`
- 新建: `apps/api/test/helpers/mock-store.ts`

**验收**: `pnpm test --filter api` 覆盖率 ≥ 50%

### G05: Worker + Agent-Runner 单元测试

**问题**: Worker ~33%, Agent-Runner ~9% 覆盖率

**实现**:

1. Worker 测试:
   - `analysis.service.ts` — 分析流水线核心逻辑
   - `evidence-pack.service.ts` — 证据包构建
   - `llm/` — LLM 调用 + prompt 模板
   - `github/` — Check 创建、PR comment 发布

2. Agent-Runner 测试:
   - `arbitration.service.ts` — 多 provider 仲裁
   - `auto-fix.service.ts` — 自动修复逻辑
   - `bug-to-fix.service.ts` — Bug 修复流程
   - `sandbox-runner.service.ts` — 沙箱验证

**涉及文件**:
- 新建: `apps/worker/test/` 目录下测试文件
- 新建: `apps/agent-runner/test/` 目录下测试文件

**验收**: Worker 覆盖率 ≥ 50%, Agent-Runner 覆盖率 ≥ 40%

### G06: Store 层端到端测试

**问题**: Store 层 53 张表，19+ 个方法之前是 throw "not implemented"，现虽已实现但缺乏测试

**实现**:

1. 使用真实的 PostgreSQL (Docker testcontainers 或共享 test DB)
2. 每个 store 方法测试:
   - 创建 → 读取 → 更新 → 删除 完整生命周期
   - 边界条件: 空结果、分页、排序
3. 重点覆盖:
   - `prisma-shipguard-store.ts` 的 19 个 Wave 1 新增方法
   - `createWorkflow/updateWorkflow` — 工作流状态持久化
   - `createDeliveryNode/createDeliveryEdge` — 交付图谱 CRUD

**涉及文件**:
- 新建: `apps/api/test/store/prisma-store.e2e-spec.ts`

**验收**: 所有 store 方法有对应测试，覆盖正常 + 异常路径

---

## Wave 3: 持续交付流水线

> **目标**: 建立从 commit 到部署的自动化流水线
> **预计工作量**: M (3-5 天)
> **依赖**: Wave 1 完成

### G07: GitHub Actions CI 流水线

**实现**:

1. `.github/workflows/ci.yml`:
   - **trigger**: push to dev/main, PR to dev/main
   - **jobs**:
     - `lint`: ESLint + Prettier check
     - `typecheck`: `tsc --noEmit` for API + Worker + Agent-Runner + Web
     - `test`: `pnpm test` with PostgreSQL + Redis services
     - `build`: `pnpm build` 验证编译成功
     - `prisma-validate`: `npx prisma validate` + `npx prisma generate`

2. 缓存策略:
   - `.pnpm-store` 缓存
   - `node_modules` 缓存（基于 lockfile hash）
   - `.next/cache` 缓存（Web 构建）

3. 失败通知:
   - PR comment 显示测试结果
   - 失败时阻止合并

**涉及文件**:
- 新建: `.github/workflows/ci.yml`

**验收**: 每次 push 自动运行 CI，PR 状态检查显示结果

### G08: GitHub Actions CD 流水线

**实现**:

1. `.github/workflows/deploy.yml`:
   - **trigger**: push to main (或手动 workflow_dispatch)
   - **jobs**:
     - `build-image`: 构建多架构 Docker 镜像
     - `push-to-server`: SSH 部署到生产服务器
     - `smoke-test`: 部署后自动运行冒烟测试
     - `rollback`: 失败时自动回滚

2. 部署策略:
   - 蓝/绿部署（两个 API 容器，切换端口）
   - 或滚动更新（docker-compose up -d --no-deps --build shipguard_api）

3. 密钥管理:
   - GitHub Secrets 存储服务器 SSH key
   - GitHub Secrets 存储数据库密码等敏感信息
   - 构建时通过 environment variables 注入

**涉及文件**:
- 新建: `.github/workflows/deploy.yml`
- 修改: `deploy/scripts/deploy.sh` — 支持 CI 调用

**验收**: 合并到 main 后自动部署到生产，失败自动回滚

---

## Wave 4: 可观测性与监控

> **目标**: 生产环境具备完整的监控、告警和诊断能力
> **预计工作量**: M (3-5 天)
> **依赖**: Wave 1 完成

### G09: Prometheus Metrics 暴露

**问题**: MetricsStore 和 PrometheusClient 已实现但未暴露端点

**实现**:

1. 确保 `/metrics` 端点正常暴露:
   - 验证 `metrics.controller.ts` 是否注册
   - HTTP 请求计数 (http_requests_total)
   - 分析任务耗时直方图
   - API 响应时间分布

2. 添加自定义业务指标:
   - 活跃 PR 数量
   - 分析报告生成数 (reports_generated_total)
   - Agent 任务成功率 (agent_tasks_success/total)
   - Autopilot 工作流状态分布

3. Grafana 集成:
   - 添加 Prometheus + Grafana 到 docker-compose
   - 预配置 ShipGuard Dashboard
   - 导入模板: API 概览、PR 分析趋势、Autopilot 状态

**涉及文件**:
- 修改: `apps/api/src/observability/prometheus-client.ts`
- 修改: `apps/api/src/common/http-metrics.interceptor.ts`
- 新建: `deploy/monitoring/` — Prometheus + Grafana 配置
- 修改: `deploy/online/docker-compose.online.yml`

**验收**: `/metrics` 返回 Prometheus 格式指标；Grafana Dashboard 可视化 API 状态

### G10: 日志聚合 + 告警

**实现**:

1. 结构化日志标准化:
   - 所有日志输出 JSON 格式（已有 StructuredLogger）
   - 添加 correlation ID（request-id 已实现）
   - 统一日志级别: ERROR/WARN/INFO/DEBUG

2. 错误告警:
   - Sentry 集成（SentryClient 已实现）— 确保生产环境上报
   - 关键错误 Slack 通知:
     - 分析流水线失败
     - Autopilot 回滚触发
     - Agent 任务超时
     - DB/Redis 连接断开

3. 健康检查告警:
   - 外部 uptime 监控（可选用 cloudflared 暴露的 URL）
   - 健康检查连续失败 3 次 → 发送告警

**涉及文件**:
- 修改: `apps/api/src/observability/sentry-client.ts` — 确保生产配置
- 修改: `apps/api/src/notifications/slack-notification.service.ts`
- 新建: `deploy/monitoring/alert-rules.yml`

**验收**: 生产异常时 Sentry 收到错误报告；关键事件 Slack 通知到达

---

## Wave 5: 功能深化

> **目标**: 让已有功能真正可用，而非停留在"代码存在"层面
> **预计工作量**: L (5-8 天)
> **依赖**: Wave 1 完成

### G11: GitHub Webhook 端到端验证

**问题**: GitHub webhook → 分析 → Check 发布 完整链路缺乏端到端验证

**实现**:

1. 创建 webhook 端到端测试:
   - 模拟 GitHub `pull_request` event（signed webhook）
   - 验证: webhook 接收 → 创建 PR 记录 → 入队分析任务 → Worker 处理 → 生成报告 → 创建 GitHub Check
   - 使用 nock 或类似工具 mock GitHub API

2. 修复发现的断裂点

**验收**: 一个模拟 PR 事件能走完全流程

### G12: Agent Task 端到端验证

**问题**: Agent Task 的创建→仲裁→审批→草稿 PR 链路缺乏验证

**实现**:

1. 测试 Agent Task 完整生命周期:
   - 从 report 创建 agent task
   - 模拟 provider 返回 patch
   - 测试仲裁（多 provider）
   - 测试审批/拒绝
   - 测试草稿 PR 创建（mock GitHub API）

**验收**: Agent Task 状态机所有转换有测试覆盖

### G13: 前端页面功能验证

**问题**: 18 个前端页面已创建但缺乏真实数据验证

**实现**:

1. 为每个页面创建测试数据:
   - 使用 API 端点创建测试 org/repo/PR/report
   - 验证每个页面能正确渲染数据

2. 修复发现的 UI 问题:
   - 空状态处理
   - 错误状态处理
   - 分页/加载更多
   - 响应式布局

**验收**: 所有 18 个页面在真实数据下正常显示

---

## 执行优先级

```
Wave 1 (部署修复) ← 最高优先级，阻塞所有后续工作
    ↓
Wave 2 (测试) ← 可与 Wave 3-4 并行
    ↓
Wave 3 (CD) ← 依赖 Wave 1
    ↓
Wave 4 (监控) ← 依赖 Wave 1，可与 Wave 3 并行
    ↓
Wave 5 (功能深化) ← 依赖 Wave 1-2
```

**建议启动顺序**:
1. **本周**: Wave 1 (G01-G03) — 修复循环依赖 + 重建镜像
2. **下周**: Wave 3 (G07-G08) + Wave 4 (G09-G10) 并行
3. **第三周**: Wave 2 (G04-G06) — 测试覆盖率提升
4. **第四周**: Wave 5 (G11-G13) — 功能深化

---

## 总工作量估算

| Wave | 任务数 | 预估时间 | 并行度 |
|------|--------|---------|--------|
| Wave 1: 部署修复 | 3 | 2-3 天 | G01 先行，G02-G03 可并行 |
| Wave 2: 测试提升 | 3 | 5-8 天 | G04-G06 可并行 |
| Wave 3: CD 流水线 | 2 | 3-5 天 | G07 先行，G08 后续 |
| Wave 4: 监控 | 2 | 3-5 天 | G09-G10 可并行 |
| Wave 5: 功能深化 | 3 | 5-8 天 | G11-G13 可并行 |
| **总计** | **13** | **18-29 天** | 全并行 ~12-16 天 |

---

## 关键里程碑

| 里程碑 | 完成条件 | 预计时间 |
|--------|---------|---------|
| **M8: 全模块启动** | app.module 无循环依赖，所有端点可访问 | Day 3 |
| **M9: CI 就绪** | 每次 push 自动 lint + test + build | Day 7 |
| **M10: CD 就绪** | 合并 main 自动部署到生产 | Day 10 |
| **M11: 测试 ≥50%** | API + Worker + Agent-Runner 测试覆盖率达标 | Day 14 |
| **M12: 生产可观测** | Prometheus + Grafana + Sentry + 告警全部运行 | Day 12 |
| **M13: 功能验证** | 端到端测试覆盖 webhook/agent/UI 全链路 | Day 21 |

---

## 风险

| 风险 | 概率 | 缓解 |
|------|------|------|
| 循环依赖拆分涉及 80+ provider，改动面大 | 高 | 先用 forwardRef 快速修复，再逐步拆分 |
| 测试覆盖率提升耗时超出预期 | 中 | 优先覆盖核心路径（controller 层），跳过 getter/setter |
| CD 流水线需要服务器 SSH 访问，安全风险 | 中 | 使用 GitHub Secrets + 限定 IP |
| 监控组件增加资源消耗 | 低 | Prometheus/Grafana 轻量级，Alpine 镜像 |
| Wave 5 发现功能断裂需大量修复 | 中 | 按优先级修复，非关键问题记录到 backlog |

---

## 与 Phase F 的关系

Phase F 解决了"功能从 0 到 1"的问题（骨架 → 真实代码）。Phase G 解决"从 1 到生产"的问题：

| Phase F 完成状态 | Phase G 目标 |
|-----------------|-------------|
| 代码存在但循环依赖无法启动 | 所有模块正常加载运行 |
| 测试覆盖率 ~20% | 测试覆盖率 ≥50% |
| 手动部署 | 自动化 CD 流水线 |
| 无监控 | Prometheus + Grafana + Sentry |
| 前端页面已创建 | 前端页面功能验证通过 |
