# ShipGuard-Agent 下一步开发计划

> **生成日期**: 2026-05-13
> **当前 Commit**: `5a4a43a` (fix: resolve 3 remaining issues)
> **当前状态**: P0-P4 全部完成，P5-P7 Beta 功能已完成，E2E 验证通过
> **技术栈**: TypeScript, NestJS, Next.js 14, Prisma 7.8, PostgreSQL, BullMQ, DeepSeek LLM, Docker

---

## 一、当前完成度总览

### 已完成功能（全量无桩代码）

| 阶段 | 功能 | 状态 |
|------|------|------|
| P0 | GitHub App + Webhook + PR Context + LLM 分析 + Evidence Pack + Check 发布 | ✅ |
| P1 | Dashboard v1 + Team Management + Rules Editor + Team Memory + Analytics + Feedback Loop | ✅ |
| P2 | Issue-to-Plan 异步管道 + SourceProvider 抽象 + Slack 通知 + Benchmark v2 | ✅ |
| P3 | Agent Orchestration + Multi-Agent Registry + Human Approval Gate + Draft PR + E2E 真实验证 | ✅ |
| P4 | Release Guard 数据模型 + Risk Report API + Migration Analyzer + Release Dashboard | ✅ |
| Beta | 结构化日志 + Redis 限流 + 数据导出 + Metrics + Admin 面板 | ✅ |

### 代码库规模

- **API**: 24 个控制器，60+ 端点，0 个 TODO/FIXME
- **Worker**: 22 个源文件，完整分析管道
- **Agent-Runner**: 13 个源文件，2 个 Adapter（opencode_cli + deepseek_api）
- **Web**: 16 个页面，全部功能完整
- **Shared**: 1009 行类型定义，0 处未使用
- **Prisma**: 19 个模型，14 个迁移

### 已知问题

| 问题 | 严重度 | 影响 |
|------|--------|------|
| API 控制器单元测试覆盖率 ~15% | 高 | 重构风险大，回归 bug 难发现 |
| Dashboard 客户端组件 0 测试 | 中 | UI 回归无保障 |
| 6 个控制器缺少 `@RequirePermission` | 中 | 权限声明不完整 |
| 缺少架构文档和 API Reference | 中 | 新成员上手难 |
| 无增量审查（每次全量分析） | 中 | 成本高，响应慢 |
| 无行内 PR 评论（仅 Check Run） | 高 | 用户体验差距 |

---

## 二、开发方向与优先级

### 方向选择依据

1. **竞品差距**：CodeRabbit / Copilot 均支持行内评论和增量审查，这是 PR review 工具的核心交互方式
2. **产品质量**：测试覆盖不足是最大的技术风险
3. **用户价值**：交互式审查（@mention + 行内评论）直接提升日常使用体验
4. **路线图对齐**：P5（自动维护）需要稳固的测试基础

### 开发阶段

```
Phase 8: 质量加固（测试 + 安全 + 文档）
    ↓
Phase 9: 核心交互升级（行内评论 + 增量审查 + @mention）
    ↓
Phase 10: 智能增强（自适应学习 + CI 集成 + 配置版本化）
    ↓
Phase 11: P5 自动维护（Auto Fix + Auto Test + Dependency）
    ↓
Phase 12: 生产就绪（性能优化 + 监控 + SLA）
```

---

## Phase 8: 质量加固（2-3 周）

> 目标：将测试覆盖率从 ~25% 提升到 ~60%，补全安全声明，完善文档。

### Task 33: API 控制器单元测试套件

**Goal**: 为所有 24 个控制器补全单元测试，覆盖率目标 ≥60%。

**Files:**
- Create: `apps/api/src/*.spec.ts` (24 个测试文件)
- Modify: `tsconfig.test.json` — 如需调整 test 配置

**测试策略**:
- 每个 controller 使用 `InMemoryShipGuardStore` mock
- 测试覆盖：正常流程、权限拒绝、参数验证、错误处理
- 优先级排序（先写最关键的）：

