# Issue triage digest: 2026-12-16

## At a glance

- 1 newly created open issue since the previous digest; 0 eligible for analysis, 1 excluded by an existing non-component label.
- #11137 already has `internationalization`, so the current selection rule excludes it.
- No defect, severity, readiness or regression assessment was made for the excluded issue.

### [#11137](https://github.com/adobe/react-spectrum/issues/11137): Japanese calendar Meiji-era start date

**Decision:** Out of scope under the existing label rule; preserve its labels and do not perform substantive triage.

#### What matters

- The [issue metadata](https://github.com/adobe/react-spectrum/issues/11137) lists `internationalization`, a topic label rather than a component label. Scope permits only unlabelled issues or issues with component labels alone.
- This is a selection exclusion, not a conclusion about the reported calendar behaviour. The body, comments and reproduction links were not investigated.

#### Would have done

**Labels (proposed)**

- Additions: none, including no `ai-reviewed` for an unanalysed issue.
- Removals: none; preserve `internationalization`.

**Maintainer next step**

- No substantive action assessed in this run. Keep this issue outside the current untriaged-issue selection; its existing label alone does not establish that the report is resolved.

## Run notes

### Scope and discovery

Digest date: `2026-12-16`, using the checkout's Australian local date. The UTC discovery cutoff is `2026-12-15T18:48:51Z`. The previous issue digest, `triage-issues-2026-12-15.md`, recorded cutoff `2026-12-15T08:13:26Z`; this run uses the since-last-digest option and includes that boundary second.

- `gh issue list --repo adobe/react-spectrum --state open --search 'created:>=2026-12-15T08:13:26Z' --limit 200` returned only #11137.
- Paginated GET `repos/adobe/react-spectrum/issues?state=open&since=2026-12-15T08%3A13%3A26Z&sort=created&direction=desc&per_page=100`, filtering out PRs and restricting creation times to the discovery window, returned the same issue.
- GET `search/issues` with `repo:adobe/react-spectrum is:issue is:open created:2026-12-15T08:13:26Z..2026-12-15T18:48:51Z` confirmed 1 result and `incomplete_results: false`. An initial search used an upper bound of `18:50:00Z`; the subsequent exact-cutoff search supersedes it and returned the same result.

The final issue-metadata GET confirmed #11137 was open with only `internationalization`, created `2026-12-15T11:22:39Z` and last updated `2026-12-15T16:27:43Z`. GitHub returned `author_association: NONE`; no team-membership conclusion is inferred from that value. Because label selection excluded the only discovered issue before investigation, no membership-permission lookup, duplicate search, source analysis or reproduction assessment was needed. No team-authored skip is claimed.

### Checkout and synchronization

Verified `/Users/darobins/dev/react-spectrum-triage` on `triage_support`, an empty index, no merge in progress and an absent target digest. App-wide activity checks before synchronization and before writing identified this as the only active triage session; process inspection found no separate active triage command. A further pre-write check confirmed no index lock and unchanged checkout state.

`git fetch origin` succeeded. The prescribed tracked-change check outside `.github/triage` was empty. `git merge origin/main --no-edit` succeeded with "Already up to date"; `origin/main` is `399190c7f6bfd486764b99e721b680a78d62c49d`, verified as an ancestor of HEAD. Pre-digest HEAD: `1ead6e4410e53c6086342c2451fefd20e1a12fb1`. No merge conflict or skipped synchronization occurred.

The pre-existing local `.github/triage/setup.md` adaptation remains unchanged and unstaged. No other tracked changes were present.

### Commit bookkeeping and boundaries

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-issues-2026-12-16.md`. Only this new digest is selected for `chore: add issue triage digest 2026-12-16`, with the required Copilot co-author trailer. The resulting commit hash and exact committed-file check are reported after commit rather than inserting a self-referential hash here.

Dry run: GitHub access used only allowed `gh issue list` and `gh api --method GET` reads. No GitHub writes, comments, label changes, gists, PR creation or pushes. No issue-supplied URLs were opened, and no issue/PR code, snippets or commands were executed. No tests, builds, formatters or dependency installations were run under the triage execution restrictions.

The excluded issue has a no-action **Would have done** block to honour the explicit requirement for every discovered issue. It contains no substantive analysis or label proposals.
