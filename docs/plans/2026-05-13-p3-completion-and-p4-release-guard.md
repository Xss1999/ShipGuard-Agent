# P3 补齐 + P4 Release Guard 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 补齐 P3 Agent 编排剩余功能（审批 UI + Draft PR + 多 Agent 支持），然后启动 P4 Release Guard（发布风险报告 + 上线/回滚计划 + Migration 风险分析 + Release Guard Dashboard）。

**Architecture:** 前端 Next.js server/client 组件 + 后端 NestJS API + Prisma + BullMQ。P3 补齐主要在 Web 层（审批 UI）和 API 层（Draft PR 集成）。P4 需要新数据模型、新分析引擎、新 API 端点和新 Dashboard 页面。

**Tech Stack:** TypeScript, NestJS, Next.js 14, Prisma 7.8, PostgreSQL, BullMQ, Octokit, DeepSeek LLM

**Server:** YOUR_SERVER_IP (CentOS 7, root/<redacted>)
**Current Commit:** 待定 (Task 20-24 已部署)

---

## 约束（不变）

- **不要删除或修改服务器上的其他服务数据**
- **不要启用 PR 评论写入**
- **Agent 不得写入真实仓库、推送分支或创建 draft PRs**（Task 26 例外：经人工审批后可创建 draft PR）
- **禁止 `docker commit`**
- **客户端组件 ("use client") 不能从 `@shipguard/shared` 导入运行时值**
- **`prisma migrate` 不可用** — 使用直接 psql SQL
- **API 编译用 tsc，Agent-Runner 编译用 esbuild**
- **`.next` 必须部署到 `/app/apps/web/.next`**
- **部署方式: 停止容器 → docker cp → 启动容器**

---

## Phase 11: P3 Agent 编排补齐

### Task 25: Human Approval Gate UI

**Goal:** 在 Agent Tasks Dashboard 添加审批/拒绝功能，让 admin/reviewer 能审查和操作 agent 生成的 patch。

**Files:**
- Modify: `apps/web/app/dashboard/agent-tasks/agent-tasks-client.tsx` — 添加审批/拒绝按钮
- Modify: `apps/web/app/dashboard/agent-tasks/api/route.ts` — 添加 POST 代理
- Modify: `apps/web/app/dashboard/agent-tasks/page.tsx` — 添加任务详情视图

**当前状态：**
- 后端已完整：`POST /api/v1/agent-tasks/:taskId/approve` 和 `/reject` 端点已实现
- 权限已定义：`agent:approve` / `agent:reject` 授予 owner/admin/maintainer/reviewer
- 前端缺失：表格只有只读列，无操作按钮；Next.js 路由只代理 GET

**Step 1: 更新 Next.js API 路由，支持 approve/reject POST 代理**

修改 `apps/web/app/dashboard/agent-tasks/api/route.ts`，添加 POST 处理：

```typescript
// 在现有 GET handler 之外，新增 POST handler
export async function POST(request: NextRequest) {
  const session = await currentSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const { taskId, action } = body; // action = "approve" | "reject"

  if (!taskId || !["approve", "reject"].includes(action)) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const internalToken = process.env.SHIPGUARD_INTERNAL_API_TOKEN ?? "test_internal_token";
  const apiBase = process.env.SHIPGUARD_API_BASE ?? "http://localhost:3001";

  const res = await fetch(`${apiBase}/api/v1/agent-tasks/${taskId}/${action}`, {
    method: "POST",
    headers: {
      "X-ShipGuard-Internal-Token": internalToken,
      "x-shipguard-user-id": `user_github_${session.githubId}`,
      "Content-Type": "application/json"
    }
  });

  const data = await res.json();
  return NextResponse.json(data, { status: res.status });
}
```

- [ ] 实现 POST handler
- [ ] 验证 TypeScript 编译通过

**Step 2: 在 agent-tasks-client.tsx 添加操作列**

在现有表格中添加"操作"列：

- 对 `status === "completed"` 的行，显示 "Approve" (绿色) 和 "Reject" (红色) 按钮
- 对 `status === "verification_failed"` 的行，仅显示 "Reject" 按钮
- 点击后弹窗确认："确认审批此 patch？将用于 PR #N" / "确认拒绝此 agent task？"
- 操作后乐观更新行状态
- 添加 patch 详情展开面板（点击行展开显示 patch diff、verification steps）