| 优先级 | 控制器 | 原因 |
|--------|--------|------|
| P0 | AgentTasksController | 最复杂（8 个端点 + 生命周期） |
| P0 | ReleasesController | 新功能，0 测试 |
| P0 | RulesController | 规则引擎核心 |
| P1 | AnalysisJobsController | 分析管道入口 |
| P1 | PlansController | Plan 生命周期 |
| P1 | MembersController | RBAC 关键路径 |
| P2 | 其余 18 个控制器 | CRUD 类，模板化测试 |

**实现模式**:
```typescript
// 示例：ReleasesController 测试
describe("ReleasesController", () => {
  let controller: ReleasesController;
  let store: InMemoryShipGuardStore;

  beforeEach(() => {
    store = new InMemoryShipGuardStore();
    // seed test data
    controller = new ReleasesController(store, releaseAnalysisService);
  });

  describe("POST /api/v1/orgs/:orgId/releases", () => {
    it("should create release with valid input", async () => { ... });
    it("should reject duplicate version_tag", async () => { ... });
    it("should require organization membership", async () => { ... });
  });
});
```

- [ ] Task 33a: P0 控制器测试（AgentTasks, Releases, Rules）— 预计 50+ 用例
- [ ] Task 33b: P1 控制器测试（AnalysisJobs, Plans, Members）— 预计 40+ 用例
- [ ] Task 33c: P2 控制器测试（剩余 18 个）— 预计 80+ 用例
- [ ] 验证：`pnpm test` 全部通过，覆盖率报告 ≥60%

---

### Task 34: Agent-Runner 测试补全

**Goal**: 为 agent-runner 核心组件补全单元测试。

**Files:**
- Create: `apps/agent-runner/src/deepseek-adapter.spec.ts`
- Create: `apps/agent-runner/src/agent-registry.spec.ts`
- Create: `apps/agent-runner/src/github-workspace-client.spec.ts`
- Create: `apps/agent-runner/src/persistence/prisma-agent-runner-store.spec.ts`

**测试重点**:
- `DeepSeekApiAdapter`: mock fetch，测试 API 调用、超时、错误处理、文件变更解析
- `AgentRegistry`: 注册、查找、默认回退、重复注册
- `GitHubAppWorkspaceClient`: 本地仓库路径检查、git clone fallback
- `PrismaAgentRunnerStore`: 使用 testcontainers 或 mock Prisma

- [ ] DeepSeekApiAdapter 测试（mock HTTP）
- [ ] AgentRegistry 测试
- [ ] GitHubAppWorkspaceClient 测试（mock fs/git）
- [ ] 验证：全量测试通过

---

### Task 35: RBAC 权限声明补全

**Goal**: 为缺少 `@RequirePermission` 的 6 个控制器补全权限装饰器。

**Files:**
- Modify: `apps/api/src/users.controller.ts`
- Modify: `apps/api/src/agent-tasks.controller.ts`
- Modify: `apps/api/src/report-feedback.controller.ts`
- Modify: `apps/api/src/finding-feedback.controller.ts`
- Modify: `apps/api/src/report-sessions.controller.ts`

**权限映射**:
| 端点 | 建议权限 |
|------|---------|
| `POST /api/v1/users/upsert` | `member:read`（自动 upsert 不需要显式权限） |
| `POST /api/v1/agent-tasks` | `agent:create` |
| `POST /api/v1/reports/:id/feedback` | `report:feedback` |
| `POST /api/v1/reports/:id/findings/:idx/feedback` | `report:feedback` |
| `POST /api/v1/reports/:id/sessions` | `report:read` |

**同时修复**: `RulesController` 中 `NotFoundException` → `BadRequestException`（4 处状态码错误）

- [ ] 补全 @RequirePermission 装饰器
- [ ] 修复 RulesController 状态码
- [ ] 更新 shared 包的权限枚举
- [ ] 编译 + 测试通过
- [ ] 部署验证

---

### Task 36: 文档体系完善

**Goal**: 建立项目文档基线，覆盖架构、API、部署三个维度。

