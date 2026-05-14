# ShipGuard-Agent 路线图对齐开发计划

> **生成日期**: 2026-05-13
> **严格对齐**: ShipGuard-Agent-Roadmap-Project-Docs.md
> **原则**: 路线图功能优先完成，非路线图功能排后

---

## 差距总览表

| 阶段 | 差距ID | 描述 | 优先级 | 当前状态 |
|------|--------|------|--------|----------|
| P0 | P0-G1 | Stale Job 无定时清理 | 🔴 高 | 无超时扫描，仅 supersede 逻辑 |
| P0 | P0-G2 | 大 PR diff 无 chunking 策略 | 🔴 高 | 全量 JSON 直传 LLM，100 文件截断 |
| P0 | P0-G3 | LLM 输出验证无正式 Schema | 🔴 高 | ad-hoc typeof/Array.includes 检查 |
| P0 | P0-G4 | 无 per-PR token 限制/成本控制 | 🔴 高 | worker 端无 max_tokens、无 usage 记录 |
| P1 | P1-G1 | 6 个 controller 缺少 @RequirePermission | 🟡 中 | RbacGuard 全局注册但无装饰器即放行 |
| P1 | P1-G2 | API 单元测试覆盖率 ~15% | 🟡 中 | 24 个 controller，大部分无测试 |
| P2 | P2-G1 | Jira 集成是空 stub | 🟡 中 | `throw Error("not yet implemented")` |
| P2 | P2-G2 | Linear 集成是空 stub | 🟡 中 | `throw Error("not yet implemented")` |
| P2 | P2-G3 | Team Memory v2 半自动沉淀缺失 | 🟡 中 | RuleCandidateGenerator 只生成 Rule |
| P2 | P2-G4 | Benchmark v2 需扩充用例 | 🟢 低 | 60 cases，缺 team_rule_false_positive 等 |
| P3 | P3-G1 | 无正式 Sandbox Policy 定义 | 🟡 中 | 硬编码正则，非结构化 policy 对象 |
| P3 | P3-G2 | 无 Multi-Agent 仲裁/比较 | 🟡 中 | 仅单 agent 任务执行 |
| P4 | P4-G1 | Feature Flag 无真实 provider 集成 | 🟡 中 | 仅文本建议，无 LaunchDarkly SDK |
| P4 | P4-G2 | Observability 集成缺失 | 🟡 中 | 仅 /metrics 端点，无 Sentry/Datadog SDK |
| P4 | P4-G3 | Rollback Plan 嵌入 RolloutPlan JSON | 🟢 低 | rollback_steps 在 rollout_plans 表 JSONB 中 |
| P4 | P4-G4 | Monitoring Plan 嵌入 ReleaseReport JSON | 🟢 低 | monitoring_plan 在 release_reports 表 JSONB 中 |
| P4 | P4-G5 | Human Gate 无 CI/CD 阻断机制 | 🟡 中 | approve/reject API 存在，无 deployment gate |
| P5 | P5-1 | Auto Fix v1 | 🆕 全新 | 未实现 |
| P5 | P5-2 | Auto Test Generation v1 | 🆕 全新 | 未实现 |
| P5 | P5-3 | Bug-to-Fix Agent | 🆕 全新 | 未实现 |
| P5 | P5-4 | Dependency Maintenance | 🆕 全新 | 未实现 |
| P5 | P5-5 | Refactor Planner | 🆕 全新 | 未实现 |
| P5 | P5-6 | Technical Debt Radar | 🆕 全新 | 未实现 |

**统计**: P0-P4 差距 17 项 | P5 全新功能 6 项 | 合计 23 个 Task

---

# Phase A: P0-P4 差距填补（T01-T17）

## T01: P0-G1 Stale Job Timeout 定时清理

- **路线图引用**: §02 P0 MVP、§16 Analysis Job Pipeline §2 状态机（`stale` 状态）
- **目标**: 添加定时扫描，清理 `queued > 30min` / `running > 15min` 的 job，防止队列堆积和资源泄漏。
- **涉及文件**:
  - `apps/worker/src/analysis/analysis-job-processor.ts` — 添加 Promise.race 超时
  - `apps/api/src/persistence/prisma/prisma-shipguard-store.ts` — 添加 `sweepStaleJobs()` 方法
  - `apps/api/src/scheduler/stale-job-sweeper.ts` — **新建**，cron 任务（每 60s）
  - `apps/api/src/app.module.ts` — 注册 ScheduleModule + StaleJobSweeper
  - `prisma/schema.prisma` — AnalysisJob 添加 `maxDuration` 字段（可选）
- **实现细节**:
  1. 在 `AnalysisJob` 模型添加 `maxDuration INT DEFAULT 900`（秒，默认 15 分钟）
  2. 在 `analysis-job-processor.ts` 的 `process()` 中用 `Promise.race([analysis, timeout(duration * 1000)])` 包装
  3. 创建 `StaleJobSweeper` 定时任务：
     - `queued > 30min` 且 `startedAt IS NULL` → 标记 `failed`，error_code `stale_queued`
     - `running > maxDuration * 2` 且 `startedAt IS NOT NULL` → 标记 `failed`，error_code `stale_running`
  4. Worker 启动时，将所有本 worker 的 `running` job 重置为 `queued`（避免重启后僵尸 job）
  5. 添加 `GET /api/v1/ops/stale-jobs` 端点（只读诊断）
- **验收标准**:
  - `queued > 30min` 的 job 在下一轮扫描后自动标记为 `failed`
  - `running > 15min` 的 job 被 Promise.race 超时中断
  - Worker 重启后前一 worker 的 running job 被重置
  - 端到端测试验证超时触发和清理
- **依赖**: 无（可独立执行）
- **工作量**: **S**（2-3 天）

---

## T02: P0-G2 Large PR Diff Chunking 策略

- **路线图引用**: §16 Analysis Job Pipeline §7 大 PR 处理（diff chunking, high-risk path 优先）
- **目标**: 当 PR patch 总量超过模型上下文窗口时，将 diff 拆分为多个 chunk 分别分析，合并结果。
- **涉及文件**:
  - `apps/worker/src/analysis/llm-analysis-engine.ts` — 添加 `chunkAndAnalyze()` 方法
  - `apps/worker/src/analysis/evidence-pack.ts` — `buildEvidencePackV1()` 支持 chunked 模式
  - `apps/worker/src/analysis/analysis-job-processor.ts` — 添加 chunk 决策逻辑
  - `apps/worker/src/github/github-app-pr-context-client.ts` — 添加 `per_page` 迭代（超过 100 文件时翻页）
- **实现细节**:
  1. **阈值定义**: `DIFF_TOO_LARGE_BYTES = 200_000`（约 50K tokens），`FILES_TOO_MANY = 100`
  2. **优先级策略**: 先把文件分为高优先级（migration/security/auth/payment/test）和普通文件，高优先级文件优先分析
  3. **Chunking 逻辑**: 将文件按优先级和大小拆分为多个 `chunk`（每个 chunk ≤ 阈值），每个 chunk 独立调用 LLM
  4. **结果合并**: 每个 chunk 产生部分 findings，最后 `mergeChunkFindings()` 去重 + 重新评分
  5. **Uncertainty 标记**: chunked 分析的报告自动在 `uncertainty_notes` 中标注 "Large PR analyzed in chunks"
  6. **修复 `per_page: 100` 截断**: 在 `github-app-pr-context-client.ts` 中实现分页循环，确保获取所有文件
- **验收标准**:
  - 小 PR（< 50 文件）行为不变
  - 大 PR（> 100 文件或 > 200KB diff）触发 chunk 模式
  - chunk 分析结果正确合并，无重复 finding
  - uncertainty_notes 包含 "analyzed in chunks" 提示
  - 所有文件被获取（无 100 文件截断）
- **依赖**: T03（Schema Validation 使验证更可靠）
- **工作量**: **M**（4-5 天）

---

## T03: P0-G3 Formal JSON Schema Validation（zod）

- **路线图引用**: §14 Evidence Pack Schema §13 Schema Validation、§16 §8 Schema Validation
- **目标**: 用 zod 定义 Evidence Pack / Finding 的正式 schema，替换现有的 ad-hoc type check。
- **涉及文件**:
  - `packages/shared/src/schemas/evidence-pack.schema.ts` — **新建**，zod schema 定义
  - `packages/shared/src/schemas/finding.schema.ts` — **新建**，finding zod schema
  - `apps/worker/src/analysis/evidence-pack.ts` — 替换手动 `requireNonEmptyString()` / `requireEnum()` 等
  - `apps/worker/src/analysis/llm-analysis-engine.ts` — 使用 zod parse 替代手动 validate
- **实现细节**:
  1. 安装 `zod`（workder 端，当前仅 api 端有依赖）
  2. 定义 `EvidencePackSchema`（zod object）：
     - `risk_level`: `z.enum(["low", "medium", "high", "critical"])`
     - `risk_score`: `z.number().int().min(0).max(100)`
     - `merge_recommendation`: `z.enum(["safe_to_merge", "merge_with_caution", "needs_fix", "blocker"])`
     - `findings`: `z.array(FindingSchema)`
     - `source_refs`: `z.array(SourceRefSchema)`
     - 等全部字段
  3. 定义 `FindingSchema`（zod object）：
     - `category`: `z.enum(FINDING_CATEGORIES)`
     - `severity`: `z.enum(["low", "medium", "high", "critical"])`
     - `confidence`: `z.number().min(0).max(1)`
     - `source_refs`: `z.array(SourceRefSchema)`
  4. LLM 输出验证流程：`json → EvidencePackSchema.parse() → 捕获 ZodError → retry 或 fallback`
  5. 保留 retry 逻辑：第 1 次失败 → repair prompt → 第 2 次失败 → rule-only fallback
  6. 删除 `evidence-pack.ts` 中的手动 `requireNonEmptyString/requireEnum/isRecord/parseCategory/normalizeFindings` 函数