关键 UI 逻辑：

```typescript
// 状态判断
const canApprove = task.status === "completed";
const canReject = task.status === "completed" || task.status === "verification_failed";

// 操作调用
async function handleAction(taskId: string, action: "approve" | "reject") {
  const res = await fetch("/dashboard/agent-tasks/api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ taskId, action })
  });
  // 处理结果...
}
```

- [ ] 添加操作列按钮
- [ ] 添加确认弹窗
- [ ] 添加乐观更新
- [ ] 添加 patch 展开面板
- [ ] 验证 UI 渲染

**Step 3: 部署验证**

- [ ] 编译 Web (`next build`)
- [ ] 部署 `.next` 到服务器
- [ ] E2E 验证：在 Dashboard 上对 completed task 执行 approve/reject

---

### Task 26: Draft PR Generation

**Goal:** Agent task 审批通过后，可选创建 GitHub Draft PR，将 agent patch 应用到新分支。

**Files:**
- Create: `apps/api/src/github-pr.service.ts` — GitHub PR 创建服务
- Modify: `apps/api/src/agent-tasks.controller.ts` — 添加 draft-pr 端点
- Modify: `apps/api/src/app.module.ts` — 注册新服务

**设计决策：**
- Draft PR 创建是**可选操作**，需人工触发（POST 端点），不自动执行
- 需要仓库的 GitHub installation token 获取写权限
- 创建流程：创建新分支 → 应用 patch → push → 创建 draft PR

**Step 1: 创建 GitHub PR 服务**

```typescript
// apps/api/src/github-pr.service.ts
@Injectable()
export class GitHubPrService {
  // 使用 GitHub App installation token 创建 draft PR
  async createDraftPR(input: {
    repositoryFullName: string;
    installationId: number;
    headSha: string;
    patchText: string;
    branchName: string;
    title: string;
    body: string;
  }): Promise<{ prNumber: number; prUrl: string }> {
    // 1. 获取 installation token
    // 2. 创建分支 (refs/heads/{branchName} → headSha)
    // 3. 应用 patch 到分支（通过 Git data API 或直接 commit）
    // 4. 创建 draft PR
  }
}
```

- [ ] 实现 GitHubPrService
- [ ] 注册到 AppModule
- [ ] TypeScript 编译通过

**Step 2: 添加 draft-pr 端点**

在 `agent-tasks.controller.ts` 添加：

```typescript
@Post("/api/v1/agent-tasks/:taskId/draft-pr")
@RequirePermission("agent:approve")
async createDraftPR(@Param("taskId") taskId: string, @Req() request: Request): Promise<unknown> {
  // 1. 验证 task 状态为 approved
  // 2. 获取 patch
  // 3. 调用 GitHubPrService.createDraftPR
  // 4. 更新 task 元数据记录 draft PR URL
  // 5. 返回 draft PR 信息
}
```

- [ ] 实现 draft-pr 端点
- [ ] 添加审计日志
- [ ] TypeScript 编译通过

**Step 3: 前端添加"Create Draft PR"按钮**

在 agent-tasks-client.tsx 中，对 `status === "approved"` 的 task 显示 "Create Draft PR" 按钮。

- [ ] 添加按钮和 API 调用
- [ ] 部署验证

---

### Task 27: Multi-Agent Support

**Goal:** 支持多种外部 Agent 类型（当前只有 OpenCode），允许多个 agent 对同一任务生成方案并比较。

**Files:**
- Modify: `apps/agent-runner/src/opencode-adapter.ts` — 抽象为通用 Agent Adapter
- Create: `apps/agent-runner/src/agent-registry.ts` — Agent 注册表
- Modify: `apps/agent-runner/src/main.ts` — 支持多 agent 路由
- Modify: `apps/api/src/agent-tasks.controller.ts` — 支持 agent 类型选择

**当前状态：**
- `ExternalAgent` Prisma 模型已存在（id, organizationId, provider, command, model, enabled）
- `OpenCodeAdapter` 硬编码在 main.ts 中

**Step 1: 创建 Agent Adapter 接口和注册表**