**Files:**
- Create: `docs/architecture.md` — 系统架构图 + 模块关系
- Create: `docs/api-reference.md` — OpenAPI 风格 API Reference
- Create: `docs/deployment.md` — 生产部署手册
- Create: `docs/contributing.md` — 贡献指南
- Modify: `README.md` — 补全项目概览

**架构文档应包含**:
```
GitHub Webhook → API (NestJS) → BullMQ → Worker (分析) → GitHub Check
                                   ↓
                            Agent-Runner (opencode/DeepSeek) → Patch → 验证 → 审批
                                   ↓
                              Web (Next.js) ← OAuth → GitHub
```

- [ ] 系统架构文档（模块图 + 数据流 + 技术选型）
- [ ] API Reference（所有 60+ 端点的请求/响应格式）
- [ ] 部署手册（服务器要求、Docker 配置、环境变量、Cloudflare Tunnel）
- [ ] 贡献指南（本地开发、测试、提交规范）
- [ ] README 更新

---

## Phase 9: 核心交互升级（3-4 周）

> 目标：从"外部 Check Run"升级为"PR 中的智能 Reviewer"，对齐 CodeRabbit/Copilot 的核心交互模式。

### Task 37: 行内 PR 评论（Inline Review Comments）

**Goal**: 将 Finding 直接以行内评论形式发布到 PR diff 上，而非仅通过 Check Run。

**Files:**
- Create: `apps/worker/src/github/github-review-publisher.ts`
- Modify: `apps/worker/src/analysis/analysis-job-processor.ts` — 集成 review publisher
- Modify: `apps/api/src/persistence/shipguard-store.port.ts` — 添加 review comment 存储
- Modify: `prisma/schema.prisma` — 添加 `review_comments` 表

**设计**:
```
Finding → 生成 Inline Comment → POST /repos/{owner}/{repo}/pulls/{pr}/comments
                                         ↓
                              GitHub PR Review API (batch submit)
```

**关键逻辑**:
1. 按 Finding 的 `file_path` + `line_range` 映射到 diff position
2. 使用 GitHub Review API 批量提交（一个 Review 包含多个 Comment）
3. 支持 `COMMENT` / `REQUEST_CHANGES` / `APPROVE` 三种 Review 类型
4. 可配置：仅 High 及以上才发评论（减少噪音）

**配置扩展**:
```typescript
interface RepositorySettings {
  // ... 现有字段
  review_comment_mode: "check_only" | "inline_comments" | "inline_with_check";
  review_comment_min_severity: "high" | "medium" | "low";
  review_comment_grouping: boolean; // 同文件 findings 合并为一条评论
}
```

- [ ] 设计 review_comments 数据模型
- [ ] 实现 GitHubReviewPublisher（Review API 批量提交）
- [ ] 集成到 AnalysisJobProcessor
- [ ] 添加配置开关（默认 check_only，不破坏现有行为）
- [ ] 部署 + 真实 PR 验证

---

### Task 38: 增量审查（Incremental Review）

**Goal**: 每次 push 仅分析新增变更，降低 LLM 成本，提高响应速度。

**Files:**
- Modify: `apps/worker/src/analysis/analysis-job-processor.ts` — 增量检测逻辑
- Modify: `apps/worker/src/github/github-pr-context-client.ts` — 获取 previous commit diff
- Modify: `apps/api/src/persistence/shipguard-store.port.ts` — 存储历史分析结果

**设计**:
```
PR synchronize 事件
  → 检查是否有 previous analysis_report
  → 获取 previous_head_sha → current_head_sha 的 diff
  → 仅将新增变更文件加入分析范围
  → 复用 previous findings 中未变更文件的结果
  → 生成增量 report（标记 new/unchanged/updated findings）
```

**关键数据结构**:
```typescript
interface IncrementalAnalysisInput {
  previousReportId: string;
  newChangedFiles: string[];     // 仅新变更的文件
  removedFiles: string[];        // 已删除的文件
  unchangedFiles: string[];      // 未变更的文件（复用 findings）
}
```

