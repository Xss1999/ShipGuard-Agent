# ShipGuard Agent 产品需求文档 PRD

## 1. 背景

AI coding agent 正在让软件开发中的“代码生成”成本快速下降，但工程团队面临的新问题是：生成的代码越来越多，review、验证、集成、上线、回滚、审计的压力也越来越大。

现有 coding agent 的主战场通常是 IDE、终端或本地工作区。它们擅长：

- 生成代码；
- 修改文件；
- 回答代码问题；
- 运行命令；
- 修复简单 bug；
- 根据 issue 尝试实现功能。

但团队真正做合并决策时，仍然缺少一个可信的、系统化的、面向工程交付流程的判断层。

ShipGuard Agent 不是“又一个帮你写代码的 agent”，而是：

> **一个帮助工程团队判断代码变更是否可信、是否可合并、是否可上线的 agent。**

产品原则：

> ShipGuard 不替代人工 review，不自动修复，不自动合并，不承诺代码安全；它提供 evidence-backed decision support，让 reviewer 基于证据、置信度和下一步动作做最终判断。

## 2. 目标用户

### 2.1 主要用户

| 用户 | 需求 | 痛点 |
|---|---|---|
| Senior Engineer / Tech Lead | 快速判断 PR 风险 | AI 生成 diff 太大、上下文不清、review 压力高 |
| Engineering Manager | 提升团队效率且不牺牲质量 | 不知道 AI coding 是否真的提升交付质量 |
| Platform / DevEx Team | 建立团队统一 AI 开发治理 | 各团队工具混乱、规则不统一、缺少审计 |
| Security Engineer | 提前发现安全风险 | AI 可能引入权限、注入、密钥、数据泄漏风险 |
| 新入职工程师 | 理解代码库和历史约定 | 不知道哪些模块危险、哪些规则是隐性的 |

### 2.2 目标团队类型

优先选择：

- 5 到 100 人工程团队；
- MVP 阶段使用 GitHub，后续扩展 GitLab；
- 已使用 AI coding 工具；
- PR review 是正式流程；
- 代码库具备一定复杂度；
- 有 CI/CD 与基础测试体系。

暂不优先选择：

- 纯个人开发者；
- 没有 PR 流程的团队；
- 完全没有测试的早期项目；
- 强监管行业中无法连接外部 SaaS 且没有私有化预算的团队。

## 3. 核心用户问题

### 3.1 AI PR 难 review

AI agent 生成代码速度快，但经常生成大 diff。Reviewer 面临：

- PR 描述与真实改动不一致；
- 改动跨多个模块；
- 不知道哪些路径受影响；
- 测试看似通过但覆盖不足；
- 很难判断是否符合团队历史规则。

### 3.2 影响范围不透明

一个函数、配置、API 或数据库字段的修改，可能影响：

- 其他服务；
- 异步任务；
- 历史兼容逻辑；
- feature flag；
- 线上监控；
- 客户数据迁移；
- 回滚策略。

现有工具对“全局影响半径”的判断还不够系统化。

### 3.3 团队工程规则无法沉淀

很多团队规则存在于：

- 老员工脑子里；
- 历史 PR 评论里；
- Slack 讨论里；
- 事故复盘文档里；
- 零散 wiki 中。

这些隐性规则很难被 AI coding agent 自动遵守。

### 3.4 代码交付缺少证据包

合并决策应该基于证据，而不是仅基于“模型看起来像懂了”。团队需要知道：

- 改了什么；
- 为什么改；
- 影响哪里；
- 验证了什么；
- 没验证什么；
- 风险在哪里；
- 下一步应该做什么。

## 4. 产品目标

### 4.1 短期目标：MVP

构建一个 GitHub PR Trust Reviewer，实现：

- 自动监听 PR 创建、更新、ready for review；
- 分析 diff、相关代码、测试文件和现有 GitHub Checks / Actions / commit status；
- 输出结构化 Evidence Pack；
- 给出风险评分；
- 给出合并建议；
- 作为 GitHub Check 展示，并提供最小 Report Detail 页面。

### 4.2 中期目标

扩展为 Team Delivery Agent：

