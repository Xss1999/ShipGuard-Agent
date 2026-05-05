# Sprint 6: Security, Feedback & Evaluation — 开发计划

## 目标

在 Sprint 5 ChangeGraph Lite 基础上补齐三件事：Prompt Injection 防护、Report 反馈闭环、Benchmark v0 / prompt evaluation。

## 范围

- Prompt Injection 防护：deterministic detector, prompt v3, security signals
- Secret redaction 与日志安全
- Report Feedback UI 与 API
- Benchmark v0：5 类 case，evaluation harness
- 文档更新

## 不在范围内

- PR comment publishing
- Auto-fix, auto-merge
- Full dashboard/analytics
- Natural-language rules CRUD
- External coding agent invocation

## 验证

- `npx pnpm@10.33.2 prisma:generate`
- `npx pnpm@10.33.2 test` (121 pass, 0 fail)
- `npx pnpm@10.33.2 typecheck`
- `npx pnpm@10.33.2 lint`
- `npx pnpm@10.33.2 build`
- Benchmark v0: 平均分 4.8/5 (阈值 3.5)
