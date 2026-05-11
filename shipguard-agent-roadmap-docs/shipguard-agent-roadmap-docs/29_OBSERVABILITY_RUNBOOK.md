# 可观测性与运维 Runbook

## 1. 关键指标

### Webhook

- webhook received count；
- signature failure count；
- processing latency；
- duplicate event count。

### Analysis Job

- queued jobs；
- running jobs；
- success rate；
- failure rate；
- retry rate；
- stale job count；
- average analysis duration。

### GitHub Check

- publish success rate；
- publish failure rate；
- retry count；
- average publish latency。

### LLM

- token usage；
- cost per PR；
- timeout rate；
- schema validation failure rate。

### Product

- report open rate；
- finding feedback rate；
- high-value finding accepted rate。

## 2. 日志

必须记录：

- request_id；
- job_id；
- repo_id；
- pull_number；
- head_sha；
- report_id；
- check_run_id；
- error_code。

不得记录：

- secrets；
- tokens；
- full private source code；
- raw LLM prompts with secrets。

## 3. 告警

P0 告警：

- webhook failure spike；
- analysis job failure rate high；
- queue backlog high；
- GitHub Check publish failure；
- LLM schema validation failure spike；
- auth failure spike；
- database errors。

## 4. Runbook：GitHub Check 发布失败

排查：

1. 检查 check_runs.publish_error；
2. 检查 installation token 是否有效；
3. 检查 repo 权限；
4. 检查 GitHub API rate limit；
5. 重新发布 check；
6. 如果失败，标记 job failed 并记录原因。

## 5. Runbook：Analysis Job 堆积

排查：

1. worker 是否存活；
2. queue 是否可用；
3. LLM provider 是否超时；
4. GitHub API 是否 rate limited；
5. 是否有超大 PR；
6. 临时扩容 worker 或暂停低优先级 job。

## 6. Runbook：Schema Validation Failure

排查：

1. 查看 prompt_version；
2. 查看 model；
3. 查看输出错误；
4. 触发 repair prompt；
5. fallback to rule-only report；
6. 创建 AI quality issue。

## 7. Runbook：Private Report Access Issue

排查：

1. 用户是否 GitHub OAuth；
2. 是否有 repo 权限；
3. repo 是否属于 installation；
4. session 是否过期；
5. audit log 是否记录访问。

## 8. Incident 分类

- SEV1：数据泄露、私有报告公开、secret 泄露；
- SEV2：大面积无法分析 PR；
- SEV3：GitHub Check 发布失败；
- SEV4：单个 repo 配置问题。

## 9. 事后复盘

每次 SEV 需要记录：

- 时间线；
- 影响范围；
- 根因；
- 修复；
- 预防措施；
- 是否需要更新规则或测试。