```typescript
// apps/agent-runner/src/agent-registry.ts
export interface AgentAdapter {
  readonly name: string;
  run(input: { cwd: string; prompt?: string; env?: Record<string, string> }): Promise<OpenCodeRunResult>;
}

export class AgentRegistry {
  private adapters = new Map<string, AgentAdapter>();

  register(adapter: AgentAdapter): void {
    this.adapters.set(adapter.name, adapter);
  }

  get(name: string): AgentAdapter | undefined {
    return this.adapters.get(name);
  }

  list(): string[] {
    return [...this.adapters.keys()];
  }
}
```

- [ ] 实现 AgentRegistry
- [ ] 重构 OpenCodeAdapter 为 AgentAdapter 实现

**Step 2: 支持任务级 Agent 选择**

在 `main.ts` 中根据 task 的 `provider` 字段选择 adapter：

```typescript
const processor = new AgentTaskProcessor(store, workspace, agentRegistry, { sandboxRoot, ... });
```

AgentTaskProcessor 内部：
```typescript
const adapter = this.agentRegistry.get(task.provider) ?? this.agentRegistry.get("opencode_cli");
```

- [ ] 修改 main.ts 使用 AgentRegistry
- [ ] 修改 AgentTaskProcessor 接受 AgentRegistry

**Step 3: API 支持 agent 类型参数**

在创建 agent task 时允许指定 `provider` 字段（默认 `opencode_cli`）。

- [ ] 修改 CreateAgentTaskInput 支持 provider 字段
- [ ] 部署验证

---

### Task 28: P3 E2E 真实验证

**Goal:** 在服务器上开启 `OPENCODE_ENABLED`，用真实仓库做端到端 agent task 测试。

**注意：** 此任务需要 OpenCode CLI 在 agent-runner 容器内可用。如果不可用，则通过 FakeOpenCodeAdapter 模拟完整流程验证。

**Step 1: 确认 OpenCode 可用性**

- [ ] 检查 agent-runner 容器内是否有 opencode CLI
- [ ] 如没有，考虑替代方案（使用 DeepSeek API 直接调用作为 agent）

**Step 2: 端到端测试**

- [ ] 创建 agent task（POST /api/v1/agent-tasks）
- [ ] 验证 task 进入队列并被处理
- [ ] 验证 patch 生成和沙箱验证
- [ ] 验证审批流程（approve/reject）
- [ ] 验证 Dashboard 显示完整流程

---

## Phase 12: P4 Release Guard v1

### Task 29: Release Guard 数据模型

**Goal:** 创建 Release Guard 所需的数据库表：releases, release_reports, rollout_plans。

**Files:**
- Create: `prisma/migrations/20260513000000_p4_release_guard/migration.sql`
- Modify: `prisma/schema.prisma` — 添加 Release, ReleaseReport, RolloutPlan 模型

**数据模型设计：**

```sql
-- 发布记录
CREATE TABLE releases (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  repository_id TEXT NOT NULL REFERENCES repositories(id),
  version_tag TEXT NOT NULL,               -- 如 "v2.3.1"
  target_branch TEXT NOT NULL DEFAULT 'main',
  head_sha TEXT,
  status TEXT NOT NULL DEFAULT 'planned',  -- planned/in_progress/rolled_out/rolled_back/cancelled
  release_type TEXT NOT NULL DEFAULT 'standard', -- standard/hotfix/feature_flag
  included_pr_ids JSONB DEFAULT '[]',      -- 包含的 PR ID 列表
  release_recommendation TEXT,             -- ready_to_caution/release_with_caution/needs_fix/release_blocker
  risk_summary TEXT,
  created_by TEXT,
  released_at TIMESTAMPTZ,
  rolled_back_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(repository_id, version_tag)
);

-- 发布风险报告（每个 release 一份汇总报告）
CREATE TABLE release_reports (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  repository_id TEXT NOT NULL REFERENCES repositories(id),
  release_id TEXT NOT NULL UNIQUE REFERENCES releases(id),
  risk_level TEXT NOT NULL,                -- low/medium/high/critical
  release_recommendation TEXT NOT NULL,     -- ready_to_release/release_with_caution/needs_fix_before_release/release_blocker
  included_prs JSONB DEFAULT '[]',         -- PR 列表及各 PR 风险
  migration_risks JSONB DEFAULT '[]',      -- 数据库变更风险
  feature_flag_recommendations JSONB DEFAULT '[]',
  monitoring_plan JSONB DEFAULT '[]',      -- 上线后观察指标
  risk_justification TEXT,
  source_refs JSONB DEFAULT '[]',
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 上线/回滚计划
CREATE TABLE rollout_plans (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  repository_id TEXT NOT NULL REFERENCES repositories(id),
  release_id TEXT NOT NULL UNIQUE REFERENCES releases(id),
  rollout_strategy TEXT NOT NULL DEFAULT 'full', -- full/canary/blue_green/feature_flag
  rollout_steps JSONB DEFAULT '[]',        -- [{ step, description, approval_required }]
  rollback_steps JSONB DEFAULT '[]',       -- [{ step, description, automated }]
  approval_requirements JSONB DEFAULT '[]',
  rollback_triggers JSONB DEFAULT '[]',    -- 触发回滚的指标阈值
  estimated_duration_minutes INT,
  uncertainty_notes JSONB DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_releases_org ON releases(organization_id);
CREATE INDEX idx_releases_repo ON releases(repository_id);
CREATE INDEX idx_releases_status ON releases(status);
CREATE INDEX idx_release_reports_org ON release_reports(organization_id);
CREATE INDEX idx_rollout_plans_org ON rollout_plans(organization_id);
```

