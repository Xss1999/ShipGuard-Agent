# ShipGuard-Agent Phase F — 下一步计划

> **生成日期**: 2026-05-14
> **背景**: Phase A-E (T01-T34) 全部完成并部署，13 个 atomic commits 已推送到 origin/dev
> **审计基础**: 代码 stubs 审计 + 测试覆盖率审计 + 前端/部署差距审计
> **覆盖范围**: Wave 1-7 填充现有骨架 → Wave 8 完成 T30 (P7 Autopilot) → 路线图 34/34 任务闭环

---

## 现状总结

### 已完成
- Phase A (T01-T17): P0-P4 差距填补 ✅
- Phase B (T18-T23): P5 自主维护 ✅
- Phase C (T24-T29): P6 交付操作系统 ✅
- Phase E (T31-T34): Inline Comments / Incremental Review / Commands / Config ✅
- 部署验证: 2481 routes, healthz ✅, 在线端点测试 ✅

### 审计发现

| 维度 | 发现 | 严重程度 |
|------|------|---------|
| Store 层 | 19 个方法在 Prisma/InMemory 中 throw "not implemented" | 🔴 关键 |
| 企业模块 | SSO/SCIM/RBAC/LLM/合规全部为骨架，无持久化 | 🔴 关键 |
| 交付工作流 | 12 个 handler 全部 mock，引擎用内存 Map | 🔴 关键 |
| 交付图谱 | 10 个 store 方法缺失 | 🔴 关键 |
| 自动合并 | executeMerge() 不执行实际 GitHub API 调用 | 🟡 重要 |
| 测试覆盖率 | API ~16%, Worker ~33%, Agent-Runner ~9%, 项目总 ~20% | 🟡 重要 |
| 前端页面 | 9 个新模块无任何 UI 页面，~50 个 API 端点无前端调用 | 🟡 重要 |
| 部署 | Worker/Agent-Runner 缺健康检查，无 CD 流水线 | 🟢 一般 |
| 技术债 | 类型未迁移到 shared，占位 URL/密钥，base64 替代加密 | 🟢 一般 |

### 代码完成度估算

| 模块 | 完成度 | 说明 |
|------|--------|------|
| 核心 CRUD (PR/仓库/规则/分析) | ~90% | 已验证，有真实 DB |
| Worker 分析流水线 | ~80% | 核心 LLM + Checks 完整 |
| Agent-Runner 基础 | ~70% | 架构完整，子模块待深化 |
| 工程智能 | ~65% | 算法完整，部分字段硬编码 |
| Bug-to-Fix | ~60% | 流程完整，store 桥接至内存 |
| 自动合并 | ~40% | 评估逻辑完整，合入/CI 未集成 |
| 交付图谱 | ~30% | 算法完整，store 全部缺失 |
| 交付工作流 | ~25% | 引擎编排完整，handler 全 mock |
| 企业模块 (SSO/SCIM/RBAC/LLM/合规) | ~15% | 全骨架，无持久化 |
| **项目整体** | **~55%** | 功能骨架完整，细节和持久化需填充 |

---

## Phase F 计划

### 设计原则

1. **真实可用 > 功能数量** — 先让已有功能能跑通，再扩展新功能
2. **Store 层优先** — 所有 mock/内存 的 store 操作必须接入 Prisma，否则任何上层功能都不可用
3. **测试护航** — 补充测试在功能实现之后，覆盖核心路径
4. **前端随行** — 后端 Store 填充完成后，立即补前端页面
5. **渐进交付** — 每个模块从"骨架"到"可用"独立验收

---

## Wave 1: Store 层填充（阻断性问题修复）

> **目标**: 消除所有 `throw new Error("not implemented")` 的 store 方法，让企业/工作流/图谱功能可实际运行
> **预计工作量**: L (5-8 天)
> **依赖**: 无

### F01: 补全 PrismaShipGuardStore 19 个未实现方法

**问题**: 以下 19 个方法在 `prisma-shipguard-store.ts` 和 `in-memory-shipguard-store.ts` 中均为 `throw new Error("not implemented")`：

