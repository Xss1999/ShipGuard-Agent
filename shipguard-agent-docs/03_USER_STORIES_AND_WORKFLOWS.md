# 用户故事与核心工作流

## 1. 用户角色

### 1.1 Developer

开发者负责提交代码。他可能使用人类手写代码，也可能使用 AI coding agent 生成代码。

核心诉求：

- 知道自己的 PR 是否缺测试；
- 知道 reviewer 可能会关注哪里；
- 提前修复明显问题；
- 减少反复 review。

### 1.2 Reviewer / Senior Engineer

Reviewer 负责判断 PR 是否可以合并。

核心诉求：

- 快速理解 PR；
- 找到高风险改动；
- 确认测试和验证是否足够；
- 不被 AI 生成的大量代码淹没。

### 1.3 Tech Lead

Tech Lead 负责团队代码质量和架构方向。

核心诉求：

- 让团队规则被持续执行；
- 识别架构侵蚀；
- 发现高风险模块；
- 让新成员更快理解系统。

### 1.4 Engineering Manager

EM 关注交付效率和质量。

核心诉求：

- 证明 AI coding 是否真的提高效率；
- 降低线上事故；
- 减少 review bottleneck；
- 度量团队采用 AI 后的质量变化。

### 1.5 Platform / DevEx Admin

平台团队负责配置 ShipGuard 和治理规则。

核心诉求：

- 统一接入多个 repo；
- 设置权限、安全和规则；
- 监控系统稳定性；
- 为组织提供 AI 开发治理能力。

## 2. 用户故事

### 2.1 Developer 用户故事

#### US-D-001：提交 PR 后自动获得风险报告

作为开发者，我希望在提交 PR 后自动收到 ShipGuard 的分析报告，这样我可以在 reviewer 介入前修复明显问题。

验收标准：

- PR 创建或更新后自动触发分析；
- 分析结果显示在 GitHub Check 中；
- 报告包含可执行建议；
- 开发者可以手动重新运行分析。

#### US-D-002：知道缺少哪些测试

作为开发者，我希望 ShipGuard 告诉我这次变更缺少哪些测试，这样我可以补充关键测试。

验收标准：

- 报告列出缺失测试类型；
- 标明相关文件和建议测试场景；
- 区分单元测试、集成测试、回归测试。

#### US-D-003：理解团队规则

作为新成员，我希望在 PR 中看到团队规则命中原因，这样我可以学习团队工程规范。

验收标准：

- 命中规则显示规则文本；
- 显示违反规则的代码区域；
- 给出修复建议。

### 2.2 Reviewer 用户故事

#### US-R-001：快速理解 PR 做了什么

作为 reviewer，我希望在开始读 diff 前先看到结构化摘要，这样我可以更快进入 review 状态。

验收标准：

- 摘要不超过 10 行；
- 按功能改动、数据改动、测试改动分类；
- 标识是否与 PR 描述一致。

#### US-R-002：优先查看高风险文件

作为 reviewer，我希望 ShipGuard 标出高风险文件和风险原因，这样我可以把精力集中在最重要的地方。

验收标准：

- 每个风险项关联文件路径；
- 风险等级为 Low / Medium / High / Critical；
- 每个风险项包含理由和建议。

#### US-R-003：获得合并建议

作为 reviewer，我希望 ShipGuard 给出是否建议合并的判断，这样我可以更快做决策。

验收标准：

- 建议枚举为：Safe to Merge、Merge with Caution、Needs Fix、Blocker；
- 必须说明原因；
- 不替代人工最终决策。

### 2.3 Tech Lead 用户故事

#### US-TL-001：启用模板规则

作为 Tech Lead，我希望先启用内置规则模板和高风险路径模板，这样 ShipGuard 能在 MVP 阶段持续检查关键风险。

验收标准：

- 可以启用、禁用内置模板；
- 模板可以绑定路径和风险类型；
- 报告能解释规则命中。

自然语言团队规则 CRUD 属于 P1。

#### US-TL-002：查看团队风险趋势

作为 Tech Lead，我希望看到 repo 的风险趋势，这样我能判断哪些模块需要治理。

验收标准：

- 显示最近 30 天 PR 风险分布；
- 显示高频规则命中；
- 显示高风险路径。

### 2.4 EM 用户故事

#### US-EM-001：度量 AI coding 后的 review 效率

作为 EM，我希望看到 ShipGuard 对 review 流程的影响，这样我能评估团队采用 AI coding 的收益。

验收标准：

- 显示平均 review 时间趋势；
- 显示 PR 风险变化；
- 显示建议采纳率；
- 显示 reviewer 反馈。

## 3. 核心工作流

