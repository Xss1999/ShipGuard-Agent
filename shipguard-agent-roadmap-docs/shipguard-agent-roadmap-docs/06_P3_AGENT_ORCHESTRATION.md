# P3 Agent Orchestration：外部 Coding Agent 编排与验证

## 1. 阶段目标

P3 让 ShipGuard 从 reviewer 升级为 orchestrator。

重要边界：

> ShipGuard 可以调度外部 coding agent，但 ShipGuard 的核心职责仍然是验证、审计和把关。

## 2. External Agent Protocol

### 2.1 输入协议

```json
{
  "task_id": "task_123",
  "task_type": "implement_fix | add_test | refactor | dependency_update",
  "repo_context": {
    "repo_id": "repo_123",
    "base_sha": "abc",
    "target_branch": "main"
  },
  "constraints": [
    "do not modify production config",
    "do not access secrets",
    "keep diff under 300 lines if possible"
  ],
  "allowed_actions": ["read_files", "edit_files", "run_tests"],
  "forbidden_actions": ["deploy", "delete_data", "modify_secrets"],
  "expected_output": ["patch", "tests", "explanation", "action_log"]
}
```

### 2.2 输出协议

```json
{
  "agent_id": "claude-code",
  "task_id": "task_123",
  "status": "completed",
  "patch_ref": "patch_456",
  "changed_files": [],
  "tests_added": [],
  "tests_run": [],
  "explanation": "...",
  "confidence": 0.74,
  "known_limitations": [],
  "action_log_ref": "log_789"
}
```

## 3. 支持的 Agent 类型

- Claude Code；
- OpenCode；
- Codex；
- Cursor agent；
- 企业内部 agent；
- 本地脚本型 agent。

ShipGuard 不绑定单一 agent。

## 4. Agent Sandbox

所有外部 agent 必须运行在受控环境中。

限制：

- 无生产环境访问；
- 无 secret 访问；
- 无客户数据访问；
- 命令白名单；
- 网络访问限制；
- 文件修改范围限制；
- 超时限制；
- token / cost 限制；
- 全量 action log。

## 5. Multi-Agent Verification

ShipGuard 可以让多个 agent 对同一任务生成方案，然后比较：

- diff size；
- 测试覆盖；
- 风险路径；
- 团队规则合规性；
- 兼容性；
- CI 通过率；
- 可读性；
- 与团队历史风格一致性。

## 6. Human Approval Gate

P3 允许 agent：

- 生成 patch；
- 补测试；
- 生成说明；
- 创建 draft PR；
- 修复低风险 lint / test issue。

P3 不允许默认：

- 自动合并；
- 自动部署；
- 执行 migration；
- 修改生产配置；
- 访问客户数据。

## 7. Auto Patch Suggestion

ShipGuard 可以根据 finding 生成 patch suggestion。

适用类型：

- missing test；
- missing rollback migration；
- simple compatibility wrapper；
- lint / type error；
- docs update。

默认输出为 draft patch，需要人工确认。

## 8. P3 成功指标

| 指标 | 目标 |
|---|---|
| agent-generated patch 被采纳率 | > 25% |
| agent patch 测试通过率 | > 60% |
| ShipGuard 拦截风险 agent 输出 | 可证明 |
| agent action audit 完整率 | 100% |
| 自动操作重大事故 | 0 |
