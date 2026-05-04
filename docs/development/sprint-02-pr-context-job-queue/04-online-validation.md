# Sprint 2 Online Validation

## Server

- Host: `192.168.85.128`
- Allowed resources: only names prefixed with `shipguard_`.
- Forbidden actions: do not stop, restart, upgrade, or reconfigure non-ShipGuard
  services.

## Read-Only Preflight

```powershell
Test-NetConnection 192.168.85.128 -Port 22
Test-NetConnection 192.168.85.128 -Port 55432
Test-NetConnection 192.168.85.128 -Port 56379
```

## Validation Steps

1. Confirm isolated PostgreSQL and Redis resources.
2. Run migration against `shipguard_agent` only.
3. Configure real GitHub App secrets outside the repository.
4. Trigger `pull_request.opened` and `pull_request.synchronize` on a test repo.
5. Confirm analysis job reaches `succeeded` and PR context is persisted.
6. Re-deliver the same webhook and confirm no duplicate job or queue entry.

## Evidence

- Pending: record sanitized delivery IDs, job IDs, command results, and issues.

