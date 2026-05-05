# ChangeGraph Lite Contract

## Version

`"changegraph_lite_v1"`

## DTOs

### ChangeGraphLiteDto

Top-level container included in `EvidencePackDto.change_graph`:

```typescript
{
  version: "changegraph_lite_v1";
  file_classifications: FileClassificationDto[];
  dependency_edges: DependencyEdgeDto[];
  test_mappings: TestMappingDto[];
  high_risk_paths: HighRiskPathMatchDto[];
  verified_checks: VerifiedCheckDto[];
  unverified_areas: UnverifiedAreaDto[];
  risk_signals: RiskSignalDto[];
  test_signals: TestSignalDto[];
  generated_at: string; // ISO 8601
}
```

### File Classification

```typescript
{
  file_path: string;
  status: string;
  category: "source" | "test" | "docs" | "config" | "migration" | "dependency" | "ci" | "deploy" | "asset" | "unknown";
}
```

### Dependency Edge

```typescript
{
  source_file: string;
  target_file: string;
  dependency_type: "import" | "require" | "dynamic_import" | "python_import" | "python_from" | "yaml_uses";
}
```

### Test Mapping

```typescript
{
  source_file: string;
  test_file: string;
  mapping_type: "basename_match" | "directory_match" | "import_based";
}
```

### High-Risk Path Match

```typescript
{
  rule_id: string;
  category: string;
  risk_level: "low" | "medium" | "high" | "critical";
  file_path: string;
  reason: string;
}
```

### Verified Check

```typescript
{
  name: string;
  conclusion: string;
  source: "check_run" | "commit_status";
}
```

### Unverified Area

```typescript
{
  type: string;
  file_path: string;
  reason: string;
}
```

### Risk Signal

```typescript
{
  signal: string;
  category: string;
  file_path: string;
  reason: string;
}
```

### Test Signal

```typescript
{
  signal: string;
  source_file: string;
  test_file: string | null;
  reason: string;
}
```

## Built-in High-Risk Path Rules

| Rule ID | Category | Risk Level | Patterns |
|---|---|---|---|
| `hr_migrations_db` | migrations/db | high | `prisma/migrations/**`, `**/migrations/**`, `**/db/**`, `**/database/**` |
| `hr_auth_security` | auth/security | critical | `**/auth/**`, `**/security/**`, `**/middleware/**`, `**/permissions/**`, `**/*auth*`, `**/*secret*` |
| `hr_ci_deploy` | ci/deploy | medium | `.github/workflows/**`, `deploy/**`, `Dockerfile*`, `docker-compose*` |
| `hr_dependency_config` | dependency/config | medium | `package.json`, `pnpm-lock.yaml`, `yarn.lock`, `package-lock.json`, `prisma/schema.prisma` |

## Recommendation Guardrail

- Condition: high-risk paths changed AND no test changes AND no successful CI signal
- Effect: `safe_to_merge` is raised to `merge_with_caution`; `merge_with_caution`, `needs_fix`, and `blocker` remain unchanged
- Sprint 5 never downgrades `needs_fix` or `blocker`