- 支持 Issue-to-Plan；
- 支持团队规则记忆；
- 支持影响范围图谱；
- 支持多 agent 编排；
- 支持 GitLab、Linear、Jira、Slack。

### 4.3 长期目标

成为 AI Native Engineering 的交付治理平台：

- 连接 coding agent；
- 连接 CI/CD；
- 连接 observability；
- 连接 incident system；
- 形成团队级软件交付智能中枢。

## 5. 非目标

MVP 阶段明确不做：

- 不做完整 IDE 插件；
- 不直接取代 Cursor、Claude Code、OpenCode、Copilot；
- 不接入 GitLab、Jira、Linear、Slack；
- 不调用外部 coding agent 执行实现；
- 不做完整 Dashboard、Analytics 或 Team Management；
- 不做自然语言团队规则 CRUD；
- 不自动合并 PR；
- 不自动修复 PR；
- 不自动修改生产环境；
- 不直接执行数据库迁移；
- 不承诺 100% 找出所有 bug；
- 不对法律、财务、医疗等高风险业务逻辑做最终正确性判断。

## 6. MVP 用户场景

### 场景 A：AI 生成的大 PR 需要 review

用户：Senior Engineer

流程：

1. 开发者使用 coding agent 生成 PR；
2. ShipGuard 自动分析 PR；
3. 在 GitHub Check 中输出风险报告；
4. Reviewer 根据报告优先查看高风险文件；
5. Reviewer 采纳补测试或拆 PR 建议。

价值：减少 reviewer 的无效阅读时间。

### 场景 B：关键业务路径变更

用户：Tech Lead

流程：

1. PR 修改支付、账单、权限、认证等关键路径；
2. ShipGuard 识别为 high-risk path；
3. 检查是否有幂等性、回滚、边界测试；
4. 输出不建议直接合并的原因。

价值：提前发现潜在生产事故。

### 场景 C：团队规则自动提醒

用户：开发者

流程：

1. 团队配置规则：数据库 migration 必须包含 rollback；
2. PR 新增 migration 但没有 rollback；
3. ShipGuard 在 PR 中提醒；
4. 开发者修复后重新触发分析。

价值：减少重复人工提醒。

## 7. 功能需求

### 7.1 PR Ingestion

| 编号 | 需求 | 优先级 |
|---|---|---|
| F-001 | 支持 GitHub App 安装到 repo | P0 |
| F-002 | 监听 PR opened、synchronize、ready_for_review 事件 | P0 |
| F-003 | 拉取 PR metadata、diff、changed files、commits | P0 |
| F-004 | 拉取相关代码上下文 | P0 |
| F-005 | 读取 GitHub Checks / Actions / commit status 结果 | P0 |
| F-006 | 支持手动重新分析 PR | P1 |

### 7.2 PR Analysis

| 编号 | 需求 | 优先级 |
|---|---|---|
| F-101 | 自动生成 PR 摘要 | P0 |
| F-102 | 分析影响范围 | P0 |
| F-103 | 识别缺失测试 | P0 |
| F-104 | 识别安全风险 | P1 |
| F-105 | 识别数据库迁移风险 | P1 |
| F-106 | 识别破坏性 API 变更 | P1 |
| F-107 | 基于团队规则审查 | P1 |
| F-108 | 给出合并建议 | P0 |

### 7.3 Evidence Pack

| 编号 | 需求 | 优先级 |
|---|---|---|
| F-201 | 输出结构化 Evidence Pack | P0 |
| F-202 | 支持 GitHub Check 展示 | P0 |
| F-203 | 支持最小 Report Detail 页面查看完整 Evidence Pack | P0 |
| F-204 | 支持 PR Comment 摘要 | P1 |
| F-205 | 支持导出 Markdown | P2 |

### 7.4 Team Rules

| 编号 | 需求 | 优先级 |
|---|---|---|
| F-301 | 支持内置规则模板与高风险路径模板 | P0 |
| F-306 | 支持模板级简单开关 | P0 |
| F-307 | 支持 repo 级自然语言规则 CRUD | P1 |
| F-302 | 支持 org 级规则配置 | P2 |
| F-303 | 支持规则版本管理 | P1 |
| F-304 | 支持规则命中解释 | P1 |
| F-305 | 支持从历史 PR 评论中挖掘规则 | P2 |

