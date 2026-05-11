# 系统架构

## 1. 架构目标

P0 架构必须支持：

- GitHub PR 事件处理；
- 异步分析任务；
- repo context 获取；
- LLM + rule analysis；
- Evidence Pack 存储；
- GitHub Check 发布；
- Report Detail 展示；
- 安全、审计、可观测性。

同时要为 P1-P6 保留扩展点。

## 2. P0 高层架构

```text
GitHub
  │
  ├── Webhook
  │
ShipGuard API
  │
  ├── Webhook Receiver
  ├── Auth / Installation Service
  ├── Analysis Job Service
  ├── Repository Context Service
  ├── Rule Engine
  ├── LLM Analysis Service
  ├── Evidence Pack Builder
  ├── GitHub Check Publisher
  ├── Report API
  └── Audit / Logging
  │
Database + Queue + Object Storage
  │
Report Detail UI
```

## 3. 组件说明

### 3.1 Webhook Receiver

职责：

- 接收 GitHub webhook；
- 验证签名；
- 解析事件；
- 幂等处理；
- 创建 analysis job。

### 3.2 Installation Service

职责：

- 管理 GitHub App installation；
- 存储 installation metadata；
- 生成 GitHub installation token；
- 校验 repo access。

### 3.3 Analysis Job Service

职责：

- 管理 job lifecycle；
- 处理 retry；
- 取消旧任务；
- 关联 head_sha；
- 调度 worker。

### 3.4 Repository Context Service

职责：

- 获取 PR diff；
- 获取 changed files；
- 获取相关源码片段；
- 获取 CODEOWNERS；
- 获取测试状态；
- 提取 ChangeGraph Lite。

### 3.5 Rule Engine

职责：

- 执行内置规则；
- 匹配高风险路径；
- 检查 migration、test gap、security-sensitive path；
- 输出 rule findings。

### 3.6 LLM Analysis Service

职责：

- 构建安全 prompt；
- 调用模型；
- schema validation；
- prompt injection 防护；
- 输出 candidate findings。

### 3.7 Evidence Pack Builder

职责：

- 合并 rule output 和 LLM output；
- 去重；
- 校验 schema；
- 计算 risk_level 和 merge_recommendation；
- 生成最终 Evidence Pack。

### 3.8 GitHub Check Publisher

职责：

- 创建 / 更新 GitHub Check Run；
- 映射 ShipGuard 结论到 Check conclusion；
- 记录 publish status；
- 失败重试。

### 3.9 Report API & UI

职责：

- 展示 Evidence Pack；
- 做访问控制；
- 提供 finding drill-down；
- 支持 reviewer feedback，P1 增强。

## 4. P0 数据存储

建议：

- PostgreSQL：核心业务数据；
- Redis / managed queue：analysis job queue；
- Object storage：可选，存储大型报告或脱敏 context；
- Log system：应用日志；
- Metrics system：job latency、error、model cost。

## 5. 扩展架构

### P1 扩展

- Team service；
- Rules service；
- Feedback service；
- Analytics service。

### P2 扩展

- Jira connector；
- Linear connector；
- Slack connector；
- Issue-to-Plan service。

### P3 扩展

- Agent runtime；
- Sandbox service；
- External Agent Protocol；
- Patch verification service。

### P4 扩展

- Release service；
- Feature flag connector；
- Observability connector；
- Rollout / rollback planner。

### P6 扩展

- Delivery Graph；
- Policy engine；
- Enterprise governance；
- Controlled autonomy workflow。

## 6. 关键设计约束

- 分析必须异步，不阻塞 webhook response。
- 所有 GitHub 写操作必须可重试、可审计。
- Evidence Pack 必须是唯一核心报告结构。
- LLM 输出不能直接入库，必须经过 schema validation。
- private repo 报告必须有访问控制。
- 旧 commit 报告不能覆盖新 commit 报告。
