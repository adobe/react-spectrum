# Issue triage digest: 2026-11-27

## At a glance

- 0 open issues discovered in either scope window; 0 analyzed and 0 team-authored issues skipped.
- No issue needs a triage recommendation in this run.
- No per-issue "Would have done" blocks are applicable because the candidate set is empty.

## Run notes

### Scope and discovery

Run cutoff: `2026-11-27T16:12:38Z`, from the supplied timestamp at second precision. Filename date is November 27 in the checkout's PST timezone. Previous issue digest cutoff: `2026-11-26T16:01:14Z`, read from `triage-issues-2026-11-26.md`.

Two `gh issue list --repo adobe/react-spectrum --state open` queries, each with a 100-result limit, returned no issues:

- Last 24 hours: `created:>=2026-11-26T16:12:38Z created:<=2026-11-27T16:12:38Z`.
- Since the last digest: `created:>=2026-11-26T16:01:14Z created:<=2026-11-27T16:12:38Z`.

An initial broader query starting at `2026-11-26T16:00:00Z` also returned no issues. An independent GET of `repos/adobe/react-spectrum/issues?state=open&sort=created&direction=desc&per_page=100` returned 100 issues/PRs, with newest creation time `2026-11-26T14:25:30Z` and oldest `2026-10-19T22:17:38Z`. Filtering out PRs and applying the since-last-digest window confirmed zero candidates. This page reaches before both windows, so no discovery pagination was needed.

No label exclusions or membership skips removed candidates. With no issues discovered, membership verification, duplicate searches, reproduction assessment and per-issue label proposals were not applicable. The repository label inventory was read using a paginated GET; no labels are proposed or missing.

### Synchronization and checkout

Verified the existing `/Users/darobins/dev/react-spectrum-triage` checkout on `triage_support`, an empty index, no in-progress merge and no existing target digest before synchronization. App status checks before synchronization and writing showed this as the only active triage session in the dedicated checkout. No checkout was created and no branch switched.

`git fetch origin` succeeded. The tracked-change check outside `.github/triage` was empty, and `git merge origin/main --no-edit` succeeded with "Already up to date." Main revision included in the branch: `aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2`. Pre-digest HEAD: `1b229f77d9f31fa48c17dd5012f44ae17510d0b1`. The pre-existing local `.github/triage/setup.md` adaptation remained unstaged.

One prior-digest read requested a range beyond EOF and failed; a corrected read of lines 60-87 recovered the scope cutoff. No required synchronization or GitHub discovery step failed.

### Boundary and commit bookkeeping

Dry run only: GitHub access used `gh issue list` and GET-only `gh api`. No comments, labels, closures, edits, assignments, notifications, gists, PR creation or other GitHub writes occurred. No issue-supplied URL was opened, and no issue, PR or reproduction code was executed.

The sole generated file is `.github/triage/tmp-digests/triage-issues-2026-11-27.md`. The commit procedure requires an empty index before staging and only this exact digest staged before committing, with message `chore: add issue triage digest 2026-11-27` and trailer `Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>`. The actual digest-only commit hash is verified and reported separately rather than embedded in its own contents. No push.
