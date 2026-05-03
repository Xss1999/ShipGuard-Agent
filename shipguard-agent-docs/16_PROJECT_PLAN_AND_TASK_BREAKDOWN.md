# 项目计划与任务拆解

## 1. 团队配置建议

MVP 最小团队：

| 角色 | 人数 | 职责 |
|---|---:|---|
| Product Manager | 1 | 需求、试点客户、指标 |
| Tech Lead | 1 | 架构、技术决策、质量 |
| Backend Engineer | 2 | GitHub、API、worker、数据 |
| AI Engineer | 1 | prompt、agent、评测 |
| Frontend Engineer | 1 | 最小 Report Detail、后续 Dashboard |
| DevOps / Platform | 0.5 | 部署、监控、安全 |
| QA | 0.5 | 测试计划、回归、评测 |

## 2. Epic 列表

### Epic 1：GitHub App 集成

目标：ShipGuard 能安装到 repo 并接收 PR 事件。

任务：

- 创建 GitHub App；
- OAuth / installation callback；
- webhook endpoint；
- webhook signature verification；
- installation 数据入库；
- repository sync；
- PR event parser；
- idempotency。

### Epic 2：PR Ingestion

目标：拉取 PR 分析所需上下文。

任务：

- PR metadata fetch；
- changed files fetch；
- diff fetch；
- commit fetch；
- file content fetch；
- GitHub Checks / Actions / commit status fetch；
- context bundle builder；
- large PR chunking。

### Epic 3：Analysis Engine

目标：完成基础 PR 风险分析。

任务：

- orchestrator v0；
- summary agent；
- impact agent；
- test gap agent；
- security agent v0；
- template rule agent v0；
- prompt injection guard；
- verifier；
- risk scoring；
- report composer。

### Epic 4：Report Delivery

目标：报告能在 GitHub Check 和鉴权的最小 Report Detail 中查看。

任务：

- Evidence Pack schema；
- Finding schema；
- Markdown renderer；
- GitHub Check Run publish；
- check_run 状态持久化；
- report API；
- report detail page；
- head_sha stale publish 防护。

### Epic 5：Template Rules

目标：团队可以启用 MVP 内置模板规则和高风险路径模板。

任务：

- rule data model；
- template rules；
- risk path config；
- template enable/disable；
- path scope matcher；
- rule match display。

自然语言规则 CRUD、Rules Editor 和规则版本管理进入 P1。

### Epic 6：Report Detail

目标：提供 MVP 必需的 GitHub Connect 和完整报告查看。

任务：

- auth；
- GitHub OAuth；
- repo membership 校验；
- report detail；
- Markdown sanitize；
- GitHub deep link。

### Epic 7：Security & Compliance Foundation

目标：满足 Alpha 安全要求。

任务：

- token encryption；
- secret redaction；
- audit logs；
- tenant scope middleware；
- Report Detail access control；
- markdown sanitize；
- rate limiting；
- data deletion v0；
- data retention defaults；
- security test suite。

### Epic 8：Evaluation & Quality

目标：建立 AI 报告质量闭环。

任务：

- benchmark dataset；
- human rating workflow；
- prompt versioning；
- schema validation；
- prompt injection regression；
- false positive label；
- regression dashboard；
- weekly quality review。

### Epic 9：DevOps

目标：稳定部署和运维。

任务：

- docker-compose local；
- staging；
- production；
- CI/CD；
- logs；
- metrics；
- alerts；
- backups；
- rollback。

## 3. Sprint 计划

## Sprint 1：基础设施与 GitHub App

交付：

- monorepo；
- API service；
- Web service；
- DB migration；
- GitHub App install；
- webhook receive；
- organization/repo sync。

验收：

- 测试 repo 安装成功；
- PR opened webhook 入库；
- 重复 webhook 不重复处理。

## Sprint 2：PR Context 与 Job Queue

交付：

- analysis job；
- worker；
- PR metadata；
- diff；
- changed files；
- GitHub Checks / Actions status；
- context bundle；
- retry；
- stale head_sha cancellation。

验收：

- 创建 PR 后生成 job；
- worker 能拉取 PR context；
- job 状态完整流转；
- 旧 head_sha job 不覆盖新报告。

## Sprint 3：LLM Analysis v0