**策略**:
- 首次分析（opened）：全量分析
- 后续分析（synchronize）：增量分析，复用未变更文件的 findings
- 强制全量：保留"重新分析"按钮功能

**预期效果**:
- LLM token 消耗降低 40-70%（取决于 PR 迭代模式）
- 响应速度提升 2-5x

- [ ] 存储层：记录 previous_head_sha 和 analysis 映射
- [ ] Worker：增量 diff 计算 + findings 复用逻辑
- [ ] LLM prompt 调整：标记哪些 findings 来自增量分析
- [ ] 前端：区分展示 new/unchanged findings
- [ ] E2E 验证：真实 PR 的多 push 场景

---

### Task 39: @shipguard 交互命令

**Goal**: 在 PR 评论中使用 `@shipguard` 触发操作，融入开发者已有工作流。

**Files:**
- Modify: `apps/api/src/webhooks/github-webhook.service.ts` — 监听 `issue_comment` 事件
- Create: `apps/api/src/commands/shipguard-command-handler.ts` — 命令解析和路由
- Modify: `apps/api/src/app.module.ts` — 注册新 handler

**支持的命令**:
| 命令 | 功能 | 权限 |
|------|------|------|
| `@shipguard re-analyze` | 触发重新分析 | repo write |
| `@shipguard ignore <finding>` | 忽略指定 finding | repo write |
| `@shipguard focus <path>` | 聚焦分析指定路径 | repo write |
| `@shipguard explain <finding>` | 展开解释 finding | repo read |
| `@shipguard status` | 显示当前分析状态 | repo read |
| `@shipguard pause` | 暂停后续自动分析 | repo admin |
| `@shipguard resume` | 恢复自动分析 | repo admin |

**设计**:
```
issue_comment webhook (created)
  → 检查是否 mention @shipguard
  → 解析命令
  → 权限校验（comment author 的 repo 权限）
  → 执行操作
  → 回复评论确认结果
```

- [ ] issue_comment webhook 接收
- [ ] 命令解析器
- [ ] 命令执行（re-analyze, status, explain, pause/resume）
- [ ] GitHub 评论回复
- [ ] 权限校验（利用已有 GitHub repo permission checker）
- [ ] 部署验证

---

### Task 40: 风险分组归类

**Goal**: 将同类 findings 聚合展示，减少 reviewer 信息疲劳。

**Files:**
- Modify: `apps/worker/src/analysis/evidence-pack.ts` — 添加分组逻辑
- Modify: `apps/web/app/reports/[reportId]/page.tsx` — 分组 UI

**分组维度**:
1. **按风险类型**: security / performance / maintainability / testing / compatibility
2. **按文件路径**: 同一文件的多条 findings 合并展示
3. **按严重度**: Critical → High → Medium → Low 折叠展示

- [ ] Evidence Pack 添加 grouping 字段
- [ ] Worker 分析时自动归类
- [ ] 前端分组折叠展示
- [ ] 部署验证

---

## Phase 10: 智能增强（2-3 周）

> 目标：从静态规则进化为自适应学习系统，融入 CI/CD 上下文。

### Task 41: 自适应学习（Adaptive Learnings）

**Goal**: 从团队的 feedback 模式自动学习审查偏好，无需手动配置规则。

**Files:**
- Create: `apps/worker/src/analysis/adaptive-learner.ts`
- Modify: `apps/worker/src/analysis/analysis-job-processor.ts` — 集成 learner
- Modify: `apps/api/src/persistence/shipguard-store.port.ts` — learning 存储

**设计**:
```
Finding Feedback (accept/reject/dismiss)
  → 统计 pattern: { file_pattern, finding_type, action }
  → 当同一 pattern 被 dismiss ≥3 次时
  → 自动生成 suppression rule（需人工确认）
  → 自动降低同类 future findings 的 severity
  
当同一 pattern 被接受并 acted upon ≥3 次时
  → 自动提升为 team rule candidate
  → 标记 confidence: "auto_suggested"
```

