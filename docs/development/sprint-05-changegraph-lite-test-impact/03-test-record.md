# Sprint 5 Test Record

## Test Results

```
tests 92
suites 27
pass 92
fail 0
```

## New Tests (changegraph-lite.spec.ts)

### classifyFiles (12 tests)
- classifies TypeScript source files
- classifies test files by .test.ts extension
- classifies test files by .spec.ts extension
- classifies test files in __tests__ directory
- classifies test files in test/ directory
- classifies docs files
- classifies migration files
- classifies dependency manifests
- classifies CI workflow files
- classifies deploy/docker files
- classifies unknown files
- prefers test classification over source

### extractDependencies (6 tests)
- extracts ES imports from TypeScript patches
- extracts require() calls from JS patches
- extracts dynamic import() calls
- extracts Python imports from py patches
- extracts YAML workflow uses: from patches
- ignores external/non-relative imports

### buildTestMappings (3 tests)
- matches by basename
- matches by __tests__ directory
- returns empty for no matches

### matchHighRiskPaths (6 tests)
- matches migration paths
- matches auth paths
- matches CI paths
- matches dependency manifest (package.json)
- returns empty for normal source files
- matches prisma/schema.prisma as dependency/config

### normalizeVerifiedChecks (3 tests)
- normalizes check runs
- normalizes commit statuses
- uses status as fallback for missing conclusion

### buildUnverifiedAreas (2 tests)
- includes files without patches
- preserves existing unverified areas

### buildRiskSignals (4 tests)
- generates high_risk_path_changed signal
- generates no_related_test_changed signal
- generates dependency_manifest_changed signal
- generates many_modules_changed signal for 5+ dirs

### buildTestSignals (2 tests)
- generates source_without_test signal
- generates test_covers_source signal

### applyRecommendationGuardrail (4 tests)
- upgrades safe_to_merge to merge_with_caution
- keeps merge_with_caution unchanged
- keeps needs_fix unchanged
- keeps blocker unchanged

### shouldApplyGuardrail (4 tests)
- returns true when high-risk, no tests, no CI success
- returns false when test files are present
- returns false when CI has success signal
- returns false when no high-risk paths

### buildChangeGraphLite (2 tests)
- produces full ChangeGraph from context
- reads patches from diffChunks using real GitHub mapper shape

## Updated Tests

- **analysis-job-processor.spec.ts**: Assert prompt v2 and change graph persistence
- **evidence-pack.spec.ts**: Backward-compatible (change_graph is optional)

## Verification Commands

- `npx pnpm@10.33.2 prisma:generate` — OK
- `npx pnpm@10.33.2 test` — 92 pass, 0 fail
- `npx pnpm@10.33.2 typecheck` — OK
- `npx pnpm@10.33.2 lint` — OK
- `npx pnpm@10.33.2 build` — OK