- SSO: `saveSSOConfig()`, `getSSOConfig()`, `getOrganizationBySlug()`
- SCIM: `listOrganizationMembers()`, `getOrganizationMember()`, `upsertUser()`, `updateUser()`, `deactivateUser()`
- RBAC: `createCustomRole()`, `updateCustomRole()`, `deleteCustomRole()`, `listCustomRoles()`, `assignRole()`, `revokeRole()`, `getUserRoleAssignments()`
- LLM: `saveLLMConfig()`, `getLLMConfig()`, `getLLMConfigById()`
- 合规: `saveComplianceReport()`
- 审计: `appendAuditLog()`
- 交付图谱: `createDeliveryNode()`, `listDeliveryNodesByOrg()`, `getDeliveryNode()`, `deleteDeliveryNode()`, `createDeliveryEdge()`, `listDeliveryEdgesByNode()`, `listDeliveryEdgesByOrg()`, `searchDeliveryNodes()`, `deleteDeliveryEdge()`
- 交付工作流: `createWorkflow()`, `getWorkflow()`, `listWorkflows()`, `updateWorkflow()`, `deleteWorkflow()`
- 自动合并: `saveAutoMergeLog()`, `listAutoMergeLogs()`
- Bug-to-Fix: `createBugFixRun()`, `getBugFixRun()`, `listBugFixRuns()`, `updateBugFixRun()`

**实现**:
1. 确认 Prisma schema 中已有对应模型（53 张表应已包含）
2. 每个方法实现为 Prisma CRUD 操作
3. 同步更新 `InMemoryShipGuardStore` 使用 Map 存储
4. 每个 store 方法编写单元测试

**验收**: 所有 19+ 方法可正常调用，不抛异常；Store 端口接口不变

### F02: 修复 enterprise.controller.ts 的 21 个 @RequirePermission 装饰器

**问题**: 所有 21 个端点的 `@RequirePermission()` 全部误用 `"report:read"` 占位符

**实现**:
```
SSO 端点 → "sso:manage" / "sso:read"
SCIM 端点 → "org:manage" / "org:read"
RBAC 端点 → "rbac:manage" / "rbac:read"
LLM Config 端点 → "llm:manage" / "llm:read"
Data Residency → "org:manage"
Audit Export → "audit:read"
Compliance → "compliance:read"
```

同时在 `authz/permissions.ts` 中注册新权限。

**验收**: 每个端点的权限正确；对应权限不存在时返回 403

### F03: 交付工作流引擎接入 Prisma Store

**问题**: `workflow-engine.service.ts` 使用内存 Map 存储工作流实例

**实现**:
1. 将 `workflowStore` (Map) 替换为 `SHIPGUARD_STORE` 的 `createWorkflow/getWorkflow/listWorkflows/updateWorkflow/deleteWorkflow`
2. 每个 workflow 步骤的状态变更持久化到 DB
3. 工作流重启时从 DB 恢复状态

**验收**: 重启 API 后工作流状态不丢失

### F04: 自动合并 executeMerge() 接入 GitHub API

**问题**: `executeMerge()` 仅记录日志，不执行实际 merge

**实现**:
1. 调用 GitHub API `PUT /repos/{owner}/{repo}/pulls/{pull_number}/merge`
2. 处理 merge 冲突和 405/409 响应
3. 自动合并日志持久化（使用 store.saveAutoMergeLog）

**验收**: 低风险 PR 可通过自动合并功能成功 merge

### F05: 交付图谱 Store 接入

**问题**: `graph-builder.service.ts` 和 `graph-query.service.ts` 中所有 store 操作使用防御性回退

**实现**:
1. 移除 `typeof fn === "function"` 防御性检查
2. 直接调用 `SHIPGUARD_STORE` 的图谱方法
3. 图谱查询支持分页和过滤

**验收**: 交付图谱 CRUD 端点可正常返回 DB 数据

---

## Wave 2: 工作流步骤处理器真实化

> **目标**: 12 个 mock handler 中至少 8 个接入真实服务
> **预计工作量**: XL (10-15 天)
> **依赖**: Wave 1 完成

### F06: Issue Parse / Plan Generate / Risk Assess — 接入 LLM

**当前状态**: 3 个 handler 均为 mock 数据

**实现**:
- `handleIssueParse()` → 调用 LLM (DeepSeek/已配置模型) 解析 issue 为结构化需求
- `handlePlanGenerate()` → 调用 LLM 生成实施计划
- `handleRiskAssess()` → 调用风险评估服务（基于规则引擎 + LLM）

### F07: Agent Implement / Test Generate — 接入 Agent Runner

**当前状态**: mock 数据