**Prisma Schema 新增：**

```prisma
model Release {
  id                String   @id
  organizationId    String   @map("organization_id")
  repositoryId      String   @map("repository_id")
  versionTag        String   @map("version_tag")
  targetBranch      String   @default("main") @map("target_branch")
  headSha           String?  @map("head_sha")
  status            String   @default("planned")
  releaseType       String   @default("standard") @map("release_type")
  includedPrIds     Json     @default("[]") @map("included_pr_ids")
  releaseRecommendation String? @map("release_recommendation")
  riskSummary       String?  @map("risk_summary")
  createdBy         String?  @map("created_by")
  releasedAt        DateTime? @map("released_at") @db.Timestamptz(6)
  rolledBackAt      DateTime? @map("rolled_back_at") @db.Timestamptz(6)
  createdAt         DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt         DateTime @updatedAt @map("updated_at") @db.Timestamptz(6)

  organization  Organization    @relation(fields: [organizationId], references: [id])
  repository    Repository      @relation(fields: [repositoryId], references: [id])
  releaseReport ReleaseReport?
  rolloutPlan   RolloutPlan?
  auditLogs     AuditLog[]

  @@unique([repositoryId, versionTag])
  @@index([organizationId])
  @@index([status])
  @@map("releases")
}

model ReleaseReport {
  id                       String   @id
  organizationId           String   @map("organization_id")
  repositoryId             String   @map("repository_id")
  releaseId                String   @unique @map("release_id")
  riskLevel                String   @map("risk_level")
  releaseRecommendation    String   @map("release_recommendation")
  includedPrs              Json     @default("[]") @map("included_prs")
  migrationRisks           Json     @default("[]") @map("migration_risks")
  featureFlagRecommendations Json   @default("[]") @map("feature_flag_recommendations")
  monitoringPlan           Json     @default("[]") @map("monitoring_plan")
  riskJustification        String?  @map("risk_justification")
  sourceRefs               Json     @default("[]") @map("source_refs")
  generatedAt              DateTime @default(now()) @map("generated_at") @db.Timestamptz(6)
  createdAt                DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt                DateTime @updatedAt @map("updated_at") @db.Timestamptz(6)

  organization Organization @relation(fields: [organizationId], references: [id])
  repository   Repository   @relation(fields: [repositoryId], references: [id])
  release      Release      @relation(fields: [releaseId], references: [id])

  @@index([organizationId])
  @@map("release_reports")
}

model RolloutPlan {
  id                     String   @id
  organizationId         String   @map("organization_id")
  repositoryId           String   @map("repository_id")
  releaseId              String   @unique @map("release_id")
  rolloutStrategy        String   @default("full") @map("rollout_strategy")
  rolloutSteps           Json     @default("[]") @map("rollout_steps")
  rollbackSteps          Json     @default("[]") @map("rollback_steps")
  approvalRequirements   Json     @default("[]") @map("approval_requirements")
  rollbackTriggers       Json     @default("[]") @map("rollback_triggers")
  estimatedDurationMinutes Int?   @map("estimated_duration_minutes")
  uncertaintyNotes       Json     @default("[]") @map("uncertainty_notes")
  createdAt              DateTime @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt              DateTime @updatedAt @map("updated_at") @db.Timestamptz(6)

  organization Organization @relation(fields: [organizationId], references: [id])
  repository   Repository   @relation(fields: [repositoryId], references: [id])
  release      Release      @relation(fields: [releaseId], references: [id])

  @@index([organizationId])
  @@map("rollout_plans")
}
```

