# Phase H — 硬化与功能补完

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 ShipGuard-Agent 从"功能骨架完整"提升到"生产可信"——修复阻断性 bug、补完关键 stub 实现、加固安全与数据完整性、补齐前端 UX 基础设施。

**Architecture:** 以 Phase G 完成的生产就绪基础设施为基础，聚焦四个维度：**功能补完**（修复 12 个 throw "not implemented" 的存储方法）、**安全加固**（环境验证 / webhook 鉴权 / CORS）、**数据完整性**（级联删除 / 索引 / 分页）、**前端基础**（error boundary / loading / 表单验证）。

**Tech Stack:** NestJS 11, Next.js 16, React 19, Prisma 7, BullMQ, PostgreSQL, Redis, Docker Compose, GitHub Actions

---

## 当前状态

### 已完成 ✅
- Phase A-G 全部完成（G01-G13 生产就绪）
- 53 张 Prisma 表, 279+ API 端点, 27 个前端页面
- Prometheus + Grafana 监控，CI/CD 流水线
- 120 个新增测试用例（Phase G）
- 服务器部署验证通过：所有 9 个容器运行中

### 阻断问题 🔴
1. **12 个 Prisma 存储方法 throw "not implemented"** — AutoFix、RefactorPlan、DependencyScan、TestGenerationRun、Policy 的 CRUD API 在生产环境会 500 崩溃
2. **2 个 API 端点调用 throw 方法** — `POST /analysis-jobs/:id/auto-fix` 和 `POST /findings/:id/generate-test` 直接崩溃
3. **Jira webhook 无鉴权** — `JIRA_WEBHOOK_SECRET` 默认空字符串，跳过认证检查
4. **前端客户端 API 调用失败** — `reports-client.tsx` 和 `plans-client.tsx` 在浏览器端读取 `NEXT_PUBLIC_SHIPGUARD_INTERNAL_API_TOKEN`，但该变量未定义（`undefined`），导致客户端 API 调用无 token

### 质量差距 🟡
5. **无环境变量启动校验** — 缺少关键 env vars 时错误信息难以理解
6. **无 CORS 配置** — 跨域请求被浏览器阻止
7. **无级联删除** — 删除 Organization 因外键约束失败
8. **前端无 error boundary / loading state** — 27 个页面全部缺少错误边界和加载状态
9. **Auto-Merge 引擎使用文本启发式** — 6 个 TODO，CI 状态检查 / 文件路径 / 测试检测都非真实 GitHub API
10. **Policy Engine 无持久化** — 重启丢失，所有评估硬编码返回 passed
11. **多个 list 端点无分页** — listDeliveryWorkflows / listDeliveryNodes / listComplianceReports 可能返回无限数据

---

## Wave 1: 修复阻断性 Bug（最高优先级）

> **目标**: 修复所有运行时 500 错误和崩溃点
> **预计工作量**: M (2-3 天)
> **依赖**: 无

### H01: 实现 Prisma 存储 stub 方法

**问题**: `prisma-shipguard-store.ts` 有 12 个方法 throw "not implemented"，`in-memory-shipguard-store.ts` 有 13 个对应 stub。涉及 5 个领域：AutoFixRun、RefactorPlan、DependencyScanRun、TestGenerationRun、Policy。

**实现**:

- [ ] **AutoFixRun CRUD**（`prisma-shipguard-store.ts` 第 2366-2376 行）:
  - `createAutoFixRun`: Prisma `create` 映射到 `BugFixRun` 表
  - `getAutoFixRun`: Prisma `findUnique`
  - `listAutoFixRunsByOrg`: Prisma `findMany` + 分页
  - `updateAutoFixRun`: Prisma `update`
  - 同步更新 `in-memory-shipguard-store.ts` 对应方法

- [ ] **RefactorPlan CRUD**（第 2383-2397 行）:
  - `createRefactorPlan`: 映射到 `EngineeringPlan` 表（类型=refactor）
  - `getRefactorPlan` / `listRefactorPlansByOrg` / `updateRefactorPlan`
  - 同步 in-memory store

- [ ] **DependencyScanRun CRUD**（第 2400-2410 行）:
  - `createDependencyScanRun`: 映射到现有 schema 表
  - `getDependencyScanRun` / `listDependencyScanRunsByOrg`
  - 同步 in-memory store

