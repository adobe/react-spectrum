# Issue triage digest: 2026-12-04

## At a glance

- 0 new open issues discovered; 0 analysed and 0 team-authored issues skipped.
- No issues require triage in this run's creation window.
- Three older issues were updated, but updates alone do not bring them into scope.

## Run notes

### Scope and discovery

Run cutoff: `2026-12-04T16:36:05Z`, from the supplied timestamp. The preceding issue digest used `2026-12-03T16:14:10Z`.

Read-only discovery used `gh issue list --repo adobe/react-spectrum --state open` with a 100-result limit:

- Last 24 hours: `created:>=2026-12-03T16:36:05Z` returned no issues.
- Since the previous digest: `created:2026-12-03T16:14:10Z..2026-12-04T16:36:05Z` returned no issues.

A paginated GET of `repos/adobe/react-spectrum/issues?state=open&since=2026-12-03T16%3A14%3A10Z&sort=created&direction=desc&per_page=100`, excluding pull requests, independently returned three older updated issues and no creations in scope:

- [#11081](https://github.com/adobe/react-spectrum/issues/11081), created `2026-12-03T15:00:07Z`.
- [#11079](https://github.com/adobe/react-spectrum/issues/11079), created `2026-12-03T13:20:29Z`.
- [#5837](https://github.com/adobe/react-spectrum/issues/5837), created `2024-02-08T05:30:39Z`.

No discovery result was truncated. These older issues were not re-triaged. With no issues in scope, no membership investigation, duplicate search, source analysis, label proposal, or per-issue **Would have done** block was applicable. Repository labels were read through a paginated GET.

### Checkout and synchronization

Verified the existing dedicated checkout `/Users/darobins/dev/react-spectrum-triage` on `triage_support`, an empty index, no merge in progress, no other active triage session, and no existing target digest before synchronization.

`git fetch origin` succeeded. `git merge origin/main --no-edit` succeeded without conflicts, incorporating `31ed275a14724d0db4b26f4ff4b5c135c9a3d9af`. The resulting merge commit was `6dfcc55c0b490733ffaa6ae0bcb1f0976f683888`.

The pre-existing local modification to `.github/triage/setup.md` was preserved and left unstaged. The digest is the only file selected for the digest commit, using message `chore: add issue triage digest 2026-12-04` and the required Copilot co-author trailer.

### Boundaries

Dry run: GitHub access used only `gh issue list` and `gh api --method GET`. No GitHub writes, gists, PR creation, or push. No issue-supplied URLs were opened and no untrusted code was executed.
