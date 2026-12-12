# CLA workflow and the pull_request_target policy

`.github/workflows/cla.yml` runs on `pull_request_target`, because the CLA bot
must comment on pull requests and commit signatures to the `cla-signatures`
branch. A fork PR's `pull_request` token is read-only, so it can't do that.

Since 2 December 2026 GitHub blocks `pull_request_target` on public
repositories by default. The run then fails with "GitHub restricts
`pull_request_target` on public repositories by default". To allow it, the
repository needs an Actions event policy scoped to this one workflow file.

## Set up the policy (one time, repository admin)

In the web UI:

1. Repository **Settings** > **Actions** > **Policies** > **New policy**.
2. Name: `Allow CLA workflow`. Enforcement: **Active**.
3. Target: workflow path `.github/workflows/cla.yml` only.
4. **Restrict events**: allow `pull_request_target` and `issue_comment`
   (the workflow also runs on "recheck" / signing comments).
5. Save. Then comment `recheck` on an open PR to re-run the check.

Or with the GitHub CLI (needs a token with repository Administration write):

```sh
gh api -X POST repos/ahmadsoliman/PlayChessBooks/actions/policies --input - <<'JSON'
{
  "name": "Allow CLA workflow",
  "enforcement": "active",
  "conditions": {
    "workflow_path": { "include": [".github/workflows/cla.yml"], "exclude": [] }
  },
  "rules": [
    {
      "type": "restrict_action_events",
      "parameters": { "allowed_events": ["pull_request_target", "issue_comment"] }
    }
  ]
}
JSON
```

Only `cla.yml` gets the exception. Every other workflow keeps the default
block, so a new `pull_request_target` workflow can't run until someone adds it
to a policy on purpose.

## Rules for cla.yml

- Never check out, build or run the pull request's code in it.
- Keep the action pinned to a full commit SHA.
