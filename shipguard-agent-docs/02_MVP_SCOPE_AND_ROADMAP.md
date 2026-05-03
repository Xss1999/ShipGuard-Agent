# ShipGuard Agent MVP 范围与路线图

## 1. MVP 名称

**GitHub PR Trust Reviewer**

## 2. MVP 目标

MVP 只验证一个核心假设：

> 当团队使用 AI coding 工具导致 PR 数量和 diff 规模增加时，一个自动化、可解释、证据驱动的 GitHub PR 风险审查 agent 能否显著降低 senior engineer 的 review 压力，并提升合并决策信心。

长期愿景是 AI Code Delivery Trust Layer，包含 Issue-to-Plan、PR Trust Reviewer、Release Guard 三个入口；MVP 只做 PR 入口。

## 3. MVP 范围

### 3.1 In Scope

MVP 必须包含：

1. GitHub App 安装与授权；
2. GitHub webhook 接收、验签、去重；
3. PR metadata、diff、changed files、file context 获取；
4. 现有 GitHub Checks / Actions / commit status 读取；
5. analysis job 队列、状态机、重试与旧任务失效；
6. 基础 LLM + 规则混合审查；
7. ChangeGraph Lite；
8. Evidence Pack v1；
9. GitHub Check Run 发布与状态追踪；
10. 鉴权的最小 Report Detail 页面；
11. 内置规则模板、高风险路径模板、简单开关；
12. 基础日志、错误追踪、审计记录；
13. prompt injection 基础防护与评测 case。

### 3.2 Out of Scope

MVP 暂不包含：

- GitLab 支持；
- Jira / Linear 集成；
- Slack bot；
- 外部 coding agent 调用；
- 自动写代码；
- 自动修复 PR；
- 自动合并 PR；
- 完整 Dashboard、Analytics、Team Management；
- 自然语言团队规则 CRUD；
- 从历史 PR 自动学习规则；
- 完整 ChangeGraph / 图数据库 / 深度调用图；
- Release Guard；
- 私有化部署商业版。

## 4. MVP 关键用户路径

### 路径 1：安装与首次分析

1. 用户进入 ShipGuard；
2. 通过 GitHub OAuth 登录；
3. 安装 GitHub App 到指定 repo；
4. 开启默认规则模板和高风险路径模板；
5. 创建或更新 PR；
6. ShipGuard 接收 webhook 并创建 analysis job；
7. ShipGuard 读取 PR diff、file context 和现有 GitHub Checks / Actions 状态；
8. ShipGuard 生成绑定当前 `head_sha` 的 Evidence Pack；
9. GitHub PR 页面出现 ShipGuard Check；
10. 用户点击查看鉴权后的最小 Report Detail。

### 路径 2：Reviewer 使用报告

1. Reviewer 打开 PR；
2. 先阅读 ShipGuard Check 的 recommendation、risk level、top findings；
3. 查看报告对应的 `head_sha`，确认结论未过期；
4. 打开 Report Detail 查看 Evidence Pack；
5. 根据 finding 的 source refs 优先检查高风险文件；
6. 要求开发者补测试、拆 PR 或调整实现；
7. PR 更新后 ShipGuard 重新分析并只发布最新 commit 的报告；
8. Reviewer 决定是否 approve。

### 路径 3：模板规则命中

1. Repo 启用内置规则模板：migration 必须包含 rollback 或 rollback plan；
2. PR 新增 migration 但缺少 rollback；
3. ShipGuard 在 Evidence Pack 中输出 `migration` finding；
4. GitHub Check 给出 `needs_fix`；
5. 开发者修复后重新触发分析。

## 5. 功能优先级

### P0：必须完成

- GitHub App OAuth / Installation；
- Webhook 验签、去重、持久化；
- PR metadata / diff / changed files / file context 获取；
- GitHub Checks / Actions / commit status 读取；
- analysis job 状态机：`queued`、`running`、`succeeded`、`failed`、`retrying`、`cancelled`；
- webhook 幂等、旧任务失效、只发布最新 `head_sha` 报告；
- ChangeGraph Lite：changed files、简单 import/dependency、测试文件关联、高风险路径匹配；
- PR Summary；
- Risk Finding；
- Missing Test Suggestion；
- Verified Checks / Unverified Areas；
- Merge Recommendation；
- Evidence Pack v1 schema validation；
- GitHub Check Run 发布；
- GitHub Check 状态模型：`check_run_id`、`check_conclusion`、`published_at`、`publish_error`、`retry_count`；
- 最小 Report Detail 页面；
- GitHub OAuth + repo membership 访问控制；
- 内置规则模板、高风险路径模板、简单开关；
- prompt injection 基础防护；
- 基础日志、错误追踪、审计记录。

### P1：推荐完成

- PR comment 简版报告；
- 人工反馈按钮；
- 分析重新运行；
- 多模型 fallback；
- 支持 Python 项目；
- 自然语言团队规则 CRUD；
- Rules Editor；
- 完整 PR 列表和基础 Dashboard；
- Business / market positioning 文档；
- Team Memory 设计文档；
- Future External Agent Protocol 文档，明确 Phase 3 only。

### P2：延后

- GitLab；
- Slack 通知；
- Jira / Linear 需求对齐；
- 历史 PR 规则挖掘；
- 深度图谱可视化；
- 自动补测试；
- Release Guard 专项设计；
- Enterprise SSO；
- 客户价值报表。

## 6. MVP 版本计划

### Milestone 0：技术验证

目标：证明可以稳定读取 GitHub PR、调用模型、输出 GitHub Check。

交付：

- GitHub App demo；
- 单 repo PR 分析；
- Evidence Pack v1；
- GitHub Check Run 发布；
- 手动触发分析 API；
- 10 个真实 PR 的离线评测。

