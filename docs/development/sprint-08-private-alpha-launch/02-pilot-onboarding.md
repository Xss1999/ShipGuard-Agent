# Pilot Onboarding Guide

## Who This Is For

Private Alpha is intended for friendly teams using GitHub PR review as a normal
engineering workflow. The product is decision support for reviewers; it does not
approve, comment on, modify, merge, or block PRs by itself.

## Install Flow

1. Open the ShipGuard GitHub App installation URL.
2. Select the pilot repository.
3. Confirm permissions:
   - Pull requests: read
   - Checks: read/write
   - Commit statuses: read
   - Metadata: read
   - Contents: read
4. Create or update a PR in the pilot repository.
5. Wait for the `ShipGuard Review` GitHub Check.
6. Open the Check details link and sign in with GitHub when prompted.

## Recommended Pilot PRs

Run at least three PRs during the first pilot week:

1. Low-risk docs or text-only PR.
2. Source-code PR with no related tests.
3. Migration or high-risk config PR that should trigger a rule.

## How To Read A Report

- Start with recommendation:
  - `safe_to_merge`: no obvious blocker found.
  - `merge_with_caution`: reviewer should inspect the highlighted risk.
  - `needs_fix`: ShipGuard found an actionable issue before merge.
  - `blocker`: ShipGuard believes merge should stop until reviewed/fixed.
- Check the `head_sha` and confirm it matches the current PR commit.
- Review findings and source file references.
- Review missing test suggestions.
- Treat the report as evidence, not as an automatic approval.

## Pilot Support Notes

- If the report URL asks for GitHub login, use a GitHub account with access to
  the repository.
- If access is denied, confirm the user has at least read access to the repo.
- If the Check is missing, trigger a PR synchronize by pushing a small commit or
  use manual rerun from an existing report.
