# PR triage digest: 2026-11-29

## At a glance

- 0 in-window open PRs; 0 analysed; 0 member PRs skipped.
- No new PR requires a triage recommendation in this creation-based window.
- Older updated PRs and PRs already closed are outside this run's scope.

## Run notes

### Scope and discovery

Window: previous PR digest cutoff `2026-11-28T16:14:29Z` through final discovery `2026-11-29T16:11:50Z`. Using the previous cutoff preserves coverage between runs.

`gh pr list --repo adobe/react-spectrum --state open --search 'created:>=2026-11-28T16:14:29Z' --limit 100 --json number,title,url,author,isDraft,createdAt,labels` returned an empty array.

Two explicit paginated GET scans of `repos/adobe/react-spectrum/pulls?state=open&sort=created&direction=desc&per_page=100` also found no in-window PRs. The final scan covered all 140 open PRs in pages of 100 and 40. There were no candidates requiring membership checks, diff/issue/CLA analysis, duplicate searches, label proposals or per-PR "Would have done" blocks.

### Synchronization and commit bookkeeping

Verified `/Users/darobins/dev/react-spectrum-triage` on `triage_support`, an empty index, no in-progress merge and an absent target digest. App activity checks before synchronization and before writing found only this triage run busy; other issue/PR triage sessions were idle. Process inspection found no competing triage process.

`git fetch origin` succeeded. With no tracked changes outside `.github/triage`, `git merge origin/main --no-edit` returned "Already up to date." Synchronized `origin/main`: `aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2`. Pre-digest HEAD: `81681ac7d8b415fee7b56bd3f90ff2830471e0fc`. No merge conflict or skipped merge occurred.

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-prs-2026-11-29.md`.

Only this exact digest is to be staged after another empty-index check and committed as `chore: add PR triage digest 2026-11-29` with the prescribed Copilot co-author trailer. The resulting hash and single-file commit contents are verified separately and reported in the final response, avoiding a self-referential edit.

The existing local `setup.md` adaptation remains untouched and unstaged; its pre-write blob hash is `a194d4c22c50544f28e10db1f99d70fd47c948de`. Today's existing issue digest and all other files remain untouched.

### Read failure and recovery

The initial full instruction read exceeded the tool's size limit; bounded range reads recovered the complete rules. An optional final-discovery formatting attempt failed because this installed `gh` does not support combining `--slurp` with `--jq`. Retrying with supported per-page `--jq` succeeded and supplied the page counts and empty candidate arrays above. No required step remains failed.

### Boundaries

Dry run: GitHub access used only `gh pr list` and explicit `gh api --method GET`. No GitHub writes, comments, labels, reviews, closures, edits, notifications, gists or PR creation occurred. No PR branch, patch, code, dependency, test, reproduction or contributor-supplied URL was fetched, checked out, applied, opened or executed. No branch switch, additional checkout, unrelated modification or push occurred.
