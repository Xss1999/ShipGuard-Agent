# 商业化与市场定位

## 1. 市场定位

ShipGuard 不是另一个 coding agent。

ShipGuard 是：

> AI coding 时代的代码交付可信层。

它站在 Claude Code、OpenCode、Cursor、Copilot、Codex、内部 agent 之后，负责验证、审计、治理和交付风险判断。

## 2. 目标客户

优先客户：

- 5-100 人工程团队；
- 已经使用 AI coding 工具；
- PR 数量增长；
- senior reviewer 压力增加；
- 有多个服务或复杂代码库；
- 关注 AI 代码质量和安全。

## 3. 采购人

- Engineering Manager；
- Head of Engineering；
- VP Engineering；
- Platform / DevEx Lead；
- Security Lead；
- CTO。

## 4. 使用者

- Senior Engineer；
- Reviewer；
- Developer；
- Release Manager；
- Platform Engineer。

## 5. 竞品区分

### vs Coding Agent

Coding agent 负责写代码。
ShipGuard 负责判断代码是否可信交付。

### vs Code Review Bot

普通 review bot 更偏 summary 和 lint。
ShipGuard 强调 Evidence Pack、Team Memory、ChangeGraph、Release Guard 和 Agent Governance。

### vs SAST

SAST 聚焦安全漏洞。
ShipGuard 覆盖测试缺口、migration、兼容性、团队规则、release 风险、agent 输出风险。

### vs SonarQube / static analysis

静态分析擅长代码质量规则。
ShipGuard 关注 PR 上下文、团队历史、合并决策和 AI 代码交付风险。

## 6. 商业模式

### Free / Open Source

- 单 repo；
- 基础 PR summary；
- 基础 Evidence Pack；
- 社区导流。

### Team

- 多 repo；
- Dashboard；
- Rules Editor；
- Team Memory；
- Analytics；
- Jira / Linear / Slack。

### Enterprise

- 私有部署；
- SSO / SCIM；
- BYO model；
- data residency；
- enterprise audit；
- policy-as-code；
- agent governance；
- custom retention。

## 7. 试点转付费指标

- 团队连续使用 4 周；
- weekly active reviewers；
- high-value finding 采纳；
- review time reduction；
- rules configured；
- EM 认为能降低 AI coding 风险；
-愿意将 ShipGuard Check 设为 required 或 semi-required。

## 8. 核心销售叙事

一句话：

> AI 写代码越来越快，但你的团队需要一个可信层来决定哪些代码可以合并和上线。

价值：

- 降低 AI PR review 负担；
- 减少缺测试和 migration 风险；
- 让团队规则可执行；
- 为外部 coding agent 提供治理层；
- 为企业 AI coding adoption 提供安全边界。

## 9. 护城河

- Team Memory；
- ChangeGraph；
- Evidence Pack 数据；
- reviewer feedback；
- agent reliability history；
- enterprise policy；
- release / incident 关联数据。

## 10. 商业风险

- 被认为只是 code review summary；
- 误报过多导致用户关闭；
- GitHub Check 阻塞体验差；
- 企业安全担忧；
- coding agent 平台内置类似能力。

应对：

- 聚焦 evidence-backed；
- 默认不阻塞；
- 强化数据最小化；
- 强化 agent-agnostic trust layer 定位。
