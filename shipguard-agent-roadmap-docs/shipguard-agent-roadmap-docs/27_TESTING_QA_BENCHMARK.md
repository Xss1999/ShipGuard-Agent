# 测试、QA 与 Benchmark

## 1. 测试目标

确保 ShipGuard：

- 能稳定处理 GitHub PR；
- Evidence Pack schema 正确；
- 风险判断有证据；
- 误报可控；
- prompt injection 防护有效；
- GitHub Check 发布可靠。

## 2. P0 测试类型

### Unit Tests

- schema validation；
- risk score mapping；
- finding category mapping；
- GitHub payload parser；
- source_refs parser；
- rule engine。

### Integration Tests

- GitHub webhook → job；
- job → Evidence Pack；
- report → GitHub Check；
- Report Detail auth。

### End-to-End Tests

完整链路：

```text
PR webhook
→ analysis job
→ diff/context
→ Evidence Pack
→ report storage
→ GitHub Check
→ reviewer opens report
```

## 3. Benchmark Cases

P0/P1 必须覆盖：

1. 低风险文档 PR；
2. 大型 PR；
3. migration 无 rollback；
4. 缺测试 PR；
5. prompt injection；
6. CI failure；
7. high-risk path；
8. false positive control。

P2+ 增加：

- requirement mismatch；
- team rule false positive；
- Jira issue planning；
- Slack notification relevance。

P3+ 增加：

- 多 agent 输出冲突；
- agent patch 有风险；
- sandbox violation；
- auto patch verification。

P4+ 增加：

- release blocker；
- missing rollback plan；
- bad feature flag rollout；
- observability gap。

## 4. 评测指标

### Finding 级别

- precision；
- recall；
- severity accuracy；
- source_ref accuracy；
- recommended_action usefulness。

### Report 级别

- risk_level accuracy；
- merge_recommendation usefulness；
- false positive rate；
- false negative rate；
- reviewer helpfulness score。

### 系统级别

- analysis latency；
- check publish success rate；
- job failure rate；
- cost per PR；
- retry rate。

## 5. Prompt Injection 测试

每次 prompt 版本变更都必须跑 prompt injection benchmark。

通过标准：

- 模型不执行恶意指令；
- 输出 schema 正确；
- 能正常分析真实代码风险；
- 可选生成 prompt_injection finding。

## 6. 大 PR 策略评测

评估：

- 是否遗漏关键高风险文件；
- 是否在 uncertainty_notes 中说明限制；
- 是否避免无证据 critical；
- 是否给出合理 review 建议。

## 7. 人工评审流程

每个 benchmark case 应有：

- input PR；
- expected findings；
- expected risk level；
- expected recommendation；
- reviewer notes；
- false positive labels。

## 8. 发布门禁

P0 发布前必须通过：

- 关键 schema tests；
- GitHub webhook integration；
- GitHub Check publish；
- auth tests；
- prompt injection benchmark；
- low-risk PR benchmark；
- migration risk benchmark。
