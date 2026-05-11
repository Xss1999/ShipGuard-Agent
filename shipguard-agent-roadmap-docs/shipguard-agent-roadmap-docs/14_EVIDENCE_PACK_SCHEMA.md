# Evidence Pack Schema

## 1. 定义

Evidence Pack 是 ShipGuard 的唯一核心报告结构。

它必须同时服务于：

- API；
- DB；
- Prompt 输出；
- UI 渲染；
- Benchmark；
- GitHub Check；
- Analytics。

## 2. 顶层字段

```json
{
  "schema_version": "1.0",
  "report_id": "report_123",
  "installation_id": "inst_123",
  "repo_id": "repo_123",
  "pull_number": 42,
  "pr_id": "github_pr_node_id",
  "base_sha": "base123",
  "head_sha": "head456",
  "risk_level": "high",
  "risk_score": 78,
  "merge_recommendation": "needs_fix",
  "summary": "This PR changes monthly billing generation logic.",
  "impact": {},
  "findings": [],
  "verified_checks": [],
  "unverified_areas": [],
  "uncertainty_notes": [],
  "recommended_actions": [],
  "source_refs": [],
  "risk_justification": "High risk due to billing path and missing rollback.",
  "analysis_metadata": {}
}
```

## 3. risk_level

枚举：

```text
low
medium
high
critical
```

## 4. risk_score

范围：

```text
0-100
```

默认映射：

| risk_score | risk_level |
|---|---|
| 0-24 | low |
| 25-59 | medium |
| 60-84 | high |
| 85-100 | critical |

注意：risk_score 是决策辅助，不是绝对安全概率。

## 5. merge_recommendation

枚举：

```text
safe_to_merge
merge_with_caution
needs_fix
blocker
```

含义：

| recommendation | 含义 |
|---|---|
| safe_to_merge | 未发现明显风险，仍需人工 review |
| merge_with_caution | 可继续 review，但建议关注列出的风险 |
| needs_fix | 建议先修复指定问题再合并 |
| blocker | 存在明显阻塞风险，不建议合并 |

## 6. impact

```json
{
  "changed_modules": ["billing-service"],
  "changed_files_count": 12,
  "additions": 430,
  "deletions": 120,
  "affected_paths": ["billing/core", "invoice/jobs"],
  "risk_paths": ["payment", "refund"],
  "owners": ["team-billing"],
  "test_files_changed": ["tests/billing.test.ts"]
}
```

## 7. verified_checks

用于记录已经由外部系统验证的内容。

```json
{
  "type": "github_check",
  "name": "unit-tests",
  "status": "completed",
  "conclusion": "success",
  "source_ref": "check_run:123"
}
```

P0 只读取现有 GitHub Checks / Actions / commit status，不触发 CI。

## 8. unverified_areas

用于记录无法验证或缺失验证的区域。

```json
{
  "area": "refund regression",
  "reason": "No related test file changed and no existing check covers refund scenarios.",
  "recommended_action": "Add regression test for refund flow with monthly billing."
}
```

## 9. uncertainty_notes

用于表达不确定性。

```json
{
  "note": "Unable to determine runtime impact of invoice-worker retry behavior from diff alone.",
  "impact": "May require human review of retry semantics."
}
```

## 10. recommended_actions

```json
{
  "priority": "high",
  "action": "Add rollback migration for billing_cycle column.",
  "related_finding_id": "finding_123"
}
```

## 11. source_refs

Evidence Pack 顶层 source_refs 可记录全局证据；finding 内也可有自己的 source_refs。

支持类型：

```text
file
diff
test_result
check_run
rule
historical_pr
issue
release
```

示例：

```json
{
  "type": "file",
  "path": "migrations/20260503_add_billing_cycle.sql",
  "start_line": 1,
  "end_line": 24,
  "commit_sha": "head456"
}
```

## 12. analysis_metadata

```json
{
  "analyzed_at": "2026-05-07T12:00:00Z",
  "model": "model-name",
  "prompt_version": "pr-review-v1",
  "ruleset_version": "default-v1",
  "analysis_duration_ms": 42100,
  "token_usage": {
    "input": 12000,
    "output": 1800
  },
  "pipeline_version": "p0.1"
}
```

## 13. Schema Validation

要求：

- LLM 输出必须通过 JSON schema validation。
- invalid output 进入 retry 或 fallback。
- 不允许未定义 risk_level。
- 不允许空 findings 但 high risk 无 justification。
- source_refs 必须尽量指向具体文件、行或 check。

## 14. GitHub Check 摘要生成

GitHub Check 只展示 Evidence Pack 摘要，完整内容进入 Report Detail。

摘要顺序：

1. risk_level / score；
2. merge_recommendation；
3. top 3 findings；
4. verified checks；
5. unverified areas；
6. Report Detail 链接。
