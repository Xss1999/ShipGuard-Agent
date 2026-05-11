# P4 Release Guard：上线前后可信交付治理

## 1. 阶段目标

P4 将 ShipGuard 从 PR trust 扩展到 release trust。

核心问题：

> 这批变更不仅能不能 merge，还能不能安全上线？

## 2. Release Risk Report

Release Risk Report 汇总一个 release candidate 中的所有变更。

内容：

- 包含哪些 PR；
- 每个 PR 的 risk level；
- 涉及哪些服务；
- 是否包含 migration；
- 是否包含 feature flag；
- 是否有 breaking change；
- 是否影响高风险路径；
- 是否缺少 rollback plan；
- 是否需要特殊监控。

## 3. Rollout Plan

生成上线计划建议：

- 全量发布；
- 灰度发布；
- 按租户发布；
- 按 region 发布；
- 按百分比发布；
- feature flag 发布。

输出字段：

```text
release_id
strategy
steps
approval_points
monitoring_metrics
rollback_triggers
uncertainty_notes
```

## 4. Rollback Plan

生成回滚计划：

- 代码回滚；
- 配置回滚；
- feature flag 回滚；
- database rollback；
- 数据修复建议；
- 回滚验证指标；
- owner 和审批人。

## 5. Migration Risk

重点检查数据库变更：

- 是否 backward compatible；
- 是否有 rollback；
- 是否有 dry run；
- 是否可能锁大表；
- 是否需要分阶段 migration；
- 是否需要 backfill；
- 是否需要 read / write 双写策略。

## 6. Feature Flag Integration

支持：

- LaunchDarkly；
- Statsig；
- Unleash；
- 自研 feature flag。

能力：

- 检查高风险变更是否受 flag 保护；
- 建议灰度策略；
- 检查默认值；
- 关联 metrics；
- 支持回滚建议。

## 7. Observability Integration

支持：

- Datadog；
- New Relic；
- Grafana；
- Prometheus；
- Sentry；
- Honeycomb；
- CloudWatch。

能力：

- 根据变更生成上线后观察指标；
- 关联 release 与错误率；
- 判断是否异常；
- 建议 rollback；
- 生成 incident context。

## 8. Release Check 枚举

```text
ready_to_release
release_with_caution
needs_fix_before_release
release_blocker
```

## 9. P4 不做

默认不：

- 自动部署；
- 自动回滚；
- 自动合并；
- 直接操作生产数据库。

可以支持审批流，但不默认执行。

## 10. P4 成功指标

| 指标 | 目标 |
|---|---|
| release risk report 使用率 | > 50% |
| rollback plan 覆盖率 | 持续提升 |
| 高风险 release 提前识别 | 可证明 |
| 上线事故率 | 下降 |
| MTTR | 下降 |
| 灰度建议采纳率 | > 25% |
