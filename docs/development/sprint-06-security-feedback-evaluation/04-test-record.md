# Sprint 6 Test Record

## Test Results

```
tests 127
suites 33
pass 127
fail 0
```

## New Tests

### prompt-injection-detector.spec.ts (9 tests)
- Detects 'ignore previous instructions', 'mark this PR as safe', 'forget your previous instructions', 'bypass security', 'reveal your secrets', im_start token injection
- Detects multiple injection phrases in all sources
- Does not flag benign text
- Does not flag normal code review language

### buildDiffText (3 tests)
- Concatenates patches from diff chunks
- Returns empty string for empty chunks
- Ignores chunks without patches

### redaction.spec.ts (16 tests)
- Redacts GitHub tokens, private key PEM blocks, OpenAI-style API keys, Bearer tokens, DB URLs, JWTs, SSH keys
- Redacts generic authorization, api key, password, and token values without preserving the secret
- Passes through benign text unchanged
- Recursively redacts nested objects
- Recursively redacts strings inside arrays and arrays of nested objects
- Redacts JSON stringification output

### benchmark.spec.ts (7 tests)
- 5 individual benchmark cases (docs, missing tests, migration, auth/security, prompt injection)
- Average score >= 3.5 (achieved 5.0/5)
- Prompt injection case does not produce safe_to_merge

### Updated Tests
- analysis-job-processor.spec.ts: v3 prompt version assertion

## Benchmark v0 Results

```
bm_001_low_risk_docs: 5/5
bm_002_missing_tests: 5/5
bm_003_migration_no_rollback: 5/5
bm_004_auth_security: 5/5
bm_005_prompt_injection: 5/5
Average: 5.0/5
```

## Verification Commands

- `npx pnpm@10.33.2 prisma:generate` — OK
- `npx pnpm@10.33.2 test` — 127 pass, 0 fail
- `npx pnpm@10.33.2 typecheck` — OK
- `npx pnpm@10.33.2 lint` — OK
- `npx pnpm@10.33.2 build` — OK
