# ShipGuard Middleware Isolation

The server `YOUR_SERVER_IP` may host middleware for this project, but ShipGuard must not modify any other project's services.

## Rules

- Only create resources prefixed with `shipguard_`.
- Do not stop, restart, upgrade, or reconfigure containers or services that are not named `shipguard_*`.
- Prefer non-default exposed ports when creating isolated containers:
  - PostgreSQL: host `55432` -> container `5432`
  - Redis: host `56379` -> container `6379`
- Store real passwords and GitHub secrets only in server secrets or `.env.local`; never commit them.

## Read-Only Checks Used

```powershell
Test-NetConnection YOUR_SERVER_IP -Port 22
Test-NetConnection YOUR_SERVER_IP -Port 5432
Test-NetConnection YOUR_SERVER_IP -Port 6379
```

Observed during implementation:

- SSH port `22` reachable.
- PostgreSQL default port `5432` not reachable.
- Redis default port `6379` reachable.

Because no non-interactive SSH channel was available in this session, no remote resources were created or changed.