- **验收标准**:
  - 所有 LLM 输出通过 `EvidencePackSchema.parse()` 验证
  - 无效输出正确触发 repair prompt 或 fallback
  - benchmark 用例全部通过 zod 验证
  - 删除所有手动 type check 函数
  - 开发阶段输出详细 zod error 信息（production 脱敏）
- **依赖**: 无（可独立执行）
- **工作量**: **M**（3-4 天）

---

## T04: P0-G4 Token Limit & Cost Control

- **路线图引用**: §16 Analysis Job Pipeline §9 成本控制（per PR token limit）
- **目标**: 添加 token 计数和 per-PR 预算，防止单次分析消耗过多 LLM 资源。
- **涉及文件**:
  - `apps/worker/src/llm/deepseek-llm-gateway.ts` — 添加 `max_tokens` 参数和 `usage` 追踪
  - `apps/worker/src/llm/llm-gateway.ts` — 接口添加 `usage` 返回类型
  - `apps/worker/src/analysis/analysis-job-processor.ts` — 添加 token 预算检查
  - `packages/shared/src/index.ts` — 添加 `TokenUsageDto` 接口
  - `prisma/schema.prisma` — AnalysisJob 添加 `token_usage` / `cost` 字段
  - `apps/worker/src/analysis/cost-tracker.ts` — **新建**，token 预算管理
- **实现细节**:
  1. LLM Gateway 添加 `max_tokens` 参数（默认 4096 per 调用，环境变量 `LLM_MAX_TOKENS` 可配）
  2. 从 API response 读取 `usage: { prompt_tokens, completion_tokens, total_tokens }` 并返回
  3. 创建 `CostTracker` 类：
     - `PER_PR_TOKEN_BUDGET = 100_000` tokens（环境变量）
     - 累计 3 次 LLM 调用的 token 使用量
     - 超预算后后续调用跳过，在 uncertainty_notes 标注 "token budget exceeded"
  4. 存储 usage 到 `AnalysisJob.analysis_metadata` JSONB（已有 `token_usage` 字段在 evidence pack schema 中）
  5. 添加 Prometheus metric: `shipguard_llm_tokens_total`, `shipguard_llm_cost_total`
  6. 如果 diff 过大导致预算不足 → 触发 chunk 模式（T02）或标记 uncertainty
- **验收标准**:
  - 每次 LLM 调用的 token usage 被记录
  - 超过 per-PR 预算后不再发起新调用
  - 报告 analysis_metadata 包含 token_usage
  - metrics 端点可查看 token 消耗统计
  - E2E 测试验证预算限制生效
- **依赖**: T02（chunking 策略配合）、T03（zod 可帮助验证 usage 数据结构）
- **工作量**: **M**（3-4 天）

---

## T05: P1-G1 RBAC Decorator 补全

- **路线图引用**: §04 P1 Private Alpha、§22 API 规格 §7 Error Response（permission_denied）、§25 安全 §8 Agent 安全
- **目标**: 为 6 个缺少 `@RequirePermission` 的 controller 添加 RBAC 权限控制。
- **涉及文件**:
  - `apps/api/src/repositories.controller.ts` — 添加 `@RequirePermission("repo:read")`
  - `apps/api/src/pull-requests.controller.ts` — 添加 `@RequirePermission("report:read")`
  - `apps/api/src/report-feedback.controller.ts` — 添加 `@RequirePermission("report:write")`
  - `apps/api/src/report-sessions.controller.ts` — 添加 `@RequirePermission("report:read")`
  - `apps/api/src/releases.controller.ts` — 添加 `@RequirePermission("report:read")`
  - `apps/api/src/agent-tasks.controller.ts` — 添加 `@RequirePermission("agent:approve")`
  - `apps/api/src/authz/permissions.ts` — 确认权限定义完整
  - `apps/api/src/app.e2e.spec.ts` — 添加 RBAC 权限拒绝测试
- **实现细节**:
  1. 为每个具体 API 端点分析合适的权限：
     - `GET /repositories` → `repo:read`
     - `PATCH /repositories/:id/settings` → `repo:write`
     - `GET /pull-requests` → `report:read`
     - `POST /pull-requests/:id/analysis-jobs` → `report:write`
     - `POST /reports/:id/feedback` → `report:write`
     - `GET /report-sessions` → `report:read`
     - `GET/POST /releases` → `report:read` / `report:write`
     - `GET/POST /agent-tasks` → `agent:read` / `agent:approve`
  2. 注意 `health.controller.ts` 和 `github-webhook.controller.ts` 有意不加（公开端点 + HMAC）
  3. E2E 测试：未授权请求返回 403 Forbidden
- **验收标准**:
  - 6 个 controller 的所有 API 端点均有对应 `@RequirePermission`
  - 无权限用户访问返回 403 (permission_denied)
  - 已有权限的用户访问不受影响
  - E2E 测试覆盖权限拒绝场景
- **依赖**: 无（可独立执行）
- **工作量**: **S**（1-2 天）

---

## T06: P1-G2 API 单元测试补全

- **路线图引用**: §27 Testing QA Benchmark §2 测试类型（Unit Tests）
- **目标**: 24 个 controller 补充 API 单元测试，目标覆盖率 ≥ 60%。
- **涉及文件**:
  - 所有 `apps/api/src/*.controller.ts` 对应的 `*.spec.ts` 文件（新建或补全）
  - `apps/api/src/testing/in-memory-shipguard-store.ts` — 确保所有 mock 方法完整
  - `apps/api/src/app.e2e.spec.ts` — 参考已有的 E2E 测试模式
- **实现细节**:
  1. **优先级排序**: 按业务重要性分 3 批
     - **第 1 批（高优先级）**: `repositories.controller`, `pull-requests.controller`, `reports.controller`, `rules.controller`, `analysis-jobs.controller`, `organizations.controller`
     - **第 2 批（中优先级）**: `plans.controller`, `team-memory.controller`, `members.controller`, `releases.controller`, `agent-tasks.controller`, `notification-config.controller`
     - **第 3 批（低优先级）**: `analytics.controller`, `audit-log.controller`, `export.controller`, `metrics.controller`, `ops.controller`, `users.controller`, `report-sessions.controller`, `report-feedback.controller`, `finding-feedback.controller`, `health.controller`, `report-access.controller`, `webhooks/github-webhook.controller`
  2. 每个 controller 测试覆盖：
     - 正常请求返回 200/201
     - 权限拒绝返回 403
     - 资源不存在返回 404
     - 参数校验失败返回 400
     - 关键业务逻辑断言（返回数据字段完整性）
  3. 使用 `InMemoryShipGuardStore` 替代真实 Prisma
  4. 目标覆盖率：第 1 批 ≥ 70%，第 2 批 ≥ 60%，第 3 批 ≥ 40%
- **验收标准**:
  - 所有 controller 有至少 1 个 `.spec.ts` 文件
  - 总覆盖率 ≥ 60%（`pnpm test --coverage`）
  - 所有测试通过 CI
- **依赖**: T05（RBAC 装饰器补全后测试更有意义）
- **工作量**: **XL**（12-16 天，含 3 批迭代）

---

## T07: P2-G1 Jira Integration 实现

- **路线图引用**: §05 P2 Beta §3 Jira 集成
- **目标**: 实现真实 Jira REST API 调用，支持读取 issue 和回写 comment。
- **涉及文件**:
  - `apps/api/src/integrations/jira-source-provider.ts` — 重写，实现 `fetchIssue()` 和 `postComment()`
  - `apps/api/src/integrations/jira-client.ts` — **新建**，Jira REST API v3 客户端
  - `apps/api/src/webhooks/jira-webhook.controller.ts` — **新建**，接收 Jira webhook
  - `apps/api/src/webhooks/jira-webhook.service.ts` — **新建**，处理 Jira issue 事件
  - `.env.example` — 添加 `JIRA_INSTANCE_URL`, `JIRA_API_TOKEN`, `JIRA_USER_EMAIL`
- **实现细节**:
  1. Jira Cloud REST API v3: `GET /rest/api/3/issue/{issueIdOrKey}`
  2. 认证方式: Basic Auth (`JIRA_USER_EMAIL:JIRA_API_TOKEN`)
  3. `fetchIssue(issueKey)` 映射到 `SourceIssue` 接口（title → summary, description → description）
  4. `postComment(issueKey, comment)` 调用 `POST /rest/api/3/issue/{issueIdOrKey}/comment`
  5. Webhook 接收: 监听 `jira:issue_created` / `jira:issue_updated` 事件，触发 Issue-to-Plan pipeline
  6. 遵循已有 pattern: `GitHubSourceProvider` + `SlackNotificationService` 的可切换模式
- **验收标准**:
  - 能通过 issue key 获取 Jira issue 内容并生成 Engineering Plan
  - 能将 plan 摘要回写到 Jira comment
  - Jira webhook 触发 plan 分析 pipeline
  - 集成测试覆盖（Mock Jira API）
- **依赖**: 无（可独立执行）
- **工作量**: **L**（5-7 天）

---

## T08: P2-G2 Linear Integration 实现