交付：

- LLM Gateway；
- summary agent；
- test gap agent；
- risk scoring v0；
- Evidence Pack schema；
- Finding schema；
- prompt versioning。

验收：

- 能输出结构化 JSON；
- schema 校验通过；
- 至少 10 个测试 PR 生成报告。

## Sprint 4：GitHub Check 与 Report UI

交付：

- Check Run publish；
- check_run 状态模型；
- report markdown；
- 最小 Report Detail；
- GitHub OAuth + repo membership；
- rerun analysis。

验收：

- PR 页面出现 ShipGuard Check；
- 点击链接打开鉴权后的完整报告；
- 手动 rerun 成功。

## Sprint 5：影响范围与规则

交付：

- file classifier；
- test mapping；
- risk path config；
- template rule enable/disable；
- template rule agent；
- missing test 改进。

验收：

- migration 无 rollback 能被识别；
- billing path 能标记 high risk；
- 内置模板规则能命中。

## Sprint 6：安全、反馈、评测

交付：

- audit log；
- secret redaction；
- tenant tests；
- feedback UI；
- benchmark v0；
- prompt evaluation；
- prompt injection regression。

验收：

- 安全 checklist 通过；
- 报告可提交反馈；
- benchmark 平均评分 ≥ 3.5。

## Sprint 7：Alpha Hardening

交付：

- staging 稳定；
- production ready；
- monitoring；
- alerts；
- onboarding docs；
- bug fixes。

验收：

- 3 个试点 repo 正常使用；
- 分析成功率 ≥ 90%；
- 无 P0/P1 blocker。

## Sprint 8：Private Alpha

交付：

- Alpha 发布；
- 试点支持；
- 每周质量报告；
- 反馈迭代。

验收：

- 连续 2 周真实使用；
- 每周 ≥ 50 个 PR 分析；
- helpful rate ≥ 40%。

## 4. 技术任务拆解示例

### Ticket：实现 GitHub Webhook 验签

描述：

- 接收 GitHub webhook；
- 使用 webhook secret 验证 `X-Hub-Signature-256`；
- 验签失败返回 401；
- 成功后写入 webhook_events。

验收：

- 正确签名请求返回 200；
- 错误签名请求返回 401；
- payload 入库；
- delivery_id 去重。

### Ticket：实现 PR Summary Agent

描述：

- 输入 PR title、description、changed files、diff chunks；
- 调用 LLM Gateway；
- 输出 JSON；
- 通过 schema 校验；
- 保存 raw output。

验收：

- 10 个 fixture PR 输出成功；
- schema failure 自动 retry；
- prompt version 记录到 job。

### Ticket：实现 GitHub Check 发布

描述：

- 根据 report 生成 Markdown；
- 调用 GitHub Checks API；
- 设置 conclusion；
- 保存 check_run_id。

验收：

- PR 页面出现 check；
- Check 内容包含 summary 和 deep link；
- 发布失败可重试。

## 5. 风险与缓解

| 风险 | 缓解 |
|---|---|
| LLM 输出不稳定 | schema、verifier、benchmark |
| GitHub API 限流 | 缓存、限流、延迟重试 |
| 报告太长没人看 | top summary、finding cap |
| 误报太多 | feedback、prompt 回归、severity 校准 |
| 上下文不足 | ChangeGraph、context builder 改进 |
| 安全顾虑 | 最小权限、私有部署路线、数据保留配置 |

## 6. Alpha 试点计划

试点团队选择标准：

- 每周至少 20 个 PR；
- 愿意提供 report 反馈；
- 有 senior reviewer；
- 使用 GitHub；
- 可接受 Alpha 工具不稳定。

试点流程：

1. 30 分钟 onboarding；
2. 安装到 1 到 3 个 repo；
3. 使用 2 周；
4. 每周访谈；
5. 分析反馈和指标；
6. 决定是否扩展。

## 7. Go / No-Go 标准

Go：

- 分析成功率 ≥ 90%；
- 平均报告评分 ≥ 3.5；
- 试点用户明确表示节省 review 时间；
- 没有严重安全问题。

No-Go：

- 误报严重到用户关闭；
- 分析太慢影响流程；
- 报告无法提供可执行价值；
- 数据安全无法满足试点要求。
