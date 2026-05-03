# UI/UX 产品界面说明

## 1. 设计原则

ShipGuard 的 UI 目标不是炫技，而是让 reviewer 在最短时间内做出更可信的判断。

原则：

- 先结论，后细节；
- 风险优先级清晰；
- 每个建议可执行；
- 避免长篇大论；
- GitHub 内即可完成大部分使用；
- MVP 只提供最小 Report Detail 页面用于承载完整 Evidence Pack；
- 完整 Dashboard、Analytics、Rules Editor、Team Management 放到 P1+。

## 2. 信息架构

```text
MVP
  ├── Login / GitHub OAuth
  ├── GitHub Connect
  └── Report Detail

P1+
  ├── Repositories
  ├── Pull Requests
  ├── Rules
  ├── Analytics
  ├── Team
  └── Settings
```

## 3. GitHub Check UI

### 3.1 Check 标题

```text
ShipGuard Review: Needs Fix
```

### 3.2 Summary 区域

```markdown
## ShipGuard Review

**Recommendation:** Needs Fix  
**Risk:** High  
**Confidence:** 74%
**Commit:** abc123

This PR changes billing core logic and adds a new billing cycle field. It currently lacks refund regression coverage and migration rollback validation.
```

### 3.3 Key Findings

```markdown
### Key Findings

1. **High · Missing Test**  
   Refund behavior is indirectly impacted but no refund regression test was added.  
   Files: `src/billing/invoice.ts`, `src/refund/refund.ts`

2. **High · Migration Risk**  
   New `billing_cycle` field migration does not include rollback handling.  
   Files: `migrations/20260503_add_billing_cycle.sql`
```

### 3.4 Recommended Actions

```markdown
### Recommended Actions

- Add refund regression test for monthly billing invoices.
- Add rollback/down migration for `billing_cycle`.
- Re-run integration tests before merge.
```

### 3.5 Deep Link

```markdown
[View full ShipGuard report](https://app.shipguard.dev/reports/report_123)
```

## 4. MVP Report Detail 页面

Report Detail 是 MVP 唯一完整报告页面，必须通过 GitHub OAuth + repo membership 校验。私有 repo 报告不得公开访问。

## 4.1 Report Detail

目的：展示单个 PR 对应某个 `head_sha` 的完整 Evidence Pack。

页面结构：

```text
Header
  - PR title
  - Repo
  - Pull number
  - Head SHA
  - Risk badge
  - Recommendation
  - Latest analysis time

Main
  - Conclusion
  - What changed
  - Impact scope
  - Key findings
  - Verified checks
  - Unverified areas
  - Uncertainty notes
  - Recommended actions

Side Panel
  - Analysis metadata
  - Model / prompt / ruleset version
  - GitHub link
  - Check run status
```

## 4.2 P1 Repositories List

字段：

- repo name；
- active status；
- latest analysis；
- open PR count；
- high-risk PR count；
- rules count；
- last indexed time。

操作：

- enable / disable；
- settings；
- view PRs；
- reindex。

## 4.3 P1 PR List

筛选：

- state：open / merged / closed；
- risk：low / medium / high / critical；
- recommendation；
- author；
- label；
- date range。

列表字段：

- PR title；
- author；
- risk badge；
- recommendation；
- changed files；
- latest analysis time；
- feedback status。

## 4.4 P1 Dashboard Home

目的：展示团队当前 PR 风险概况。

模块：

- 今日分析 PR 数；
- 高风险 PR 数；
- 等待 review 的 high-risk PR；
- 最近规则命中；
- 建议采纳率；
- repo 状态。

## 5. 风险视觉语言

| Risk | 文案 | 用法 |
|---|---|---|
| Low | Low Risk | 小改动、测试充分 |
| Medium | Medium Risk | 需要 reviewer 注意 |
| High | High Risk | 不建议直接合并 |
| Critical | Critical Risk | 严重风险，需要人工优先处理 |

避免使用“Safe”作为绝对表述。推荐使用：

- Low Risk；
- No major issue detected；
- Low risk with human review。

## 6. Settings 页面（P1+）

### 6.1 General

- Auto analyze PR；
- Publish PR comment；
- Fail GitHub Check on high risk；
- Default report language；
- Retention settings。

### 6.2 Risk Paths

用户可以添加：

```text
Name: Billing Core
Path patterns: services/billing/**, services/invoice/**
Severity: High
```

### 6.3 Team Rules（P1+）

规则编辑器字段：

- Rule name；
- Rule text；
- Severity；
- Scope path patterns；
- Enabled；
- Test rule button。

### 6.4 Model Settings

Enterprise 后续：

- 模型供应商；
- 是否允许外部模型；
- token budget；
- report language；
- data retention。

## 7. Feedback UI（P1）

在 report 底部展示：

```text
Was this report useful?
[Helpful] [Partially] [Not useful]

Optional labels:
[Accurate] [Actionable] [False positive] [Missed risk] [Too verbose]
```

## 8. Empty States

### 8.1 未连接 GitHub

```text
Connect GitHub to start reviewing pull requests with ShipGuard.
```

主按钮：`Connect GitHub`

### 8.2 没有 PR

```text
No pull requests analyzed yet. ShipGuard will run automatically when a PR is opened or updated.
```

### 8.3 分析中

```text
ShipGuard is analyzing this PR. You can leave this page; the GitHub Check will update automatically.
```

### 8.4 分析失败

```text
Analysis failed because GitHub API rate limit was reached. ShipGuard will retry automatically.
```

## 9. Loading 与 Partial Report

大型 PR 支持 partial report：

```text
Partial report available. Full analysis is still running.
```

展示内容：

- 已完成 summary；
- 已发现高风险项；
- 未完成 agent 列表。

## 10. 可访问性

- 风险不能只靠颜色区分；
- 所有 badge 有文字；
- 支持键盘导航；
- Markdown 内容 sanitize；
- 深色模式可选；
- 字体清晰。

## 11. 文案风格

推荐：

- “建议补充 refund regression test”；
- “该 PR 修改了 billing core path”；
- “当前证据不足以确认 migration 可回滚”。

避免：

- “这个 PR 是错的”；
- “模型确定有 bug”；
- “可以放心合并”；
- “代码完全安全”。

## 12. MVP 页面清单

P0：

- Login；
- GitHub Connect；
- Report Detail；
- GitHub Check。

P1：

- Repo List；
- PR List；
- Basic Settings；
- Rules Editor；
- Analytics；
- Feedback Dashboard；
- Team Management。

P2：

- Graph Visualization；
- Release Guard；
- Onboarding Agent；
- Incident-to-Fix。