- [ ] **TestGenerationRun CRUD**（第 2413-2427 行）:
  - `createTestGenerationRun`: 映射到现有 schema 表
  - `getTestGenerationRun` / `listTestGenerationRunsByOrg` / `updateTestGenerationRun`
  - 同步 in-memory store

- [ ] **Policy CRUD**（第 2598-2616 行）:
  - `createPolicy` / `getPolicy` / `listPoliciesByOrg` / `updatePolicy` / `deletePolicy`
  - 使用 `PolicyRule` 表
  - 同步 in-memory store

**验证**: `POST /api/v1/analysis-jobs/:id/auto-fix` 返回 201（不再 500）；`POST /api/v1/findings/:id/generate-test` 返回 201

### H02: 修复 Jira webhook 鉴权

**问题**: `jira-webhook.controller.ts:64` 使用 `!==` 明文比较（非 timing-safe），且默认 secret 为空时跳过认证。第 76 行使用 `GITHUB_PROVIDER` 而非 JIRA provider 标记。

**实现**:

- [ ] 修复 `webhooks.module.ts`：`JIRA_WEBHOOK_SECRET` 无默认值，缺失时启动报错
- [ ] 修复 `jira-webhook.controller.ts:64`：使用 `timingSafeEqual` 替代 `!==`
- [ ] 修复 `jira-webhook.controller.ts:76`：将 `GITHUB_PROVIDER` 改为 `JIRA_PROVIDER`
- [ ] 同样检查 Linear webhook 的鉴权逻辑

**验证**: 无 secret 时 webhook 返回 401；错误 secret 返回 401；正确 secret 返回 200

### H03: 修复前端客户端 API token 问题

**问题**: `reports-client.tsx:78-81` 和 `plans-client.tsx:70-72` 在 client component 中使用 `process.env.NEXT_PUBLIC_SHIPGUARD_INTERNAL_API_TOKEN`，该变量未定义，导致浏览器端 API 调用无 token。

**实现**:

- [ ] 将 `reports-client.tsx` 的客户端数据获取改为通过 Next.js API route 代理（参考其他页面的模式：rules、members 等）
- [ ] 将 `plans-client.tsx` 同样改为 API route 代理
- [ ] 修复 `settings-client.tsx:147-167` 直接调用 `/dashboard/auto-merge/api` 绕过 server 端 user-id header 的问题
- [ ] 确认 `.env.example` 中无需添加 `NEXT_PUBLIC_SHIPGUARD_INTERNAL_API_TOKEN`（不暴露到浏览器）

**验证**: 浏览器端报表列表和计划页面正常加载数据

---

## Wave 2: 安全加固（高优先级）

> **目标**: 消除所有关键安全漏洞，添加启动时环境验证
> **预计工作量**: M (2-3 天)
> **依赖**: Wave 1

### H04: 环境变量启动校验

**问题**: 无 Joi/Zod 校验，缺少关键 env vars 时报错信息难以理解。

**实现**:

- [ ] 创建 `apps/api/src/common/env-validation.ts`:
  - 使用 Zod schema 校验所有必须环境变量
  - 生产环境必须：`DATABASE_URL`, `REDIS_URL`, `SHIPGUARD_INTERNAL_API_TOKEN`, `GITHUB_WEBHOOK_SECRET`, `GITHUB_APP_ID`, `GITHUB_PRIVATE_KEY`, `SESSION_SECRET`
  - 可选但有警告：`SENTRY_DSN`, `DEEPSEEK_API_KEY`, `SHIPGUARD_ENCRYPTION_KEY`
  - 启动时校验失败 → 清晰错误消息 + 退出
- [ ] 在 `apps/api/src/main.ts` bootstrap 最初调用校验
- [ ] Worker 和 Agent-Runner 同样添加校验

**验证**: 删除关键 env var 后启动 API，观察到清晰的错误消息

### H05: CORS + API 硬ening

**问题**: 无 CORS 配置；Internal API Guard 生产环境空 token 时拒绝所有请求但无告警。

**实现**:

- [ ] `apps/api/src/main.ts` 添加 `app.enableCors()`:
  - 允许来源：`SHIPGUARD_API_CORS_ORIGINS` env var（逗号分隔）
  - 默认开发环境：`http://localhost:3000,http://localhost:3002`
  - 生产环境：仅配置的域名