- [ ] Feedback pattern 统计引擎
- [ ] 自动 suppression 规则生成
- [ ] 自动 rule candidate 提升
- [ ] 与 RulesController 集成
- [ ] 部署验证

---

### Task 42: CI 失败日志分析

**Goal**: 读取 GitHub Actions 的失败日志，将构建/测试失败融入 PR 审查。

**Files:**
- Create: `apps/worker/src/github/actions-log-reader.ts`
- Modify: `apps/worker/src/analysis/analysis-job-processor.ts` — 集成 CI 上下文

**设计**:
```
PR synchronize
  → 获取 PR 关联的 Check Runs (GitHub API)
  → 过滤失败/警告的 Check Runs
  → 下载失败 job 的日志 (Actions API)
  → 提取关键错误信息（类型错误、测试失败、lint 错误）
  → 融入 Evidence Pack 的 CI 上下文部分
  → LLM 分析时考虑 CI 失败的根因
```

- [ ] GitHub Actions 日志读取器
- [ ] 日志关键信息提取（错误分类）
- [ ] Evidence Pack 扩展（CI context 字段）
- [ ] LLM prompt 增加 CI 上下文
- [ ] 部署验证

---

### Task 43: 配置版本化（.shipguard.yaml）

**Goal**: 支持 YAML 文件管理仓库配置，替代纯数据库配置。

**Files:**
- Create: `packages/shared/src/config/shipguard-config-schema.ts` — YAML schema 定义
- Modify: `apps/worker/src/github/github-pr-context-client.ts` — 读取配置文件
- Modify: `apps/worker/src/analysis/analysis-job-processor.ts` — 合并配置

**配置文件格式**:
```yaml
# .shipguard.yaml — 放在仓库根目录
version: 1

review:
  mode: "inline_comments"          # check_only | inline_comments | inline_with_check
  min_severity: "medium"           # 仅 medium 及以上才发评论
  grouping: true                   # 同文件 findings 合并

rules:
  enabled_template_rules:
    migration_rollback_required: true
    auth_security_requires_tests: true
  custom_rules:
    - name: "require_jest_snapshot"
      pattern: "**/*.test.ts"
      description: "UI 组件变更应包含 snapshot 测试"
      severity: "medium"

paths:
  high_risk:
    - pattern: "services/billing/**"
      reason: "支付核心模块，变更需两人 review"
    - pattern: "migrations/**"
      reason: "数据库变更需 DBA 确认"
  
notifications:
  slack:
    enabled: true
    min_severity: "high"

ignore:
  - "**/*.md"
  - "docs/**"
```

**合并策略**: 文件配置 → 数据库配置 → 默认值（文件优先级最高）

- [ ] YAML schema 定义和验证
- [ ] Worker 启动时读取 .shipguard.yaml
- [ ] 配置合并逻辑（file > db > defaults）
- [ ] 前端 Settings 页面支持"从文件导入"
- [ ] 部署验证

---

## Phase 11: P5 自动维护（4-5 周）

> 目标：让 ShipGuard 自动发现低风险维护任务，生成修复 PR，通过 Evidence Pack 验证。

### Task 44: Auto Fix v1 — 低风险自动修复

**Goal**: 对确定性高、风险低的问题（typo、import 排序、简单 lint fix），自动生成修复 PR。

**Files:**
- Create: `apps/worker/src/analysis/auto-fix-engine.ts` — 自动修复引擎
- Modify: `apps/agent-runner/src/agent-task-processor.ts` — 支持 auto_fix task type

**自动修复范围（P5 初期仅支持确定性修复）**:
| 类型 | 示例 | 风险 |
|------|------|------|
| ESLint auto-fix | `console.log` 删除、未使用变量 | 极低 |
| Import 排序 | `import` 语句按规范排序 | 极低 |
| 简单 Typo | 变量名拼写错误 | 低 |
| 缺失 return | 函数末尾缺失 `return` | 低 |
| 缺失测试骨架 | 为新文件生成 `.spec.ts` 骨架 | 低 |

