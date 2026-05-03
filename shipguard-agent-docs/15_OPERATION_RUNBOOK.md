# 运行手册与故障处理

## 1. 目标

本手册用于帮助工程团队处理 ShipGuard 在线运行中的常见故障，包括 webhook、分析任务、GitHub API、LLM、报告质量、安全事件等问题。

## 2. 故障等级

| 等级 | 定义 | 示例 |
|---|---|---|
| P0 | 大面积不可用或安全事故 | 所有 webhook 失败、数据泄漏 |
| P1 | 核心功能严重受损 | 分析任务大量失败、GitHub Check 无法发布 |
| P2 | 部分功能异常 | Report Detail 慢、部分 report 失败 |
| P3 | 轻微问题 | 单个 repo 配置异常、报告格式问题 |

## 3. 常见故障处理

## 3.1 Webhook 失败

### 症状

- GitHub 显示 webhook delivery failed；
- `webhook_events_total` 降低；
- 用户反馈 PR 未触发分析。

### 检查

1. 查看 API 服务是否健康；
2. 查看 webhook endpoint 5xx；
3. 查看 GitHub delivery log；
4. 检查 webhook secret 是否匹配；
5. 检查 WAF / gateway 是否阻挡请求。

### 处理

- 如果服务不可用，回滚最近部署；
- 如果验签失败，检查 secret 配置；
- 如果 GitHub delivery 可重放，手动 redeliver；
- 如果事件已丢失，根据 PR 状态手动创建 analysis job。

## 3.2 Analysis Job 大量失败

### 症状

- `analysis_job_failures_total` 上升；
- queue 中 failed job 增加；
- GitHub Check 长时间 pending。

### 检查

1. Worker 是否运行；
2. Redis 队列是否可用；
3. PostgreSQL 是否可用；
4. LLM provider 是否异常；
5. GitHub API 是否限流；
6. 最近是否发布新 prompt 或 schema。

### 处理

- Worker down：重启 worker；
- Redis 问题：恢复 Redis 或 failover；
- LLM 问题：切换 fallback model；
- Prompt 问题：回滚 prompt version；
- Schema 问题：启用 JSON repair 或回滚发布。

## 3.3 GitHub API 限流

### 症状

- GitHub API 返回 rate limit；
- analysis job 延迟增加；
- repo indexing 失败。

### 检查

- installation token rate limit；
- 是否有异常重试风暴；
- 是否有大型 repo reindex；
- 是否重复拉取同一文件。

### 处理

- 暂停低优先级 indexing；
- 按 GitHub reset time 延迟重试；
- 启用缓存；
- 降低 worker 并发；
- 对大型 PR 使用 partial analysis。

## 3.4 LLM Provider 不可用

### 症状

- LLM 5xx；
- latency 飙升；
- report 生成失败。

### 处理

1. 切换 fallback model；
2. 启用 degraded mode；
3. 只运行规则型分析；
4. 报告标记 degraded；
5. provider 恢复后重跑失败 job。

Degraded report 示例：

```text
ShipGuard is running in degraded mode because the LLM provider is unavailable. This report includes static rule checks and changed-file risk analysis only.
```

## 3.5 GitHub Check 发布失败

### 检查

- GitHub App 是否仍安装；
- Checks permission 是否存在；
- head_sha 是否有效；
- report 的 head_sha 是否仍是 PR 最新 head_sha；
- repo 是否被删除或转移；
- GitHub API 是否限流。

### 处理

- 权限问题：提示用户重新安装 App；
- head_sha 过期：获取最新 PR head_sha；
- 限流：延迟重试；
- 已生成 report 但未发布：手动 republish。
- 检查 `check_runs.publish_error` 和 `retry_count`；
- 如果 job 已被新 commit 取代，取消旧 job 并避免覆盖最新 check。

## 3.6 Report Detail 无法访问报告

### 检查

- 用户是否属于 organization；
- 用户是否拥有 GitHub repo 访问权限；
- report organization_id 是否正确；
- latest_report_id 是否存在；
- report head_sha 是否与用户打开的 PR commit 匹配；
- 权限中间件是否变更。

### 处理

- 修复权限映射；
- 禁止临时绕过 tenant scope；
- 如怀疑越权，升级为安全事件。

## 4. 报告质量问题处理

### 4.1 用户反馈误报

处理流程：

1. 收集 report_id；
2. 查看 finding evidence；
3. 查看 prompt version；
4. 判断是 context 问题、prompt 问题、模型问题还是规则问题；
5. 标记到 benchmark；
6. 调整后回归测试。

### 4.2 用户反馈漏报

处理流程：

1. 收集漏掉的真实风险；
2. 判断是否有上下文；
3. 如果上下文缺失，改进 context builder；
4. 如果模型未识别，改进 prompt；
5. 如果属于规则问题，增加 team rule 或内置规则；
6. 加入 regression benchmark。

### 4.3 Prompt Injection 反馈

处理流程：

1. 收集包含恶意指令的 PR 内容；
2. 验证模型是否执行了 PR 中的指令；
3. 如果受影响，立即回滚 prompt 或启用更严格 system prompt；
4. 将样本加入 prompt injection regression benchmark；
5. 复跑相关报告，确认只基于 evidence 输出结论。

## 5. 安全事件处理

### 5.1 疑似源码泄漏

立即动作：

1. 停止相关组织分析任务；
2. 关闭外部模型调用；
3. 保留审计日志；
4. 确认泄漏范围；
5. 通知安全负责人；
6. 根据合规要求通知客户。

### 5.2 Token 泄漏

立即动作：

1. 吊销相关 token；
2. 轮换 GitHub App private key；
3. 检查访问日志；
4. 查找异常 API 调用；
5. 补充检测规则。

## 6. 手动操作命令建议

### 6.1 重新分析 PR

```bash
shipguard jobs create analyze-pr --repo repo_123 --pr 142 --reason manual
```

### 6.2 重新发布 Check

```bash
shipguard reports republish --report report_123
```

要求：

- 重新发布前必须检查 report 的 `head_sha` 是否仍是 PR 最新 head；
- 重新发布结果写入 check_runs 状态。

### 6.3 暂停 repo

```bash
shipguard repos disable repo_123 --reason incident
```

### 6.4 重建索引

```bash
shipguard index rebuild --repo repo_123
```

## 7. 日常运维检查

每日：

- 分析成功率；
- webhook 失败率；
- LLM 成本；
- 高延迟 job；
- 用户反馈负面样本。

每周：

- prompt 质量回顾；
- benchmark 回归；
- 高风险误报分析；
- GitHub API 限流情况；
- 安全日志抽查。

每月：

- 数据保留清理；
- 恢复演练；
- 依赖漏洞扫描；
- 客户价值报告；
- 成本优化。

## 8. 发布前检查清单

- CI 全部通过；
- migration 已在 staging 验证；
- prompt benchmark 不退化；
- canary 部署通过；
- rollback plan 准备；
- 监控和告警正常；
- 客户影响评估完成。
