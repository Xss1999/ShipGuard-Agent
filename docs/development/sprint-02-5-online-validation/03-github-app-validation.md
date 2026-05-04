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
  - Installation account: `Xss1999`
  - Installation repository selection: `selected`
  - Installed repository: `Xss1999/ShipGuard-Agent`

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
updated installation for `Xss1999/ShipGuard-Agent`.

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

The existing installation for `Xss1999` still reports the old granted
permissions:

```json
{"contents":"write","metadata":"read"}
```

Calling `GET /repos/Xss1999/ShipGuard-Agent/pulls` with the installation token
returned `403 Resource not accessible by integration` and GitHub's accepted
permissions header indicated `pull_requests=read` is required. This means the
App registration has been updated, but the installation still needs to approve
the new permissions before PR E2E can run.

## Test Repository

- Repository: pending
- Pull request for `opened`: pending
- Pull request update for `synchronize`: pending

## Delivery Evidence

Record sanitized values only:

| Event | Delivery ID | PR | Head SHA Prefix | Expected Result | Actual Result |
|---|---|---:|---|---|---|
| `pull_request.opened` | pending | pending | pending | job succeeded, context stored | pending |
| `pull_request.synchronize` | pending | pending | pending | new job, old non-terminal job cancelled | pending |
| redelivery | pending | pending | pending | no duplicate event/job | pending |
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
- GitHub App PR E2E validation has not been executed yet because the GitHub App
  settings must first be updated with the permissions/events above and a test
  repository PR event must be triggered.
