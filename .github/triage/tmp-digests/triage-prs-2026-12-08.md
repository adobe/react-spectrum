# PR triage digest: 2026-12-08

## At a glance

- **0 eligible PRs analysed**; 1 new open PR excluded as a draft; 0 member PRs skipped.
- No review decisions or label changes are proposed.
- Creation-window triage does not reassess older PRs updated or marked ready during the window.

## Excluded draft

### [#11101](https://github.com/adobe/react-spectrum/pull/11101): Sheet slide-in and nested menu focus

**Decision:** Excluded because GitHub reports `draft: true`. No code, readiness, complexity, impact, merge-risk, API or duplicate assessment was performed.

#### Would have done

**Labels (proposed)**

- None. Drafts are outside the prescribed analysis scope; neither `ai-reviewed` nor a `merge-risk:` label is proposed.

**Maintainer next step**

- No action from this run. Any review after the author marks this PR ready is outside this creation-window run.

## Run notes

### Scope and discovery

Used the since-last-digest window from `2026-12-07T17:00:26Z`, the final discovery start recorded in [the previous digest](triage-prs-2026-12-07.md), through final discovery beginning `2026-12-08T17:44:37Z`. The digest date uses the checkout's PST timezone.

An initial `gh pr list` search used the slightly wider lower bound `2026-12-07T16:59:37Z` and returned only #11101. Two complete paginated GET reads of `repos/adobe/react-spectrum/pulls?state=open&per_page=100&sort=created&direction=desc`, beginning at `2026-12-08T17:44:21Z` and `2026-12-08T17:44:37Z`, each returned 145 open PRs across pages of 100 and 45. Both found only #11101 in the actual window, created at `2026-12-08T10:04:11Z`, authored by `felzab`, with `draft: true` and no labels.

The only candidate was excluded as a draft before substantive review. No eligible PR required member verification, diff/check/CLA inspection, linked-issue investigation, duplicate searching, or severity/API assessment. No member PR was analysed or given additional triage labels.

### Synchronization and safeguards

Verified the existing dedicated checkout `/Users/darobins/dev/react-spectrum-triage`, branch `triage_support`, empty Git index, absent target digest and no in-progress merge. App activity and process inspection showed no competing active triage run; app status was checked again before writing. No merge or index lock existed at the final pre-write check.

`git fetch origin` succeeded. The tracked-change check outside `.github/triage` was empty, so `git merge origin/main --no-edit` ran and returned "Already up to date." Synchronized main was `9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4`, verified as an ancestor of HEAD. No synchronization step was skipped and no merge conflict occurred.

Pre-digest HEAD was `c9d38ff071d99c3077cc6530dd0852480301621a`. The only pre-existing working-tree change was the local `.github/triage/setup.md` adaptation, left untouched and unstaged. Its pre-write blob hash was `a194d4c22c50544f28e10db1f99d70fd47c948de`.

### Read failures and recovery

An optional GET for `.github/CODEOWNERS` returned HTTP 404; the subsequent base64 decoder also failed on that error response. The chained label inventory query therefore did not execute. Neither ownership lookup nor label inventory was needed after the only candidate was excluded as a draft; no membership inference was made.

The first complete-inventory command failed locally because this `gh` version rejects combining `--slurp` with `--jq`; it made no inventory request. Retried successfully with supported per-page `--paginate --jq` formatting, then repeated the complete inventory for final discovery. These failures did not leave any required discovery or synchronization step incomplete.

The first pre-commit command stopped before staging because `git diff --no-index --check /dev/null <digest>` returned 1 for the new-file difference, without whitespace diagnostics. Read-only inspection confirmed HEAD and the empty index were unchanged. The commit retry uses `git diff --cached --check` after staging only the digest.

### Output and boundaries

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-prs-2026-12-08.md`. Only this exact file is to be staged after another empty-index check and committed as `chore: add PR triage digest 2026-12-08`, with the required Copilot co-author trailer. The resulting commit hash and single-file contents are verified separately after committing.

Dry run: GitHub access used only `gh pr list` and explicit `gh api --method GET` reads. No comments, labels, reviews, edits, closures, gists, assignments, notifications, PR creation or other GitHub writes occurred.

No PR code, branch, fork, patch, test, dependency or reproduction was fetched, checked out, applied, installed or executed. No contributor-supplied URL was opened. Main synchronization was the only fetch/merge; no branch switch, additional checkout or push occurred.