**实现**:
- `handleAgentImplement()` → 调用 Agent Task Queue 创建 agent 任务
- `handleTestGenerate()` → 调用 auto-test 模块生成测试

### F08: PR Create / Merge / Evidence Pack — 接入 GitHub API

**当前状态**: mock 数据

**实现**:
- `handlePrCreate()` → GitHub API `POST /repos/{owner}/{repo}/pulls`
- `handleMerge()` → GitHub API merge + 分支清理
- `handleEvidencePack()` → 调用 Worker 分析流水线

### F09: Release Guard / Observe / Post Report — 接入内部服务

**当前状态**: mock 数据

**实现**:
- `handleReleaseGuard()` → 调用 release-gate.service.ts 评估
- `handleObserve()` → 查询 Prometheus metrics + Sentry errors
- `handlePostReport()` → 调用报告生成 + 通知服务

---

## Wave 3: 企业模块真实化

> **目标**: SSO 登录可用、SCIM 同步可用、自定义 RBAC 可用
> **预计工作量**: XL (12-18 天)
> **依赖**: Wave 1 (Store 填充)

### F10: SSO 服务真实化

**当前状态**: SAML/OIDC 协议处理为 mock，使用硬编码 @example.com

**实现**:
1. SAML: 集成 `@boxyhq/saml-jackson` 或类似库
2. OIDC: 实现 OAuth 2.0 授权码流程
3. 移除所有 @example.com 硬编码
4. SSO 回调生成 JWT session

### F11: SCIM 控制器真实化

**当前状态**: 5 个端点全部为骨架

**实现**:
1. 对接 Prisma store 的用户管理方法（Wave 1 已补全）
2. 实现 SCIM 2.0 协议（/Users, /Groups）
3. 支持过滤、分页、排序

### F12: 自定义 RBAC 真实化

**当前状态**: 使用内存 Map 存储

**实现**:
1. 移除内存 Map，使用 Prisma store（Wave 1 已补全）
2. 角色 CRUD、用户分配/撤销
3. 权限检查中间件使用 DB 数据

### F13: LLM 配置 + 合规服务

**当前状态**: 加密用 base64，合规评估返回硬编码值

**实现**:
1. API 密钥加密改用 AES-256-GCM
2. 合规评估接入真实数据查询（代码覆盖率、安全扫描结果等）
3. LLM testConnection 发起真实 HTTP 请求

---

## Wave 4: 测试覆盖率补全

> **目标**: API 覆盖率 ≥ 50%（从当前 ~16% 提升）
> **预计工作量**: L (8-12 天)
> **依赖**: Wave 1-3（store 和服务真实化后测试才有意义）

### F14: API Controller 测试补全（第一批）

补全以下高频 controller 的测试：
- `members.controller.ts`
- `ops.controller.ts`
- `reports.controller.ts`
- `agent-tasks.controller.ts`
- `users.controller.ts`
- `releases.controller.ts`
- `health.controller.ts`

### F15: API Service 测试补全

- `release-gate.service.ts`
- `release-analysis.service.ts`
- `monitoring-plan.service.ts`
- `intelligence.service.ts`
- `auto-merge-engine.service.ts`

### F16: Worker 核心 + Agent-Runner 测试补全

- `llm-analysis-engine.ts`
- `incremental-merge.ts`
- `github-review-publisher.ts`
- `repo-yaml-config-loader.ts`
- agent-runner: `bug-analyzer.ts`, `test-generator.ts`, `arbitrator.ts`

---

## Wave 5: 前端页面补全

> **目标**: Phase A-E 新功能有 UI 可用
> **预计工作量**: XL (15-20 天)
> **依赖**: Wave 1-3（后端真实可用后前端才有意义）

### F17: dashboard-api.ts 扩展

为所有 Phase A-E 端点添加 API 客户端函数（~50 个方法）。

### F18: Intelligence Dashboard 页面

`/dashboard/intelligence/` — 风险热力图、AI 代码影响、评审压力、风险集中度、健康评分。

### F19: Policy Engine 页面

`/dashboard/policies/` — 策略 CRUD、评估、模板管理。

### F20: Enterprise Settings 页面

`/dashboard/enterprise/` — SSO 配置、自定义角色、LLM 配置、数据驻留、合规报告。

### F21: Delivery Graph 页面

`/dashboard/delivery-graph/` — 节点/边列表、影响分析、关键路径。

### F22: 其余新页面

