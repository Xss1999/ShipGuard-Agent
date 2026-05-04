# Sprint 2.5 Server Inventory

## Target

- Host: `192.168.85.128`
- SSH user: `root`
- Allowed resource prefix: `shipguard_`

## Local Port Preflight

Commands:

```powershell
Test-NetConnection 192.168.85.128 -Port 22
Test-NetConnection 192.168.85.128 -Port 55432
Test-NetConnection 192.168.85.128 -Port 56379
Test-NetConnection 192.168.85.128 -Port 3001
```

Results:

- `22`: `TcpTestSucceeded=True`
- `55432`: `TcpTestSucceeded=False`
- `56379`: `TcpTestSucceeded=False`
- `3001`: `TcpTestSucceeded=False`

## SSH Read-Only Inventory

Commands to run only if non-interactive SSH is available:

```bash
docker ps --format '{{.Names}}\t{{.Image}}\t{{.Ports}}'
docker network ls --format '{{.Name}}'
docker volume ls --format '{{.Name}}'
ss -lntp
```

Results:

- Local tools available: `ssh.exe`, `scp.exe`.
- Local tools not available: `sshpass`, `plink`, `pscp`.
- Batch-mode SSH command:

```powershell
ssh -o BatchMode=yes -o ConnectTimeout=8 root@192.168.85.128 "hostname && docker --version && docker ps --format '{{.Names}}\t{{.Image}}\t{{.Ports}}' && docker network ls --format '{{.Name}}' && docker volume ls --format '{{.Name}}'"
```

- Result: `Permission denied (publickey,gssapi-keyex,gssapi-with-mic,password)`.
- Conclusion: non-interactive SSH inventory is blocked in this environment.

## Safety Notes

- No server mutation should happen until this inventory is recorded.
- Existing non-ShipGuard resources must be left untouched.
- No remote resources were created, modified, stopped, restarted, or deleted in
  this pass.
