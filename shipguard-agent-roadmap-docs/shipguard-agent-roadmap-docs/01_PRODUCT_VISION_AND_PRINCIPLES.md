# 产品愿景与原则

## 1. 背景

AI coding 工具正在显著提升代码产出速度，但团队软件交付的瓶颈正在从“写代码”转向“验证代码是否可信”。

典型问题：

- AI 生成的 diff 变大，review 压力增加。
- PR summary 能解释“改了什么”，但很少能证明“是否安全”。
- Senior engineer 需要判断测试是否充分、migration 是否可回滚、兼容性是否破坏、风险路径是否被覆盖。
- 团队内部的隐性规则、历史事故、owner 知识没有被系统化沉淀。
- 自动修复和自动合并在缺少信任层时风险过高。

ShipGuard 要解决的核心问题不是“帮程序员写更多代码”，而是：

> 让团队更快、更放心地判断代码变更是否可以合并和上线。

## 2. 产品愿景

长期愿景：

> ShipGuard 是企业级 AI Code Delivery Trust Layer。

它连接 issue、repo、CI、PR、agent、release、observability、incident 和 team memory，为软件交付过程提供持续的风险判断、证据链和安全边界。

## 3. 阶段性定位

| 阶段 | 产品定位 |
|---|---|
| P0 | GitHub PR 审查助手 |
| P1 | 团队级 PR Trust 平台 |
| P2 | 需求到 PR 的工程规划助手 |
| P3 | Coding agent 编排与验证平台 |
| P4 | 上线风险治理平台 |
| P5 | 自动维护与自动修复平台 |
| P6 | 企业级 AI 软件交付操作系统 |
| P7 | 工程组织级 Autopilot |

## 4. 核心价值

### 对 Senior Engineer

- 减少读大 diff 的成本。
- 快速发现缺失测试、migration 风险、兼容性风险。
- 得到可验证的风险证据，而不是泛泛建议。

### 对 Engineering Manager

- 提升 PR review 吞吐。
- 量化 AI 代码引入后的风险变化。
- 发现团队高风险模块和技术债热点。

### 对 Platform / DevEx Team

- 统一团队级 AI coding 治理。
- 管理多个 coding agent 的输出质量。
- 构建跨 repo、跨团队的工程知识层。

### 对 Security / Compliance

- 对 AI 参与的软件交付过程提供审计。
- 降低 prompt injection、过度权限、不可控自动化风险。
- 支持企业合规和数据治理。

## 5. 产品原则

### 5.1 Evidence-backed

所有判断必须尽量指向证据。

证据可以来自：

- diff；
- 文件路径；
- 代码行；
- 测试结果；
- GitHub Check；
- 团队规则；
- 历史 PR；
- owner 信息；
- migration 文件；
- release 记录。

### 5.2 Human-in-control

ShipGuard 默认只做建议，不默认执行高风险动作。

高风险动作包括：

- 自动合并；
- 自动部署；
- 执行 migration；
- 修改生产配置；
- 访问客户数据；
- 修改安全策略。

### 5.3 Least privilege

P0 默认最小权限：

- 读取 repo 内容；
- 读取 PR；
- 读取 CI 状态；
- 写入 GitHub Check。

不需要的权限不申请。

### 5.4 Trust before automation

路线图必须按顺序推进：

1. 可信审查；
2. 团队规则；
3. 协作入口；
4. agent 编排；
5. 自动修复；
6. 受控自动合并；
7. 自治式交付。

### 5.5 No hidden action

任何 agent 行为都必须留下：

- 输入；
- 输出；
- 修改文件；
- 执行命令；
- 使用模型；
- 置信度；
- 审计日志。

## 6. 非目标

### P0 非目标

- 不做 GitLab。
- 不做 Jira / Linear / Slack。
- 不做外部 coding agent。
- 不做自动修复。
- 不做自动合并。
- 不做 Release Guard。
- 不做完整 Dashboard。
- 不做 Team Management。
- 不做完整 Team Memory。
- 不做完整 ChangeGraph。

### 长期也不应该做的事

- 不应该承诺“代码一定安全”。
- 不应该绕过团队已有 review 流程。
- 不应该默认替用户执行生产操作。
- 不应该把不确定结果包装成确定事实。
- 不应该将用户私有代码用于未经授权的训练。

## 7. 产品口号

候选：

- Make AI code mergeable.
- Trust layer for AI-generated code.
- Evidence-backed review for AI-speed development.
- 让 AI 写的代码，真正可 review、可合并、可上线。
