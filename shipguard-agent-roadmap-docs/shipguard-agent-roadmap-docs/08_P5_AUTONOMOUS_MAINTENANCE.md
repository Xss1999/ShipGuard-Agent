# P5 Autonomous Maintenance：自动维护与自动修复

## 1. 阶段目标

P5 开始让 ShipGuard 主动发现问题、生成修复、验证修复，并在低风险范围内自动创建 PR。

P5 的核心不是“完全自动化”，而是“受控自动维护”。

## 2. Auto Fix v1

适合自动修复：

- lint issue；
- formatting；
- simple test failure；
- 类型错误；
- 文档同步；
- 小版本依赖升级；
- 明确缺失测试；
- 低风险配置修正。

不适合自动修复：

- 支付逻辑；
- 认证授权；
- 安全边界；
- 数据库破坏性变更；
- 生产配置；
- 复杂业务逻辑；
- 跨服务协议变更。

## 3. Auto Test Generation

根据 finding 自动生成测试：

- regression test；
- edge case test；
- migration test；
- compatibility test；
- contract test；
- snapshot update。

所有自动生成测试都需要：

- 说明覆盖场景；
- 指向 finding；
- 可单独运行；
- 通过 Evidence Pack 验证。

## 4. Bug-to-Fix Agent

线上错误出现后：

```text
读取 Sentry / logs
→ 定位相关代码
→ 关联最近 PR
→ 生成复现测试
→ 生成修复 patch
→ 跑测试
→ 创建 PR
→ 生成 Evidence Pack
```

## 5. Dependency Maintenance

能力：

- 依赖升级；
- 安全补丁；
- breaking change 分析；
- 自动升级 PR；
- 自动测试；
- 风险报告。

## 6. Refactor Planner

面对大重构时，ShipGuard 先规划，不直接修改。

输出：

- 重构目标；
- 阶段拆分；
- 风险路径；
- 兼容边界；
- 每阶段 PR 计划；
- 测试计划；
- 回滚边界；
- owner 建议。

## 7. Technical Debt Radar

持续发现：

- 高复杂度模块；
- 高频事故模块；
- 低测试覆盖模块；
- owner 缺失模块；
- 老旧依赖；
- 反复出现的 review 问题；
- 风险集中区域。

## 8. 自动化边界

P5 可以自动：

- 创建 PR；
- 补测试；
- 修复低风险问题；
- 升级低风险依赖；
- 生成重构计划。

P5 默认不自动：

- 合并高风险 PR；
- 部署到生产；
- 执行 destructive migration；
- 修改安全策略；
- 访问客户数据。

## 9. 成功指标

| 指标 | 目标 |
|---|---|
| 自动生成 PR 被合并率 | > 30% |
| 低风险 auto-fix 成功率 | > 60% |
| auto-generated test 被保留率 | > 50% |
| 技术债发现被采纳率 | > 25% |
| bug 到修复 PR 时间 | 明显下降 |
