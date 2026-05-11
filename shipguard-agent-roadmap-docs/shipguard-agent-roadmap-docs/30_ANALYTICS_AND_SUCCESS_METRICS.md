# Analytics 与成功指标

## 1. 指标原则

ShipGuard 的成功不靠平台集成数量，而靠是否提高 PR review 信心和交付风险可见性。

## 2. P0 成功指标

| 指标 | 目标 |
|---|---|
| Evidence Pack open rate | > 40% |
| reviewer helpfulness | > 60% |
| high-value finding accepted rate | > 25% |
| subjective review time reduction | > 20% |
| check publish success rate | > 98% |
| schema validation success rate | > 95% |

## 3. P1 指标

- weekly active teams；
- reports viewed per team；
- rules configured per team；
- feedback rate；
- false positive rate；
- finding accepted rate；
- repeat usage after 4 weeks。

## 4. P2 指标

- Issue-to-Plan generated；
- plan adoption rate；
- Jira / Linear linkage rate；
- Slack notification click rate；
- team memory accepted rate。

## 5. P3 指标

- agent-generated patch adoption；
- patch test pass rate；
- agent output rejected by ShipGuard；
- sandbox policy violations；
- human approval rate。

## 6. P4 指标

- release risk reports viewed；
- rollback plan coverage；
- high-risk releases delayed or fixed；
- release failure rate；
- MTTR；
- feature flag recommendation adoption。

## 7. P5 指标

- auto-fix PR created；
- auto-fix PR merged；
- low-risk fix success rate；
- auto-generated test retained；
- bug-to-fix time reduction。

## 8. 客户价值报表

P2/P3 开始提供客户价值报表。

内容：

- review 时间节省；
- high-value finding 数量；
- 被采纳建议数量；
- 补测试建议采纳率；
- high-risk PR 趋势；
- false positive rate；
- report open rate；
- risk hot spots；
- team rule violations。

## 9. 指标风险

- 不能用 finding 数量代表价值；
- 不能为了高 recall 导致大量误报；
- `safe_to_merge` 不代表代码安全；
- report open rate 受 GitHub Check 展示影响；
- review time reduction 需要主观和客观结合。

## 10. North Star Metric

P0/P1 推荐 North Star：

> Weekly evidence-backed PR decisions assisted

定义：

一周内被打开并获得 reviewer 正向反馈或产生后续行动的 Evidence Pack 数量。
