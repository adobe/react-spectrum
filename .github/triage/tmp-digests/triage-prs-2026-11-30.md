# PR triage digest: 2026-11-30

## At a glance

- 6 in-window open PRs: 3 analysed, 3 member PRs skipped.
- `mergeProps` needs a scope decision; ListBox separators need API review; the Escape fix is ready for substantive shared-hook review.
- Assessment is read-only reasoning, not execution. All three analysed PRs exceed low complexity, so no full red-flag review was performed.

### [#11054](https://github.com/adobe/react-spectrum/pull/11054): Server-compatible direct mergeProps import

**Decision:** Needs a maintainer scope decision before being marked ready; retain this open replacement for the already-closed identical PR.

**Complexity:** Medium. Extracts a shared ID registry without intentionally changing its algorithm and adds a Jest project across seven files.

**Impact/severity:** Medium. Server-component users cannot import the utility without a client boundary; that boundary is an available but architecturally costly workaround.

**Merge risk:** Medium. Shared ID registration and global test discovery need review; reported build validation was not independently executed.

#### What matters

- [The diff](https://github.com/adobe/react-spectrum/pull/11054/files) moves `mergeIds` and its registry out of `useId`, preserving the old re-exports. It targets `react-aria/mergeProps`, not the package barrel or a general server-compatible hooks surface.
- [The unresolved maintainer question](https://github.com/adobe/react-spectrum/issues/6592#issuecomment-2291363636) asks why server components need client-oriented merging rather than object spreading and `clsx`. The author supplies a UI-library consistency use case, but no subsequent maintainer acceptance of that scope is recorded.
- [#10888](https://github.com/adobe/react-spectrum/pull/10888) is the same author's identical-head predecessor, closed without merge minutes before this PR opened. Both now have signed CLA checks; there is no competing implementation to prefer or additional PR to close.
- New tests cover the React server entry point and rendered label/input association. **Needs security review** of the added `jest.rsc.config.js` and root Jest project wiring, which change test execution configuration; this is a precaution, not a vulnerability finding.

#### Would have done

**Labels (proposed)**

- Bot-eligible addition `ai-reviewed`: this revision has been triaged, with verification limits recorded.
- Bot-eligible addition `merge-risk: medium`: shared registry extraction and new test-runner configuration.
- Bot-eligible addition `needs decision`: should the direct utility import support server components despite the unresolved server-use-case question?
- No removals. All proposed labels exist.

**Maintainer next step**

1. Resolve the scope question raised by devongovett, using the author's downstream UI-library use case; no notification or assignment is implied.
2. Review single-registry behaviour, retained import compatibility and the new Jest project, including whether the React 19 server test actually runs in CI.
3. Keep #11054 as the active submission and leave #10888 closed. Do not mark ready solely because checks are green.

### [#11052](https://github.com/adobe/react-spectrum/pull/11052): Presentational separators within ListBox

**Decision:** Ready for substantive API review; the context-based direction matches maintainer guidance, with accessibility validation limits still explicit.

**Complexity:** High. Adds public `SeparatorProps.role` and changes ListBox child semantics across component and shared Autocomplete tests.

**Impact/severity:** Unknown. Invalid owned-child semantics and an axe violation are reported for ListBox, Select and ComboBox separators, but actual assistive-technology task failure and a supported equivalent workaround are not established.

**Merge risk:** Medium. Context changes the default role inside ListBox and can affect role-based selectors; no real screen-reader verification is supplied.

#### What matters

- [The diff](https://github.com/adobe/react-spectrum/pull/11052/files) adds `role?: 'separator' | 'presentation'` and supplies `role: 'presentation'` through ListBox context. Presentation removes `aria-orientation`; standalone and Menu defaults are intended to remain unchanged.
- [Maintainer direction](https://github.com/adobe/react-spectrum/issues/11045#issuecomment-7264810482) permits changing the role through context but specifically preserves the default. The diff follows that distinction rather than treating test stories as the specification.
- A rendered ListBox regression asserts two options and a presentational divider; Separator tests cover context, horizontal and vertical variants. The author's Chromium axe result is reported evidence, not independently reproduced; VoiceOver/NVDA, RTL and high contrast were not tested.
- This intentionally changes ListBox DOM/ARIA output and introduces public API, even though no existing prop is removed. Consumers querying `[role="separator"]` inside ListBox need compatibility consideration.

#### Would have done

**Labels (proposed)**

- Bot-eligible addition `ai-reviewed`: API and duplicate triage completed for this revision.
- Bot-eligible addition `merge-risk: medium`: changed ListBox semantics, public API and remaining accessibility verification.
- Addition `needs API review`: assess the new public role union and contextual default.
- Maintainer-only recommendation `ready for review`: the issue has direction, tests and verification instructions; API assessment is the substantive next review.
- Preserve `ListBox`, `RAC` and `Separator`; no removals. All proposed labels exist.

**Maintainer next step**

1. Review whether the public role prop and explicit caller overrides are the intended API, including compatibility for role-based consumers.
2. Confirm ListBox/Select/ComboBox accessibility-tree behaviour and Menu/standalone defaults, ideally with a real screen reader.
3. Review the class-based divider assertions without treating their successful presence checks as accessibility validation.

### [#11053](https://github.com/adobe/react-spectrum/pull/11053): Let unhandled Escape reach enclosing dialogs

**Decision:** Ready for substantive shared-hook review; the small implementation is not a low-complexity review because it changes core collection keyboard behaviour.

**Complexity:** High. Changes shared selection-hook behaviour used by Table/Grid, GridList and Tree, with RAC integration tests.

**Impact/severity:** Medium. Escape cannot dismiss a dialog from a required-selection collection, degrading keyboard dismissal; the issue documents the supported `escapeKeyBehavior="none"` workaround.

**Merge risk:** Medium. A shared Escape ownership change needs review across callers; tests were read, not executed, and the author did not manually verify browser behaviour.

#### What matters

- [The one-line source change](https://github.com/adobe/react-spectrum/pull/11053/files) checks `!manager.disallowEmptySelection` as well as the existing option before consuming Escape. It leaves the option in place for callers that intentionally set it separately.
- [The linked issue](https://github.com/adobe/react-spectrum/issues/11047) explains the no-op selection clear and swallowed key. New tests exercise Table-in-Dialog dismissal and GridList propagation while preserving selection.
- No new public prop, export or DOM structure is introduced, but Escape now reaches ancestor handlers when state prevents clearing. Existing default `escapeKeyBehavior` remains unchanged.
- The author reports local baseline failures and no manual browser run; GitHub reports successful CI, including browser and unit jobs. Those statuses do not independently establish that each relevant interaction executed.

#### Would have done

**Labels (proposed)**

- Bot-eligible addition `ai-reviewed`: this revision's shared-hook behaviour and duplicates were assessed.
- Bot-eligible addition `merge-risk: medium`: keyboard propagation changes across collection consumers.
- Maintainer-only recommendation `ready for review`: problem, tests, verification instructions and current CI support substantive review.
- No `small review`: shared core behaviour is high complexity under this rubric. No removals; all proposed labels exist.

**Maintainer next step**

1. Review Escape ownership across callers, including existing explicit `disallowEmptySelection` options and both selection behaviours.
2. Confirm the new integration cases and browser interaction on the supported environment; no additional author blocker is established by the reported local baseline failures alone.

## Member PRs skipped

- [#11051](https://github.com/adobe/react-spectrum/pull/11051): author `snowystinger`, GitHub `author_association=MEMBER`; `rsp-core` proposed; analysis skipped (member PR).
- [#11050](https://github.com/adobe/react-spectrum/pull/11050): author `snowystinger`, GitHub `author_association=MEMBER`; `rsp-core` proposed; analysis skipped (member PR).
- [#11049](https://github.com/adobe/react-spectrum/pull/11049): author `snowystinger`, GitHub `author_association=MEMBER`; `rsp-core` proposed; analysis skipped (member PR).

## Evidence and verification

### #11054: Import boundary, tests and replacement

On synchronized main, `mergeProps.ts` imports `mergeIds` from `useId.ts`; the latter imports `SSRProvider`, whose module initializes React contexts. The extraction plausibly removes that runtime dependency for the direct entry point. The RSC test requires the public import under `react-server`, asserts that `createContext` and DOM globals are absent, and checks merged output; it skips React versions below 19.

The client test renders a real label/input pair after an ID override, addressing the risk of accidentally creating separate registries. It is not a substitute for inspecting built CJS/ESM entry points. Those build results are author claims; no PR code was executed.

All comments on [#6592](https://github.com/adobe/react-spectrum/issues/6592) were read. They include an initial favourable response, questions about barrel versus direct imports, the later scope challenge, and the downstream-library use case. StackBlitz reproductions were provided but not inspected. A client boundary is the reported workaround; object spreading plus class merging is a maintainer-suggested alternative for simple server-only props, not a verified equivalent for every downstream library.

The old and new PRs have exactly the same head and seven-file diff. #10888 closed at `2026-11-30T08:17:23Z`, was not merged, and both CLA checks now succeed. Its old CLA request is no longer an outstanding blocker. No closure action remains necessary.

### #11052: Related Separator fix is not a duplicate

[#10894](https://github.com/adobe/react-spectrum/issues/10894) concerns a redundant explicit role on the default native `<hr>`; [#10946](https://github.com/adobe/react-spectrum/pull/10946) is its merged fix. Main already resolves `elementType = 'hr'` before calling `useSeparator`, but ListBox still supplies a `div`, so that fix does not address the disallowed separator role within a listbox.

All comments on #11045 were read. The new ListBox assertion would fail against main's separator role by inspection. Updated Autocomplete tests locate presentational dividers by class while retaining role queries for Menu; this is expected test adaptation, not proof of screen-reader behaviour. The issue's axe severity word "critical" does not establish critical user impact under the provisional rubric.

### #11053: Workaround, related propagation fix and regression limits

Main's Escape handler consumes the event after `manager.clearSelection()` without checking the manager's empty-selection constraint. The new guard plausibly allows the event to propagate instead. The Table test focuses a rendered data row and checks dialog removal; the GridList test checks parent receipt of Escape and retained selection.

The issue's supported workaround is `<Table disallowEmptySelection escapeKeyBehavior="none" ...>`. The option is present on main, and its addition to collections is documented in the [RAC 1.8 release notes](https://github.com/adobe/react-spectrum/blob/main/packages/dev/s2-docs/pages/react-aria/releases/v1-8-0.mdx). It avoids the affected key-clearing path without relying on timing or private APIs.

[#10804](https://github.com/adobe/react-spectrum/pull/10804) also restores Escape propagation, but fixes `useGridListItem` swallowing child-link events in NavigationTree; this PR fixes `useSelectableCollection` consuming an un-clearable selection. Different interception points and scenarios mean neither replaces the other.

All comments on #11047 were read; only the author's fix announcement is present. The issue reports RAC 1.22.1, react-aria 3.53.1 and React 19.2.8 on Chrome/macOS. No known-working earlier version is supplied.

### Assessment limits

All three current revisions have successful Adobe CLA checks and no reported failing GitHub checks. No proposed `regression` labels: an added failing-before/passing-after test demonstrates a bug fix, not a historical transition from a known-working released version. No full low-complexity red-flag review, local tests, builds or reproductions were performed.

## Run notes

### Scope and discovery

Creation window: previous PR digest cutoff `2026-11-29T16:11:50Z` through final discovery `2026-11-30T17:37:02Z`. Extending from the previous cutoff avoids a gap between daily runs.

`gh pr list --repo adobe/react-spectrum --state open --search 'created:>=2026-11-29T16:11:50Z' --limit 100 --json number,title,url,author,isDraft,createdAt,labels` found six candidates. Initial and final explicit GET scans of `repos/adobe/react-spectrum/pulls?state=open&sort=created&direction=desc&per_page=100` covered all 145 open PRs in pages of 100 and 45, finding the same six. None was draft, bot-authored or already `ai-reviewed`; #11049 was skipped as a verified member PR without further release-content analysis.

Membership was checked before diffs, issues or checks. The three non-member candidates have `author_association=NONE`; no CODEOWNERS file or dedicated core-contributor list was found in the checkout. The collaborator-permission GET for `gavroman` returned HTTP 403, "Must have push access to view collaborator permission." That access restriction also prevents using this route to verify the remaining authors, so membership remains unverified and normal triage was used.

Duplicate discovery used `gh search prs` for issue numbers 6592, 11047 and 11045 and behaviour/file identifiers including `mergeProps server`, `mergeIds`, `Escape disallowEmptySelection`, `Escape selection`, `useSelectableCollection`, `ListBox Separator` and `separator`; issue searches included matching compound terms and broader `mergeProps`, `Escape` and `separator` queries. Broad searches were bounded at 30 results and are not an exhaustive historical file search. The strongest matches were inspected as recorded above; no additional confirmed duplicate was found.

### Synchronization and source revisions

Verified the dedicated checkout `/Users/darobins/dev/react-spectrum-triage` on `triage_support`, an empty index, no merge in progress and an absent target digest. App status before synchronization and before writing showed only this run active; process inspection found no competing triage command.

`git fetch origin` succeeded; with no tracked modifications outside `.github/triage`, `git merge origin/main --no-edit` returned "Already up to date." Synchronized main: `aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2`. Pre-digest HEAD: `18d4743dd39558e574ac197a18b232aeeac7f148`. No merge was skipped and no conflict occurred.

Analysed heads, confirmed unchanged in final discovery:

- #11054: `f80925cd4192edf45496e668e2aa2f7c742e1092`; identical to closed #10888.
- #11053: `f8f40ce8b6149004b9de197f46d5ceb2cfbd4a03`.
- #11052: `ac3f7d8a54039742d5d07c72b6b23000d81d767d`.

### Access, output and commit bookkeeping

The initial whole-file instruction read exceeded the view limit; bounded range reads recovered the complete instructions. A large PR read was repeated with compact check output to recover its full diff; a large search response was read from the tool's saved output. The unavailable collaborator-permission lookup is the access limitation described above, not a successful membership check.

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-prs-2026-11-30.md`. Only this exact file is to be staged after another empty-index check and committed as `chore: add PR triage digest 2026-11-30`, with the required Copilot co-author trailer. The resulting hash and single-file commit contents are verified separately and reported after committing, avoiding a self-referential digest edit.

The existing local `setup.md` adaptation remains untouched and unstaged; its recorded blob hash is `a194d4c22c50544f28e10db1f99d70fd47c948de`. Today's issue digest and all other existing files are untouched. No new repository labels are needed for these proposals.

### Boundaries

Dry run: GitHub access used only `gh pr list`, `gh pr view`, `gh pr diff`, `gh issue view`, `gh search` and `gh api --method GET`. No GitHub writes, comments, labels, reviews, closures, edits, assignments, notifications, gists or PR creation occurred. Member PRs received only the step-0 label check and one-line skipped entries, as explicitly required by the member exception to per-PR action blocks.

No PR branch, fork, patch, code, dependency, test or reproduction was fetched, checked out, applied or executed; no contributor-supplied URL was opened. Main synchronization was the only fetch/merge. No branch switch, additional checkout or push occurred.
