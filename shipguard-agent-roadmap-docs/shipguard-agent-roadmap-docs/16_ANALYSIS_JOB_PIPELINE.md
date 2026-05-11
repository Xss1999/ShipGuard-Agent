# Analysis Job Pipeline

## 1. 目标

Analysis Job 管理从 GitHub webhook 到 Evidence Pack 生成再到 GitHub Check 发布的完整异步链路。

## 2. 状态机

```text
queued
running
succeeded
failed
retrying
cancelled
```

可选扩展：

```text
stale
```

`stale` 表示该 job 对应的 head_sha 已经不是 PR 最新 commit。

## 3. Job 字段

```text
job_id
installation_id
repo_id
pull_number
base_sha
head_sha
status
attempt_count
max_attempts
queued_at
started_at
finished_at
cancelled_at
error_code
error_message
model_used
prompt_version
ruleset_version
cost_estimate
created_at
updated_at
```

## 4. Pipeline 步骤

```text
1. receive webhook
2. validate signature
3. deduplicate event
4. create or update analysis job
5. cancel stale jobs for older head_sha
6. fetch PR metadata
7. fetch changed files and diff
8. fetch relevant context
9. fetch GitHub Checks / Actions / commit statuses
10. run ChangeGraph Lite
11. run built-in rules
12. run LLM analysis
13. validate model output schema
14. merge findings
15. compute risk score and recommendation
16. build Evidence Pack
17. store report
18. publish GitHub Check
19. mark job succeeded
```

## 5. 幂等策略

### Webhook 幂等

- GitHub delivery id 唯一；
- 已处理 delivery id 不重复处理。

### Job 幂等

- 唯一键：`repo_id + pull_number + head_sha + analysis_version`；
- 同一 head_sha 不重复创建多个有效 job；
- 新 head_sha 到来时旧 job cancelled / stale。

### Check 发布幂等

- 同一 report 对应一个 check run；
- 发布失败可重试；
- 不允许旧 report 覆盖新 head_sha 的 check。

## 6. 失败处理

### 可重试错误

- GitHub rate limit；
- temporary network error；
- LLM timeout；
- Check publish timeout。

### 不可重试错误

- repo permission denied；
- webhook signature invalid；
- unsupported repository；
- invalid installation。

## 7. 大 PR 处理

大 PR 可能超过模型上下文。

策略：

- diff chunking；
- high-risk path 优先；
- changed file summary；
- test and migration files 优先；
- LLM 输出 uncertainty_notes；
- 对过大的 PR 标记 `merge_with_caution` 或 `needs_fix`，但不能无证据地标 blocker。

## 8. Schema Validation

LLM 输出必须经过：

- JSON parse；
- schema validation；
- enum validation；
- source_ref validation；
- risk consistency validation。

失败策略：

1. retry with repair prompt；
2. fallback to rule-only report；
3. 在 uncertainty_notes 中说明 LLM analysis unavailable。

## 9. 成本控制

记录：

- model；
- input tokens；
- output tokens；
- cost estimate；
- duration；
- retry count。

P0 应有 per PR token limit。

## 10. 端到端验收

必须演练：

```text
PR webhook
→ analysis job
→ diff/context
→ Evidence Pack
→ report storage
→ GitHub Check
→ reviewer 阅读
```

并覆盖：

- 正常小 PR；
- 大 PR；
- CI 失败 PR；
- prompt injection PR；
- webhook 重复投递；
- 新 commit 导致旧 job stale。