- [ ] `internal-api.guard.ts`：空 token 时在启动日志中输出 WARNING
- [ ] `session.ts`：空 SESSION_SECRET 时启动 WARNING

**验证**: 浏览器端跨域请求正常；生产空 token 时日志有明确 WARNING

### H06: 加密与密钥管理改进

**问题**: 加密盐值硬编码 `"shipguard-salt"`；LLM API key 无加密保证；Grafana 默认密码。

**实现**:

- [ ] `encryption.util.ts`：盐值从 `SHIPGUARD_ENCRYPTION_SALT` env var 读取，无则启动报错
- [ ] `llm-config.service.ts`：存储 API key 时强制加密（`SHIPGUARD_ENCRYPTION_KEY` 缺失时报错）
- [ ] `docker-compose.online.yml`：移除 Grafana 默认密码，改为必须配置
- [ ] `env.online.example`：移除所有 `change_me` 默认值，改为 `REQUIRED_`

**验证**: 无加密密钥时启动报错；API key 在数据库中为加密格式

---

## Wave 3: 数据完整性与性能（高优先级）

> **目标**: 添加级联删除、缺失索引、分页限制
> **预计工作量**: L (3-4 天)
> **依赖**: 无（可与 Wave 2 并行）

### H07: Prisma Schema 级联删除

**问题**: 所有外键关系无 `onDelete` 配置，删除父记录会因外键约束失败。

**实现**:

- [ ] 添加级联删除关系（通过 `docker exec psql` 执行 SQL）:
  - `Organization` → `Repository` → `PullRequest` → `AnalysisJob` → `AnalysisReport` → `Finding`
  - `Organization` → `Member` / `AuditLog` / `AgentTask` / `TeamMemory` 等
  - `AnalysisReport` → `ReportFeedback` / `EvidencePack` / `CheckRun` 等
  - 使用 `onDelete: Cascade` 或 `onDelete: SetNull`（根据业务语义）
- [ ] 生成并执行迁移 SQL
- [ ] 更新 Prisma schema 文件匹配

**验证**: 删除 Organization 后关联数据正确清理

### H08: 缺失索引与查询优化

**问题**: 高频查询缺少索引；JSON 列全表扫描；N+1 查询模式。

**实现**:

- [ ] 添加缺失索引（通过 SQL migration）:
  - `User.email` unique index
  - `AuditLog.createdAt` index
  - `WebhookEvent.organizationId` index
  - `ReportFeedback.createdAt` index
  - `AnalysisReport.generatedAt` index
  - 复合索引：`(organizationId, status)` 多个表
- [ ] 优化 `listAnalysisReports` JSON 查询：提取 severity 到独立列或使用 GIN index
- [ ] 优化 `getPilotPullRequests`：使用 Prisma `include` 替代多次 `findMany`

**验证**: `EXPLAIN ANALYZE` 确认查询使用索引

### H09: 无分页端点添加分页

**问题**: `listDeliveryWorkflows` / `listDeliveryNodes` / `listDeliveryEdges` / `getComplianceReports` / `listCustomRoles` 返回无限数据。

**实现**:

- [ ] 为每个方法添加 `take` + `skip` 参数
- [ ] 返回 `{ data, meta: { total, page, pageSize } }` 格式
- [ ] 前端添加分页 UI（如果当前页面使用这些端点）

**验证**: 调用端点返回分页结果

### H10: 优雅关闭与连接池

**问题**: API 无 `enableShutdownHooks()`；Worker 使用 `process.exit(0)`；Prisma 连接池未配置。

**实现**:

- [ ] `apps/api/src/main.ts`:
  - 添加 `app.enableShutdownHooks()`
  - 添加 SIGTERM/SIGINT handler
  - 添加 `server.timeout = 30000`（30 秒请求超时）
- [ ] `apps/worker/src/main.ts`:
  - 移除 `process.exit(0)`，改用 `await app.close()`
- [ ] `apps/agent-runner/src/main.ts`:
  - 添加 SIGINT handler
- [ ] `prisma.service.ts` + `prisma-worker-store.ts`:
  - 配置 `connection_limit=5`（单容器连接池）
  - 配置 `pool_timeout=10`

