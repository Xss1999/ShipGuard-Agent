# External Agent Protocol

## 1. 阶段

External Agent Protocol 是 P3 能力，不进入 P0/P1/P2 MVP。

## 2. 目标

定义 ShipGuard 如何安全、可审计、可验证地调用外部 coding agent。

## 3. 核心原则

- agent 是执行者，不是最终决策者；
- ShipGuard 是 orchestrator 和 verifier；
- 所有 agent 输出都必须被验证；
- 所有 agent 行为都必须可审计；
- 高风险动作必须人工审批。

## 4. Task Input

```json
{
  "task_id": "task_123",
  "task_type": "add_test",
  "source_finding_id": "finding_123",
  "repo": {
    "repo_id": "repo_123",
    "base_sha": "abc",
    "branch": "shipguard/fix-123"
  },
  "context_refs": [],
  "constraints": [],
  "allowed_actions": [],
  "forbidden_actions": [],
  "expected_outputs": []
}
```

## 5. Agent Output

```json
{
  "task_id": "task_123",
  "agent_id": "opencode",
  "status": "completed",
  "patch_ref": "patch_123",
  "changed_files": [],
  "tests_added": [],
  "tests_run": [],
  "explanation": "...",
  "confidence": 0.74,
  "known_limitations": [],
  "action_log_ref": "action_log_123"
}
```

## 6. Sandbox Policy

限制：

- 禁止访问 production；
- 禁止访问 secrets；
- 禁止访问客户数据；
- 禁止网络访问或严格白名单；
- 限制文件路径；
- 限制命令；
- 限制 runtime；
- 限制 token / cost。

## 7. Verification Pipeline

```text
agent output
→ patch parse
→ static checks
→ tests
→ rules engine
→ LLM review
→ Evidence Pack
→ human approval
```

## 8. Multi-Agent Arbitration

比较维度：

- 风险更低；
- 测试更完整；
- diff 更小；
- 规则命中更少；
- 可读性更高；
- 与团队风格更一致；
- 置信度更高。

## 9. 不允许的默认行为

P3 不允许：

- agent 自动合并；
- agent 自动部署；
- agent 修改生产配置；
- agent 执行 migration；
- agent 访问 secret；
- agent 越权修改 unrelated files。

## 10. 审计日志

必须记录：

- task input；
- agent version；
- sandbox policy；
- commands；
- files read；
- files written；
- test results；
- patch；
- verification result；
- human approval。
