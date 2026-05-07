# Backup and Alert Proof

## Backup Proof

| Field | Value |
|---|---|
| Backup command | `docker exec shipguard_postgres pg_dump -U shipguard_app -d shipguard_agent --format=custom` |
| Backup file | `/opt/shipguard/backups/shipguard_agent_alpha_20260507_085455.dump` |
| Backup size | `78196` bytes |
| Verification | SHA-256 `0a8864d2355f827d31c4f3a7e365bf77541fe653216d7c1ff5c1141f66e4179c` |

## Restore Dry-Run

| Field | Value |
|---|---|
| Restore target | `shipguard_restore_check_20260507_085455` inside `shipguard_postgres` |
| Core table count check | `analysis_reports=15`, `repositories=1`, `webhook_events=20` |
| Cleanup | Restore DB and temp dump removed |

## Alert Smoke

| Signal | Expected | Actual |
|---|---|---|
| `/healthz` | `200` | `200`, `status=ok` |
| Alpha metrics with token | `200` | `200`, jobs total `8`, succeeded `8`, failed `0`, success rate `1` |
| Alpha metrics without token | `401` | `401 unauthorized` |
| Failed jobs last 24h | visible in metrics | `failed=0` |
| Check publish failures | visible in metrics | `publish_failed=0` |

## Notes

- PostgreSQL collation warning remains a known maintenance item and is not
  changed during this sprint.
- Do not paste database passwords, tokens, webhook secrets, or OAuth secrets.
