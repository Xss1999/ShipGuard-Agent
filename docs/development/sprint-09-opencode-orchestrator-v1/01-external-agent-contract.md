# External Agent Contract

## Agent Task Input

`POST /api/v1/agent-tasks`

```json
{
  "report_id": "report_...",
  "task_type": "add_test",
  "source": {
    "type": "missing_test",
    "index": 0
  },
  "instructions": "Generate a focused test patch."
}
```

## Agent Task Output

The runner stores:

- task status and approval status
- patch text and changed file list
- tests added and tests run
- explanation, confidence, and known limitations
- sandbox policy and verification steps
- redacted action log

## State Semantics

- `queued`: task accepted and enqueued.
- `running`: runner has started.
- `completed`: patch stored and verification passed.
- `verification_failed`: patch generated but rejected by policy or checks.
- `failed`: agent command or sandbox setup failed.
- `cancelled`: user cancelled before completion.
- `approved`: human accepted the stored patch suggestion.
- `rejected`: human rejected the stored patch suggestion.