- **路线图引用**: §05 P2 Beta §4 Linear 集成
- **目标**: 实现真实 Linear GraphQL API 调用，支持读取 issue 和回写 comment。
- **涉及文件**:
  - `apps/api/src/integrations/linear-source-provider.ts` — 重写，实现 `fetchIssue()` 和 `postComment()`
  - `apps/api/src/integrations/linear-client.ts` — **新建**，Linear GraphQL 客户端
  - `apps/api/src/webhooks/linear-webhook.controller.ts` — **新建**，接收 Linear webhook
  - `apps/api/src/webhooks/linear-webhook.service.ts` — **新建**，处理 Linear issue 事件
  - `.env.example` — 添加 `LINEAR_API_KEY`, `LINEAR_WEBHOOK_SECRET`
- **实现细节**:
  1. Linear GraphQL API: `POST https://api.linear.app/graphql`
  2. 认证方式: `Authorization: <LINEAR_API_KEY>` header
  3. `fetchIssue(issueId)` 使用 GraphQL query `issue(id: $id) { title description }`
  4. `postComment(issueId, comment)` 使用 GraphQL mutation `commentCreate`
  5. Webhook 接收: 监听 `Issue` 事件，验证签名后触发 Issue-to-Plan pipeline
  6. 遵循已有 pattern: `GitHubSourceProvider` 的可切换模式
- **验收标准**:
  - 能通过 issue ID 获取 Linear issue 内容并生成 Engineering Plan
  - 能将 plan 摘要回写到 Linear comment
  - Linear webhook 触发 plan 分析 pipeline
  - 集成测试覆盖（Mock Linear API）
- **依赖**: 无（可与 T07 并行）
- **工作量**: **L**（5-7 天）

---

## T09: P2-G3 Team Memory v2 Crystallization

- **路线图引用**: §05 P2 Beta §6 Team Memory v2（半自动沉淀）、§18 Team Memory Design §3 阶段规划（P2: accepted finding → rule candidate）
- **目标**: 实现 observation → suggestion → user confirmation → memory 的半自动沉淀流程。当前 `RuleCandidateGenerator` 只生成 Rule，需要扩展到 Memory。
- **涉及文件**:
  - `apps/api/src/rule-candidate-generator.service.ts` — 扩展，同时生成 Memory candidate
  - `apps/api/src/memory-crystallizer.service.ts` — **新建**，Memory 结晶引擎
  - `apps/api/src/team-memory.controller.ts` — 添加 `PATCH /memories/:id/confirm`（确认候选）
  - `apps/api/src/persistence/shipguard-store.port.ts` — 添加 `findAcceptedFindingsForMemory()` 方法
  - `apps/api/src/persistence/prisma/prisma-shipguard-store.ts` — 实现上述方法
- **实现细节**:
  1. **Observation 层**: 从 accepted finding + feedback 中提取以下 memory 候选：
     - `risk_path`: 高频高风险文件路径 → 建议添加为 high-risk path
     - `review_preference`: 某类 finding 频繁被 dismiss → 建议降低该类别权重
     - `test_preference`: 某模块经常缺测试 → 建议添加 mandatory test suite
     - `owner_mapping`: 通过 CODEOWNERS + review/commit history 推断 owner
  2. **Suggestion 层**: 自动生成 `status: "candidate"` 的 memory 记录，附带 `source: "auto_generated"` + 置信度
  3. **Confirmation 层**: 在 Team Memory Dashboard 显示候选列表，用户点击 "Confirm" → 状态变为 `active`
  4. **阈值控制**: 至少 3 个相似 feedback 才生成候选，confidence < 0.6 不自动生成
  5. **去重**: 检查是否已有相同 content 的 active memory
- **验收标准**:
  - 高频 accepted finding 自动生成 memory 候选
  - 用户在 Dashboard 可查看、确认或拒绝候选
  - 确认后 memory 生效并注入后续分析
  - 去重机制防止重复 memory
- **依赖**: T06（测试覆盖率提升有助于验证 memory 效果）
- **工作量**: **M**（4-5 天）

---

## T10: P2-G4 Benchmark v2 扩展

- **路线图引用**: §05 P2 Beta §7 Benchmark v2、§27 Testing QA Benchmark §3 Benchmark Cases
- **目标**: 新增 `requirement_mismatch`, `team_rule_false_positive` 等用例，扩充到 80+ cases。
- **涉及文件**:
  - `apps/worker/src/analysis/benchmark/benchmark-fixtures.ts` — 新增 benchmark cases
  - `apps/worker/src/analysis/benchmark/benchmark.spec.ts` — 更新评分逻辑
- **实现细节**:
  1. **新增 benchmark cases（20+）**:
     - `requirement_mismatch` × 5: PR 描述与实际 diff 不符
     - `team_rule_false_positive` × 5: 团队规则误命中（合法变更被误标）
     - `compatibility` × 3: API breaking change 检测
     - `dependency_risk` × 3: 主要依赖升级风险
     - `large_pr` × 2: 超大型 PR 的 chunk 分析验证
     - `prompt_injection_advanced` × 2: 更隐蔽的注入尝试
  2. 每个 case 包含：`prTitle`, `prDescription`, `changedFiles`, `diffText`, `expectedRecommendation`, `expectedRiskLevel`, `expectedFindingsContain`
  3. 更新 `benchmark.spec.ts` 的评分逻辑，确保新增 cases 被纳入评分
  4. 目标平均分 ≥ 4.0/5.0（当前 ≥ 3.5）
- **验收标准**:
  - 总 benchmark cases ≥ 80
  - 新 cases 覆盖 requirement_mismatch, team_rule_false_positive, compatibility, dependency_risk
  - benchmark 平均分 ≥ 4.0/5.0
  - 所有 case 通过 guardrail 检查（prompt injection + CI failure + template rule floor）
- **依赖**: T02（chunk 分析需要 benchmark 验证）、T03（zod 验证提升数据质量）
- **工作量**: **M**（3-4 天）

---

## T11: P3-G1 Formal Sandbox Policy 定义

- **路线图引用**: §06 P3 Agent Orchestration §4 Agent Sandbox、§20 External Agent Protocol §6 Sandbox Policy
- **目标**: 将硬编码的沙箱规则抽离为结构化 `SandboxPolicy` 对象，支持 `command_whitelist` 和 `network_restrict` 配置。
- **涉及文件**:
  - `apps/agent-runner/src/sandbox-policy.ts` — **新建**，Policy 类型定义 + 加载器
  - `apps/agent-runner/src/agent-task-processor.ts` — 使用结构化 policy 替代硬编码检查
  - `packages/shared/src/index.ts` — 添加 `SandboxPolicyDto` 类型
  - `prisma/schema.prisma` — `SandboxPolicy` 模型（**新建**，独立于 SandboxRun）
  - `prisma/migrations/` — 创建 sandbox_policies 表
- **实现细节**:
  1. 定义 `SandboxPolicy` 接口：
     ```typescript
     interface SandboxPolicy {
       id: string;
       organizationId: string;
       name: string;
       commandWhitelist: string[];      // 允许的命令（如 "git", "pnpm", "node"）
       commandBlacklist: string[];      // 禁止的命令
       networkRestrict: "none" | "allowlist" | "block_all";
       networkAllowlist: string[];      // 允许的域名/IP
       forbiddenPaths: string[];        // 禁止访问的路径正则
       secretPatterns: string[];        // 密钥检测正则
       maxRuntimeSeconds: number;       // 最大运行时间
       maxPatchBytes: number;           // 最大 patch 大小
       maxFilesChanged: number;         // 最大文件变更数
       envAllowlist: string[];          // 允许的环境变量
       envBlocklist: string[];          // 禁止的环境变量
     }
     ```
  2. 为每个 organization 创建默认 policy（值来自当前硬编码常量）
  3. `agent-task-processor.ts` 从 DB 加载 policy 替代硬编码 `FORBIDDEN_PATHS` / `SECRET_LIKE_PATCH_PATTERNS` / `buildSanitizedChildEnv()`
  4. 支持 organization-level 覆盖（repo-level 可选）
  5. API: `GET/PATCH /api/v1/orgs/:orgId/sandbox-policy`
- **验收标准**:
  - SandboxPolicy 可从 DB 加载
  - agent-task-processor 使用 policy 替代硬编码规则
  - 默认 policy 行为与当前硬编码一致
  - API 支持读写 sandbox policy
  - 集成测试验证 policy 生效
- **依赖**: 无（可独立执行）
- **工作量**: **M**（4-5 天）

---

## T12: P3-G2 Multi-Agent Arbitration 多 Agent 仲裁

- **路线图引用**: §06 P3 Agent Orchestration §5 Multi-Agent Verification、§20 External Agent Protocol §8 Multi-Agent Arbitration
- **目标**: 实现并行 agent 执行 + 比较评分机制，对同一任务调度多个 agent 并选择最优输出。
- **涉及文件**:
  - `apps/api/src/agent-tasks.controller.ts` — 添加 `POST /agent-tasks/:id/arbitrate` 端点
  - `apps/agent-runner/src/arbitration/arbitrator.ts` — **新建**，仲裁引擎
  - `apps/agent-runner/src/arbitration/agent-comparator.ts` — **新建**，多 agent 输出比较器
  - `packages/shared/src/index.ts` — 添加 `ArbitrationResultDto` 类型
  - `prisma/schema.prisma` — AgentTask 添加 `arbitration_group_id` / `arbitration_score` 字段
