# Sprint 5 Online Validation

## Status: Pending server access

SSH access to `YOUR_SERVER_IP` not configured for this session.

## Planned Steps

### 1. Read-only check

```bash
ssh root@YOUR_SERVER_IP "docker ps --filter name=shipguard_"
ssh root@YOUR_SERVER_IP "docker exec shipguard_postgres psql -U shipguard_app -d shipguard_agent -c '\dt'"
```

### 2. Deploy migration

```bash
scp prisma/migrations/20260505000000_sprint5_change_graphs/migration.sql root@YOUR_SERVER_IP:/tmp/
ssh root@YOUR_SERVER_IP "docker exec -i shipguard_postgres psql -U shipguard_app -d shipguard_agent < /tmp/sprint5_changegraphs.sql"
```

### 3. Rebuild and restart services

```bash
# From project root
docker compose -f deploy/online/docker-compose.online.yml build shipguard_api shipguard_worker shipguard_web
docker compose -f deploy/online/docker-compose.online.yml up -d shipguard_api shipguard_worker shipguard_web
```

### 4. Trigger test analysis

Create or update a PR on the test GitHub App repo that touches:
- One source file
- One docs file
- One high-risk file (e.g., `.github/workflows/*` or `prisma/schema.prisma`)
- Optionally one matching test file

### 5. Acceptance criteria

- [ ] New analysis job reaches `succeeded`
- [ ] `pull_request_change_graphs` has one row for the job
- [ ] Latest report includes `evidence_pack.change_graph`
- [ ] Report Detail shows ChangeGraph Lite section
- [ ] GitHub Check remains published with valid conclusion
- [ ] No duplicate graph/report for same job
- [ ] No non-ShipGuard resource touched

### 6. Verification queries

```sql
SELECT id, analysis_job_id, graph_version, file_classifications, high_risk_paths
FROM pull_request_change_graphs
ORDER BY generated_at DESC LIMIT 5;

SELECT evidence_pack->'change_graph'->>'version' AS cg_version
FROM analysis_reports
WHERE evidence_pack->'change_graph' IS NOT NULL
ORDER BY generated_at DESC LIMIT 5;
```

## Known Risks

- Migration must run before new worker code is deployed (otherwise the worker will fail trying to write to a non-existent table).
- If existing analysis reports don't have `change_graph`, the UI handles the missing field gracefully.
- Prompt version change from v1 to v2 may produce different LLM outputs; monitor quality.