验收：

- 任意 PR 更新后 3 分钟内出现分析结果；
- 报告至少包含摘要、风险、证据、建议和 `head_sha`；
- 旧 commit 的分析不会覆盖最新 commit 的 check。

### Milestone 1：Private Alpha

目标：给 2 到 3 个内部或友好团队试用。

交付：

- 多 repo 支持；
- 最小 Report Detail；
- 分析历史；
- 风险等级；
- 缺失测试建议；
- GitHub Checks / Actions 状态读取；
- prompt injection 基础防护；
- 内置规则模板。

验收：

- 试点团队连续使用 2 周；
- 分析成功率 >= 90%；
- 人工评分平均 >= 3.5/5；
- high-risk finding 人工认可率 >= 50%。

### Milestone 2：Public Beta

目标：开放给更多团队，验证商业价值。

交付：

- 计费前置能力；
- 团队管理；
- 组织级设置；
- 自然语言团队规则；
- 更稳定的索引；
- 风险趋势统计；
- 安全策略加强。

验收：

- 10+ 团队安装；
- 每周 200+ PR 分析；
- 关键建议采纳率 >= 25%。

### Milestone 3：Team Plan

目标：形成可付费的团队版。

交付：

- Seat / repo 计费；
- 规则模板市场；
- 高级权限；
- 审计日志；
- 私有模型配置；
- 技术栈模板；
- 客户价值报表。

验收：

- 首批付费团队；
- 月度留存和使用率达标。

## 7. 8 周开发计划

### 第 1 周：GitHub App 与安全边界

- 后端服务初始化；
- 数据库 schema v0；
- GitHub App 创建；
- OAuth / Installation 流程；
- Webhook 验签；
- GitHub App 最小权限配置；
- 最小审计日志。

### 第 2 周：PR Ingestion 与 Analysis Job

- 解析 PR opened / synchronize / ready_for_review 事件；
- 拉取 PR metadata；
- 拉取 diff 与 changed files；
- 读取 GitHub Checks / Actions / commit status；
- 建立 analysis_job 状态机；
- 实现 webhook 幂等、重试、旧任务失效。

### 第 3 周：Evidence Pack v1 与基础 LLM 分析

- PR Summary prompt；
- Risk Finding prompt；
- Missing Test prompt；
- Evidence Pack schema；
- Finding schema；
- source_refs schema；
- 模型调用封装；
- JSON schema validation。

### 第 4 周：GitHub Check 与 Report Detail

- 发布 Check Run；
- 记录 Check 状态；
- 定义 recommendation 到 Check conclusion 的映射；
- PR report detail 页面；
- GitHub OAuth + repo membership 校验；
- Markdown sanitize。

### 第 5 周：ChangeGraph Lite 与测试识别

- changed files 分类；
- 简单 import / dependency 扫描；
- 测试文件匹配；
- 高风险路径规则；
- Verified Checks / Unverified Areas；
- 缺失测试判断改进。

### 第 6 周：模板规则、安全与 Prompt Injection

- 内置规则模板；
- 高风险路径模板；
- 模板开关；
- prompt injection 防护 prompt；
- prompt injection regression case；
- 日志脱敏检查；
- 数据保留默认策略。

### 第 7 周：质量提升与评测集

- 建立历史 PR benchmark；
- 低风险 PR case；
- 大型 PR case；
- migration 无 rollback case；
- 误报分析；
- 成本与延迟优化。

### 第 8 周：Alpha 发布准备

- 安全检查；
- 日志与监控；
- 错误告警；
- 文档；
- 试点 onboarding；
- 发布 alpha。

## 8. MVP 关键边界决策

### 8.1 是否自动修改代码？

MVP 不自动修改代码。

原因：

- 自动修改会显著提升权限和安全复杂度；
- 产品差异化不在“写代码”；
- 第一阶段要先建立“可信审查”能力。

### 8.2 是否需要完整代码图谱？

MVP 不需要完整图谱，只需要 ChangeGraph Lite。

ChangeGraph Lite 只做：

- changed files；
- 简单 import / dependency 分析；
- 测试文件映射；
- 高风险路径匹配；
- 可选 owner / 历史风险标记。

### 8.3 是否阻止 PR 合并？

MVP 默认不强制阻止合并，只给建议。

默认映射：

| merge_recommendation | GitHub Check conclusion |
|---|---|
| `safe_to_merge` | success |
| `merge_with_caution` | neutral |
| `needs_fix` | neutral |
| `blocker` | failure |

Beta 后团队可通过 GitHub branch protection 自行把 ShipGuard Check 配置为 required check。

## 9. MVP 交付清单

### 产品交付

- GitHub Connect；
- 最小 Report Detail；
- GitHub Check；
- 内置规则模板；
- 高风险路径模板；
- Alpha onboarding 文档。

### 后端交付

- GitHub App service；
- Webhook service；
- PR ingestion service；
- Analysis job service；
- CI status reader；
- LLM service；
- Report service；
- Check run publish service；
- Audit log service。

### AI 交付

- Prompt templates；
- Evidence Pack schema；
- Finding schema；
- Risk taxonomy；
- Evaluation dataset；
- Prompt injection regression case；
- Prompt versioning；
- Model fallback。

### DevOps 交付

- Staging environment；
- Production environment；
- CI/CD；
- Logs；
- Metrics；
- Alerts；
- Backups。

## 10. Beta 前必须解决的问题

- 报告是否太长；
- 高风险判断是否稳定；
- 是否支持大型 PR 的分块分析；
- 是否能避免泄漏敏感代码；
- 是否能处理 GitHub API 限流；
- 是否具备企业采购需要的安全说明；
- 是否有清晰的 ROI 证明。
