# 项目计划与任务拆解

## 1. P0 推荐周期

8-10 周。

## 2. P0 团队配置

最小团队：

- 1 PM / Founder；
- 1 Backend Engineer；
- 1 AI Engineer；
- 1 Full-stack Engineer；
- 0.5 DevOps / Infra。

## 3. P0 Milestones

### M1：项目骨架与 GitHub App

时间：第 1-2 周

任务：

- repo 初始化；
- API service；
- database setup；
- GitHub App 创建；
- webhook signature validation；
- installation 存储；
- basic health checks。

验收：

- GitHub webhook 能进入系统；
- installation 能被识别；
- webhook event 能落库。

### M2：Analysis Job Pipeline

时间：第 2-4 周

任务：

- queue；
- analysis_jobs 表；
- job 状态机；
- 幂等；
- retry；
- stale job handling；
- PR metadata fetch。

验收：

- PR opened 创建 job；
- PR synchronize 取消旧 job；
- job 成功获取 diff 和 changed files。

### M3：Evidence Pack v1

时间：第 4-6 周

任务：

- schema 定义；
- finding schema；
- source_refs；
- risk scoring；
- rule engine v1；
- LLM prompt v1；
- schema validation；
- prompt injection guard。

验收：

- 能生成符合 schema 的 Evidence Pack；
- benchmark case 通过。

### M4：GitHub Check + Report Detail

时间：第 6-8 周

任务：

- GitHub Check publisher；
- check_runs 表；
- check conclusion mapping；
- Report Detail UI；
- GitHub OAuth；
- repo membership access control。

验收：

- PR 上出现 ShipGuard Check；
- 可打开受保护报告页面。

### M5：Hardening + Alpha Prep

时间：第 8-10 周

任务：

- logging；
- metrics；
- error tracking；
- security review；
- benchmark expansion；
- docs；
- alpha onboarding。

验收：

- 3 类真实 PR 测试通过；
- GitHub Check 发布成功率稳定；
- 无明显数据泄露风险。

## 4. P1 Milestones

- Dashboard v1；
- Team Management；
- Rules Editor；
- Feedback Loop；
- Analytics v1；
- Team Memory v1。

## 5. P2 Milestones

- Issue-to-Plan；
- Jira integration；
- Linear integration；
- Slack notification；
- Team Memory v2；
- Benchmark v2。

## 6. P3 Milestones

- External Agent Protocol；
- Sandbox runtime；
- first agent integration；
- patch verification；
- draft PR creation；
- multi-agent arbitration。

## 7. P4 Milestones

- Release Risk Report；
- rollout planner；
- rollback planner；
- migration risk；
- feature flag integration；
- observability integration。

## 8. P5 Milestones

- auto test generation；
- low-risk auto fix；
- dependency maintenance；
- bug-to-fix workflow；
- technical debt radar。

## 9. P6 Milestones

- Delivery Graph；
- Policy-as-Code；
- Enterprise Governance；
- Controlled Autonomy；
- organization-wide intelligence。

## 10. 风险与缓解

| 风险 | 缓解 |
|---|---|
| MVP 膨胀 | 严格 P0 out of scope |
| 误报太多 | low-risk benchmark 和 feedback loop |
| GitHub 权限过大 | 最小权限 review |
| Prompt injection | 专项测试和 prompt isolation |
| Report 泄露 | OAuth + repo membership |
| LLM 输出不稳定 | schema validation + fallback |
| 成本过高 | token budget + chunking |