- [ ] 创建 migration SQL
- [ ] 更新 Prisma schema
- [ ] 在 Organization/Repository 模型添加 relation 字段
- [ ] 在服务器上通过 psql 执行 migration SQL
- [ ] 验证表创建成功

---

### Task 30: Release Risk Report API

**Goal:** 实现 Release Guard 核心分析引擎和 API 端点——汇总 release candidate 的所有 PR 风险、migration 风险和上线建议。

**Files:**
- Create: `apps/api/src/releases.controller.ts` — Release CRUD + 风险分析 API
- Create: `apps/api/src/release-analysis.service.ts` — Release 风险分析引擎
- Modify: `apps/api/src/app.module.ts` — 注册新控制器和服务

**API 端点设计：**

| 端点 | 方法 | 说明 |
|------|------|------|
| `/api/v1/orgs/:orgId/releases` | GET | 列出组织的所有 release |
| `/api/v1/orgs/:orgId/releases` | POST | 创建 release（指定 PR 列表） |
| `/api/v1/releases/:releaseId` | GET | 获取 release 详情 |
| `/api/v1/releases/:releaseId/analyze` | POST | 触发风险分析 |
| `/api/v1/releases/:releaseId/report` | GET | 获取 Release Risk Report |
| `/api/v1/releases/:releaseId/rollout-plan` | GET | 获取 Rollout/Rollback Plan |

**分析引擎逻辑（ReleaseAnalysisService）：**

```
输入: release (包含 PR 列表 + head_sha)
处理:
  1. 获取每个 PR 的 analysis_report（从 analysis_reports 表）
  2. 汇总风险:
     - 每个PR的 risk_level → release 整体 risk_level 取最高
     - 检查 migration 文件（扫描 diff 中的 migration 相关变更）
     - 检查 breaking change 信号（扫描 findings 中的 breaking_change 类别）
  3. 生成建议:
     - ready_to_release: 所有 PR risk_level <= medium，无 migration 风险
     - release_with_caution: 存在 high risk PR 或 migration，但有回滚计划
     - needs_fix_before_release: 存在 blocker 或 critical finding
     - release_blocker: 存在未修复的 critical vulnerability
  4. 生成 rollout_plan 建议:
     - 全量 / 灰度 / feature_flag 策略
  5. 生成 rollback_plan 建议:
     - 代码回滚步骤 + 数据库回滚步骤
  6. 输出: ReleaseReport + RolloutPlan
```

- [ ] 实现 ReleaseAnalysisService
- [ ] 实现 ReleasesController
- [ ] 注册到 AppModule
- [ ] TypeScript 编译通过
- [ ] 部署验证

---

### Task 31: Migration Risk Analysis

**Goal:** 检测 release 中的数据库变更，评估 migration 风险（backward compatibility、锁表风险、回滚能力）。

**Files:**
- Create: `apps/api/src/migration-analyzer.ts` — Migration 文件检测和风险分析
- Modify: `apps/api/src/release-analysis.service.ts` — 集成 migration 分析

**分析逻辑：**

```typescript
interface MigrationRisk {
  file_path: string;              // migration 文件路径
  risk_level: "low" | "medium" | "high" | "critical";
  risks: string[];                // 具体风险描述
  has_rollback: boolean;          // 是否有回滚
  estimated_impact: string;       // 影响评估
}

// 检测模式:
// 1. 扫描 diff 中的 migration 目录 (prisma/migrations/, db/migrate/, migrations/)
// 2. 检查关键字: ALTER TABLE, DROP COLUMN, DROP TABLE, ADD COLUMN NOT NULL, RENAME
// 3. 评估:
//    - DROP → critical (不可逆)
//    - ADD NOT NULL without DEFAULT → high (可能锁表)
//    - RENAME → medium (需要双写)
//    - ADD with DEFAULT → low (安全)
//    - CREATE TABLE → low
```

- [ ] 实现 MigrationAnalyzer
- [ ] 集成到 ReleaseAnalysisService
- [ ] 添加单元测试
- [ ] 部署验证

