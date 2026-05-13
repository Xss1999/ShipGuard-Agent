# Beta 发布就绪 + P3 Agent 编排计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 完成 Beta 发布验证，修复遗留问题，推进 P3 Agent 编排功能。

**Server:** YOUR_SERVER_IP (CentOS 7, root/<redacted>)
**Current Commit:** `679b5f6`
**Completion Status:** P0-P2 ~100%, P3 (Agent Runner 基础) ~30%, P4-P7 Beta 加固 ~100%

---

## 当前进度回顾

| Phase | Tasks | Commit | 状态 |
|-------|-------|--------|------|
| Sprint 15-20 | P0-P2 全部功能 | `443bf76` → `5ff80a3` | ✅ PR审查 + Issue-to-Plan + 通知 |
| Phase 2 (P3 UI) | Task 7-9 | `78ec54b` | ✅ Finding过滤 + 状态操作 + Repo设置 |
| Phase 3 (P4) | Task 10-11 | `0a7ceb1` + `cc69b95` | ✅ Admin面板 + 通知配置 + Turbopack修复 |
| Phase 4-6 (P5-P7) | Task 12-16 | `679b5f6` | ✅ 结构化日志 + Redis限流 + 数据导出 |

---

## Phase 7: Beta 发布验证

### Task 17: 完整 E2E 流程验证

**Goal:** 验证从 Webhook 到 Report 到 Plan 的完整用户流程

**测试场景：**
- [ ] **场景 1: GitHub PR Webhook → 分析 → GitHub Check**
  - 手动向 `/webhooks/github` 发送模拟 `pull_request` 事件（已有 e2e spec 覆盖）
  - 验证分析 job 入队、Worker 处理、Check 发布
  - 服务器环境：通过 `curl` 或 `docker exec` 测试

- [ ] **场景 2: GitHub Issue Webhook → Plan 生成**
  - 发送模拟 `issues` 事件
  - 验证 Plan Analysis job 入队、Engine 处理
  - 验证 Plan 出现在 `/dashboard/plans` 页面

- [ ] **场景 3: OAuth 登录 → Dashboard 浏览**
  - 验证 Cloudflare tunnel 可达
  - 验证 GitHub OAuth 回调链路
  - 验证 Dashboard 各页面渲染（Reports, Plans, Settings, Admin）

- [ ] **场景 4: Rate Limiter 429 验证**
  - 高频请求 `/api/v1/organizations` → 应返回 429 + `X-RateLimit-*` headers
  - `/healthz` 不受限

- [ ] **场景 5: 数据导出验证**
  - `GET /api/v1/orgs/:orgId/reports/export?format=csv` → CSV 下载
  - `GET /api/v1/orgs/:orgId/audit-logs/export?format=csv` → CSV 下载

- [ ] **场景 6: 结构化日志验证**
  - `docker logs shipguard_api` 输出 JSON 格式
  - `docker logs shipguard_worker` 检查格式

**Files:**
- 无新文件 — 纯验证任务
- 使用 `curl` / `docker exec` / Python paramiko 脚本

### Task 18: 技术债务清理

**Goal:** 修复开发过程中累积的技术债务

- [ ] **18a: Worker 结构化日志**
  - `apps/worker/src/` 当前没有使用结构化日志
  - Worker 的 `console.log` / `console.error` 需替换
  - 可以复用 API 的 `structured-logger.ts` 或创建 Worker 专用版本

- [ ] **18b: 健康检查 DB 错误排查**
  - `/healthz/detail` 偶发 `db: "error"` — 可能是 `getAlphaMetrics()` 在空数据时抛异常
  - 添加 try/catch + 更精确的 DB 检查（如简单 `SELECT 1`）

- [ ] **18c: Shared 包 rootDir 问题**
  - `apps/api/tsconfig.json` 的 `rootDir: "src"` 与 `@shipguard/shared` 引入冲突
  - 导致 `tsc` 和 `esbuild` 部署流程不统一
  - 解决方案：调整 tsconfig 或使用 project references

- [ ] **18d: Agent Runner 编译**
  - 当前 agent-runner 使用 TS 源码直接部署，无 dist 编译
  - 容器内需要 `tsx` 或 `ts-node` 运行
  - 确认容器内运行方式并建立一致的编译流程

---