**安全约束**:
- Auto Fix PR 必须标记为 `automated: true`
- 必须通过 CI 才允许合并
- 每天最多 N 个 Auto Fix PR（可配置）
- 可按目录白名单限制

- [ ] Auto Fix 引擎（规则匹配 + 代码生成）
- [ ] Auto Fix PR 创建流程
- [ ] 安全限制和速率控制
- [ ] Dashboard 展示 Auto Fix 统计
- [ ] 部署验证

---

### Task 45: Auto Test Generation v1

**Goal**: 为缺少测试的文件自动生成测试骨架。

**Files:**
- Modify: `apps/agent-runner/src/agent-task-processor.ts` — 支持 auto_test task type
- Modify: `apps/worker/src/analysis/analysis-job-processor.ts` — 触发条件

**流程**:
```
分析完成 → 发现 missing_tests
  → 创建 auto_test 类型的 agent task
  → Agent 生成测试文件
  → 沙箱验证（pnpm test）
  → 人工审批（Auto Test PR 需要 review）
```

- [ ] Auto Test task type 定义
- [ ] Agent prompt 调整（测试生成专用）
- [ ] 测试验证流程（需 pnpm 可用）
- [ ] 部署验证

---

### Task 46: Dependency 安全扫描

**Goal**: 检测 package.json / lockfile 中的已知漏洞依赖。

**Files:**
- Create: `apps/worker/src/analysis/dependency-scanner.ts`
- Modify: `apps/worker/src/analysis/evidence-pack.ts` — 添加 dependency findings

**扫描范围**:
- `package.json` 中的直接依赖
- `pnpm-lock.yaml` 中的间接依赖
- 已知 CVE 匹配（本地数据库或 API）
- License 合规检查

- [ ] 依赖解析器（package.json + lockfile）
- [ ] CVE 数据源（npm audit API 或 OSV API）
- [ ] Evidence Pack 扩展
- [ ] 前端展示依赖风险
- [ ] 部署验证

---

## Phase 12: 生产就绪（2-3 周）

> 目标：达到生产 SLA 要求，支撑真实团队日常使用。

### Task 47: 性能优化

**Goal**: 分析和优化关键路径性能。

**优化目标**:
| 指标 | 当前 | 目标 |
|------|------|------|
| PR 分析延迟（首次） | ~30s | <15s |
| PR 分析延迟（增量） | ~30s | <8s |
| Dashboard 首屏加载 | ~2s | <1s |
| API P99 延迟 | 未知 | <500ms |

**优化手段**:
- LLM 调用：流式响应 + 提前终止
- 数据库：查询优化 + 索引调优 + 连接池
- 前端：ISR/SSR 缓存 + 分页优化
- Worker：并发度调优 + 队列优先级

- [ ] 性能基准测试
- [ ] LLM 流式响应
- [ ] 数据库查询优化
- [ ] 前端加载优化
- [ ] 部署验证

---

### Task 48: 监控告警体系

**Goal**: 建立完整的生产监控和告警。

**Files:**
- Modify: `apps/api/src/metrics.controller.ts` — 补全 Prometheus metrics
- Create: `deploy/monitoring/` — Grafana Dashboard JSON + 告警规则

**监控维度**:
| 类别 | 指标 |
|------|------|
| 业务 | 分析完成率、平均延迟、Finding 采纳率 |
| 系统 | API QPS/延迟/P99、Worker 队列深度、Agent 任务成功率 |
| LLM | Token 消耗/成本、API 错误率、平均响应时间 |
| 基础设施 | CPU/Memory/Disk、PostgreSQL 连接数、Redis 内存 |

- [ ] Prometheus metrics 补全
- [ ] Grafana Dashboard 模板
- [ ] 告警规则（关键指标）
- [ ] 部署验证

---

### Task 49: 数据库备份与恢复

**Goal**: 建立生产数据库的自动备份和恢复流程。

- [ ] PostgreSQL 自动备份脚本（pg_dump + S3 上传）
- [ ] 恢复测试流程
- [ ] 数据保留策略（备份保留 30 天）
- [ ] 文档

---

## 三、依赖关系图

