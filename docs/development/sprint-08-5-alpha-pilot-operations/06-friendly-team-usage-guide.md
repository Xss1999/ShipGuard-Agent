# ShipGuard 友好团队试用教程

## 1. ShipGuard 是什么

ShipGuard 是一个 GitHub App，用来辅助团队做 Pull Request 风险审查。
它会在 PR 更新后自动读取 PR metadata、diff、changed files、CI/Check
状态和内置模板规则，生成一份报告，并发布一个 GitHub Check：
`ShipGuard Review`。

ShipGuard 当前 Alpha 版本只做审查辅助：

- 不会自动修改代码。
- 不会自动合并 PR。
- 不会自动关闭或阻止 PR。
- 不会在 PR 下自动评论。
- 不替代 reviewer 的判断。

报告的作用是把 reviewer 需要注意的风险、证据、缺失测试建议和合并
建议集中展示出来。

## 2. 试用前准备

请确认你具备以下条件：

- 你有目标 GitHub repo 的 read 权限。
- repo owner 或 maintainer 可以安装 GitHub App。
- 团队愿意提供 3 个真实 PR 作为 Alpha 试用样本：
  - 低风险文档或文本 PR。
  - 有代码改动但没有测试改动的 PR。
  - migration、CI/deploy、auth/security 或依赖变更等高风险 PR。

ShipGuard Alpha 当前使用 quick tunnel。公开 Web 地址可能轮换，请以
ShipGuard 负责人最新提供的地址为准。当前验证通过的 Web 地址是：

```text
https://cigarettes-proudly-forth-phoenix.trycloudflare.com
```

你一般不需要手动访问 API 地址。报告入口会出现在 GitHub Check 的
`Details` 链接中。

## 3. 安装 GitHub App

1. 打开 ShipGuard 负责人提供的 GitHub App 安装链接。
2. 选择要试用的 organization 或个人账号。
3. 选择试用 repo。建议 Alpha 阶段只选择 1-3 个明确试点 repo。
4. 审核权限并确认安装。

当前 Alpha 需要的权限是：

| 权限 | 级别 | 用途 |
|---|---|---|
| Metadata | Read-only | 读取 repo 基础信息 |
| Pull requests | Read-only | 读取 PR metadata |
| Contents | Read-only | 读取 PR diff 和文件内容 |
| Checks | Read and write | 发布 `ShipGuard Review` Check |
| Commit statuses | Read-only | 读取 CI/status 信息 |

当前需要订阅的事件：

- Pull request
- Installation target

如果 GitHub 提示权限变更需要批准，请由 repo owner 或 organization
admin 批准后再继续试用。

## 4. 触发一次分析

安装完成后，按下面流程触发分析：

1. 在试点 repo 创建一个 PR，或向已有 PR push 一个新 commit。
2. 等待 GitHub PR 页面出现 `ShipGuard Review` Check。
3. 正常情况下，报告会在 1-3 分钟内生成。
4. 点击 `ShipGuard Review` 旁边的 `Details` 链接打开报告。
5. 如果页面要求登录 GitHub，请使用有该 repo 访问权限的 GitHub 账号登录。

如果 Check 没有出现，可以先尝试：

- push 一个很小的 commit 触发 `pull_request.synchronize`。
- 确认 GitHub App 已安装到该 repo。
- 确认 PR 来自当前安装范围内的 repo。
- 联系 ShipGuard 负责人检查 webhook delivery。

## 5. 如何阅读报告

报告顶部会显示 repo、PR 编号、标题、当前登录用户和风险等级。
右侧会显示分析 metadata，例如 recommendation、branch、head SHA、模型和
规则版本。

请优先检查这些部分：

### Recommendation

| 值 | 含义 |
|---|---|
| `safe_to_merge` | 当前证据下未发现明显阻塞风险 |
| `merge_with_caution` | 可以继续 review，但需要重点检查报告指出的风险 |
| `needs_fix` | 合并前建议修复报告指出的问题 |
| `blocker` | 报告认为存在必须先处理的高风险问题 |

Alpha 阶段请把 recommendation 当作 reviewer 的辅助信号，而不是自动
合并规则。

### Findings

Findings 是具体风险点。每条 finding 通常包含：

- 风险标题。
- 严重级别。
- 关联文件路径。
- 证据说明。
- 建议处理方式。

请重点判断两件事：

- 证据是否来自真实 PR 改动。
- 建议是否对 reviewer 有帮助。

### Missing Tests

Missing Tests 会列出 ShipGuard 认为缺失的测试建议。它不一定表示 PR
必须补测试，但可以帮助 reviewer 判断：

- 是否有新增 source file 没有对应测试。
- 是否有高风险改动缺少验证。
- 建议的测试类型是否合理。

### Template Rules

Template Rules 是确定性内置规则，不完全依赖 LLM。当前包括：

- `migration_rollback_required`
- `auth_security_requires_tests`
- `dependency_manifest_requires_lockfile`
- `ci_deploy_change_requires_successful_check`

