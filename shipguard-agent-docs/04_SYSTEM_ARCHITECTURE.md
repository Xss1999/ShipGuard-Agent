# 系统架构设计

## 1. 架构目标

ShipGuard 的架构需要支持以下目标：

- MVP 稳定接收 GitHub 代码平台事件，后续扩展 GitLab；
- 异步分析 PR，避免阻塞用户流程；
- 支持 LLM 与静态分析混合推理；
- 支持多租户团队；
- 支持后续扩展到多 agent 编排；
- 支持企业级安全、审计和权限控制；
- 支持模型、prompt、规则的版本化和评估。

## 2. 高层架构

```mermaid
flowchart LR
    GH[GitHub] --> WH[Webhook API]
    Web[Minimal Report Detail] --> API[Application API]
    WH --> Q[Job Queue]
    API --> DB[(PostgreSQL)]
    Q --> W[Analysis Workers]
    W --> SCM[SCM Connector]
    W --> CI[GitHub Checks / Actions Reader]
    W --> IDX[ChangeGraph Lite]
    W --> RULE[Rule Engine]
    W --> LLM[LLM Gateway]
    W --> RPT[Report Generator]
    W --> DB
    RPT --> GHCheck[GitHub Check Run]
    API --> OBS[Observability]
    W --> OBS
```

## 3. 核心组件

### 3.1 Minimal Report Detail

职责：

- 用户登录；
- GitHub App 安装状态展示；
- 展示单个 PR 的完整 Evidence Pack；
- 校验 GitHub OAuth 与 repo membership；
- 展示报告对应的 `head_sha`；
- 展示 findings、source refs、verified checks、uncertainty notes；
- 后续扩展为完整 Dashboard、规则管理和趋势分析。

建议技术：

- Next.js；
- React；
- Tailwind CSS；
- Server-side auth；
- Markdown renderer；
- Mermaid renderer。

### 3.2 Application API

职责：

- 用户与组织管理；
- repo 管理；
- rules CRUD；
- report 查询；
- feedback 提交；
- billing 后续接入；
- API auth。

建议技术：

- Node.js / NestJS 或 Python / FastAPI；
- REST API；
- PostgreSQL；
- Redis cache。

### 3.3 Webhook API

职责：

- 接收 GitHub webhook；
- 验证签名；
- 去重；
- 存储事件；
- 生成 analysis job；
- 快速返回 2xx。

设计要求：

- Webhook 接口必须轻量；
- 不在 webhook 请求中做 LLM 分析；
- 所有事件要持久化；
- 支持 idempotency。

### 3.4 Job Queue

职责：

- 异步分析任务；
- 重试；
- 延迟任务；
- 优先级队列；
- 限流。

建议：

- MVP：BullMQ / Redis Queue；
- 后续：Temporal / Cadence。

任务类型：

- `analyze_pr`；
- `index_repository`；
- `refresh_file_context`；
- `publish_check_run`；
- `rerun_analysis`；
- `evaluate_report`。

### 3.5 SCM Connector

职责：

- GitHub API 封装；
- 拉取 PR metadata；
- 拉取 diff；
- 拉取文件内容；
- 拉取 commit；
- 读取 GitHub Checks / Actions / commit status；
- 发布 check run；
- 后续可选发布 PR comment。

MVP only GitHub；GitLab Connector 放到后续阶段。

### 3.6 ChangeGraph Lite

职责：

- 建立文件级索引；
- 建立测试文件映射；
- 建立简单 import / dependency 关系；
- 标记高风险路径；
- 将上下文提供给 Analyzer。

MVP 不引入完整图数据库或深度调用图；后续扩展 AST、调用图、语义索引和图数据库。

### 3.7 LLM Gateway

职责：

- 多模型路由；
- prompt 渲染；
- 请求重试；
- JSON schema 校验；
- token 预算控制；
- 模型输出记录；
- 成本统计；
- fallback。

设计原则：

- 不让业务逻辑直接调用模型供应商；
- 所有模型请求必须通过 LLM Gateway；
- prompt 与模型版本必须记录到 analysis_job 中。

### 3.8 Rule Engine

职责：

- 执行内置规则；
- 执行高风险路径模板；
- 执行模板级简单开关；
- 后续执行团队自定义规则；
- 结合 LLM 输出进行校验；
- 输出规则命中原因。

规则类型：

- 静态规则；
- 路径规则；
- 语言规则；
- 依赖规则；
- 自然语言规则（P1）；
- 安全规则。

### 3.9 Report Generator

职责：

- 聚合 LLM 分析、规则命中、CI 状态、影响范围；
- 生成 Evidence Pack；
- 生成 GitHub Check Markdown；
- 生成 Report Detail JSON；
- 生成风险评分。

## 4. 数据流