## 3.1 GitHub App 安装流程

```mermaid
sequenceDiagram
    participant User
    participant Web as ShipGuard Web
    participant GH as GitHub
    participant API as ShipGuard API

    User->>Web: 点击 Connect GitHub
    Web->>GH: 跳转 GitHub App 安装页
    GH->>User: 选择组织和 repo
    User->>GH: 确认安装
    GH->>API: installation.created webhook
    API->>API: 创建 org / repo 记录
    API->>Web: 安装状态更新
    Web->>User: 显示配置完成
```

## 3.2 PR 自动分析流程

```mermaid
sequenceDiagram
    participant Dev as Developer
    participant GH as GitHub
    participant API as Webhook API
    participant Queue as Job Queue
    participant Analyzer as Analysis Worker
    participant LLM as LLM Provider
    participant Check as GitHub Check

    Dev->>GH: 创建或更新 PR
    GH->>API: pull_request webhook
    API->>API: 验签并存储事件
    API->>Queue: 创建 analysis_job
    Queue->>Analyzer: 分发任务
    Analyzer->>GH: 拉取 diff / files / commits
    Analyzer->>GH: 读取 Checks / Actions / commit status
    Analyzer->>Analyzer: 构建上下文
    Analyzer->>LLM: 请求审查分析
    LLM-->>Analyzer: 返回结构化结果
    Analyzer->>Analyzer: 规则校验与风险评分
    Analyzer->>API: 保存 Evidence Pack
    Analyzer->>Check: 发布最新 head_sha 的 GitHub Check Run
```

## 3.3 Reviewer 使用流程

```mermaid
flowchart TD
    A[Reviewer 打开 PR] --> B[查看 ShipGuard Check]
    B --> C{风险等级}
    C -->|Low| D[快速阅读摘要与测试]
    C -->|Medium| E[查看风险文件和缺失测试]
    C -->|High/Critical| F[优先审查高风险路径]
    D --> G[人工决定是否 approve]
    E --> H[要求开发者补充测试或修改]
    F --> H
    H --> I[开发者更新 PR]
    I --> J[ShipGuard 重新分析]
    J --> G
```

## 3.4 模板规则启用流程

```mermaid
flowchart TD
    A[Admin 进入 Repo Settings] --> B[查看内置规则模板]
    B --> C[启用 migration rollback / payment idempotency 等模板]
    C --> D[确认高风险路径 patterns]
    D --> E[保存设置]
    E --> F[模板规则生效]
    F --> G[PR 分析时检查]
    G --> H[报告展示命中原因和 source refs]
```

## 4. Evidence Pack 用户阅读结构

PR 报告建议按照下面顺序展示：

1. 结论；
2. 风险等级；
3. 报告对应的 `head_sha`；
4. 本次改动摘要；
5. 影响范围；
6. 高风险发现；
7. 缺失测试；
8. 已验证项与未验证区域；
9. 模板规则命中；
10. 建议动作；
11. 模型与分析元信息。

## 5. PR 报告样例

```markdown
# ShipGuard Review

## 结论

建议：Needs Fix
风险等级：High
Commit：abc123

本 PR 修改了 billing core path，并新增了账单周期字段。当前测试覆盖不足，不建议直接合并。

## 主要风险

1. `billing_cycle` 字段新增后没有 migration rollback。
2. `invoice-worker` 重试逻辑可能导致重复开票。
3. refund 场景没有新增回归测试。

## 建议动作

- 增加 migration rollback；
- 为 invoice generation 增加幂等 key；
- 添加 refund regression test；
- 重新运行集成测试。
```

完整 Report Detail 必须经过 GitHub OAuth 和 repo membership 校验，私有 repo 报告不得公开访问。

## 6. 人工反馈流程

每个报告底部提供反馈：

- 有帮助；
- 部分有帮助；
- 没有帮助；
- 误报；
- 漏报；
- 建议太泛；
- 建议不可执行。

反馈用于：

- prompt 调优；
- 风险分类改进；
- 团队规则优化；
- 模型质量评估。

## 7. 异常流程

### 7.1 分析失败

展示：

```text
ShipGuard analysis failed.
Reason: GitHub API rate limit exceeded.
Next retry: 2026-05-03 10:30 UTC.
```

用户可操作：

- 手动重试；
- 查看日志；
- 联系支持。

### 7.2 PR 太大

处理方式：

- 先分析高风险文件；
- 输出 partial report；
- 提示建议拆分 PR；
- 后台继续处理完整报告。

### 7.3 LLM 不可用

处理方式：

- 降级为规则型分析；
- 报告标记为 degraded mode；
- 稍后自动重跑完整分析。