- `/dashboard/auto-merge/` — 自动合入配置和日志
- `/dashboard/tech-debt/` — 技术债扫描结果
- `/dashboard/dependencies/` — 依赖扫描结果
- `/dashboard/bug-to-fix/` — Bug 修复运行状态
- `/dashboard/delivery-workflows/` — 工作流管理

### F23: 现有页面扩展

- Settings 页面添加 .shipguard.yaml 编辑器 + Auto-Merge 配置
- Analytics 页面对接 Intelligence 端点
- 导航栏添加所有新页面入口

---

## Wave 6: 部署基础设施改进

> **目标**: 生产环境健壮性
> **预计工作量**: M (5-7 天)
> **依赖**: 无（可随时执行）

### F24: Docker Compose 改进

- Worker / Agent-Runner 添加健康检查
- 所有容器添加资源限制 (mem_limit, cpus)
- 添加日志轮转配置 (max-size, max-file)
- 清理或修复 Dockerfile.runtime

### F25: CD 流水线

- GitHub Actions workflow: build → test → docker build → deploy
- SSH deploy 到 YOUR_SERVER_IP
- 部署后自动 healthz 验证
- 失败自动回滚

### F26: 监控和告警

- Prometheus metrics 端点完善
- Sentry 错误追踪集成
- 容器自动重启策略
- Redis DNS 启动时序问题：添加 Redis 就绪等待脚本

---

## Wave 7: 技术债务清理

> **目标**: 代码质量提升
> **预计工作量**: M (5-7 天)
> **依赖**: Wave 1 完成

### F27: 类型迁移至 @shipguard/shared

4 个模块的类型定义标记为"待迁移"：
- `delivery-workflow/workflow-models.ts`
- `delivery-graph/graph-models.ts`
- `enterprise/enterprise-models.ts`
- `auto-merge/auto-merge-models.ts`

### F28: 安全修复

- LLM API 密钥加密: base64 → AES-256-GCM
- 移除所有 @example.com / sso.example.com 占位 URL
- 移除 benchmark-fixtures.ts 中的 your_key_here

### F29: 代码清理

- 移除调试日志和注释掉的代码
- 统一错误处理模式
- 添加 JSDoc 到公共 API

---

## Wave 8: P7 Engineering Autopilot（T30）

> **目标**: 从需求到生产的全自动交付，人工仅在关键 gate 审批
> **预计工作量**: XL (15-25 天)
> **依赖**: Wave 1 (Store) + Wave 2 (工作流处理器) + Wave 3 (企业模块) + Wave 5 (前端) + Wave 6 (部署/监控)

### 前置条件验证

T30 依赖 Phase C (T24-T29) 全部**真实可用**（非骨架）。以下为 Wave 1-5 完成后的预期状态：

| T30 前置依赖 | Wave 1-5 修复后预期 | 支撑 T30? |
|-------------|-------------------|-----------|
| T24 Delivery Graph | Wave 1 补全 store → ~90% | ✅ |
| T25 Delivery Workflow | Wave 1+2 真实化 handler → ~85% | ✅ |
| T26 Policy-as-Code | 已有逻辑 → ~90% | ✅ |
| T27 Enterprise Governance | Wave 1+3 真实化 → ~85% | ✅ |
| T28 Auto-Merge | Wave 1+4 接入 GitHub API → ~90% | ✅ |
| T29 Engineering Intelligence | Wave 1 消除硬编码 → ~90% | ✅ |

### F30: 工作流自动化推进（减少人工干预点）

**当前状态**: 交付工作流 12 个步骤中，大部分需要人工触发或确认

**实现**:
1. **步骤自动推进引擎**: 工作流步骤完成后自动触发下一步，无需人工点击
   - 低风险路径：Issue Parse → Plan Generate → Risk Assess → Agent Implement → Test Generate → PR Create → Evidence Pack → Merge → Post Report（全自动）
   - 中风险路径：上述流程 + Merge 前暂停等待 code review（半自动）
   - 高风险路径：Plan Generate 后暂停等待人工确认，Merge 前暂停等待审批
2. **风险自动分级**: 基于 Policy Engine 评估结果自动判定路径等级
3. **Gate 审批策略**:
   - **Release Gate**（不可跳过）: 生产发布前必须人工批准
   - **High-Risk Gate**: 涉及安全/支付/认证变更时暂停
   - **Auto-proceed**: 所有其他步骤自动推进