### 4.1 PR 分析数据流

```mermaid
flowchart TD
    A[PR Webhook] --> B[Validate Signature]
    B --> C[Store Webhook Event]
    C --> D[Create Analysis Job]
    D --> E[Fetch PR Metadata]
    E --> F[Fetch Diff and Changed Files]
    F --> G[Fetch GitHub Checks / Actions Status]
    G --> H[Build Context Bundle]
    H --> I[ChangeGraph Lite]
    H --> J[LLM Analysis]
    I --> K[Rule Engine]
    J --> K
    K --> L[Risk Scoring]
    L --> M[Generate Evidence Pack]
    M --> N[Persist Report]
    N --> O[Publish GitHub Check for latest head_sha]
```

### 4.2 Context Bundle

Analyzer 不直接把整个 repo 发给 LLM，而是构建 Context Bundle：

```json
{
  "pr": {
    "title": "...",
    "description": "...",
    "author": "...",
    "base_branch": "main",
    "head_branch": "feature/billing-cycle",
    "base_sha": "base123",
    "head_sha": "abc123"
  },
  "changed_files": [],
  "diff_chunks": [],
  "related_files": [],
  "test_files": [],
  "verified_checks": [],
  "unverified_areas": [],
  "team_rule_templates": [],
  "historical_context": [],
  "risk_hints": []
}
```

## 5. 服务分层

建议后端服务分层：

```text
src/
  api/
    controllers/
    routes/
    middlewares/
  domain/
    organizations/
    repositories/
    pull_requests/
    analysis_jobs/
    reports/
    rules/
    check_runs/
  integrations/
    github/
    llm/
    ci/
  workers/
    analyze_pr_worker.ts
    index_repo_worker.ts
  services/
    context_builder/
    rule_engine/
    risk_scoring/
    report_generator/
    check_publisher/
  persistence/
    db/
  observability/
```

## 6. 多租户设计

### 6.1 租户边界

租户层级：

```text
Organization
  └── Team
       └── Repository
            └── Pull Request
                 └── Analysis Job
                      └── Report
```

每个数据表必须包含：

- `organization_id`；
- 必要时包含 `repository_id`；
- 创建人与更新时间；
- 审计信息。

### 6.2 数据隔离

MVP 使用逻辑隔离：

- 所有查询必须带 organization scope；
- 后端 service 层统一注入 tenant context；
- 禁止跨租户直接查询。

Enterprise 可扩展为：

- 独立数据库；
- 独立 VPC；
- 私有化部署；
- 自带模型。

## 7. 分析任务状态机

```mermaid
stateDiagram-v2
    [*] --> queued
    queued --> running
    running --> succeeded
    running --> failed
    running --> cancelled
    failed --> retrying
    retrying --> queued
    succeeded --> [*]
    cancelled --> [*]
```

状态定义：

| 状态 | 含义 |
|---|---|
| queued | 已进入队列 |
| running | 正在获取上下文、分析、评分或生成报告 |
| succeeded | 完成并生成 report |
| failed | 失败 |
| retrying | 等待重试 |
| cancelled | 被新 commit 或手动取消取代 |

任务约束：

- webhook 重投必须幂等；
- 同一 PR 多个 job 竞争时，只允许最新 `head_sha` 发布 GitHub Check；
- 旧 job 在发布前必须检查是否已被更新的 `head_sha` 取代。

## 8. 风险评分架构

风险评分由三类信号融合：

1. 静态信号：文件类型、路径、依赖、测试覆盖；
2. LLM 信号：语义风险、需求不一致、潜在边界问题；
3. 团队规则信号：自定义规则、历史事故、关键模块。

最终输出：

```json
{
  "risk_level": "high",
  "risk_score": 82,
  "confidence": 0.74,
  "merge_recommendation": "needs_fix",
  "head_sha": "abc123",
  "top_reasons": []
}
```

`risk_score` 范围为 0 到 100，默认映射：0-24 low，25-59 medium，60-84 high，85-100 critical。

## 9. 可观测性

必须记录：

- webhook 接收量；
- webhook 验签失败率；
- analysis job 成功率；
- 分析耗时；
- LLM 调用耗时；
- token 成本；
- GitHub API 限流；
- Check Run 发布失败；
- Check Run conclusion 与 retry_count；
- Check Run 状态字段：`check_run_id`、`check_conclusion`、`published_at`、`publish_error`、`retry_count`；
- 用户反馈。

## 10. 扩展架构

后续可扩展：

- GitLab Connector；
- Jira / Linear Issue Connector；
- Slack Bot；
- Observability Connector；
- Coding Agent Connector；
- Release Guard；
- Incident-to-Fix Agent。

扩展原则：

- Connector 插件化；
- Agent 插件化；
- Rule 插件化；
- Model Provider 插件化。
