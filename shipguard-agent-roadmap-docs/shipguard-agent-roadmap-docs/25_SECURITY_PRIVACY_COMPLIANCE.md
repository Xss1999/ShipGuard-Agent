# 安全、隐私与合规

## 1. 安全原则

- 最小权限；
- 最小数据存储；
- 默认不执行高风险动作；
- 所有写操作可审计；
- 私有代码不可公开；
- prompt injection 防护；
- secrets 不进入日志；
- Enterprise 支持私有部署。

## 2. P0 权限边界

GitHub App 权限：

- Metadata read；
- Contents read；
- Pull requests read；
- Checks read/write；
- Commit statuses read。

P0 不需要：

- repo admin；
- secrets；
- deployment；
- environments；
- packages；
- write contents。

## 3. 数据分类

| 数据 | 敏感度 | 策略 |
|---|---|---|
| PR metadata | 中 | 可存储 |
| diff | 高 | 最小存储，短期保留 |
| code context | 高 | 尽量不长期保存 |
| Evidence Pack | 中高 | 存储并鉴权 |
| secrets | 极高 | 不应存储，不应日志 |
| model metadata | 中 | 可存储 |
| audit logs | 中 | 保留用于合规 |

## 4. 数据保留

P0 默认：

- 不长期保存完整 repo；
- diff/context 可设置短期保留；
- Evidence Pack 保留用于历史报告；
- 日志脱敏；
- tokens 加密存储或不落库。

Enterprise：

- 自定义保留周期；
- 私有部署；
- BYO model；
- data residency；
- VPC 部署。

## 5. Report Detail 访问控制

必须保证：

- 私有 repo report 不公开；
- 用户通过 GitHub OAuth；
- 校验 repo membership；
- 校验 installation；
- 访问记录进入 audit log。

## 6. Secret 防护

- 不在日志记录 token；
- 不在 prompt 中暴露已识别 secret；
- 可集成 secret scanner；
- 对疑似 secret 做 redaction。

## 7. AI 安全

- PR 内容是不可信输入；
- 模型不得执行 diff 中的指令；
- LLM 输出必须 schema validation；
- 高风险结论必须有证据；
- 不确定性必须显式记录。

## 8. Agent 安全 — P3+

外部 agent 必须：

- sandbox；
- no production access；
- no secret access；
- command allowlist；
- network restriction；
- action log；
- human approval gate。

## 9. Compliance Roadmap

P0/P1：

- audit logs；
- security review；
- privacy policy；
- data retention policy。

P2/P3：

- SSO；
- role-based access；
- enterprise audit export。

P6：

- SOC2；
- ISO27001；
- SCIM；
- DLP；
- compliance reports。

## 10. 安全验收

P0 必须验证：

- GitHub webhook 签名校验；
- repo access 校验；
- private report 不公开；
- prompt injection case；
- logs 不含 secrets；
- GitHub App 权限最小化；
- GitHub Check 写权限仅用于 Check。