- **实现细节**:
  1. **并行执行**: 一个 arbitration task 创建 N 个子 task（每个 agent 一个），并行入队
  2. **比较维度**（`AgentComparator`）:
     - 风险更低: diff 命中高风险路径更少
     - 测试更完整: 新增测试文件数量 + 覆盖率
     - diff 更小: changed_files 更少，additions 更少
     - 规则合规: 违反团队规则更少
     - 可读性: LLM 评分（代码风格一致性）
     - 置信度: agent 声明的 confidence 更高
  3. **评分算法**: 每个维度加权求和（权重可配置），最高分 agent 为 winner
  4. **输出**: `ArbitrationResult` 包含 winner agent + 所有 agent 的评分明细 + 差异分析
  5. **Human Gate**: 仍需人工 approve winner 的 patch
- **验收标准**:
  - 同一任务可调度 2+ agent 并行执行
  - 仲裁器正确评分并选出 winner
  - 仲裁结果包含各维度明细
  - 支持至少 2 种 agent 类型（Claude Code + OpenCode）
- **依赖**: T11（Sandbox Policy 确保所有 agent 在同一策略下运行）
- **工作量**: **L**（6-8 天）

---

## T13: P4-G1 Feature Flag Provider 集成

- **路线图引用**: §07 P4 Release Guard §6 Feature Flag Integration（LaunchDarkly/Statsig/Unleash）
- **目标**: 集成至少一个真实的 Feature Flag Provider，读取 flag 状态并生成基于 flag 的 rollout 建议。
- **涉及文件**:
  - `apps/api/src/feature-flags/feature-flag.provider.ts` — **新建**，Provider 接口
  - `apps/api/src/feature-flags/launchdarkly-provider.ts` — **新建**，LaunchDarkly 实现
  - `apps/api/src/feature-flags/feature-flag.service.ts` — **新建**，flag 读取 + 分析
  - `apps/api/src/release-analysis.service.ts` — 调用 `FeatureFlagService` 获取 flag 状态
  - `apps/api/src/persistence/shipguard-store.port.ts` — 添加 `FeatureFlagConfig` 记录类型
  - `prisma/schema.prisma` — `FeatureFlagConfig` 模型（**新建**）
  - `.env.example` — 添加 `LAUNCHDARKLY_SDK_KEY`
- **实现细节**:
  1. **Provider 接口** (port/adapter 模式):
     ```typescript
     interface FeatureFlagProvider {
       listFlags(projectKey: string): Promise<FeatureFlag[]>;
       getFlagState(flagKey: string): Promise<FlagState>;
       getFlagTargeting(flagKey: string): Promise<Targeting>;
     }
     ```
  2. **LaunchDarkly 实现**: 使用 `@launchdarkly/node-server-sdk`，调用 `ldClient.variation()` 和 `ldClient.allFlagsState()`
  3. **生成增强建议**: 读取 PR 中变更的 flag key → 检查 flag 状态 → 生成 rollout 建议（如当前 flag 已 100% rollout → 不需要灰度）
  4. **降级优雅**: 若 provider 未配置，fallback 到纯文本建议（当前行为）
  5. **配置存储**: `FeatureFlagConfig` 表存储 provider 配置（SDK key 加密存储）
- **验收标准**:
  - LaunchDarkly SDK 集成可用
  - Release Risk Report 包含基于真实 flag 状态的建议
  - 未配置 provider 时降级为纯文本建议
  - API 支持配置 feature flag provider
- **依赖**: T14（Observability 集成可增强 flag 相关指标）
- **工作量**: **L**（5-7 天）

---

## T14: P4-G2 Observability Integration

- **路线图引用**: §07 P4 Release Guard §7 Observability Integration（Datadog/Grafana/Prometheus/Sentry）
- **目标**: 集成 Prometheus metrics 读取和 Sentry error tracking，为 Release Guard 提供实时数据。
- **涉及文件**:
  - `apps/api/src/observability/prometheus-client.ts` — **新建**，Prometheus API 客户端
  - `apps/api/src/observability/sentry-client.ts` — **新建**，Sentry API 客户端
  - `apps/api/src/observability/observability.service.ts` — **新建**，统一 observability 门面
  - `apps/api/src/release-analysis.service.ts` — 调用 `ObservabilityService` 获取风险评估数据
  - `apps/api/src/metrics.controller.ts` — 增强 `/metrics` 端点（添加请求延迟、错误率直方图）
  - `.env.example` — 添加 `PROMETHEUS_URL`, `SENTRY_DSN`, `SENTRY_ORG`, `SENTRY_PROJECT`
- **实现细节**:
  1. **Prometheus 集成**: 
     - `PrometheusClient.query()` 使用 Prometheus HTTP API `GET /api/v1/query?query=<promql>`
     - 获取关键指标: `error_rate`, `latency_p99`, `request_count`
     - 用于 Release Guard 的 monitoring plan 生成（已有 baseline 概念，现在需要实际数据）
  2. **Sentry 集成**:
     - 安装 `@sentry/node` SDK，初始化 `Sentry.init({ dsn, environment })`
     - 提供 `SentryClient.getReleaseIssues(releaseVersion)` 获取版本关联的 error
     - 用于 Bug-to-Fix Agent（T20）的输入
  3. **增强 `/metrics` 端点**:
     - 添加 `shipguard_http_request_duration_seconds` (Histogram)
     - 添加 `shipguard_http_requests_total` (Counter)
     - 添加 `shipguard_analysis_job_duration_seconds` (Histogram)
  4. **Release 关联**: 生成 monitoring plan 时查询 Prometheus 获取 baseline 数据
- **验收标准**:
  - Sentry SDK 成功初始化并捕获错误
  - `/metrics` 端点包含请求延迟和错误率
  - Release monitoring plan 引用真实 Prometheus 数据
  - 未配置时优雅降级（不阻塞）
- **依赖**: 无（可独立执行，但 T13 的 feature flag 指标可受益于此）
- **工作量**: **L**（5-7 天）

---

## T15: P4-G3 Rollback Plan 独立模型

- **路线图引用**: §07 P4 Release Guard §4 Rollback Plan、§21 Release Guard Design §6 Rollback Plan（独立字段）
- **目标**: 将 `rollback_steps` 从 `RolloutPlan` JSONB 中拆出为独立的 `RollbackPlan` 模型。
- **涉及文件**:
  - `prisma/schema.prisma` — 添加 `RollbackPlan` 模型
  - `prisma/migrations/` — 创建 rollback_plans 表
  - `apps/api/src/release-analysis.service.ts` — 生成独立 rollback plan 记录
  - `apps/api/src/persistence/shipguard-store.port.ts` — 添加 `RollbackPlanRecord` 类型
  - `apps/api/src/persistence/prisma/prisma-shipguard-store.ts` — 实现 CRUD
  - `apps/api/src/releases.controller.ts` — 添加 `GET /releases/:id/rollback-plan` 端点
  - `packages/shared/src/index.ts` — 添加 `RollbackPlanDto`
- **实现细节**:
  1. `RollbackPlan` 模型:
     ```prisma
     model RollbackPlan {
       id              String   @id
       releaseId       String   @map("release_id")
       organizationId  String   @map("organization_id")
       codeRollback    String?  @map("code_rollback")
       configRollback  String?  @map("config_rollback")
       featureFlagRollback String? @map("feature_flag_rollback")
       databaseRollback String? @map("database_rollback")
       dataRepair      String?  @map("data_repair")
       verificationSteps Json  @default("[]") @map("verification_steps")
       owners          Json     @default("[]")
       estimatedMinutes Int?   @map("estimated_minutes")
       risks           Json     @default("[]")
       createdAt       DateTime @default(now()) @map("created_at")
       updatedAt       DateTime @updatedAt @map("updated_at")
       release         Release  @relation(fields: [releaseId], references: [id])
       @@map("rollback_plans")
     }
     ```
  2. 数据迁移: 从 `rollout_plans.rollback_steps` JSONB 提取旧数据到新表
  3. API: `GET /api/v1/releases/:releaseId/rollback-plan` 返回独立 rollback plan
- **验收标准**:
  - RollbackPlan 作为独立表存储
  - 历史数据从 rollout_plans 迁移到 rollback_plans
  - API 端点返回独立 rollback plan
  - Release Risk Report 中正确引用 rollback plan ID
- **依赖**: 无（可独立执行）
- **工作量**: **M**（3-4 天）

---

## T16: P4-G4 Monitoring Plan 独立模型

- **路线图引用**: §07 P4 Release Guard、§21 Release Guard Design §7 Monitoring Plan
- **目标**: 将 `monitoring_plan` 从 `ReleaseReport` JSONB 中拆出为独立的 `MonitoringPlan` 模型。
- **涉及文件**:
  - `prisma/schema.prisma` — 添加 `MonitoringPlan` 模型
  - `prisma/migrations/` — 创建 monitoring_plans 表
  - `apps/api/src/release-analysis.service.ts` — 生成独立 monitoring plan 记录
  - `apps/api/src/persistence/shipguard-store.port.ts` — 添加 `MonitoringPlanRecord` 类型
  - `apps/api/src/persistence/prisma/prisma-shipguard-store.ts` — 实现 CRUD
  - `apps/api/src/releases.controller.ts` — 添加 `GET /releases/:id/monitoring-plan` 端点
  - `packages/shared/src/index.ts` — 添加 `MonitoringPlanDto`