4. **超时处理**: Gate 等待超过 24h 自动通知 + 超过 72h 自动取消

**涉及文件**:
- `apps/api/src/delivery-workflow/workflow-engine.service.ts` — 添加自动推进逻辑
- `apps/api/src/delivery-workflow/workflow-step-handlers.ts` — 添加风险判定
- `apps/api/src/policy-engine/policy-evaluator.service.ts` — 提供风险评估 API
- 新建 `apps/api/src/autopilot/gate-strategy.ts` — Gate 策略配置
- 新建 `apps/api/src/autopilot/auto-progression-engine.ts` — 自动推进引擎

**验收**: 一个低风险 Issue 从创建到 PR 合入全程无人工干预

### F31: 自动回滚

**当前状态**: 无回滚机制，上线异常需人工处理

**实现**:
1. **部署后监控窗口**: Merge 后进入 15min 观察期
2. **异常检测规则**:
   - 错误率突增 > 5x baseline → 触发回滚
   - P99 延迟 > 2x baseline → 触发回滚
   - Sentry new issue 数 > 阈值 → 触发回滚
3. **自动回滚流程**:
   - GitHub API revert PR → 创建 revert commit
   - 触发新的工作流实例（回滚流）
   - 生成 Incident Report（包含异常指标 + 回滚操作日志）
4. **回滚通知**: Slack/GitHub Comment 通知相关人员

**涉及文件**:
- 新建 `apps/api/src/autopilot/rollback-controller.ts`
- 新建 `apps/api/src/autopilot/anomaly-detector.ts`
- `apps/api/src/observability/observability.service.ts` — 提供 metrics 查询
- `apps/api/src/notifications/notification.service.ts` — 发送回滚通知

**验收**: 模拟错误率突增后，系统在 5min 内自动 revert PR 并生成 Incident Report

### F32: 多环境自动推进（dev → staging → production）

**当前状态**: 无环境概念，所有变更直接到生产

**实现**:
1. **环境模型**: 在 DB 中定义 `development / staging / production` 三个环境
2. **推进策略**:
   - PR merge → 自动部署到 development → 自动运行 smoke tests
   - Smoke tests 通过 → 自动推进到 staging → 运行 integration tests
   - Integration tests 通过 → 等待 Release Gate 审批 → 推进到 production
3. **环境状态跟踪**: 每个环境记录当前版本、部署时间、测试结果
4. **推进失败处理**: 任何环境测试失败 → 停止推进 + 通知 + 可选回滚

**涉及文件**:
- Prisma schema 添加 `DeploymentEnvironment` + `DeploymentRecord` 模型
- 新建 `apps/api/src/autopilot/environment-manager.ts`
- 新建 `apps/api/src/autopilot/promotion-engine.ts`
- `apps/api/src/delivery-workflow/workflow-engine.service.ts` — 集成环境推进

**验收**: 一个 PR 从 merge 到 production 经历完整的 3 环境推进流程

### F33: 交付策略学习优化

**当前状态**: 所有策略为静态配置，无学习能力

**实现**:
1. **历史数据分析**: 从已完成的交付工作流中提取指标
   - 平均交付时间、各步骤耗时、回滚率、bug 引入率
2. **策略优化建议**:
   - 识别瓶颈步骤 → 建议并行化或自动化
   - 识别高风险变更模式 → 建议增强 Gate 规则
   - 识别低效 Agent prompt → 建议优化 prompt 模板
3. **A/B 测试框架**: 对比不同策略的效果
4. **每周自动报告**: Engineering Intelligence Dashboard 展示趋势和优化建议

**涉及文件**:
- 新建 `apps/api/src/autopilot/strategy-optimizer.ts`
- 新建 `apps/api/src/autopilot/delivery-analytics.ts`
- `apps/api/src/intelligence/intelligence.service.ts` — 集成学习数据
- Prisma schema 添加 `DeliveryMetric` + `StrategyExperiment` 模型

**验收**: 系统运行 2 周后，能自动产出包含瓶颈分析和策略建议的周报

### F34: Autopilot 前端页面

**当前状态**: 无任何 Autopilot 相关 UI

**实现**:
1. **Autopilot Dashboard** (`/dashboard/autopilot/`)
   - 当前运行中的工作流状态（实时）
   - 各环境版本和健康状态
   - 最近回滚事件
2. **工作流可视化** (`/dashboard/autopilot/workflows/[id]`)
   - 步骤进度图（自动推进中/等待 Gate/已完成/失败）
   - 每个步骤的详细日志和耗时