**验证**: `docker stop` 后容器优雅退出（日志显示 shutdown hooks 执行）

---

## Wave 4: 前端 UX 基础设施（高优先级）

> **目标**: 添加 error boundary / loading / 表单验证 / 无障碍基础
> **预计工作量**: L (3-4 天)
> **依赖**: H03（修复客户端 API 问题后才能正确测试）

### H11: Error Boundary + Loading + Not Found

**问题**: 27 个页面无任何错误边界或加载状态。

**实现**:

- [ ] 创建 `apps/web/app/error.tsx`（根错误边界）
- [ ] 创建 `apps/web/app/not-found.tsx`（自定义 404）
- [ ] 创建 `apps/web/app/dashboard/error.tsx`（仪表盘错误边界）
- [ ] 创建 `apps/web/app/dashboard/loading.tsx`（仪表盘骨架屏）
- [ ] 为高频页面添加独立 `loading.tsx`:
  - `dashboard/analytics/loading.tsx`
  - `dashboard/reports/loading.tsx`
  - `dashboard/agent-tasks/loading.tsx`

**验证**: 模拟 API 500 错误时显示友好错误 UI；首次加载显示骨架屏

### H12: 表单验证与无障碍

**问题**: Settings / Enterprise / Rules 表单无客户端验证；30 个 aria-label 只有 3 个。

**实现**:

- [ ] Settings 表单：
  - 路径名称：添加 `required` + `minLength={1}` + `maxLength={128}`
  - 路径模式：添加 `maxLength={2048}`
  - 添加实时验证反馈
- [ ] Enterprise SSO/LLM 表单：
  - URL 字段：添加 URL 格式验证
  - API Key：添加 `minLength` 验证
- [ ] Rules 表单：添加 `maxLength` 限制
- [ ] 无障碍基础：
  - 导航添加 `aria-label` 和 `aria-current`
  - ToggleRow 添加 `role="switch"` + `aria-checked`
  - 错误通知添加 `role="alert"`
  - 根 layout 添加 viewport meta
  - 表单字段添加 `<label>` 关联

**验证**: 空表单提交时显示验证错误；屏幕阅读器可识别导航和交互元素

### H13: 提取共享导航组件

**问题**: 18 个仪表盘页面完全重复 16 个链接的导航行。

**实现**:

- [ ] 提取 `apps/web/app/dashboard/dashboard-nav.tsx`：
  - 共享导航链接配置
  - 当前路径高亮
  - 响应式布局（移动端折叠）
- [ ] 所有 18 个 `*-client.tsx` 替换内联导航为 `<DashboardNav />`
- [ ] 统一中英文标题语言（全部英文或全部中文）

**验证**: 修改导航配置只改一处即全部生效

---

## Wave 5: 功能补完（中优先级）

> **目标**: 补完 Auto-Merge / Policy Engine / Intelligence 的核心逻辑
> **预计工作量**: XL (5-7 天)
> **依赖**: H01（存储 stub 修复）

### H14: Auto-Merge GitHub API 集成

**问题**: 6 个 TODO，CI 状态 / 文件路径 / 测试检测都使用文本启发式而非真实 GitHub API。

**实现**:

- [ ] 使用 Octokit 实现 CI 状态检查（GitHub Checks API）
- [ ] 使用 PR Files API 获取真实文件路径
- [ ] 使用 PR Files API 检测测试文件变更
- [ ] 修复 `auto-merge-config.service.ts:73` orgId 硬编码空字符串
- [ ] 实现 `deleteConfig`（当前为 no-op）
- [ ] 修复 Policy Engine 评估：调用真实 Policy Engine 而非硬编码 passed

**验证**: 创建测试 PR 后 Auto-Merge 正确评估 CI 状态和文件变更

### H15: Policy Engine 持久化

**问题**: Policy Engine 使用内存 Map，重启丢失；所有评估硬编码返回 passed。

**实现**:

- [ ] 将 Policy CRUD 操作从内存 Map 改为调用 Prisma store（H01 已实现）
- [ ] 实现 `evaluatePolicies`：基于策略规则的实际评估逻辑
- [ ] 添加策略优先级和冲突处理

**验证**: 创建策略后重启服务，策略仍然存在

### H16: Intelligence 服务数据补完

