# Issue triage digest: 2026-12-11

## At a glance

- 2 in-window issues: 1 analysed, 1 verified team-authored issue skipped; no label exclusions.
- Table's initial sort announcement has supporting source evidence and an open fixing PR, #11124.
- Ready for source-level review, not a confirmed browser/screen-reader failure. No regression transition or supported workaround is established.

### [#11123](https://github.com/adobe/react-spectrum/issues/11123): Table announces initial sort without interaction

**Decision:** Ready for maintainer investigation; review the existing fix in [#11124](https://github.com/adobe/react-spectrum/pull/11124) while preserving announcements for real sort changes.

**Impact/severity:** Unknown. An extra assertive message could interrupt result announcements when a sorted table appears, but only jsdom DOM changes were observed; affected assistive-technology behaviour, task consequences and a practical supported workaround are not established.

**Complexity:** Low. The likely correction is local to the table announcement effect and focused coverage, with no new public API; delayed column availability and shared-hook consumers still need review.

#### What matters

- The [report](https://github.com/adobe/react-spectrum/issues/11123) says the live region receives the sort message "without any interaction" and explicitly states, "not with a screen reader." It supplies a complete inline case, observation steps, package versions and Windows 11; this is enough to start without demanding an external reproduction.
- [Main's announcement effect](https://github.com/adobe/react-spectrum/blob/8dbf0253bf4e3a4c0c6a90082f8633eed0b4dc2d/packages/react-aria/src/table/useTable.ts#L125-L143) depends on description text, including the resolved column name, despite its comment "Only announce after initial render." Updating that name can trigger an announcement without changing the sort descriptor.
- [#11124](https://github.com/adobe/react-spectrum/pull/11124) explicitly closes the issue and proposes descriptor-based announcement dependencies plus a test. It is open, not shipped; its reported failing-before/passing-after results were not independently executed.
- Closed [#2063](https://github.com/adobe/react-spectrum/issues/2063) sought missing sort announcements, not unwanted mount announcements. No likely duplicate or already-merged fix was found; the current code path alone does not establish a regression.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `Table`, `RAC`, `accessibility`, `waiting on maintainer`, `ai-reviewed`, for the shared table announcement defect and available fix.
- Maintainer-only recommendation: add `ready for review`; the inline case and source evidence are sufficient for initial review, with the browser/AT verification gap explicit.
- Removals: none. All proposed labels exist. Do not add `regression` without a known working release or `has workaround` without a supported solution.

**Maintainer next step**

1. Review #11124 against initial mount, actual sort-column/direction changes, unchanged-descriptor rerenders and renamed or asynchronously resolved column text. Preserve the table's initial accessible description and announcements on real sorting.
2. Verify in a maintainer-controlled browser and screen reader whether mounting a sorted table interrupts a result/count announcement. Record exact browser/AT versions and task impact; do not treat jsdom content as proof of speech or an essential-task blocker.
3. Check the shared hook's RSP and S2 consumers, StrictMode and delayed collection population. The fixing PR acknowledges that renaming the sorted column would no longer announce; confirm that behaviour is intended.
4. No author request blocks initial investigation. If a regression is subsequently claimed, request the last working and first failing versions and evidence for that transition.

## Team-authored issues skipped

- [#11118](https://github.com/adobe/react-spectrum/issues/11118): `dannify` has REST `author_association: MEMBER`; analysis and all label proposals skipped.

#### Would have done

**Labels (proposed):** None for #11118, including no `ai-reviewed` or `rsp-core`; verified team-authored issues are excluded.

**Maintainer next step:** None proposed by this run for #11118; membership skip only.

## Evidence and verification

### #11123: Source support and verification limits

[RAC's table collection](https://github.com/adobe/react-spectrum/blob/8dbf0253bf4e3a4c0c6a90082f8633eed0b4dc2d/packages/react-aria-components/src/Table.tsx#L140-L147) starts with empty columns, [populates them on commit](https://github.com/adobe/react-spectrum/blob/8dbf0253bf4e3a4c0c6a90082f8633eed0b4dc2d/packages/react-aria-components/src/Table.tsx#L186-L249), and passes the collection through [CollectionBuilder](https://github.com/adobe/react-spectrum/blob/8dbf0253bf4e3a4c0c6a90082f8633eed0b4dc2d/packages/react-aria-components/src/Table.tsx#L649-L665) to [useTable](https://github.com/adobe/react-spectrum/blob/8dbf0253bf4e3a4c0c6a90082f8633eed0b4dc2d/packages/react-aria-components/src/Table.tsx#L698-L744). The description can therefore change as column text becomes available. [useUpdateEffect](https://github.com/adobe/react-spectrum/blob/8dbf0253bf4e3a4c0c6a90082f8633eed0b4dc2d/packages/react-aria/src/utils/useUpdateEffect.ts#L17-L40) skips the initial effect but runs on subsequent dependency changes. This supports the proposed mechanism; exact render timing was not reproduced.

The [documented sorting API](https://github.com/adobe/react-spectrum/blob/8dbf0253bf4e3a4c0c6a90082f8633eed0b4dc2d/packages/dev/s2-docs/pages/react-aria/Table.mdx#L519-L568) deliberately starts with a sort descriptor. No documented announcement-suppression prop or safe existing-API workaround was established. Do not remove sort metadata, mute the shared live region, or delay rendering as a workaround. Main's [sorting test](https://github.com/adobe/react-spectrum/blob/8dbf0253bf4e3a4c0c6a90082f8633eed0b4dc2d/packages/react-aria-components/test/Table.test.js#L1254-L1274) checks header state and the sort callback, not initial live-region silence.

Reported environment: RAC 1.22.1, hook package 3.53.1, React 19.3.1, Windows 11, jsdom. No browser, screen reader or known working release was supplied. The inline reproduction was read, never executed; there was no external reproduction to inspect. The report's approximate 250 ms observation is not independently verified. Source inspection confirms an assertive announcement with a 500 ms lifetime, not a guaranteed onset time.

### #11123: Related work, not duplicates

[#2063's maintainer comment](https://github.com/adobe/react-spectrum/issues/2063#issuecomment-884355298) requested a live announcer "for when sorting changes"; [#2137](https://github.com/adobe/react-spectrum/pull/2137) describes that earlier accessibility implementation. Suppressing all sorting speech would defeat that requirement. Closed, unmerged [#2742](https://github.com/adobe/react-spectrum/pull/2742) concerns sorting on a column absent from the table, not a mounted column resolving its text. Open [#10996](https://github.com/adobe/react-spectrum/pull/10996) changes sortable header roles in starters, not the shared mount-announcement effect.

The #11124 description and comments were read, along with its file list, not a full PR/CI review. Its author reports a focused test failing before and passing after, also reports 77 failures unchanged on their baseline, and explicitly did not test with a screen reader. These are attributed claims, not validation performed here. The only PR comment read requests CLA signature; separate PR readiness/CLA handling is not an author blocker on this issue. PR head at read time: `add004f0fd202fe8167ce243ba0ba738c9a7616c`.

## Run notes

### Scope and discovery

Digest date: checkout-local `2026-12-11`, PST (UTC-08:00). Discovery cutoff: `2026-12-11T16:17:04Z`. Previous issue digest cutoff: `2026-12-09T18:01:58.234Z`; this run conservatively includes that boundary second.

- `gh issue list --repo adobe/react-spectrum --state open --search 'created:2026-12-09T18:01:58Z..2026-12-11T16:17:04Z' --limit 100` returned #11123 and #11118.
- Paginated GET `repos/adobe/react-spectrum/issues?state=open&since=2026-12-09T18%3A01%3A58Z&sort=created&direction=desc&per_page=100`, excluding PRs and filtering creation timestamps through the cutoff, returned the same two issues.
- The last-24-hours GET search, `repo:adobe/react-spectrum is:issue is:open created:2026-12-10T16:17:04Z..2026-12-11T16:17:04Z`, returned only #11123, `incomplete_results: false`. #11118 remains included by the since-last-digest window. Older issues updated in the interval, including #11112, are not newly eligible.

Both discovered issues were still open, unlabelled and without comments at the final eligibility check. Membership was checked before investigation: #11118's author association is `MEMBER`, so no body or comments were investigated. #11123's association is `NONE`; no standard CODEOWNERS file exists on main. Its optional collaborator-permission GET returned HTTP 403, "Must have push access to view collaborator permission." Team membership therefore remains unverified, not disproved; normal triage applies.

### Search and access coverage

Paginated GET retrieved repository labels; every proposed label exists. Repository-scoped GET `search/issues` covered open/closed issues and PRs for `"sort" "announce"` (35 results), `"sortDescription"` (4), and `"11123"` (2). All responses reported `incomplete_results: false`, below the 100-result page size. Relevant candidate bodies/discussions were read for #2063, #2137, #2742, #10996 and #11124. Indexed search is not proof of an exhaustive duplicate census.

The first optional `.github/CODEOWNERS` `git show` failed because the path does not exist; a subsequent main-tree listing confirmed no CODEOWNERS at root, `.github` or `docs`. A last-24-hours `gh issue list` stalled and was stopped; the GET search above completed the same cross-check. The chained permission check had not run when that command was stopped; its separate GET then returned the documented 403. No required discovery or membership step was silently omitted.

### Checkout and synchronization

Verified `/Users/darobins/dev/react-spectrum-triage` on `triage_support`, no merge state, an empty index and an absent target digest. App-wide activity checks before synchronization and before writing identified this as the only active triage session; no concurrent triage process was identified.

`git fetch origin` succeeded. The prescribed tracked-change check outside `.github/triage` was empty. `git merge origin/main --no-edit` succeeded without conflicts, incorporating `8dbf0253bf4e3a4c0c6a90082f8633eed0b4dc2d`; pre-digest HEAD is `9161bdb8aa1bf71574ab0b829b3f8de0c3ec41a0`. The existing local `.github/triage/setup.md` adaptation remains unstaged and unchanged by this run. All source/docs/test evidence came from `git show origin/main:<path>`.

### Commit bookkeeping and boundaries

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-issues-2026-12-11.md`. Only this new file is selected for `chore: add issue triage digest 2026-12-11`, with the required Copilot co-author trailer. The resulting commit hash and exact committed-file check are reported after commit rather than inserting a self-referential hash here.

Dry run: GitHub access used only allowed `gh issue list/view`, `gh pr view` and `gh api --method GET` reads. No GitHub writes, gists, PR creation or pushes. No issue/PR-supplied code, commands, URLs or reproductions were executed or opened; no tests, builds, dependency installation or browser execution were performed. Recommendations are proposals, not notifications or completed actions.

The user explicitly requested a "Would have done" block for every issue. The otherwise one-line team skip retains a minimal no-action block solely to satisfy that requirement, without analysing the issue or proposing labels.
