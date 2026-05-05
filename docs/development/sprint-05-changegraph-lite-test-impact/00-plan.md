# Sprint 5: ChangeGraph Lite 与测试影响识别 — 开发计划

## 目标

在 Sprint 4.5 已完成的鉴权 Report Detail + manual rerun + GitHub Check 闭环上，增强 Evidence Pack：对 changed files 做分类、从 diff 中提取轻量依赖线索、识别测试文件/候选测试、标记高风险路径、生成 Verified Checks / Unverified Areas，并让 Report UI、GitHub Check 和 LLM 分析使用这些结构化信号。

## 范围

- Shared contract: `CHANGEGRAPH_LITE_VERSION`, ChangeGraph DTOs
- Data model: `pull_request_change_graphs` 表
- ChangeGraph Lite engine: file classification, dependency scan, test matching, high-risk path matcher
- Worker flow integration: PR context -> ChangeGraph Lite -> Evidence Pack -> LLM -> GitHub Check
- Prompt version bump: summary_v2, risk_finding_v2, missing_test_v2
- Report UI ChangeGraph section
- GitHub Check concise ChangeGraph signals
- Recommendation guardrail

## 不在范围内

- PR comment publishing
- Auto-fix, auto-merge
- Full dashboard/analytics
- Natural-language rules CRUD
- Graph database or full repo call graph
- Prompt injection defense (Sprint 6)

## 验证

- `npx pnpm@10.33.2 prisma:generate`
- `npx pnpm@10.33.2 test`
- `npx pnpm@10.33.2 typecheck`
- `npx pnpm@10.33.2 lint`
- `npx pnpm@10.33.2 build`