**问题**: 12 个 TODO + 多处 `as any`；合并时间 / 审查周期硬编码；reviewerName 回退为 ID。

**实现**:

- [ ] 从 GitHub API 获取真实合并时间和审查周期
- [ ] 从 User 表获取 reviewerName
- [ ] 添加 `isAIGenerated` 字段到 AnalysisReportRecord
- [ ] 修复所有 `as any` 类型转换

**验证**: Intelligence 仪表盘显示真实数据（非占位值）

### H17: Workflow Step Handler 去模拟化

**问题**: 测试生成步骤降级为 mock 结果；发布门控步骤使用硬编码 mock。

**实现**:

- [ ] 测试生成步骤：调用真实测试生成服务或 Worker
- [ ] 发布门控步骤：调用真实 Check Run API
- [ ] LLM 配置查找：添加 store fallback

**验证**: 完整 workflow 执行产生非 mock 数据

---

## Wave 6: 运维增强（中优先级）

> **目标**: 完善监控覆盖、日志标准化、Prisma 连接管理
> **预计工作量**: S (1-2 天)
> **依赖**: H10

### H18: Prometheus 扩展到 Worker / Agent-Runner

**问题**: 当前仅抓取 API 的 `/metrics`，Worker 和 Agent-Runner 的健康端口未暴露指标。

**实现**:

- [ ] Worker 健康端点添加 Prometheus 指标导出
- [ ] Agent-Runner 健康端点添加 Prometheus 指标导出
- [ ] 更新 `prometheus.yml` 添加抓取目标
- [ ] 更新 Grafana Dashboard 添加 Worker/Agent-Runner 面板

**验证**: Prometheus targets 页面显示 3 个 UP 目标

### H19: 日志标准化

**问题**: Worker 使用 `console.log/error`；webhook service 使用 `console.error`。

**实现**:

- [ ] 所有 `console.log/error` 替换为 `StructuredLogger`
- [ ] 添加请求 ID 传播（API → Worker → Agent-Runner）
- [ ] 添加 LLM API key 日志脱敏

**验证**: 所有日志输出 JSON 格式，无 API key 泄露

---

## 波次依赖图

```
Wave 1 (H01-H03) ── 阻断修复，无依赖
       │
       ├── Wave 2 (H04-H06) ── 安全加固，依赖 Wave 1
       │
       ├── Wave 3 (H07-H10) ── 数据/性能，可与 Wave 2 并行
       │         │
       │         └── Wave 6 (H18-H19) ── 运维增强，依赖 H10
       │
       └── Wave 4 (H11-H13) ── 前端 UX，依赖 H03
                 │
                 └── Wave 5 (H14-H17) ── 功能补完，依赖 H01
```

## 总工作量估算

| 波次 | 任务 | 工作量 | 预计天数 |
|------|------|--------|----------|
| Wave 1 | H01-H03 | M | 2-3 天 |
| Wave 2 | H04-H06 | M | 2-3 天 |
| Wave 3 | H07-H10 | L | 3-4 天 |
| Wave 4 | H11-H13 | L | 3-4 天 |
| Wave 5 | H14-H17 | XL | 5-7 天 |
| Wave 6 | H18-H19 | S | 1-2 天 |
| **总计** | **19 任务** | — | **16-23 天** |

## 关键风险

1. **H01 存储实现** — 需要确认 Prisma schema 表结构是否完整支持所需字段，可能需要 schema 变更
2. **H14 Auto-Merge** — 依赖 GitHub API 调用，需要有效的 GitHub App token 和测试仓库
3. **H07 级联删除** — 需要仔细评估每个关系的业务语义（Cascade vs SetNull）
4. **H16 Intelligence** — 部分字段需要 GitHub API 补充，可能需要新的 Prisma migration

## 成功标准

- [ ] 零个 `throw "not implemented"` 存储方法
- [ ] 所有 API 端点返回正确 HTTP 状态码（不再有意外 500）
- [ ] 前端所有页面有 error boundary 和 loading state
- [ ] 关键 env var 缺失时启动报错（非运行时崩溃）
- [ ] 删除 Organization 后数据库无孤立记录
- [ ] Prometheus 抓取 3 个目标全部 UP
- [ ] 无硬编码 secret / 默认密码