- **实现细节**:
  1. `MonitoringPlan` 模型:
     ```prisma
     model MonitoringPlan {
       id              String   @id
       releaseReportId String   @map("release_report_id")
       organizationId  String   @map("organization_id")
       metrics         Json     @default("[]")
       alerts          Json     @default("[]")
       dashboards      Json     @default("[]")
       owners          Json     @default("[]")
       createdAt       DateTime @default(now()) @map("created_at")
       updatedAt       DateTime @updatedAt @map("updated_at")
       releaseReport   ReleaseReport @relation(fields: [releaseReportId], references: [id])
       @@map("monitoring_plans")
     }
     ```
  2. Metric 条目结构: `{ metricName, source, baseline, threshold, window, actionIfTriggered }`
  3. 数据迁移: 从 `release_reports.monitoring_plan` JSONB 提取到新表
  4. API: `GET /api/v1/releases/:releaseId/monitoring-plan`
- **验收标准**:
  - MonitoringPlan 作为独立表存储
  - 历史数据迁移完成
  - API 端点返回独立 monitoring plan
  - 每个 metric 可独立查询和更新
- **依赖**: 无（可与 T15 并行）
- **工作量**: **M**（3-4 天）

---

## T17: P4-G5 Human Gate Enforcement（CI/CD 阻断）

- **路线图引用**: §06 P3 Agent Orchestration §6 Human Approval Gate、§21 Release Guard Design §10 Human Gate
- **目标**: 将 Human Gate 从 API 级别的 approve/reject 扩展到 CI/CD pipeline 阻断。当 release 标记为 `release_blocker` 或 `needs_fix_before_release` 时，提供 webhook endpoint 供 CI/CD（如 GitHub Actions）查询是否允许继续。
- **涉及文件**:
  - `apps/api/src/releases.controller.ts` — 添加 `GET /releases/:id/release-gate-status` 端点
  - `apps/api/src/webhooks/release-gate-webhook.controller.ts` — **新建**，CI/CD gate check
  - `apps/api/src/release-gate.service.ts` — **新建**，门禁逻辑
  - `packages/shared/src/index.ts` — 添加 `ReleaseGateStatusDto` 类型
  - `docs/ci-cd-integration.md` — **新建**，CI/CD 集成指南
- **实现细节**:
  1. `GET /api/v1/releases/:releaseId/release-gate-status` 端点：
     - 返回 `{ allowed: boolean, recommendation: ReleaseRecommendation, blockers: FindingSummary[], requiredApprovals: ApprovalRequirement[] }`
     - `allowed: false` 当 release 存在 `release_blocker` 或未满足审批要求时
  2. CI/CD 集成 guide（GitHub Actions 示例）:
     ```yaml
     - name: Check ShipGuard Release Gate
       run: |
         STATUS=$(curl -H "X-ShipGuard-Internal-Token: ${{ secrets.SG_TOKEN }}" \
           "https://shipguard.example.com/api/v1/releases/${{ env.RELEASE_ID }}/release-gate-status")
         ALLOWED=$(echo $STATUS | jq -r '.allowed')
         if [ "$ALLOWED" != "true" ]; then
           echo "Release blocked by ShipGuard"
           exit 1
         fi
     ```
  3. **审批要求**: 定义 `ApprovalRequirement` 类型（至少 N 个 reviewer 通过、特定 role 批准等）
  4. **审计日志**: 所有 gate check 记录到 audit log
- **验收标准**:
  - `release-gate-status` 端点正确返回 block/allow 状态
  - `release_blocker` 被正确识别并返回 `allowed: false`
  - CI/CD 集成指南文档清晰可执行
  - Gate check 记录到 audit log
- **依赖**: T15（独立 Rollback Plan 有助于准确评估阻断条件）
- **工作量**: **L**（4-6 天）

---

# Phase B: P5 Autonomous Maintenance（T18-T23）

## T18: P5-1 Auto Fix v1

- **路线图引用**: §08 P5 Autonomous Maintenance §2 Auto Fix v1
- **目标**: 实现低风险自动修复能力。从 Evidence Pack 的 low/medium severity finding 中识别可自动修复的问题，生成 fix PR。
- **涉及文件**:
  - `apps/agent-runner/src/auto-fix/auto-fix-engine.ts` — **新建**，自动修复引擎
  - `apps/agent-runner/src/auto-fix/fix-category.ts` — **新建**，修复类型定义
  - `apps/api/src/analysis-jobs.controller.ts` — 添加 `POST /analysis-jobs/:id/auto-fix` 端点
  - `apps/api/src/persistence/shipguard-store.port.ts` — 添加 `AutoFix` 相关方法
  - `prisma/schema.prisma` — `AutoFixRun` 模型（**新建**）
  - `packages/shared/src/index.ts` — 添加 `AutoFixDto` 类型
- **实现细节**:
  1. **可自动修复的类别**:
     - `lint_fix`: ESLint/Prettier 问题修复
     - `formatting`: 代码格式化
     - `type_error`: 简单类型错误（null check、类型断言）
     - `doc_sync`: 文档/注释同步（README、CHANGELOG、API docs）
     - `small_dep_upgrade`: 小版本依赖升级（patch/minor）
     - `missing_tests`: 明确缺失的单元测试补充
     - `low_risk_config`: 低风险配置修正（如 env example 同步）
  2. **不可自动修复的黑名单**（硬编码不可绕过）:
     - `payment/**`, `auth/**`, `security/**`, `billing/**`, `refund/**`
     - 任何 `severity: "critical"` 或 `"high"` 的 finding
     - 涉及 `migration` 的变更
     - 修改生产配置（`production.*`, `.env.production`）
  3. **AutoFixEngine 流程**:
     ```
     Finding → 检查是否在黑名单 → 检查 severity ≤ medium
     → 生成 agent task → OpenCode Adapter 执行修复
     → verifyPatch() 验证 → Draft PR → Evidence Pack
     ```
  4. **AutoFixRun 模型**:
     ```prisma
     model AutoFixRun {
       id          String   @id
       findingId   String
       agentTaskId String
       status      String   // queued | running | completed | verified | rejected
       patchRef    String?
       verificationResult Json?
       draftPrUrl  String?
       createdAt   DateTime
     }
     ```
  5. **约束**: 每次最多修改 10 个文件，diff ≤ 500 行
- **验收标准**:
  - 可从 low/medium finding 自动创建 fix PR
  - 黑名单路径的 finding 不触发自动修复
  - 修复结果通过 verifyPatch() 验证
  - Draft PR 附带 Evidence Pack
  - 端到端测试覆盖 lint_fix、doc_sync、small_dep_upgrade 场景
- **依赖**: T01（Stale Job 超时确保 agent task 不卡死）、T11（Sandbox Policy 约束 agent 行为）
- **工作量**: **XL**（10-14 天）

---

## T19: P5-2 Auto Test Generation v1

- **路线图引用**: §08 P5 Autonomous Maintenance §3 Auto Test Generation
- **目标**: 根据 `test_gap` finding 自动生成测试代码，覆盖 regression/edge case/migration/compatibility/contract/snapshot 场景。
- **涉及文件**:
  - `apps/agent-runner/src/auto-test/test-generator.ts` — **新建**，测试生成引擎
  - `apps/agent-runner/src/auto-test/test-templates.ts` — **新建**，测试模板（Jest/Vitest）
  - `apps/api/src/analysis-jobs.controller.ts` — 添加 `POST /findings/:id/generate-test` 端点
  - `prisma/schema.prisma` — `TestGenerationRun` 模型（**新建**）
- **实现细节**:
  1. **测试类型**:
     - `regression`: 回归测试（修复的 bug 不能复现）
     - `edge_case`: 边界测试（null, undefined, 空数组, 最大/最小值）
     - `migration`: 迁移测试（dry run + rollback 验证）
     - `compatibility`: 兼容性测试（API breaking change 检测）
     - `contract`: 契约测试（API response schema 不变）
     - `snapshot`: 快照更新
  2. **TestGenerator 流程**:
     ```
     Finding → 提取目标文件 → 分析现有测试模式（Jest/Vitest）
     → 选择测试模板 → 调用 OpenCode 生成测试代码
     → verifyPatch() + 运行测试 → Draft PR
     ```
  3. **约束**:
     - 生成的测试必须可独立运行
     - 测试必须指向 finding source_refs
     - 测试通过率 ≥ 80% 才创建 PR
  4. **模板库**: 预置 Jest 和 Vitest 的常见测试模板（mock、spy、async、table-driven）
- **验收标准**:
  - 能根据 `test_gap` finding 生成测试代码
  - 生成的测试通过 verifyPatch() + test run
  - Draft PR 附带测试覆盖说明
  - 支持 Jest 和 Vitest 两种框架
- **依赖**: T18（Auto Fix 复用 verifyPatch 流程和 draft PR 创建）
- **工作量**: **XL**（10-14 天）

---

## T20: P5-3 Bug-to-Fix Agent

- **路线图引用**: §08 P5 Autonomous Maintenance §4 Bug-to-Fix Agent
- **目标**: 实现从 Sentry/logs 错误到修复 PR 的完整链路：错误 → 定位代码 → 关联 PR → 复现测试 → 修复 patch → PR → Evidence Pack。
- **涉及文件**:
  - `apps/api/src/bug-to-fix/sentry-ingestor.ts` — **新建**，Sentry webhook 接收
  - `apps/api/src/bug-to-fix/bug-to-fix.service.ts` — **新建**，Bug-to-Fix 编排
  - `apps/agent-runner/src/bug-to-fix/bug-analyzer.ts` — **新建**，错误分析和代码定位
  - `apps/agent-runner/src/bug-to-fix/fix-generator.ts` — **新建**，修复生成
  - `prisma/schema.prisma` — `BugFixRun` 模型（**新建**）
