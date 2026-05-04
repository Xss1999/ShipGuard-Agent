# Sprint 2.5 GitHub App Validation

## Webhook Target

- Tunnel provider: cloudflared quick tunnel
- Container: `shipguard_cloudflared`
- Target service: `http://shipguard_api:3001`
- Webhook path: `/webhooks/github`
- GitHub App webhook URL: pending tunnel URL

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
- GitHub App E2E validation was not executed because the server deployment step
  is blocked by unavailable non-interactive SSH authentication.
