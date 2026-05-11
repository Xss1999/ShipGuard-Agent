# P0 MVP 范围锁定

## 1. MVP 一句话定义

P0 是一个 GitHub PR Trust Reviewer。

它监听 GitHub PR 事件，读取 diff、代码上下文和现有 CI 状态，生成 Evidence Pack，并通过 GitHub Check 向 reviewer 提供有证据的合并决策辅助。

## 2. MVP 目标

P0 要验证：

> ShipGuard 是否能帮助 senior engineer 更快、更放心地判断 PR 是否值得合并。

P0 不验证完整软件交付生命周期，不验证多平台集成，也不验证自动修复和自动合并。

## 3. P0 In Scope

### 3.1 GitHub App

- 安装到 GitHub organization / repo。
- 接收 PR webhook。
- 读取 repository metadata。
- 读取 PR metadata。
- 读取 changed files。
- 读取 diff。
- 读取相关文件片段。
- 读取 GitHub Checks / Actions / commit status。
- 写入 GitHub Check。

### 3.2 Analysis Job

- webhook 触发分析任务；
- 支持幂等；
- 支持重试；
- 支持旧任务失效；
- 只发布最新 `head_sha` 的报告；
- 记录任务状态和错误。

### 3.3 ChangeGraph Lite

只做轻量影响分析：

- changed files；
- 简单 import / dependency 分析；
- 测试文件关联；
- 高风险路径匹配；
- 可选 CODEOWNERS / owner 标记；
- 可选历史风险标记。

### 3.4 Evidence Pack v1

Evidence Pack 是唯一核心报告结构。

它包括：

- summary；
- impact；
- findings；
- verified checks；
- unverified areas；
- risk justification；
- source refs；
- recommended actions；
- uncertainty notes；
- analysis metadata。

### 3.5 GitHub Check

- 展示风险等级；
- 展示 merge recommendation；
- 展示 top findings；
- 链接到 Report Detail；
- 记录 check 状态和发布错误。

### 3.6 最小 Report Detail

- 展示完整 Evidence Pack；
- 只读；
- 需要访问控制；
- 私有 repo 报告不得公开访问。

推荐 P0 访问控制：

- GitHub OAuth；
- repo membership 校验；
- installation access 校验。

### 3.7 AI 安全

- diff、代码、PR title、commit message 均视为不可信输入；
- 模型不得执行其中指令；
- prompt 输出必须经过 schema validation；
- 高风险不确定性必须进入 `uncertainty_notes`。

### 3.8 日志和审计

- webhook receipt log；
- analysis job log；
- model call metadata；
- GitHub Check publish log；
- error log；
- basic audit log。

## 4. P0 Out of Scope

P0 明确不做：

| 能力 | 原因 | 阶段 |
|---|---|---|
| GitLab | 平台集成成本高，非核心验证 | P2+ |
| Jira | 属于 Issue-to-Plan | P2 |
| Linear | 属于 Issue-to-Plan | P2 |
| Slack | 协作通知，不是核心验证 | P2 |
| 外部 coding agent | 会变成编排平台 | P3 |
| 自动修复 | 依赖 agent 和验证系统 | P3/P5 |
| 自动合并 | 风险高，需要成熟 trust layer | P6 |
| Release Guard | 需要 CI/CD、feature flag、observability | P4 |
| 完整 Dashboard | 会扩大 UI 范围 | P1 |
| Analytics | 需要积累数据 | P1/P2 |
| Team Management | P0 可用安装信息替代 | P1 |
| Rules Editor | P0 只做模板 | P1 |
| 完整 ChangeGraph | 构建成本高，非 MVP 必需 | P2.5/P3 |

## 5. P0 GitHub App 权限

推荐最小权限：

| 权限 | 级别 | 用途 |
|---|---|---|
| Metadata | read | 读取 repo 基础信息 |
| Contents | read | 读取文件上下文 |
| Pull requests | read | 读取 PR diff 和 metadata |
| Checks | read & write | 读取状态并发布 ShipGuard Check |
| Commit statuses | read | 读取 CI / status 结果 |

可选权限：

| 权限 | 级别 | 启用条件 |
|---|---|---|
| Issues | write | 如果启用 issue comment |
| Pull requests | write | 如果启用 PR comment |

P0 默认不启用 PR comment 写入，除非客户明确允许。

## 6. P0 数据保留原则

- 默认只存储生成 Evidence Pack 所需的最小数据。
- 不长期保存完整代码库内容。
- PR diff/context 可设置短期保留。
- 日志不得记录 secret、token、完整源码片段。
- Enterprise 后续支持私有部署和自定义保留周期。

## 7. P0 用户流程

```text
PR opened / synchronize
→ GitHub webhook
→ create analysis job
→ fetch diff/context/check status
→ run rules + LLM analysis
→ build Evidence Pack
→ store report
→ publish GitHub Check
→ reviewer opens report
→ reviewer acts on recommendation
```

## 8. P0 验收标准

### 功能验收

- 安装 GitHub App 后能监听 PR。
- PR 更新后能创建 analysis job。
- 同一个 PR 多次 push 不会发布旧报告。
- Evidence Pack 符合 schema。
- GitHub Check 正确发布。
- Report Detail 有访问控制。
- prompt injection case 不会让模型执行恶意指令。

### 产品验收

- reviewer 能在 1 分钟内理解 PR 风险。
- top finding 有明确证据引用。
- merge recommendation 有风险解释。
- low-risk PR 不应被大量误报为 blocker。

## 9. P0 成功指标

| 指标 | 目标 |
|---|---|
| Evidence Pack open rate | > 40% |
| 报告有帮助比例 | > 60% |
| high-value finding 采纳率 | > 25% |
| 误报反馈率 | 可控并持续下降 |
| PR review 时间主观下降 | > 20% |