- **实现细节**:
  1. **输入端**:
     - Sentry Webhook: `POST /webhooks/sentry` 接收 issue 事件
     - 解析错误堆栈 → 提取文件路径和行号
     - 提取 error message、频率、影响用户数
  2. **BugAnalyzer 流程**:
     ```
     Sentry error → 解析 stack trace → 定位源代码文件/行
     → 查询 ChangeGraph 找最近的关联 PR
     → 查询 Git blame 找引入者
     → 生成 bug context（error + code + related PR）
     ```
  3. **FixGenerator 流程**:
     ```
     Bug context → 生成复现测试（T19 能力复用）
     → 调用 OpenCode 生成修复 patch
     → verifyPatch() + 运行复现测试
     → 创建 fix PR + Evidence Pack
     ```
  4. **BugFixRun 状态机**: `discovered → analyzing → fixing → verifying → pr_created → merged/closed`
  5. **约束**: 仅处理 Sentry 中 severity ≥ `error` 的事件，跳过 `warning`/`info`
- **验收标准**:
  - Sentry webhook 正确接收并解析错误
  - 能从 stack trace 定位到源代码
  - 能生成复现测试和修复 patch
  - Fix PR 附带完整 Evidence Pack
  - E2E 测试覆盖发现 → 修复 → PR 链路
- **依赖**: T14（Sentry 集成提供数据源）、T19（Auto Test Generation 提供复现测试能力）、T18（verifyPatch + Draft PR 创建）
- **工作量**: **XL**（12-16 天）

---

## T21: P5-4 Dependency Maintenance

- **路线图引用**: §08 P5 Autonomous Maintenance §5 Dependency Maintenance
- **目标**: 自动检测依赖升级、安全补丁、breaking change，生成升级 PR 和风险报告。
- **涉及文件**:
  - `apps/api/src/dependency-maintenance/dep-scanner.ts` — **新建**，依赖扫描器
  - `apps/api/src/dependency-maintenance/dep-upgrade.service.ts` — **新建**，升级编排
  - `apps/agent-runner/src/dependency-maintenance/breaking-change-analyzer.ts` — **新建**，breaking change 分析
  - `prisma/schema.prisma` — `DependencyScanRun` 模型（**新建**）
- **实现细节**:
  1. **DepScanner**:
     - 解析 `package.json` / `pnpm-lock.yaml` → 提取所有依赖及版本
     - 调用 `npm registry API` 检查最新版本
     - 调用 GitHub Advisory API 检查已知安全漏洞
     - 分类：`security_patch` > `major_upgrade` > `minor_upgrade` > `patch_upgrade`
  2. **BreakingChangeAnalyzer**:
     - Major 版本升级 → 分析 CHANGELOG / release notes
     - 检查项目中使用该依赖的 API 是否被破坏
     - 运行现有测试，确认无 breaking change
  3. **升级策略**:
     - `security_patch`: 自动升级 + 自动 PR（最高自动化等级）
     - `patch_upgrade`: 自动升级 + 自动 PR + 运行测试
     - `minor_upgrade`: 自动升级 + 自动 PR + 运行测试 + 人工 review
     - `major_upgrade`: 仅生成风险报告，不自动升级
  4. **风险报告**: 每个依赖升级附带 risk report（breaking change 可能性、安全影响、测试通过率）
  5. **定期扫描**: 每天 cron 扫描一次（或 GitHub Dependabot webhook 触发）
- **验收标准**:
  - 自动检测过期的依赖和安全漏洞
  - security_patch/patch_upgrade 自动生成升级 PR
  - major_upgrade 生成风险报告但不自动执行
  - 升级 PR 附带测试结果和 risk report
- **依赖**: T18（Auto Fix 的 Draft PR 创建能力）
- **工作量**: **L**（7-10 天）

---

## T22: P5-5 Refactor Planner

- **路线图引用**: §08 P5 Autonomous Maintenance §6 Refactor Planner
- **目标**: 实现重构规划器，面对大重构时先生成重构计划（目标、阶段拆分、风险路径、兼容边界、PR 计划、测试计划、回滚边界），不直接修改。
- **涉及文件**:
  - `apps/worker/src/analysis/refactor-planner-engine.ts` — **新建**，重构规划引擎
  - `apps/api/src/refactor-planner.controller.ts` — **新建**，重构计划 API
  - `apps/api/src/persistence/shipguard-store.port.ts` — 添加 `RefactorPlan` 相关方法
  - `prisma/schema.prisma` — `RefactorPlan` 模型（**新建**）
- **实现细节**:
  1. **输入**: 用户指定目标模块/文件 + 重构目标描述
  2. **RefactorPlannerEngine 流程**:
     ```
     目标模块 → ChangeGraph 影响分析 → 受影响模块
     → 风险路径识别 → 兼容边界确定
     → 阶段拆分（每阶段 ≤ 500 行 diff）
     → 每阶段 PR 计划 + 测试计划 + 回滚边界
     → 输出 RefactorPlan
     ```
  3. **RefactorPlan 结构**:
     ```json
     {
       "refactorPlanId": "...",
       "goal": "拆分 billing-service 为 billing-core 和 billing-webhook",
       "phases": [
         {
           "phase": 1,
           "name": "提取 billing-core",
           "files": ["src/billing/core.ts"],
           "riskLevel": "medium",
           "rollbackBoundary": "revert PR #N",
           "testPlan": ["添加 billing-core 单元测试"],
           "prPlan": { "title": "提取 billing-core 模块", "estimatedLines": 300 }
         }
       ],
       "compatibilityBoundaries": ["保持 billing-webhook 的接口不变"],
       "riskPaths": ["billing-service 被 3 个团队依赖"],
       "ownerSuggestions": ["team-billing", "team-platform"]
     }
     ```
  4. **API**:
     - `POST /api/v1/orgs/:orgId/refactor-plans` — 创建重构计划
     - `GET /api/v1/refactor-plans/:planId` — 查看计划
     - `POST /api/v1/refactor-plans/:planId/execute-phase` — 执行某阶段（触发 Auto Fix）
  5. **约束**: 不自动执行重构代码变更，仅生成计划。执行需用户显式触发。
- **验收标准**:
  - 能根据目标模块生成重构计划
  - 计划包含阶段拆分、风险路径、兼容边界、PR 计划
  - 用户可查看和审批计划
  - 执行阶段可触发 T18 Auto Fix 生成具体 PR
- **依赖**: T18（Auto Fix 执行重构阶段的具体代码变更）、T02（大 PR chunking 验证影响范围）
- **工作量**: **L**（7-10 天）

---

## T23: P5-6 Technical Debt Radar

- **路线图引用**: §08 P5 Autonomous Maintenance §7 Technical Debt Radar
- **目标**: 持续发现技术债务热点：高复杂度模块、高频事故模块、低测试覆盖模块、owner 缺失模块、老旧依赖、反复出现的 review 问题。
- **涉及文件**:
  - `apps/api/src/tech-debt-radar/debt-scanner.ts` — **新建**，技术债扫描器
  - `apps/api/src/tech-debt-radar/debt-radar.controller.ts` — **新建**，技术债 API
  - `apps/api/src/persistence/shipguard-store.port.ts` — 添加 `DebtRadarSnapshot` 相关方法
  - `prisma/schema.prisma` — `DebtRadarSnapshot` 模型（**新建**）
  - `apps/web/app/dashboard/debt-radar/` — **新建**，前端雷达页面
- **实现细节**:
  1. **扫描维度**:
     - `high_complexity`: 代码行数 > 500 或圈复杂度 > 20 的模块
     - `high_incident`: 近 90 天发生 2+ 事故的模块（需要 incident history 数据）
     - `low_coverage`: 无测试文件或测试覆盖率 < 20% 的模块
     - `missing_owner`: 无 CODEOWNERS 或 owner 离职的模块
     - `stale_dependency`: 依赖超过 12 个月未升级（major version）
     - `repeat_review_issues`: 同一类别 finding 在 3+ PR 中反复出现
  2. **DebtScanner 流程**:
     ```
     遍历所有已安装 repo → 获取 ChangeGraph 数据
     → 获取 analysis_jobs/findings 历史数据
     → 获取 incident 历史（如有 Sentry 集成）
     → 计算每个维度的 debt score（0-100）
     → 生成 DebtRadarSnapshot
     ```
  3. **DebtRadarSnapshot 模型**:
     ```prisma
     model DebtRadarSnapshot {
       id            String   @id
       organizationId String  @map("organization_id")
       repoId        String   @map("repo_id")
       snapshotAt    DateTime @default(now()) @map("snapshot_at")
       hotSpots      Json     @default("[]")  // 前 10 热点
       metrics       Json     @default("{}")  // 各维度统计数据
       createdAt     DateTime @default(now())
       @@map("debt_radar_snapshots")
     }
     ```
  4. **前端雷达图**: 多维度可视化（六边形雷达图），每个模块一个点，颜色表示严重程度
  5. **定期扫描**: 每周 cron 扫描一次，生成 snapshot
- **验收标准**:
  - 能扫描所有已安装 repo 的技术债务
  - 六维度 debt score 计算正确
  - 前端雷达图可交互查看
  - 历史 snapshot 可比较趋势
- **依赖**: T14（Sentry 集成提供 incident history 数据）
- **工作量**: **L**（8-12 天，含前端）

---

## Phase A 依赖关系图

