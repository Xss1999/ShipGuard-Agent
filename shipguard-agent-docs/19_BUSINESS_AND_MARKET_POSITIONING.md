# 商业化与市场定位

## 1. 产品定位

ShipGuard Agent 不是另一个 coding agent，而是 **AI Code Delivery Trust Layer**。

普通 coding agent 解决“谁来写代码”；ShipGuard 解决“团队是否敢 review、敢 merge、敢上线这些代码”。

MVP 的商业切口是：

> **GitHub PR Trust Reviewer：用 Evidence Pack 帮 senior engineer 更快、更放心地判断 PR 是否值得合并。**

## 2. 目标客户

优先客户：

- 5 到 100 人工程团队；
- 使用 GitHub 和正式 PR review 流程；
- 已经大量使用 Cursor、Claude Code、Codex、Copilot、OpenCode 或类似工具；
- senior reviewer 被 AI PR 数量、diff 规模和不确定性拖慢；
- 有基础 CI/CD 和测试体系。

暂不优先：

- 个人开发者；
- 没有 PR 流程的团队；
- 完全没有测试体系的早期项目；
- 不能连接 SaaS 且没有私有化预算的强监管客户。

## 3. 采购人与使用者

| 角色 | 关心的问题 | ShipGuard 价值 |
|---|---|---|
| Senior Engineer / Tech Lead | review 压力、风险判断、测试缺口 | 更快定位高风险 diff 和缺失验证 |
| Engineering Manager | AI coding 是否真的提升交付质量 | 用采纳建议、review 时间、风险趋势证明收益 |
| Platform / DevEx | AI 工具治理、规则一致性、审计 | 统一 PR trust layer 和团队规则模板 |
| Security Team | AI 引入安全和权限风险 | 提前识别安全 finding 并保留证据 |
| Head of Engineering | 质量、效率和上线稳定性 | 降低 AI 代码交付的不确定性 |

## 4. 差异化

| 类别 | 代表工具 | 核心价值 | ShipGuard 差异 |
|---|---|---|---|
| Coding agent | Claude Code、Codex、OpenCode、Cursor | 生成或修改代码 | 不抢实现入口，站在 PR 后验证可信度 |
| AI code review | CodeRabbit 等 | 自动 review diff | 强调 Evidence Pack、团队记忆、交付风险和上线边界 |
| SAST / security | Snyk、Semgrep、SonarQube | 静态安全和质量规则 | 覆盖测试缺口、影响范围、团队约定和合并建议 |
| CI/CD | GitHub Actions、CircleCI | 执行测试和发布流程 | 读取已有 check 结果，不替代 CI，而是解释验证是否足够 |

核心差异化：

- **Evidence Pack**：不是 AI opinion，而是结构化证据；
- **ChangeGraph Lite -> ChangeGraph**：从 PR 风险上下文逐步沉淀工程知识；
- **Team Memory**：长期学习团队 review 偏好、风险路径、历史事故和规则；
- **Safe Action Gate**：默认只读，不自动修复，不自动合并。

## 5. 包装与定价方向

### Free / Open Source

- 单 repo；
- 基础 GitHub Check；
- 基础 PR summary；
- 本地或开源项目导流。

### Team

- 多 repo；
- Evidence Pack；
- 风险评分和 merge recommendation；
- 模板规则和高风险路径；
- 最小 Dashboard / Report Detail；
- 团队反馈闭环；
- 按 repo 或 seat 收费。

### Enterprise

- 私有部署；
- SSO / SAML；
- 自带模型；
- 自定义数据保留；
- 审计日志；
- 自定义 policy；
- GitLab、Jira、Linear、Slack、Release Guard；
- 专属安全与合规支持。

## 6. 试点转付费指标

Private Alpha 应重点验证：

- 每周分析 PR 数；
- report open rate；
- high-value finding 采纳数；
- missing test 建议采纳率；
- reviewer 反馈评分；
- review 时间下降；
- false positive rate；
- 团队是否愿意把 ShipGuard Check 作为固定 review 输入。

转付费信号：

- senior reviewer 主动要求保留；
- tech lead 开始配置模板规则或高风险路径；
- EM 能用数据说明节省 review 时间；
- ShipGuard finding 被引用到 PR 评论或修复 commit 中。

## 7. 商业叙事

推荐叙事：

> AI 正在让代码生成变得便宜，但让团队信任代码、审查代码、合并代码、上线代码仍然昂贵。ShipGuard 是 AI 代码交付可信层，让 AI 或人类写出的代码变成团队敢 review、敢 merge、敢上线的代码。

避免叙事：

- “自动保证代码安全”；
- “替代 senior reviewer”；
- “自动修复所有问题”；
- “比 coding agent 更会写代码”。

## 8. 阶段路线

1. **MVP：GitHub PR Trust Reviewer**  
   验证 Evidence Pack 能否提升 review 信心。

2. **Phase 2：Issue-to-Plan + Team Memory**  
   在写代码前做影响分析、测试计划和团队规则检索。

3. **Phase 3：External Agent Orchestration**  
   接入外部 coding agent，但由 ShipGuard 统一验证和审计。

4. **Phase 4：Release Guard**  
   从合并信任扩展到上线信任。