3. **Gate 审批页面** (`/dashboard/autopilot/gates`)
   - 待审批列表（一键批准/拒绝）
   - 审批历史
4. **交付分析** (`/dashboard/autopilot/analytics`)
   - 交付趋势图
   - 瓶颈分析
   - 策略优化建议

---

## 执行优先级和建议顺序

```
Wave 1 (Store 填充) ← 最高优先级，所有后续工作依赖
    ↓
Wave 6 (部署改进) ← 可与 Wave 1 并行，无依赖
    ↓
Wave 2 (工作流处理器) ← 依赖 Wave 1
    ↓
Wave 3 (企业模块) ← 依赖 Wave 1，可与 Wave 2 并行
    ↓
Wave 7 (技术债) ← 可在 Wave 2-3 期间穿插
    ↓
Wave 4 (测试) ← 依赖 Wave 1-3
    ↓
Wave 5 (前端) ← 依赖 Wave 1-3
    ↓
Wave 8 (P7 Autopilot / T30) ← 依赖 Wave 1-6 全部完成
```

**建议启动顺序**:
1. **本周**: Wave 1 (F01-F05) + Wave 6 (F24-F26) 并行
2. **下周**: Wave 2 (F06-F09) + Wave 3 (F10-F13) 并行 + Wave 7 穿插
3. **第三周**: Wave 4 (F14-F16) + Wave 5 (F17-F23) 并行
4. **第四周起**: Wave 8 (F30-F34) P7 Autopilot

---

## 总工作量估算

| Wave | 任务数 | 预估时间 | 并行度 |
|------|--------|---------|--------|
| Wave 1: Store 填充 | 5 | 5-8 天 | F01-F05 可部分并行 |
| Wave 2: 工作流处理器 | 4 | 10-15 天 | F06-F09 可并行 |
| Wave 3: 企业模块 | 4 | 12-18 天 | F10-F13 可并行 |
| Wave 4: 测试补全 | 3 | 8-12 天 | F14-F16 可并行 |
| Wave 5: 前端页面 | 7 | 15-20 天 | F18-F23 可并行 |
| Wave 6: 部署改进 | 3 | 5-7 天 | 可与 Wave 1 并行 |
| Wave 7: 技术债 | 3 | 5-7 天 | 可穿插执行 |
| Wave 8: P7 Autopilot (T30) | 5 | 15-25 天 | F30-F34 可部分并行 |
| **总计** | **34** | **75-112 天** | 全并行 ~35-50 天 |

---

## 关键里程碑

| 里程碑 | 完成条件 | 预计时间 |
|--------|---------|---------|
| **M1: 无断裂路径** | Store 层 0 个 "not implemented" | Week 1 |
| **M2: 工作流可运行** | 至少 1 个端到端工作流完整执行 | Week 3 |
| **M3: 企业功能可用** | SSO 登录 + SCIM 同步 + RBAC | Week 5 |
| **M4: 测试 ≥ 50%** | API controller + service 测试覆盖 | Week 7 |
| **M5: 前端全覆盖** | 所有 API 功能有 UI | Week 10 |
| **M6: 生产就绪** | CD 流水线 + 监控 + 告警 | Week 10 |
| **M7: Autopilot 可用** | 低风险 Issue 全自动交付到生产 | Week 14 |

---

## 风险

| 风险 | 概率 | 缓解 |
|------|------|------|
| Wave 1 发现 Prisma schema 不完整 | 中 | 先运行 `prisma validate`，逐方法验证 |
| Wave 3 SSO 需要外部 IdP 测试 | 高 | 先实现 OIDC（GitHub/Google 为 IdP），SAML 后续 |
| Wave 5 前端缺少图表库 | 低 | 引入轻量图表库（recharts/chart.js） |
| Wave 2 工作流 handler 需要外部 API mock | 高 | 使用 GitHub API 的 Dry Run 模式或 record/replay |
| Wave 8 自动回滚误触发 | 高 | 初期保守阈值 + 人工确认模式 + 逐步放权 |
| Wave 8 多环境需要 K8s/Docker Compose 扩展 | 中 | 现有 docker-compose 支持 3 环境（不同端口），无需 K8s |
| Wave 8 策略学习数据不足 | 中 | 先用规则引擎 + 启发式，积累数据后再引入 ML |
