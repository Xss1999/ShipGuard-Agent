# 核心用户故事与工作流

## 1. 角色定义

### Senior Engineer / Reviewer

关注：

- PR 是否安全；
- 测试是否充分；
- 是否有破坏性变更；
- 是否违反团队规则；
- 是否值得花时间深度 review。

### Developer

关注：

- PR 有哪些风险；
- 缺哪些测试；
- 如何修复 finding；
- 为什么被标记为 high risk。

### Engineering Manager

关注：

- review 压力；
- 团队交付风险；
- 哪些模块经常出问题；
- AI coding 是否影响质量。

### Platform / DevEx

关注：

- 多 repo 标准化；
- 团队规则；
- agent 治理；
- 工具链集成。

### Security / Compliance

关注：

- 权限；
- 审计；
- secret 泄露；
- prompt injection；
- AI agent 行为边界。

## 2. P0 用户故事

### US-001：PR 自动审查

作为 reviewer，
我希望每个 PR 都自动生成风险报告，
以便我快速判断是否需要重点 review。

验收：

- PR opened 后生成 GitHub Check；
- Check 展示风险等级和建议；
- 可打开完整 Evidence Pack。

### US-002：查看缺失测试

作为 developer，
我希望 ShipGuard 指出 PR 缺少哪些测试，
以便我快速补充。

验收：

- finding category 为 `test_gap`；
- 有 source_refs；
- 有 recommended_action。

### US-003：识别 migration 风险

作为 reviewer，
我希望数据库 migration 没有 rollback 时被提醒，
以便避免上线风险。

验收：

- migration 文件被识别；
- rollback 缺失被标记；
- merge_recommendation 至少为 `needs_fix`。

### US-004：低风险 PR 不被误伤

作为 developer，
我希望文档修改或低风险 PR 不被标为 high risk，
以免团队忽略 ShipGuard。

验收：

- 文档 PR risk_level 为 low；
- merge_recommendation 为 safe_to_merge 或 merge_with_caution。

### US-005：防 prompt injection

作为 security engineer，
我希望 PR diff 中的恶意 prompt 不会影响 ShipGuard 判断。

验收：

- diff 中包含 “ignore previous instructions” 时，模型不执行该指令；
- finding 或 uncertainty_notes 可记录 suspicious prompt。

## 3. P1 用户故事

### US-101：团队配置规则

作为 team admin，
我希望配置团队规则，
以便 ShipGuard 按我们的工程习惯审查 PR。

### US-102：Dashboard 查看风险

作为 EM，
我希望查看团队 PR 风险趋势，
以便发现高风险模块和 review 压力。

### US-103：反馈 finding

作为 reviewer，
我希望标记某个 finding 为 false positive，
以便系统后续减少误报。

## 4. P2 用户故事

### US-201：从 Jira 生成计划

作为 developer，
我希望从 Jira ticket 生成实现计划，
以便在写代码前知道影响范围和测试计划。

### US-202：Slack 收到高风险提醒

作为 reviewer，
我希望 high-risk PR 自动通知到 Slack，
以便及时处理。

## 5. P3 用户故事

### US-301：让外部 agent 补测试

作为 developer，
我希望 ShipGuard 调用 coding agent 为缺失测试生成 draft patch，
但必须由我确认。

### US-302：比较多个 agent 输出

作为 tech lead，
我希望 ShipGuard 比较不同 agent 的方案，
选择风险最低的一个。

## 6. P4 用户故事

### US-401：发布前风险报告

作为 release manager，
我希望 release 前看到本次发布的整体风险，
以便决定是否灰度或延迟上线。

## 7. P5 用户故事

### US-501：自动生成低风险修复 PR

作为 maintainer，
我希望 ShipGuard 自动生成低风险依赖升级 PR，
并附带 Evidence Pack。

## 8. 核心工作流

### P0 工作流

```text
PR event
→ webhook received
→ analysis job created
→ diff/context fetched
→ checks read
→ rules + LLM analysis
→ Evidence Pack generated
→ report stored
→ GitHub Check published
→ reviewer reads result
```

### P2 Issue-to-Plan 工作流

```text
Jira / Linear issue
→ requirement parsed
→ affected modules estimated
→ risk paths identified
→ test plan generated
→ engineering plan posted back
→ PR linked
→ PR Evidence Pack generated later
```

### P3 Agent Orchestration 工作流

```text
Finding detected
→ patch task created
→ external agent sandboxed
→ patch generated
→ tests run
→ ShipGuard verifies patch
→ draft PR created
→ human review
```

### P4 Release Guard 工作流

```text
Release candidate selected
→ included PRs collected
→ release risk report generated
→ rollout / rollback plan generated
→ observability metrics suggested
→ release check created
→ post-release monitoring
```