### 7.5 Dashboard

| 编号 | 需求 | 优先级 |
|---|---|---|
| F-402 | 展示单个 PR 的最小 Report Detail | P0 |
| F-401 | 展示近期 PR 风险列表 | P1 |
| F-403 | 展示 repo 风险趋势 | P2 |
| F-404 | 展示规则命中统计 | P2 |
| F-405 | 支持团队设置 | P1 |

## 8. 非功能需求

### 8.1 性能

- 小型 PR：目标 60 秒内完成基础分析；
- 中型 PR：目标 3 分钟内完成分析；
- 大型 PR：允许分阶段输出，先给摘要和高风险文件，再补充完整报告；
- 支持异步分析与重试。

### 8.2 可靠性

- Webhook 事件不可丢失；
- 分析任务失败后可重试；
- LLM 失败时降级为规则型分析；
- GitHub API 限流时可延迟重试；
- Evidence Pack 生成必须可追踪。

### 8.3 安全

- 最小权限访问代码库；
- 不存储不必要的源码；
- 敏感信息脱敏；
- 最小 Report Detail 必须鉴权，私有 repo 报告不得公开访问；
- 日志不得记录 secret、token 或完整源码片段；
- 支持企业私有部署；
- 所有 agent 行为可审计。

### 8.4 可解释性

每条风险建议必须包含：

- 风险类型；
- 相关文件或代码区域；
- 判断依据；
- 置信度；
- 建议动作。

## 9. 成功指标

### 9.1 产品指标

| 指标 | 目标 |
|---|---|
| 每周活跃 repo 数 | MVP 试点期 ≥ 10 |
| 每周分析 PR 数 | MVP 试点期 ≥ 200 |
| 报告打开率 | ≥ 60% |
| 建议采纳率 | ≥ 25% |
| 重跑分析率 | ≥ 10%，表示用户愿意迭代修复 |

### 9.2 质量指标

| 指标 | 目标 |
|---|---|
| 高风险建议人工认可率 | ≥ 50% |
| 明显误报率 | ≤ 25% |
| 严重漏报率 | 持续下降 |
| Evidence Pack 可读性评分 | ≥ 4/5 |
| Review 时间下降 | ≥ 20% |

### 9.3 商业指标

| 指标 | 目标 |
|---|---|
| 试点转付费率 | ≥ 20% |
| 付费团队留存 | 3 个月 ≥ 70% |
| 每团队月分析 PR 数 | 稳定增长 |

## 10. 约束与风险

### 10.1 产品风险

- 误报太多导致用户忽略；
- 报告过长导致没人看；
- 分析速度慢影响开发流程；
- 对不同技术栈适配不足；
- 与现有 code review 工具边界模糊。

### 10.2 技术风险

- LLM 对大型代码库上下文理解不足；
- 静态分析与 LLM 分析融合复杂；
- GitHub API 限流；
- 代码索引成本高；
- 多语言 AST 支持成本高。

### 10.3 市场风险

- GitHub / GitLab / OpenAI / Anthropic 可能直接做类似能力；
- 企业客户担心代码隐私；
- 小团队付费意愿有限。

## 11. MVP 验收标准

MVP 版本可以上线试点的标准：

- 可以安装 GitHub App；
- 可以监听 PR 事件；
- 可以成功分析至少 TypeScript / JavaScript 项目；
- 可以输出绑定 `head_sha` 的 Evidence Pack，包括 PR Summary、Impact、Risk、Missing Tests、Verified Checks、Merge Recommendation；
- 可以在 GitHub Check 中展示结果；
- 可以在鉴权的最小 Report Detail 页面查看完整报告；
- 每次分析均有日志与可追踪 job id；
- 旧 analysis job 不会覆盖新 commit 的报告；
- prompt injection 基础 case 不会影响审查结论；
- 对 20 个历史 PR 的评测中，报告质量被人工评分平均 ≥ 3.5/5。
