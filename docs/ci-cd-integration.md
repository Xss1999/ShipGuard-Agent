# ShipGuard CI/CD 集成指南

ShipGuard Release Gate 提供 webhook 端点，供 CI/CD pipeline（GitHub Actions、Jenkins 等）在执行发布前查询门禁状态。

## 环境变量

| 变量 | 说明 | 示例 |
|------|------|------|
| `SG_BASE_URL` | ShipGuard API 基础地址 | `https://shipguard.example.com` |
| `SG_TOKEN` | ShipGuard Internal API Token | `shipguard_prod_token_xxx` |

## Webhook 端点

```
GET /webhooks/release-gate/{releaseId}
```

**认证方式**：通过 `X-ShipGuard-Internal-Token` HTTP header 传递 token。

**响应格式**：

```json
{
  "data": {
    "release_id": "rel_abc123",
    "allowed": false,
    "recommendation": "release_blocker",
    "blockers": [
      {
        "id": "pr_xyz789",
        "severity": "critical",
        "title": "支付模块重构",
        "category": "release_pr"
      }
    ],
    "required_approvals": [
      {
        "role": "tech_lead",
        "min_count": 1,
        "approved_count": 0,
        "satisfied": false
      }
    ],
    "checked_at": "2026-05-14T10:30:00.000Z"
  },
  "meta": {
    "request_id": "req_..."
  }
}
```

### 字段说明

| 字段 | 类型 | 说明 |
|------|------|------|
| `allowed` | `boolean` | 是否允许继续发布。为 `false` 时 pipeline 应阻断。 |
| `recommendation` | `string` | 门禁建议：`ready_to_release` / `release_with_caution` / `needs_fix_before_release` / `release_blocker` / `no_report` |
| `blockers` | `array` | 阻断项列表，包含具体的风险 PR 和 migration 项。 |
| `required_approvals` | `array` | 审批要求列表，包含每个角色需要的审批数及当前状态。 |
| `checked_at` | `string` | ISO 8601 格式的检查时间戳。 |

### 阻止条件

门禁返回 `allowed: false` 的情况：

1. **报告阻断**：`releaseRecommendation` 为 `release_blocker` 或 `needs_fix_before_release`
2. **严重发现**：存在 `severity: "critical"` 的 PR 或 migration 风险
3. **审批未满足**：required_approvals 中有未满足的审批项

## GitHub Actions 示例

```yaml
name: Release Gate Check

on:
  workflow_dispatch:
    inputs:
      release_id:
        description: 'ShipGuard Release ID'
        required: true

jobs:
  gate-check:
    runs-on: ubuntu-latest
    steps:
      - name: Check Release Gate Status
        id: gate
        run: |
          RESPONSE=$(curl -s -w "\n%{http_code}" \
            -H "X-ShipGuard-Internal-Token: ${{ secrets.SG_TOKEN }}" \
            "${{ vars.SG_BASE_URL }}/webhooks/release-gate/${{ inputs.release_id }}")
          
          HTTP_CODE=$(echo "$RESPONSE" | tail -1)
          BODY=$(echo "$RESPONSE" | sed '$d')
          
          echo "HTTP Status: $HTTP_CODE"
          
          ALLOWED=$(echo "$BODY" | jq -r '.data.allowed')
          RECOMMENDATION=$(echo "$BODY" | jq -r '.data.recommendation')
          BLOCKER_COUNT=$(echo "$BODY" | jq -r '.data.blockers | length')
          
          echo "allowed=$ALLOWED" >> $GITHUB_OUTPUT
          echo "recommendation=$RECOMMENDATION" >> $GITHUB_OUTPUT
          echo "blocker_count=$BLOCKER_COUNT" >> $GITHUB_OUTPUT
          
          if [ "$ALLOWED" = "false" ]; then
            echo "❌ Release gate BLOCKED: $RECOMMENDATION ($BLOCKER_COUNT blocker(s))"
            echo "$BODY" | jq '.data.blockers'
            exit 1
          fi
          
          echo "✅ Release gate passed: $RECOMMENDATION"
      
      - name: Deploy (only if gate passed)
        if: success()
        run: |
          echo "Proceeding with deployment for release ${{ inputs.release_id }}"
```

## Jenkins 示例

```groovy
pipeline {
    agent any

    parameters {
        string(name: 'RELEASE_ID', description: 'ShipGuard Release ID')
    }

    environment {
        SG_BASE_URL = credentials('sg-base-url')
        SG_TOKEN    = credentials('sg-internal-token')
    }

    stages {
        stage('Gate Check') {
            steps {
                script {
                    def response = sh(
                        script: """
                            curl -s -w '\\n%{http_code}' \
                                -H "X-ShipGuard-Internal-Token: ${SG_TOKEN}" \
                                "${SG_BASE_URL}/webhooks/release-gate/${params.RELEASE_ID}"
                        """,
                        returnStdout: true
                    ).trim()

                    def lines = response.readLines()
                    def httpCode = lines.last()
                    def body = lines.dropRight(1).join('\n')
                    def json = readJSON(text: body)

                    def allowed = json.data.allowed
                    def recommendation = json.data.recommendation
                    def blockerCount = json.data.blockers.size()

                    echo "Gate status: allowed=${allowed}, recommendation=${recommendation}, blockers=${blockerCount}"

                    if (!allowed) {
                        error("Release gate BLOCKED: ${recommendation} (${blockerCount} blocker(s))")
                    }
                }
            }
        }

        stage('Deploy') {
            steps {
                echo "Proceeding with deployment for release ${params.RELEASE_ID}"
            }
        }
    }
}
```

## 错误处理

### HTTP 状态码说明

| 状态码 | 说明 | 处理建议 |
|--------|------|----------|
| `200` | 成功 | 正常解析响应体 |
| `401` | Token 无效 | 检查 `SG_TOKEN` 环境变量 |
| `404` | Release 不存在 | 检查 `releaseId` 是否正确 |

### 常见问题

1. **Release 未分析**：如果 release 尚未运行 `analyze`，门禁会返回 `recommendation: "no_report"`，`allowed: false`（因审批要求默认未满足）。
2. **网络超时**：建议设置 `curl --max-time 30` 防止 pipeline 无限等待。
3. **Token 轮换**：定期更换 `SG_TOKEN`，使用 CI/CD 平台的 secret 管理功能存储。

## API 端点（RBAC 保护）

```
GET /api/v1/releases/{releaseId}/release-gate-status
```

此端点需要 RBAC 权限 `report:read` 和 `X-ShipGuard-Internal-Token`。用于 ShipGuard 内部 UI 展示门禁状态。

## 安全注意事项

- Webhook 端点 (`/webhooks/release-gate/:releaseId`) 使用 timing-safe comparison 验证 token
- 生产环境务必设置强随机的 `SHIPGUARD_INTERNAL_API_TOKEN`
- 建议使用 HTTPS 确保传输安全
