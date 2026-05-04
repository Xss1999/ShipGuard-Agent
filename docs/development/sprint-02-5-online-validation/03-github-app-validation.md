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
- `GITHUB_APP_ID`: pending real numeric GitHub App ID. The initial deployment
  used a placeholder and must not be used for E2E.
- `GITHUB_WEBHOOK_SECRET`: pending confirmation against the GitHub App webhook
  settings. The value must match exactly and is not recorded here.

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

## Notes

- Do not paste webhook secret, private key, full access tokens, or full private
  URLs if they reveal credentials.
- Cloudflare tunnel is reachable and returns API JSON through the public URL.
- GitHub App E2E validation has not been executed yet because the real
  `GITHUB_APP_ID` and GitHub App webhook secret are still required.