```
T01 (Stale Job) ─────────────────────────────┐
T03 (Zod Schema) ─────────────────────────────┤
T05 (RBAC) ────────────────────────────────────┤
                                               │
T02 (Chunking) ────── 依赖 T03 ───────────────┤
T04 (Token/Cost) ──── 依赖 T02,T03 ───────────┤
                                               │
T06 (API Tests) ───── 依赖 T05 ───────────────┤
                                               │
T07 (Jira) ────────────────────────────────────┤ Phase A
T08 (Linear) ──────────────────────────────────┤ 可并行组
T09 (Memory v2) ───── 依赖 T06 ────────────────┤
T10 (Benchmark v2) ── 依赖 T02,T03 ───────────┤
                                               │
T11 (Sandbox Policy) ──────────────────────────┤
T12 (Multi-Agent) ──── 依赖 T11 ──────────────┤
                                               │
T13 (Feature Flag) ─── 依赖 T14? (弱) ────────┤
T14 (Observability) ───────────────────────────┤
                                               │
T15 (Rollback Plan) ───────────────────────────┤
T16 (Monitoring Plan) ─────────────────────────┤
T17 (Human Gate) ───── 依赖 T15 ──────────────┘
```

## Phase B 依赖关系图

```
T18 (Auto Fix v1) ─────── 依赖 T01,T11 ───────┐
T19 (Auto Test Gen) ───── 依赖 T18 ────────────┤ Phase B
T20 (Bug-to-Fix) ──────── 依赖 T14,T19,T18 ───┤ 依赖 Phase A
T21 (Dep Maintenance) ─── 依赖 T18 ────────────┤
T22 (Refactor Planner) ── 依赖 T18,T02 ────────┤
T23 (Debt Radar) ──────── 依赖 T14 ───────────┘
```

## Phase A 时间线估算

| 批次 | Tasks | 并行度 | 估算时间 |
|------|-------|--------|----------|
| **Wave 1** | T01, T03, T05, T07, T08, T11 | 6 并行 | 1-2 周 |
| **Wave 2** | T02, T04, T09, T10, T15, T16 | 6 并行 | 1-2 周 |
| **Wave 3** | T06, T12, T13, T14, T17 | 5 并行 | 2-4 周 |
| **Phase A 合计** | 17 tasks | — | **4-8 周** |

**Wave 1**（无依赖阻塞，可立即开始）:
- T01 (S, Stale Job)、T03 (M, Zod Schema)、T05 (S, RBAC) — 后端
- T07 (L, Jira)、T08 (L, Linear) — 集成
- T11 (M, Sandbox Policy) — Agent Runner

**Wave 2**（依赖 Wave 1 部分成果）:
- T02 (M, Chunking) 依赖 T03
- T04 (M, Token/Cost) 依赖 T02, T03
- T09 (M, Memory v2) 依赖 T06（测试覆盖率）
- T10 (M, Benchmark v2) 依赖 T02, T03
- T15 (M, Rollback Plan)、T16 (M, Monitoring Plan) — 独立

**Wave 3**（依赖 Wave 1-2 基础）:
- T06 (XL, API Tests) 依赖 T05
- T12 (L, Multi-Agent) 依赖 T11
- T13 (L, Feature Flag)、T14 (L, Observability) — 部分独立
- T17 (L, Human Gate) 依赖 T15

## Phase B 时间线估算

| 批次 | Tasks | 并行度 | 估算时间 |
|------|-------|--------|----------|
| **Wave 4** | T18, T21 | 2 并行 | 2-3 周 |
| **Wave 5** | T19, T22, T23 | 3 并行 | 2-3 周 |
| **Wave 6** | T20 | 1 独立 | 2-3 周 |
| **Phase B 合计** | 6 tasks | — | **6-9 周** |

**Wave 4**（Phase A 完成后开始）:
- T18 (XL, Auto Fix v1)、T21 (L, Dep Maintenance) — 共享 T18 的 Draft PR 基础

**Wave 5**（依赖 Wave 4）:
- T19 (XL, Auto Test Gen) 依赖 T18
- T22 (L, Refactor Planner) 依赖 T18, T02
- T23 (L, Debt Radar) 依赖 T14

**Wave 6**（依赖 Wave 4-5）:
- T20 (XL, Bug-to-Fix) 依赖 T14, T19, T18

## 总时间线

```
Phase A:  ████████████████░░░░░░░░  4-8 周
Phase B:                    ████████████████████  6-9 周
                            ↑
                     Phase A 完成门禁
         ─────────────────────────────────────────────
         总计: 10-17 周（约 2.5-4 个月，含缓冲）
```

---

# Phase C: P6 AI Software Delivery OS（T24-T29）

## T24: Unified Delivery Graph (XL)

- **路线图引用**: §17 ChangeGraph Design §4 Delivery Graph — P6
- **目标**: 将 ChangeGraph Lite 升级为完整 Delivery Graph，连接代码依赖/服务依赖/API 契约/DB schema/feature flags/CI/CD/releases/incidents/owners/docs/requirements/PRs/test coverage/SLAs/compliance
- **涉及文件**:  Create `apps/api/src/delivery-graph/` 目录，含 graph-builder.service.ts, graph-query.service.ts, graph-models.ts
- **实现细节**:
  - 新增 Prisma 模型：DeliveryNode（id, org_id, type, name, metadata JSONB）、DeliveryEdge（id, source_node_id, target_node_id, relation_type, metadata JSONB）
  - Node type 枚举：code_module, service, api_contract, db_schema, feature_flag, pipeline, release, incident, owner, doc, requirement, pull_request, test_suite
  - Edge type 枚举：depends_on, calls, modifies, owns, covers, triggers, blocks, releases_to
  - 构建管道：PR merge → 更新代码依赖节点；Release → 更新 release 节点；Incident → 关联到 service 节点
  - 查询 API：GET /api/v1/orgs/:orgId/delivery-graph/nodes, GET .../edges, GET .../impact-analysis?from=node_id
- **验收**: 能查询任意代码模块的上游/下游依赖链
- **依赖**: T13（Feature Flag）、T14（Observability）
- **工作量**: XL

---

## T25: Autonomous Delivery Workflow (XL)

- **路线图引用**: §09 P6 §3
- **目标**: 完整 Issue → Plan → Risk → Agent Impl → Test Gen → PR → Evidence Pack → Review → Merge → Release Guard → Observe → Post-release Report 工作流
- **涉及文件**: Create `apps/api/src/delivery-workflow/`，含 workflow-engine.service.ts, workflow-step.ts, workflow-definition.ts
- **实现细节**:
  - 新增 Prisma 模型：DeliveryWorkflow（id, org_id, definition_id, status, current_step, created_at）、WorkflowStepExecution（id, workflow_id, step_name, status, evidence JSONB, confidence, audit_log JSONB, approved_by, approved_at）
  - 每步必须包含：证据(evidence)、置信度(confidence)、审计日志(audit_log)、权限边界、人工审批点、回滚计划
  - 步骤定义：issue_parse → plan_generate → risk_assess → agent_implement → test_generate → pr_create → evidence_pack → human_review → merge → release_guard → observe → post_report
  - API：POST /api/v1/orgs/:orgId/delivery-workflows, GET .../workflows/:id, POST .../workflows/:id/approve/:step
- **验收**: 能从 Issue 到 Post-release Report 跑通完整流程
- **依赖**: T24（Delivery Graph）、T18-T23（P5 全部完成）
- **工作量**: XL

---

## T26: Policy-as-Code (L)

- **路线图引用**: §09 P6 §4
- **目标**: 企业定义可执行交付策略，如"payment 服务必须两人 review"、"auth 模块禁止自动合并"
- **涉及文件**: Create `apps/api/src/policy-engine/`，含 policy-evaluator.service.ts, policy-dsl.ts, policy-models.ts
- **实现细节**:
  - 新增 Prisma 模型：Policy（id, org_id, name, description, condition JSONB, action TEXT, severity TEXT, enabled BOOLEAN, version INT）
  - Policy condition DSL 示例：{"path_pattern": "services/payment/**", "check_type": "reviewer_count", "operator": ">=", "value": 2}
  - Policy action 枚举：block, require_approval, require_additional_review, notify, warn
  - 内置策略模板：high-risk-path-require-two-reviewers, auth-no-auto-merge, db-migration-require-dry-run, critical-service-require-canary
  - 集成点：Analysis Pipeline、Release Guard、Auto-Merge 决策
  - API：CRUD /api/v1/orgs/:orgId/policies, POST .../policies/evaluate
- **验收**: 定义策略后，违反策略的 PR 自动被标记为 blocker
- **依赖**: T11（Sandbox Policy 经验）
- **工作量**: L

---

## T27: Enterprise Governance (XL)

- **路线图引用**: §09 P6 §5
- **目标**: SSO、SCIM、RBAC 增强、审计导出、data residency、BYO model、VPC、compliance report
- **涉及文件**: Create `apps/api/src/enterprise/`，含 sso.service.ts, scim.controller.ts, audit-export.service.ts, compliance.service.ts
- **实现细节**:
  - SSO：支持 SAML 2.0 + OIDC，新建 SSOConfig 模型和 SSO callback 端点
  - SCIM：/scim/v2/Users 端点，用户自动同步
  - RBAC 增强：从当前 5 角色（Owner/Admin/Maintainer/Reviewer/Viewer）扩展为可自定义角色 + 细粒度权限
  - 审计导出：GET /api/v1/orgs/:orgId/audit-export?format=json|csv&from=&to=
  - BYO model：组织可配置自己的 LLM provider（API key + base URL + model name）
  - Data residency：组织级配置 data_region（us/eu/cn），限制数据存储位置
  - Compliance report：生成 SOC2/ISO27001 合规状态报告
- **验收**: 企业客户可通过 SSO 登录，RBAC 自定义角色生效，审计日志可导出
- **依赖**: T05（RBAC 基础补全）
- **工作量**: XL

