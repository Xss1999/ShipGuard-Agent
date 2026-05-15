# Sprint 2.5 GitHub App Validation

## Webhook Target

- Tunnel provider: cloudflared quick tunnel
- Container: `shipguard_cloudflared`
- Target service: `http://shipguard_api:3001`
- Webhook path: `/webhooks/github`
- GitHub App webhook URL:
  `https://engine-provide-remove-cons.trycloudflare.com/webhooks/github`

## GitHub App Configuration Status

- `GITHUB_PRIVATE_KEY`: set on the server from the local PEM file; value is
  redacted.
- `GITHUB_APP_ID`: set to `3592721`.
- `GITHUB_WEBHOOK_SECRET`: set on the server from the provided value; value is
  redacted.
- GitHub App auth probe succeeded:
  - App slug: `shipguard-agent`
  - App name: `ShipGuard-Agent`
  - Installation account: `your-username`
  - Installation repository selection: `selected`
  - Installed repository: `your-username/ShipGuard-Agent`

## GitHub App Permission Gap

Current App permissions reported by GitHub:

```json
{"contents":"write","metadata":"read"}
```

Current App subscribed webhook events reported by GitHub: none.

After updating the webhook URL and secret in GitHub settings, GitHub sent a real
`ping` delivery and ShipGuard stored it successfully:

- Delivery ID: `ec95ab9e-4776-11f1-9db2-78fd8784bafb`
- Event: `ping`
- `processed_at`: `2026-05-04 05:05:53.975+00`

Sprint 2.5 PR E2E requires the GitHub App settings to be updated before a real
PR webhook can arrive:

- Webhook URL:
  `https://engine-provide-remove-cons.trycloudflare.com/webhooks/github`
- Webhook secret: use the same provided secret already stored on the server; do
  not write it in docs.
- Repository permissions:
  - Metadata: read-only
  - Pull requests: read-only
  - Checks: read-only
  - Commit statuses: read-only
  - Contents: read-only is enough for Sprint 2 context fetch; current
    `contents:write` is more permissive than needed.
- Subscribe to events:
  - Installation
  - Pull request

After permission/event changes, GitHub may require reinstalling or approving the
updated installation for `your-username/ShipGuard-Agent`.

## Permission Update Preflight

After updating the GitHub App permissions and event subscriptions, the App
registration reports:

```json
{"checks":"read","contents":"write","metadata":"read","pull_requests":"read","statuses":"read"}
```

App subscribed events now include:

```text
pull_request
```

The existing installation for `your-username` still reports the old granted
permissions:

```json
{"contents":"write","metadata":"read"}
```

Calling `GET /repos/your-username/ShipGuard-Agent/pulls` with the installation token
returned `403 Resource not accessible by integration` and GitHub's accepted
permissions header indicated `pull_requests=read` is required. This means the
App registration has been updated, but the installation still needs to approve
the new permissions before PR E2E can run.

After installation approval, the installation reported:

```json
{"checks":"read","contents":"write","metadata":"read","statuses":"read","pull_requests":"read"}
```

Installation events:

```text
pull_request
```

`GET /repos/your-username/ShipGuard-Agent/pulls` with the installation token returned
successfully.

## PR E2E Result

- Test PR: `#1`
- Repository: `your-username/ShipGuard-Agent`
- Branch: `shipguard-e2e-pr-opened-20260504`
- `pull_request.opened` delivery:
  - Delivery ID: `1a746390-477f-11f1-838b-1389fe728e96`
  - Result: GitHub delivery status `500`
  - Cause: PR webhook arrived before any `github_installations` row existed.
    The code was fixed to upsert a minimal installation from PR payloads.
- `pull_request.synchronize` delivery after fix:
  - Delivery ID: `d74fc030-4780-11f1-8177-f75020ea4bce`
  - Head SHA: `826694bd947401b92b9e939c94f0cebf3387d4d1`
  - Result: processed successfully.
  - Analysis job:
    `job_pr_test-repo_1_826694bd947401b92b9e939c94f0cebf3387d4d1`
  - Job status: `succeeded`
  - Context version: `pr_context_v1`
  - Context complete: `true`
- Redelivery of the successful `synchronize` delivery:
  - GitHub redelivery API returned `202`.
  - ShipGuard counts after redelivery:
    - webhook events for delivery: `1`
    - analysis jobs for PR: `1`
    - PR contexts for PR: `1`

## Test Repository

- Repository: `your-username/ShipGuard-Agent`
- Pull request for `opened`: `#1`
- Pull request update for `synchronize`: `#1`

## Delivery Evidence

Record sanitized values only:

| Event | Delivery ID | PR | Head SHA Prefix | Expected Result | Actual Result |
|---|---|---:|---|---|---|
| `pull_request.opened` | `1a746390-477f-11f1-838b-1389fe728e96` | 1 | `6bfe122` | job succeeded, context stored | failed before PR installation fallback fix; delivery status `500` |
| `pull_request.synchronize` | `d74fc030-4780-11f1-8177-f75020ea4bce` | 1 | `826694bd9474` | new job/context stored | job `succeeded`, context `pr_context_v1`, complete `true` |
| redelivery | `d74fc030-4780-11f1-8177-f75020ea4bce` | 1 | `826694bd9474` | no duplicate event/job | GitHub redelivery `202`; event/job/context counts remained `1` |
| GitHub settings `ping` | `ec95ab9e-4776-11f1-9db2-78fd8784bafb` | n/a | n/a | real GitHub delivery accepted and processed | stored in `webhook_events`, processed `true` |
| signed smoke `ping` | `smoke-signed-20260504-0454` | n/a | n/a | signature accepted, duplicate delivery not duplicated | `201` on repeated requests; DB count `1`, processed `true` |

## Notes

- Do not paste webhook secret, private key, full access tokens, or full private
  URLs if they reveal credentials.
- Cloudflare tunnel is reachable and returns API JSON through the public URL.
- Signed webhook smoke confirms the current server webhook secret is active.
- Real GitHub `ping` confirms GitHub settings URL and webhook secret are active.
- GitHub App webhook config API returned `404`, so webhook URL and permissions
  could not be updated through the App credentials from the server.
- GitHub App PR E2E validation was executed against PR `#1`. The initial
  `opened` delivery exposed and drove a code fix; the post-fix `synchronize`
  delivery completed the queue and PR context ingestion path.