## Phase 8: P3 Agent 编排 v1

### Task 19: Agent Runner 启用与验证

**Goal:** 让 Agent Runner 从 disabled 状态变为可测试状态

**当前状态：**
- `OPENCODE_ENABLED` 环境变量控制是否消费队列
- Agent Runner 有完整的任务处理器（workspace → opencode → patch → verification）
- 但 `OPENCODE_ENABLED !== "true"` 导致 Worker 只空转

**步骤：**
- [ ] **Step 1: 确认 Agent Runner 容器运行模式**
  - 检查容器启动命令（`node dist/main.js` vs `npx tsx src/main.ts`）
  - 如果需要编译，建立 esbuild 编译流程

- [ ] **Step 2: 添加 Agent Task 手动触发 API**
  - `POST /api/v1/agent-tasks` — 手动创建测试任务
  - `GET /api/v1/agent-tasks/:taskId` — 查看任务状态
  - `GET /api/v1/agent-tasks/:taskId/patch` — 查看生成的 patch
  - 权限：`agent:manage`

- [ ] **Step 3: Agent Task 数据模型**
  - 确认 Prisma schema 中 `AgentTask` / `AgentPatch` / `SandboxRun` / `ActionLog` 模型
  - 如缺失，通过 SQL 在服务器创建表

- [ ] **Step 4: Dashboard Agent 任务页面**
  - `/dashboard/agent-tasks` — 任务列表
  - `/dashboard/agent-tasks/[taskId]` — 任务详情（patch diff、verification steps）

### Task 20: Agent 沙箱安全加固

**Goal:** 确保 Agent Runner 在安全边界内运行

**步骤：**
- [ ] **Step 1: 网络隔离验证**
  - Agent Runner 容器只能通过代理访问 github.com
  - 不能直接访问 DB、Redis（通过 API 间接访问）

- [ ] **Step 2: 文件系统隔离**
  - Workspace 在 `/tmp/shipguard-agent-runs/` 下
  - 验证 `FORBIDDEN_PATHS` 过滤生效
  - 验证 `SECRET_LIKE_PATCH_PATTERNS` 检测生效

- [ ] **Step 3: Patch 大小限制**
  - `AGENT_MAX_PATCH_BYTES` 默认 256KB
  - 超过限制的 patch 被 reject

---

## Phase 9: 生产就绪加固

### Task 21: CI/CD 流水线

**Goal:** 建立自动化构建和部署流程

**步骤：**
- [ ] **Step 1: GitHub Actions CI**
  - PR check: `pnpm test` + `pnpm lint`
  - Build check: `next build` + `tsc --noEmit`
  - Prisma generate check

- [ ] **Step 2: 自动部署脚本**
  - 整合现有 Python 部署脚本为统一的 `deploy.sh`
  - 支持：打包 → 上传 → docker cp → restart → health check
  - 支持 rollback（从原始 image 恢复）

- [ ] **Step 3: Docker Compose 生产配置**
  - 添加 health check 到所有容器
  - 添加 restart policy
  - 添加 resource limits

### Task 22: 监控告警

**Goal:** 生产环境可观测

**步骤：**
- [ ] **Step 1: Prometheus metrics 端点**
  - `/metrics` — 暴露分析 job 计数、队列深度、错误率
  - 使用 `prom-client` npm 包

- [ ] **Step 2: 健康检查轮询脚本**
  - 5 分钟轮询 `/healthz/detail`
  - `degraded` 或 `error` 时告警

- [ ] **Step 3: 日志聚合**
  - 结构化 JSON 日志已就位
  - 添加 `docker logs` → 文件持久化
  - 或集成 Loki / ELK

---

## Phase 10: 用户体验完善

### Task 23: Onboarding 流程

**Goal:** 新用户可以自助完成 GitHub App 安装和首次使用

**步骤：**
- [ ] **Step 1: 首页引导**
  - 未安装时显示 "Install GitHub App" 按钮
  - 安装后显示 "Go to Dashboard"

- [ ] **Step 2: 快速开始文档**
  - `docs/quick-start.md` — 3 步安装指南
  - 截图或动画演示

- [ ] **Step 3: 空状态引导**
  - 无 repo 时：显示 "Install to a repository to get started"
  - 无 reports 时：显示 "Open a PR to see your first analysis"

### Task 24: 通知体验优化