---

## T28: Controlled Auto-Merge (L)

- **路线图引用**: §09 P6
- **目标**: 基于策略自动合并低风险 PR（CI 通过 + 规则合规 + 无 finding + 策略允许）
- **涉及文件**: Create `apps/worker/src/auto-merge/auto-merge-engine.ts`，Modify `apps/worker/src/analysis/analysis-job-processor.ts`
- **实现细节**:
  - Auto-Merge 条件检查链：risk_level=low → merge_recommendation=safe_to_merge → CI all passed → 无 active findings → policy 允许 → 文件路径白名单 → 人工等待期（默认 2h，可配置）
  - 新增 Prisma 模型：AutoMergeConfig（repo_id, enabled, min_risk_level, required_ci_checks, wait_hours, excluded_paths JSONB）
  - 新增 Prisma 模型：AutoMergeLog（id, pr_id, config_snapshot JSONB, checks_result JSONB, merged_at, merge_method）
  - API：GET/PUT /api/v1/repositories/:repoId/auto-merge-config
  - 安全约束：默认关闭，需显式启用；高风险路径自动排除；每次 merge 有完整审计
- **验收**: 配置后低风险 PR 在 CI 通过 2h 后自动 merge
- **依赖**: T26（Policy-as-Code）
- **工作量**: L

---

## T29: Organization-wide Engineering Intelligence (L)

- **路线图引用**: §09 P6 §6
- **目标**: CTO/VP Engineering 视图——系统风险、事故频发模块、AI 代码质量影响、review 压力
- **涉及文件**: Create `apps/api/src/intelligence/`，含 intelligence.service.ts；Create `apps/web/app/dashboard/intelligence/` 页面
- **实现细节**:
  - 新增 Dashboard 页面：/dashboard/intelligence（org 级别）
  - 模块热力图：按代码模块聚合 risk_score 趋势
  - AI 代码影响：AI 生成 PR vs 人工 PR 的 finding 密度、merge 时间对比
  - Review 压力：reviewer 负载分布、review 响应时间趋势
  - 风险集中区：跨 repo 的高风险路径统计
  - API：GET /api/v1/orgs/:orgId/intelligence/risk-heatmap, GET .../ai-code-impact, GET .../review-pressure
- **验收**: Dashboard 能展示组织级工程健康指标
- **依赖**: T24（Delivery Graph 数据）
- **工作量**: L

---

# Phase D: P7 Engineering Autopilot（可选/远期）

## T30: Full Autonomous Software Delivery (XL)

- **路线图引用**: §10 P7
- **目标**: 从需求到生产的全自动交付，人工仅在 gate 审批
- **涉及文件**: 基于 T25（Autonomous Delivery Workflow）扩展
- **实现细节**:
  - 在 T25 workflow 基础上减少人工干预点：仅保留 high-risk gate + release gate
  - 自动回滚：上线后 observability 异常 → 自动 rollback → 生成 incident report
  - 自动优化：从历史交付数据学习，优化策略和规则
  - 多环境管理：dev → staging → production 自动推进
  - 人工只介入：首次发布、安全策略变更、跨团队影响
- **验收**: 一个 Issue 从创建到上线全程无需人工干预（除 gate）
- **依赖**: T24-T29 全部完成
- **工作量**: XL（远期，P6 完成后再启动）
- **注意**: 此阶段为可选远期目标，不在近期执行范围

---

# Phase E: Non-Roadmap Enhancements（路线图完成后扩展）

## T31: Inline PR Comments (L)

- **目标**: 将 Finding 以行内评论发布到 PR diff，使用 GitHub Review API 批量提交
- **涉及文件**: Create `apps/worker/src/github/github-review-publisher.ts`，Modify `apps/worker/src/analysis/analysis-job-processor.ts`
- **实现细节**: Finding → file_path + line_range → diff position → GitHub Review API（COMMENT/REQUEST_CHANGES/APPROVE）→ 批量提交
- **配置扩展**: review_comment_mode: "check_only" | "inline_comments" | "inline_with_check"，review_comment_min_severity: "high" | "medium" | "low"
- **依赖**: T01-T17（Phase A 完成后）
- **工作量**: L

---

## T32: Incremental Review (L)

- **目标**: 每次 push 仅分析新增变更，复用未变更文件的 findings，降低成本 40-70%
- **涉及文件**: Modify `apps/worker/src/analysis/analysis-job-processor.ts`
- **实现细节**: PR synchronize → 检查 previous report → 获取 previous_sha → current_sha diff → 仅新变更文件分析 → 复用 unchanged findings → 增量 report
- **依赖**: T31
- **工作量**: L

---

## T33: @shipguard Commands (M)

- **目标**: PR 评论中 @shipguard re-analyze / status / explain / pause / resume
- **涉及文件**: Modify `apps/api/src/webhooks/github-webhook.service.ts`（监听 issue_comment），Create `apps/api/src/commands/shipguard-command-handler.ts`
- **依赖**: T31
- **工作量**: M

---

## T34: .shipguard.yaml Config (M)

- **目标**: 仓库级 YAML 配置文件，合并策略：file > db > defaults
- **涉及文件**: Create `packages/shared/src/config/shipguard-config-schema.ts`（zod schema），Modify `apps/worker/src/github/github-pr-context-client.ts`
- **依赖**: 无
- **工作量**: M

---

# Phase C-E 依赖关系图

```
Phase C (P6)
├── T24 (Delivery Graph) ──→ T25 (Delivery Workflow)
├── T26 (Policy-as-Code) ──→ T28 (Auto-Merge)
├── T27 (Enterprise Governance) ──→ T25 (需 RBAC)
├── T24 (Graph) ──→ T29 (Engineering Intelligence)
└── T25-T29 全部 ──→ T30 (P7 Autopilot)

Phase D (P7)
└── T30 (Full Autonomous) ── 依赖 Phase C 全部

Phase E (Non-Roadmap)
├── T31 (Inline Comments) ──→ T32 (Incremental Review)
├── T31 (Inline Comments) ──→ T33 (@shipguard Commands)
└── T34 (.shipguard.yaml) ── 独立
```

# Phase C-E 时间线估算

| Phase | Tasks | 预估时间 | 可并行 |
|-------|-------|---------|---------|
| Phase C (P6) | T24-T29 | 12-20 周 | T24+T26+T27 可并行 |
| Phase D (P7) | T30 | 8-16 周（远期） | 依赖 Phase C |
| Phase E (Non-Roadmap) | T31-T34 | 4-6 周 | T31+T34 可并行 |

# 全局风险分析

| 风险 | 概率 | 影响 | 缓解 |
|------|------|------|------|
| P5 Auto Fix 生成错误代码 | 中 | 高 | 强制 CI + 人工审批 + 白名单 + Evidence Pack 验证 |
| P6 Delivery Graph 性能瓶颈 | 高 | 中 | 增量构建 + 懒加载 + 缓存 + 可选 Neo4j |
| P6 Enterprise Governance 工程量巨大 | 高 | 高 | 分阶段交付：先 SSO + RBAC，后 SCIM + compliance |
| API 额度/模型成本随功能线性增长 | 高 | 高 | T04 token 限制 + 增量审查(T32) + 模型分层 |
| DeepSeek/GLM API 不稳定 | 中 | 高 | 多 provider fallback（已在 agent-runner 实现） |
| 全链路交付工作流复杂度爆炸 | 高 | 高 | 渐进式上线：先 PR-level → 再 release-level → 最后全链路 |
| 技术债务积累影响 P5-P6 开发速度 | 中 | 中 | Phase A 先补测试和 RBAC，降低回归风险 |

# 全局成功指标

**Phase A 成功指标**（路线图 §27-30 对应）：
- Stale job 清理率 > 99%
- 大 PR（>100 files）分析成功率 > 95%
- LLM output schema validation 通过率 > 98%
- API 单元测试覆盖率 ≥ 60%
- 所有 API controller 有 @RequirePermission
- Jira/Linear issue 成功关联 PR
- Team Memory v2 生成 candidate 被确认率 > 50%

**Phase B 成功指标**（路线图 §08 P5 §9）：
- 自动生成 PR 被 merge 率 > 30%
- 低风险 auto-fix 成功率 > 60%
- auto-generated test 被保留率 > 50%
- 技术债发现被采纳率 > 25%
- bug 到修复 PR 时间 明显下降

**Phase C 成功指标**（路线图 §09 P6）：
- Delivery Graph 覆盖组织 ≥ 80% 模块
- Policy 违规自动拦截率 > 95%
- SSO 登录成功率 > 99%
- Auto-Merge 重大事故 0
- Engineering Intelligence Dashboard 周活 > 60% EM

**Phase E 成功指标**：
- 行内评论覆盖率 > 90% findings
- 增量分析成本降低 ≥ 40%
- @shipguard 命令使用率 > 10% PR

# 总结

| 项目 | 数量 |
|------|------|
| 总 Task 数 | 34 个（T01-T34） |
| Phase A（差距填补） | 17 个 Task |
| Phase B（P5 自治维护） | 6 个 Task |
| Phase C（P6 交付 OS） | 6 个 Task |
| Phase D（P7 Autopilot） | 1 个 Task（远期） |
| Phase E（非路线图增强） | 4 个 Task |
| 总预估时间 | Phase A+B: 10-17 周；+Phase C: 22-37 周；+Phase D: 30-53 周；+Phase E: 34-59 周 |
| 关键里程碑 | Phase A 完成 → P0-P4 100% 对齐路线图；Phase B 完成 → P5 全功能上线 |