如果这里出现命中项，说明 PR 符合某个明确规则条件。比如 migration
文件没有提供 rollback evidence，就会命中
`migration_rollback_required`。

### ChangeGraph Lite

ChangeGraph Lite 会展示文件分类、高风险路径、测试映射和无法验证区域。
它适合用来回答：

- 这个 PR 改了哪些类型的文件？
- 是否涉及 migration、auth/security、CI/deploy、dependency？
- 是否缺少对应测试？
- 哪些区域因为缺 patch 或其他限制无法验证？

### Head SHA

请确认报告里的 `Head SHA` 与 GitHub PR 当前最新 commit 一致。
如果不一致，等待新 Check 完成，或点击 `Rerun analysis`。

## 6. 手动重新分析

在报告页面点击 `Rerun analysis` 可以手动重新分析当前 PR。

适合使用 rerun 的场景：

- 刚刚修改了 PR 描述，希望报告重新读取 metadata。
- 外部 CI/Check 状态刚刚更新。
- webhook 或 worker 曾短暂失败。
- reviewer 想确认最新结果。

点击后页面会显示新 job id。稍等一会儿后刷新报告或回到 PR Check 页面，
查看最新 `ShipGuard Review`。

## 7. 反馈方式

Alpha 阶段最重要的是反馈报告质量。每个被 ShipGuard 分析的 PR，请至少
给一条人工反馈。

建议反馈格式：

| 字段 | 示例 |
|---|---|
| Repo | `org/repo` |
| PR | `#123` |
| Report id | 报告页面或 URL 中的 `report_...` |
| Recommendation 是否合理 | 是 / 部分合理 / 否 |
| Findings 是否有帮助 | 是 / 部分有帮助 / 否 |
| 是否误报 | 是 / 否 |
| 是否漏报 | 是 / 否 |
| 是否采纳建议 | 是 / 否 / 不适用 |
| 备注 | 说明最有用或最干扰的部分 |

如果报告页面提供反馈表单，可以直接提交。否则请把以上信息发给
ShipGuard 负责人。

请不要在反馈里粘贴：

- access token
- private key
- webhook secret
- 数据库密码
- 客户敏感数据
- 未脱敏的大段私有代码

## 8. 常见问题

### PR 页面没有 `ShipGuard Review`

可能原因：

- GitHub App 未安装到该 repo。
- webhook URL 暂时不可用或 quick tunnel 已轮换。
- PR 事件没有触发，例如只改了非 PR 相关设置。
- ShipGuard worker 或 GitHub API 出现临时失败。

处理方式：

1. push 一个小 commit 触发 PR synchronize。
2. 等待 1-3 分钟。
3. 仍未出现时，把 repo、PR 编号和时间发给 ShipGuard 负责人。

### 打开 Details 后要求 GitHub 登录

这是正常行为。报告页面需要 GitHub OAuth 登录，并确认当前 GitHub 用户
对该 repo 至少有 read 权限。

### 登录后显示无权限

请确认：

- 你登录的是正确 GitHub 账号。
- 该账号对 repo 至少有 read 权限。
- GitHub App 安装在这个 repo 上。

### 报告显示的是旧 commit

请检查报告右侧的 `Head SHA`。如果不是最新 commit：

- 等待最新 Check 完成。
- 或在报告页点击 `Rerun analysis`。

### `safe_to_merge` 是否表示可以直接合并？

不是。它只表示 ShipGuard 在当前证据下没有发现明显阻塞风险。最终是否
合并仍由 reviewer 和团队流程决定。

### `needs_fix` 是否会阻止合并？

当前 Alpha 默认不会阻止合并。GitHub Check 只是提供信号。团队后续可以
自行决定是否把 `ShipGuard Review` 配置为 branch protection required
check。

## 9. 推荐试用节奏

第一周建议按这个节奏试用：

1. 第一天：安装 GitHub App，跑一个 docs-only PR。
2. 第二天：跑一个正常代码 PR，观察 summary 和 missing tests。
3. 第三天：跑一个 migration、CI/deploy、auth/security 或 dependency PR。
4. 第四到五天：对真实业务 PR 保持开启，记录误报和漏报。
5. 周末或下周初：和 ShipGuard 负责人一起复盘评分。

Alpha 试用目标：

- 至少 3 个真实 PR 成功生成报告。
- 分析成功率不低于 90%。
- 平均人工评分不低于 3.5 / 5。
- high-risk finding 的人工认可率不低于 50%。

## 10. 联系支持时请提供

出现问题时，请提供以下信息：

- GitHub organization / repo。
- PR 编号。
- 发生时间和时区。
- `ShipGuard Review` Check 是否出现。
- report id，如果页面已打开。
- 错误截图或错误文案。
- 是否刚刚 push 新 commit 或点击 rerun。

不要发送任何 token、secret、private key 或数据库密码。
