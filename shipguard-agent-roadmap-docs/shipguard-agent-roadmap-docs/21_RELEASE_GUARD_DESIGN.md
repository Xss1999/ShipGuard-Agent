# Release Guard 详细设计

## 1. 阶段

Release Guard 是 P4 能力。

## 2. 输入

- release candidate；
- merged PR list；
- Evidence Packs；
- CI/CD status；
- deployment metadata；
- migration files；
- feature flag config；
- observability signals；
- incident history；
- owner mapping。

## 3. Release Risk Report Schema

```json
{
  "release_id": "rel_123",
  "version": "2026.05.07",
  "risk_level": "high",
  "release_recommendation": "release_with_caution",
  "included_prs": [],
  "risk_summary": "...",
  "migration_risks": [],
  "feature_flag_recommendations": [],
  "rollout_plan": {},
  "rollback_plan": {},
  "monitoring_plan": {},
  "approval_requirements": [],
  "source_refs": []
}
```

## 4. Release Recommendation 枚举

```text
ready_to_release
release_with_caution
needs_fix_before_release
release_blocker
```

## 5. Rollout Plan

字段：

```text
strategy
steps
traffic_percentages
regions
tenants
feature_flags
approval_points
monitoring_windows
rollback_triggers
```

## 6. Rollback Plan

字段：

```text
code_rollback
config_rollback
feature_flag_rollback
database_rollback
data_repair
verification_steps
owners
estimated_time
risks
```

## 7. Monitoring Plan

字段：

```text
metric_name
source
baseline
threshold
window
owner
action_if_triggered
```

## 8. Migration 检查

检查：

- backward compatibility；
- rollback；
- dry run；
- lock risk；
- backfill；
- large table；
- multi-phase deploy；
- data correctness validation。

## 9. Feature Flag 检查

检查：

- 是否存在 flag；
- 默认值；
- rollout strategy；
- kill switch；
- owner；
- 监控指标。

## 10. Human Gate

Release Guard 默认只建议，不执行。

自动发布或自动回滚必须在更高阶段和企业显式配置下才允许。
