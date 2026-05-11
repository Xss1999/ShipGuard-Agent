# GitHub 集成设计

## 1. 目标

P0 只支持 GitHub。

GitHub 集成负责：

- 安装 GitHub App；
- 接收 PR webhook；
- 读取 PR context；
- 读取 CI / check status；
- 发布 ShipGuard GitHub Check；
- 支持 Report Detail 访问控制。

## 2. GitHub App 权限

推荐 P0 最小权限：

| Permission | Access | 用途 |
|---|---|---|
| Metadata | Read | repo metadata |
| Contents | Read | 文件上下文 |
| Pull requests | Read | PR metadata / diff |
| Checks | Read & Write | 读取 check，发布 ShipGuard Check |
| Commit statuses | Read | 读取 CI status |

可选：

| Permission | Access | 条件 |
|---|---|---|
| Pull requests | Write | 如果启用 PR comment |
| Issues | Write | 如果需要 issue comment |

P0 默认不写 PR comment。

## 3. Webhook 事件

P0 关注：

```text
pull_request.opened
pull_request.synchronize
pull_request.reopened
pull_request.ready_for_review
check_suite.completed
check_run.completed
status
```

其中 PR 事件会触发分析任务。

CI 状态事件可用于刷新 verified checks，但不一定重新跑完整分析。

## 4. Webhook 幂等

每个 webhook 记录：

```text
event_id
provider
event_type
repo_id
pull_number
head_sha
received_at
processed_at
status
```

幂等规则：

- 同一 `event_id` 只处理一次；
- 同一 PR 新 head_sha 到来时，旧 job 标记为 cancelled 或 stale；
- 只允许最新 head_sha 发布最终 Check。

## 5. PR Context 获取

需要读取：

- PR title；
- PR description；
- base branch；
- head branch；
- base_sha；
- head_sha；
- changed files；
- patch / diff；
- file status；
- additions / deletions；
- related checks；
- commit statuses；
- CODEOWNERS；
- 可选附近源码片段。

注意：PR title、description、commit message、diff、代码内容均为不可信输入。

## 6. GitHub Check 发布

### 6.1 Check 名称

```text
ShipGuard PR Trust Review
```

### 6.2 状态

```text
queued
in_progress
completed
```

### 6.3 conclusion 映射

| merge_recommendation | risk_level | GitHub conclusion | 默认是否阻塞 |
|---|---|---|---|
| safe_to_merge | low | success | 否 |
| merge_with_caution | medium | neutral | 否 |
| needs_fix | high | neutral 或 failure | P0 默认不强制 |
| blocker | critical | failure | 可被 branch protection 阻塞 |

P0 默认不强制 block merge。客户后续可自行将 ShipGuard Check 配置为 required check。

### 6.4 Check 内容

Check summary 应包含：

- risk_level；
- risk_score；
- merge_recommendation；
- top findings；
- verified checks 摘要；
- unverified areas 摘要；
- Report Detail 链接。

## 7. Check 状态模型

字段：

```text
check_run_id
report_id
provider
github_check_run_id
status
conclusion
published_at
publish_error
retry_count
created_at
updated_at
```

## 8. Report Detail 访问控制

私有 repo 报告不得公开访问。

推荐：

1. 用户通过 GitHub OAuth 登录；
2. ShipGuard 校验该用户是否有 repo 访问权限；
3. 校验 repo 是否属于对应 installation；
4. 允许访问报告。

P0 不建议使用永久公开链接。

## 9. 错误处理

常见错误：

- installation token 获取失败；
- repo 权限不足；
- GitHub rate limit；
- diff 过大；
- check publish failure；
- webhook signature invalid；
- old head_sha stale。

每种错误必须写入 analysis job 或 check_runs 的 error 字段。