```
Phase 8 (质量加固)
├── Task 33 (API 测试) ──→ Task 35 (RBAC) ──→ Task 37 (行内评论)
├── Task 34 (Agent 测试)                              ↓
└── Task 36 (文档)                           Task 38 (增量审查)
                                                     ↓
Phase 9 (交互升级)                          Task 39 (@shipguard 命令)
├── Task 37 (行内评论) ──→ Task 40 (风险分组)        ↓
├── Task 38 (增量审查)                        Task 41 (自适应学习)
└── Task 39 (@shipguard) ──────────────────────────→↓
                                                     ↓
Phase 10 (智能增强)                          Task 42 (CI 日志分析)
├── Task 41 (自适应学习)                              ↓
├── Task 42 (CI 集成)                        Task 43 (配置版本化)
└── Task 43 (配置版本化)                              ↓
                                                     ↓
Phase 11 (P5 自动维护)                       Task 44 (Auto Fix)
├── Task 44 (Auto Fix) ──→ Task 45 (Auto Test)       ↓
├── Task 45 (Auto Test)                      Task 46 (Dependency 扫描)
└── Task 46 (Dependency)                             ↓
                                                     ↓
Phase 12 (生产就绪)                          Task 47 (性能优化)
├── Task 47 (性能) ──→ Task 48 (监控)                ↓
├── Task 48 (监控)                            Task 49 (备份恢复)
└── Task 49 (备份)
```

---

## 四、时间线

| Phase | Tasks | 预估时间 | 可并行 |
|-------|-------|---------|---------|
| Phase 8 (质量加固) | 33-36 | 2-3 周 | Task 33/34/36 可并行，35 依赖 33 |
| Phase 9 (交互升级) | 37-40 | 3-4 周 | 37/38/39 可并行，40 依赖 37 |
| Phase 10 (智能增强) | 41-43 | 2-3 周 | 41/42 可并行，43 独立 |
| Phase 11 (P5 自动维护) | 44-46 | 4-5 周 | 44/46 可并行，45 依赖 44 |
| Phase 12 (生产就绪) | 47-49 | 2-3 周 | 47/49 可并行，48 依赖 47 |
| **合计** | **17 Tasks** | **13-18 周** | |

---

## 五、风险与缓解

| 风险 | 概率 | 影响 | 缓解 |
|------|------|------|------|
| 行内评论触发 GitHub rate limit | 中 | 高 | 批量提交 + 降级到 Check Run |
| 增量分析 findings 合并逻辑复杂 | 高 | 中 | 充分的单元测试 + 渐进式上线 |
| LLM 成本随用户量线性增长 | 高 | 高 | 增量审查降成本 + 模型分层（简单问题用小模型） |
| Auto Fix 生成错误代码 | 中 | 高 | 强制 CI 通过 + 人工审批 + 白名单 |
| 配置文件与数据库冲突 | 低 | 低 | 文件优先策略 + 冲突检测 |
| DeepSeek API 不稳定 | 中 | 高 | 多模型 fallback（OpenCode → DeepSeek → OpenAI） |

---

## 六、成功指标

### Phase 8 完成标准
- [x] 测试覆盖率 ≥60%（API + Agent-Runner）
- [x] 所有控制器有 `@RequirePermission`
- [x] 4 份核心文档完成

### Phase 9 完成标准
- [x] 真实 PR 上能看到 ShipGuard 行内评论
- [x] 增量分析成本降低 ≥40%
- [x] `@shipguard re-analyze` 可在 PR 中触发重新分析

### Phase 10 完成标准
- [x] 团队 dismiss ≥3 次的 pattern 自动降级
- [x] CI 失败日志出现在 Evidence Pack 中
- [x] `.shipguard.yaml` 可用于配置

### Phase 11 完成标准
- [x] Auto Fix PR 被 merge 率 >30%
- [x] 依赖漏洞检测准确率 >90%

### Phase 12 完成标准
- [x] PR 分析 P99 <15s
- [x] Grafana Dashboard 展示所有核心指标
- [x] 数据库备份自动运行
