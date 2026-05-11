# UI / UX 规格

## 1. P0 UI 范围

P0 只做：

- GitHub Check 摘要；
- 最小 Report Detail 页面。

不做完整 Dashboard。

## 2. GitHub Check UX

Check summary 结构：

```text
ShipGuard PR Trust Review

Risk: High / 78
Recommendation: needs_fix

Top findings:
1. Missing rollback for migration
2. Refund regression test missing
3. Retry logic may duplicate invoice generation

Verified:
- unit-tests passed
- lint passed

Unverified:
- refund scenario not covered

Open full Evidence Pack: [link]
```

## 3. Report Detail 页面

### 3.1 页面目标

让 reviewer 在 1 分钟内理解：

- 这个 PR 风险多高；
- 为什么；
- 哪些证据支持；
- 应该做什么；
- 哪些地方不确定。

### 3.2 页面结构

1. Header
   - repo；
   - PR number；
   - head_sha；
   - report time。

2. Risk Summary
   - risk_level；
   - risk_score；
   - merge_recommendation；
   - risk_justification。

3. Impact
   - changed files；
   - changed modules；
   - risk paths；
   - test files changed；
   - owners。

4. Findings
   - title；
   - severity；
   - category；
   - confidence；
   - source refs；
   - recommended action。

5. Verified Checks
   - CI / GitHub Checks / status。

6. Unverified Areas
   - 缺失测试；
   - 未覆盖场景；
   - 需要人工判断的部分。

7. Uncertainty Notes

8. Metadata
   - model；
   - prompt version；
   - ruleset version；
   - analysis time。

## 4. P0 访问控制

- GitHub OAuth 登录；
- repo membership 校验；
- installation 校验；
- 私有报告不得公开访问。

## 5. P1 Dashboard

页面：

- Org overview；
- Repos；
- Reports；
- Findings；
- Rules；
- Team；
- Analytics；
- Settings。

## 6. P1 Rules Editor UX

功能：

- rule list；
- create rule；
- edit rule；
- test rule；
- view match history；
- version history；
- disable rule。

## 7. P2 Issue-to-Plan UX

页面：

- issue import；
- generated plan；
- clarifying questions；
- affected modules；
- risk paths；
- test plan；
- export to Jira / Linear。

## 8. P4 Release Guard UX

页面：

- release risk overview；
- included PRs；
- migration risks；
- rollout plan；
- rollback plan；
- monitoring plan；
- approval gates。

## 9. UX 原则

- 不把模型输出当成最终事实；
- 所有风险都应有证据；
- 明确区分 verified 和 unverified；
- 不确定性必须可见；
- 推荐动作必须具体；
- 不用恐吓式文案。
