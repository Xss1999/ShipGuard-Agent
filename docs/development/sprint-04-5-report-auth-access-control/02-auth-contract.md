# Sprint 4.5 Auth Contract

## Web OAuth

- Start: `GET /auth/github/start?return_to=/reports/{report_id}`
- Callback: `GET /auth/github/callback`
- Logout: `POST /auth/logout`

OAuth start creates HttpOnly cookies for:

- `shipguard_oauth_state`
- `shipguard_oauth_verifier`
- `shipguard_oauth_return_to`

Callback verifies `state`, exchanges `code` with PKCE, fetches GitHub user
identity, clears temporary cookies, and writes `shipguard_session`.

## Session

`shipguard_session` is a signed cookie containing:

- `githubId`
- `login`
- `avatarUrl`
- `expiresAt`

It does not contain GitHub access tokens.

## Internal API Token

Sensitive API routes under `/api/v1/**` require:

```http
X-ShipGuard-Internal-Token: <redacted>
```

`POST /webhooks/github` is excluded and still relies on GitHub webhook
signature verification.

## Repo Membership

Web calls:

```http
POST /api/v1/authz/report-access
```

with:

```json
{
  "report_id": "report_...",
  "github_login": "octocat"
}
```

API resolves the report, repository, and installation, then checks GitHub:

```http
GET /repos/{owner}/{repo}/collaborators/{username}/permission
```

Allowed values are `read`, `triage`, `write`, `maintain`, and `admin`.
`none`, `404`, `403`, and `401` deny access.