---

### Task 32: Release Guard Dashboard

**Goal:** 创建 Release Guard Dashboard 页面，展示 release 列表、风险报告和上线/回滚计划。

**Files:**
- Create: `apps/web/app/dashboard/releases/page.tsx` — Release 列表页面
- Create: `apps/web/app/dashboard/releases/releases-client.tsx` — 客户端组件
- Create: `apps/web/app/dashboard/releases/[releaseId]/page.tsx` — Release 详情页面
- Create: `apps/web/app/dashboard/releases/[releaseId]/release-detail-client.tsx` — 详情客户端组件
- Create: `apps/web/app/dashboard/releases/api/route.ts` — API 代理
- Modify: 所有 dashboard 页面的导航 — 添加 "Releases" 链接

**页面设计：**

**Release 列表页 (`/dashboard/releases`):**
- 表格列：Version Tag, Status, Risk Level, Recommendation, Created, Actions
- Status 颜色：planned(灰), in_progress(蓝), rolled_out(绿), rolled_back(红)
- Risk Badge 复用现有 `riskBadge` 样式
- 操作按钮：View Report, Analyze

**Release 详情页 (`/dashboard/releases/[releaseId]`):**
- 顶部：Release 概览卡片（version, status, risk_level, recommendation）
- 中部左：Included PRs 列表（每个 PR 的 risk_level + link to report）
- 中部右：Migration Risks 面板（检测到的 DB 变更和风险等级）
- 底部左：Rollout Plan（步骤列表 + 预估时间）
- 底部右：Rollback Plan（回滚步骤 + 触发条件）
- 操作按钮：Create Release, Trigger Analysis, Start Rollout

- [ ] 实现列表页 server + client 组件
- [ ] 实现详情页 server + client 组件
- [ ] 实现 API 代理路由
- [ ] 更新所有 dashboard 页面导航
- [ ] 编译部署并验证

---

## 部署流程

### 每阶段部署（无变化）

1. **Git 提交** — 每个 Task 独立 commit
2. **编译**:
   - API: `tsc -p apps/api/tsconfig.build.json`
   - Agent-Runner: `esbuild apps/agent-runner/src/main.ts --bundle --platform=node --target=node20 --outdir=apps/agent-runner/dist --format=cjs --external:@prisma/client --external:@octokit/app --external:better-sqlite3`
   - Web: `pnpm --filter @shipguard/web build`
3. **上传部署**:
   - API/Agent-Runner: tar.gz → paramiko SCP → docker cp → docker restart
   - Web: `.next` tarball → docker cp → docker restart
4. **SQL 迁移** — `docker exec shipguard_postgres psql -U shipguard_app -d shipguard_agent -f migration.sql`
5. **E2E 验证** — curl 测试新端点

---

## 预估工作量

| Phase | Tasks | 预估时间 | 难度 |
|-------|-------|---------|------|
| Phase 11 (P3 补齐) | Task 25-28 | 5-7 天 | 中 — 主要是前端 UI + GitHub API 集成 |
| Phase 12 (P4 v1) | Task 29-32 | 7-10 天 | 高 — 新数据模型 + 分析引擎 + Dashboard |
| **合计** | **8** | **12-17 天** | |

---

## 关键依赖

```text
Task 25 (Approval UI) ── 无依赖，可立即开始
Task 26 (Draft PR) ── 依赖 Task 25（审批后才能创建 PR）
Task 27 (Multi-Agent) ── 独立，可与 Task 25 并行
Task 28 (P3 E2E) ── 依赖 Task 25-27 全部完成
Task 29 (P4 数据模型) ── 独立，可与 P3 补齐并行
Task 30 (Risk Report API) ── 依赖 Task 29
Task 31 (Migration Risk) ── 依赖 Task 29，可与 Task 30 并行
Task 32 (Release Dashboard) ── 依赖 Task 30-31
```

**推荐执行顺序：**

1. **并行开始**: Task 25 (Approval UI) + Task 29 (P4 数据模型)
2. **Task 25 完成后**: Task 26 (Draft PR)
3. **Task 29 完成后**: Task 30 (Risk API) + Task 31 (Migration Risk) 并行
4. **Task 30-31 完成后**: Task 32 (Release Dashboard)
5. **最后**: Task 27 (Multi-Agent) + Task 28 (P3 E2E)