**Goal:** Slack 通知实际可用

**步骤：**
- [ ] **Step 1: Slack Webhook 配置 UI**
  - Admin 面板已有基础 UI，需验证完整流程
  - "Test Notification" 按钮 → 发送测试消息到 Slack

- [ ] **Step 2: 通知模板优化**
  - 不同 severity 使用不同颜色和 emoji
  - 包含 PR link、report link、risk level badge

---

## 部署流程

### 每阶段部署（无变化）

1. **Git 提交** — 每个 Task 独立 commit
2. **编译** — API/Worker/Agent-Runner 使用 `esbuild` 编译 dist
3. **打包上传** — tar.gz → paramiko SCP
4. **容器更新**:
   - API/Worker/Agent-Runner: `docker cp dist/` → `docker restart`
   - Web: 本地 `next build` → 上传 `.next` → `docker restart`
5. **SQL 迁移**（如需要）— `docker exec shipguard_postgres psql`
6. **E2E 验证** — curl 测试新端点 + HTTP 状态码

### 部署注意事项（无变化）
- **禁止 `docker commit`**
- **客户端组件不能从 `@shipguard/shared` 导入运行时值**
- **`prisma migrate` 不可用** — 使用直接 psql SQL
- **API/Worker 编译**：本地 `esbuild` → 上传 dist → docker restart

---

## Sprint 分解与依赖

```
Phase 7 (Beta 验证): Task 17-18    — 无外部依赖，可立即开始
Phase 8 (P3 Agent):  Task 19-20    — 依赖 Task 17 验证通过
Phase 9 (生产加固):  Task 21-22    — 独立，可与 Phase 8 并行
Phase 10 (UX):       Task 23-24    — 依赖 Phase 7 验证通过
```

**推荐执行顺序：**

1. **Phase 7** → 先做 Beta 验证（确保当前功能全部正常）+ 技术债务清理
2. **Phase 9** → 生产加固（CI/CD、监控）— 与 Phase 8 并行
3. **Phase 8** → P3 Agent 编排（最复杂的部分）
4. **Phase 10** → UX 完善（最后打磨）

---

## 预估工作量

| Phase | Tasks | 预估时间 | 难度 |
|-------|-------|---------|------|
| Phase 7 (Beta 验证) | 2 | 2-3 天 | 低 — 纯验证 + 小修 |
| Phase 8 (P3 Agent) | 2 | 5-7 天 | 高 — 沙箱安全 + 数据模型 |
| Phase 9 (生产加固) | 2 | 3-5 天 | 中 — CI/CD + 监控 |
| Phase 10 (UX) | 2 | 2-3 天 | 低 — UI 引导 |
| **合计** | **8** | **12-18 天** | |

---

## 长期路线图展望

完成本计划后，ShipGuard 将达到的状态：

| 阶段 | 完成度 | 说明 |
|------|--------|------|
| P0 MVP | ✅ 100% | PR Trust Reviewer 完整可用 |
| P1 Private Alpha | ✅ 100% | Dashboard、Members、Settings、Audit、Feedback |
| P2 Beta | ✅ 100% | Issue-to-Plan、Slack、Team Memory、Export |
| P3 Agent 编排 | ~60% | Agent Runner 可用，沙箱验证，Dashboard 可视化 |
| P4 Release Guard | 0% | 下一阶段目标 |
| 生产就绪 | ~70% | 结构化日志、Rate Limit、Health Check、导出就绪 |

### 下一阶段（P4 Release Guard）预研方向

- Release Risk Report：基于 PR 分析结果生成上线风险评估
- Rollback Plan：自动生成回滚步骤
- Migration Risk：检测数据库 migration 并评估风险
- Release Check：上线前的 checklist 自动化

---

## 关键约束（不变）

- **Server:** YOUR_SERVER_IP (CentOS 7, root/<redacted>)
- **不要删除或修改服务器上的其他服务数据**
- **不要启用 PR 评论写入**
- **Agent 不得写入真实仓库、推送分支或创建 draft PRs**
- **禁止 `docker commit`**
- **客户端组件不能从 `@shipguard/shared` 导入运行时值** — 只能导入 `type`，常量需内联
- **`prisma migrate` 不可用** — 使用直接 psql SQL
- **Web 容器需要本地 `next build`**
