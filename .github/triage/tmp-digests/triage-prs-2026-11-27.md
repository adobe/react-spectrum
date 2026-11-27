# PR triage digest: 2026-11-27

## At a glance

- 0 in-window open PRs; 0 analysed and 0 member PRs skipped.
- No new PRs need triage or proposed labels.
- Coverage is creation-based, as prescribed; older PR updates are outside this run.

## Run notes

### Scope and discovery

Window: the previous PR digest's final discovery cutoff, `2026-11-26T16:24:00Z`, through final discovery at `2026-11-27T16:15:19Z`. Using the previous cutoff preserves coverage between runs.

An initial `gh pr list --repo adobe/react-spectrum --state open --search 'created:>=2026-11-26T16:14:34Z' --limit 100` returned no PRs, including in the slightly wider 24-hour window. Two explicit GET scans of `repos/adobe/react-spectrum/pulls?state=open&sort=created&direction=desc&per_page=100`, with pagination, each enumerated all 137 open PRs in pages of 100 and 37. Neither contained a PR created since the previous cutoff.

No candidates required draft/bot/label exclusion, membership verification, diff analysis, API or duplicate checks, severity/risk assessment, or readiness decisions. There are no per-PR "Would have done" blocks because no PRs are in scope. Existing repository labels were retrieved by paginated GET; no labels are proposed.

### Boundaries and read failures

Dry run: GitHub access used only allowed `gh pr list` and explicit `gh api --method GET` calls. No GitHub writes, comments, labels, reviews, closures, edits, notifications, gists or PR creation occurred. No PR code, branch, patch, dependency, test, reproduction or contributor-supplied URL was fetched, checked out, applied, opened or executed. No push occurred.

An initial large instruction-file read exceeded the tool limit. Bounded reads recovered the instructions; two continuation reads requested lines beyond the ends of the prompt and previous digest, then corrected ranges recovered the required material. Required setup, synchronization and GitHub discovery succeeded.

### Synchronization and commit bookkeeping

Verified the dedicated checkout `/Users/darobins/dev/react-spectrum-triage` on `triage_support`, no merge in progress, no index lock, an empty index and an absent target digest. Process working-directory inspection and app activity checks found no other active triage run. App activity and branch/index/target guards were repeated immediately before writing. Today's issue digest exists, but its run is idle; that digest was not modified.

`git fetch origin` succeeded. There were no tracked changes outside `.github/triage`; `git merge origin/main --no-edit` returned "Already up to date." Synchronized `origin/main`: `aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2`. Pre-digest HEAD: `b2800e1d95d1f7ee2fc9d889d4ba18810b118b2d`. No merge conflict or skipped merge occurred.

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-prs-2026-11-27.md`.

Only this exact digest is to be staged after another empty-index check and committed as `chore: add PR triage digest 2026-11-27`, with the prescribed Copilot co-author trailer. The resulting hash and single-file commit contents are verified separately and reported in the final response to avoid a self-referential edit.

The pre-existing local `setup.md` adaptation remains untouched and unstaged; its pre-write blob hash is `a194d4c22c50544f28e10db1f99d70fd47c948de`. No branch switch, additional checkout or unrelated modification occurred.
