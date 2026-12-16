# Issue triage digest: 2026-12-17

## At a glance

- 1 newly created open issue since the previous digest; 0 eligible for analysis, 1 excluded by an existing non-component label.
- #11145 has `bug` as well as `Menu`, so the current selection rule excludes it.
- No defect, severity, complexity, readiness or regression assessment was made for the excluded issue.

### [#11145](https://github.com/adobe/react-spectrum/issues/11145): Submenu closes during diagonal pointer movement

**Decision:** Out of scope under the existing label rule; preserve its labels and do not perform substantive triage.

#### What matters

- The [issue metadata](https://github.com/adobe/react-spectrum/issues/11145) lists `bug` and `Menu`. `bug` is a non-component label, described by the repository as "Something isn't working"; scope permits only unlabelled issues or issues with component labels alone.
- This exclusion is not a conclusion about the reported submenu behaviour. The body, comments and reproduction links were not investigated.

#### Would have done

**Labels (proposed)**

- Additions: none, including no `ai-reviewed` for an unanalysed issue.
- Removals: none; preserve `bug` and `Menu`.

**Maintainer next step**

- No substantive action assessed in this run. Keep this issue outside the current untriaged-issue selection; its existing labels alone do not establish that the report is resolved.

## Run notes

### Scope and discovery

Digest date: `2026-12-17`, using the supplied Australian local date. Discovery cutoff: `2026-12-16T21:01:06Z`. The previous issue digest, `triage-issues-2026-12-16.md`, recorded cutoff `2026-12-15T18:48:51Z`; this run uses the since-last-digest option, including that boundary second.

- `gh issue list --repo adobe/react-spectrum --state open --search 'created:>=2026-12-15T18:48:51Z' --limit 200` returned only #11145.
- Paginated GET `repos/adobe/react-spectrum/issues?state=open&since=2026-12-15T18%3A48%3A51Z&sort=created&direction=desc&per_page=100`, filtering out PRs and creation times before the lower boundary, returned the same issue.
- GET `search/issues` with `repo:adobe/react-spectrum is:issue is:open created:2026-12-15T18:48:51Z..2026-12-16T21:01:06Z` confirmed 1 result and `incomplete_results: false`.

A final issue-metadata GET confirmed #11145 was open with `bug` and `Menu`, created `2026-12-16T11:50:10Z` and last updated `2026-12-16T19:42:29Z`. Repository label definitions were read through paginated GET. GitHub returned `author_association: NONE`; no team-membership conclusion is inferred from that value. Label selection excluded the only discovered issue before investigation, so no membership-permission lookup, duplicate search, source analysis or reproduction assessment was needed. No team-authored skip is claimed.

### Checkout and synchronization

Verified `/Users/darobins/dev/react-spectrum-triage` on `triage_support`, an empty index, no merge in progress, no index lock and an absent target digest. App-wide activity showed this as the only active triage session; other sessions sharing the checkout were idle. Process inspection identified no separate active triage command.

`git fetch origin` succeeded. The prescribed tracked-change check outside `.github/triage` was empty. `git merge origin/main --no-edit` succeeded without conflicts, merging `f3feb2dd06a0e78e1f44254b3020f3d4bb5347b0`. Pre-digest HEAD: `6e5865127f439069bc237c89dc2dfa541c385ae0`; `origin/main` was verified as its ancestor. Synchronization was not skipped.

The pre-existing local `.github/triage/setup.md` adaptation remains unchanged and unstaged. No other tracked changes were present before digest creation.

### Commit bookkeeping and boundaries

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-issues-2026-12-17.md`. Only this new digest is selected for `chore: add issue triage digest 2026-12-17`, with the required Copilot co-author trailer. The resulting commit hash and exact committed-file check are reported after commit rather than inserting a self-referential hash here.

Dry run: GitHub access used only allowed `gh issue list` and `gh api --method GET` reads. No GitHub writes, comments, label changes, gists, PR creation or pushes. No issue-supplied URLs were opened, and no issue/PR code, snippets or commands were executed. No tests, builds, formatters or dependency installations were run under the triage execution restrictions.

The excluded issue has a no-action **Would have done** block to honour the explicit requirement for every discovered issue. It contains no substantive analysis or label proposals.
