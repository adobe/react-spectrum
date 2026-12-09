# Issue triage digest: 2026-12-09

## At a glance

- 2 eligible issues analysed; no label exclusions or verified team-authored skips.
- Prioritise RadioGroup's source-supported keyboard-entry failure. Tag descriptions are also dropped on main, with an open fixing PR.
- Neither issue establishes a regression. Browser and assistive-technology behaviour was not executed; the supplied radio reproduction was provided but not inspected.

### [#11112](https://github.com/adobe/react-spectrum/issues/11112): Selected unavailable radio removes keyboard entry

**Decision:** Ready for maintainer investigation; address the disabled-selected case and distinguish the already-reported unmatched-value case before choosing the fallback.

**Impact/severity:** High. Keyboard users cannot enter the group to change settings when the saved option is disabled or absent; no practical supported workaround preserving that saved selection was established.

**Complexity:** Medium. Tab-stop eligibility needs coordination between group and individual radios, including dynamically unavailable options, while preserving selection and directional entry.

#### What matters

- The [report](https://github.com/adobe/react-spectrum/issues/11112) says, "Tab and Shift+Tab skip the whole group," with an enabled option on either side of the disabled selected one. It provides exact steps, package versions, Chrome/macOS and a StackBlitz; the external reproduction was not opened.
- [useRadio's tab-stop selection](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria/src/radio/useRadio.ts#L143-L153) gives zero only to a matching selected value, then removes that tab index if disabled. With an unmatched non-null value, every rendered radio remains at minus one.
- Closed [#5747](https://github.com/adobe/react-spectrum/issues/5747) already covers a nonmatching empty-string selection preventing keyboard entry. Its [merged fix](https://github.com/adobe/react-spectrum/pull/5755) changed the docs example, not general unavailable-selection handling; do not close this combined report as fully resolved or duplicate.
- The source supports the missing tab stop, not the broader claim that screen-reader users cannot reach any content. Browse navigation was not assessed, and no last-known-working version is supplied.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `RadioGroup`, `RAC`, `accessibility`, `needs investigation`, `waiting on maintainer`, `ai-reviewed`, for the keyboard blocker and shared-hook investigation.
- Maintainer-only recommendation: add `ready for review`; the inline case and steps are sufficient to start without requesting a second reproduction.
- Removals: none. All proposed labels exist. Do not add `regression`: current source and older related reports do not establish a working-to-failing transition for this scenario.

**Maintainer next step**

1. Confirm Tab and Shift+Tab entry in a maintainer-controlled browser for a selected disabled radio and a nonmatching value, including disabling/removing a selection after initial render. Record the browser version during that check.
2. Resolve the fallback policy: keep the selected disabled value while allowing entry through an enabled option; decide whether arbitrary unmatched values are supported or require application validation. Compare #5747 before reopening that narrower issue or linking it as prior art.
3. Preserve selected-option precedence when that option is focusable, forward/reverse entry behaviour when nothing is selected, arrow navigation and form submission. Add focused coverage for disabled, absent, re-enabled and all-disabled options without automatically changing a saved setting merely to restore focus.

### [#11105](https://github.com/adobe/react-spectrum/issues/11105): Tag loses its accessible description

**Decision:** Ready for maintainer review; track the existing fix in [#11109](https://github.com/adobe/react-spectrum/pull/11109), preserving the removal instruction alongside the caller's description.

**Impact/severity:** Unknown. Per-tag status such as an upload rejection is not associated with the focused row, but the report does not establish whether an essential task is blocked or another supported reading path exposes that status. The reported post-render DOM mutation is not a supported workaround.

**Complexity:** Medium. The focused fix spans RAC prop forwarding and the tag hook; adding an individual description slot also needs a deliberate semantic/API review rather than silently expanding the attribute fix.

#### What matters

- The [report](https://github.com/adobe/react-spectrum/issues/11105) says "`aria-describedby` passed to `Tag` never reaches the row" and supplies an inline case with expected DOM, versions and Chrome/Safari on macOS. No external reproduction is required to begin source investigation.
- [RAC Tag](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria-components/src/TagGroup.tsx#L362-L369) filters without labelable attributes; [useTag](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria/src/tag/useTag.ts#L96-L135) also filters item props and supplies only its generated removal description. Main still contains both obstacles.
- [#11109](https://github.com/adobe/react-spectrum/pull/11109) explicitly closes this issue and proposes caller-ID/removal-hint merging plus a description slot. It is open, not an already-shipped solution; its claimed before/after test results were not independently executed or reviewed as a full PR triage.
- Closed [#7310](https://github.com/adobe/react-spectrum/issues/7310) concerns the accessible name, not a separate description. Closed [#4278](https://github.com/adobe/react-spectrum/issues/4278) explains why the removal hint belongs on the row; neither supersedes this defect.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `TagGroup`, `RAC`, `accessibility`, `waiting on maintainer`, `ai-reviewed`, for source-supported loss of the description and an available fixing PR.
- Maintainer-only recommendation: add `ready for review`; the inline case, environment and current source provide enough context.
- Removals: none. All proposed labels exist. Do not add `has workaround` for DOM mutation, or `regression` without a known working version.

**Maintainer next step**

1. Review #11109 against caller descriptions with and without removal enabled, pointer versus keyboard modality, and multiple referenced IDs. Confirm removal instructions remain present without replacing the caller's text.
2. Decide whether per-tag `Text slot="description"` support belongs in the same fix. Check its accessible-name/description semantics and preserve the existing TagGroup-level slot.
3. In an approved environment, check the focused row's description with the relevant screen reader and record exact browser/AT versions. Use that result to rate task impact; do not block source review on missing patch-level browser details.
4. Include the AI AttachmentList consumer in the review because it already forwards `aria-describedby` to Tag. Do not recommend writing attributes after render as the public solution.

## Evidence and verification

### #11112: Focus policy and related reports

[useRadioGroup](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria/src/radio/useRadioGroup.ts#L79-L119) resets last-focused state on blur only without a selection and handles arrows only once an event reaches the group. [RadioGroup state](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-stately/src/radio/useRadioGroupState.ts#L96-L134) does not register rendered/enabled option values. There is no source-supported existing prop that restores entry while retaining an unavailable selection.

The existing no-selection path can give multiple inputs zero before native radio-group tabbing selects the entry target. [Current tests](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria-components/test/RadioGroup.test.js#L496-L528) expect forward entry at the first radio and reverse entry at the last. Do not adopt the report's "first enabled" proposal in both directions without checking this behaviour. [Arrow-key coverage](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria-components/test/RadioGroup.test.js#L383-L397) explicitly notes user-event's native simulation can bypass library handling.

In [#5747's discussion](https://github.com/adobe/react-spectrum/issues/5747#issuecomment-1910915528), a maintainer identifies an empty string rather than null as the trigger. #5755 states that validating membership of the selected value would be "a bit more complicated." This overlaps the absent-value branch, not the valid-but-disabled saved option.

[#2886](https://github.com/adobe/react-spectrum/issues/2886) lost entry after external reset; a [maintainer confirmed](https://github.com/adobe/react-spectrum/issues/2886#issuecomment-2295936576) that example worked with a later release. [#4985](https://github.com/adobe/react-spectrum/pull/4985) concerned re-entry after changing focus. Neither establishes that the newly reported disabled/absent cases ever worked. [#6771](https://github.com/adobe/react-spectrum/issues/6771) depended on Collection inside an overlay, absent here. Open [#11067](https://github.com/adobe/react-spectrum/pull/11067) changes ToggleButtonGroup/Toolbar entry, and [#10702](https://github.com/adobe/react-spectrum/pull/10702) changes Tabs selection fallback, not this native-input radio path.

Reported versions: RAC 1.21.0 / hook package 3.52.0; the author also reports the same logic in 1.23.0 / 3.54.0. Chrome, macOS; exact browser/OS versions and a known working release are not provided. The StackBlitz is provided but not inspected under the URL restriction. Conclusions derive from main source, not executing the inline case.

### #11105: Description composition and consumer scope

[filterDOMProps](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria/src/utils/filterDOMProps.ts#L15-L22) classifies `aria-describedby` as labelable; global filtering alone does not include it. [mergeProps](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria/src/utils/mergeProps.ts#L64-L77) does not concatenate description ID lists. A defined later value replaces the earlier one; undefined preserves an existing value, so the report's blanket "or undefined" overwrite explanation is too broad. The actual current paths still filter out the caller's value before a usable combination can reach the row.

[useTag](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria/src/tag/useTag.ts#L62-L72) explicitly discards GridList item's `descriptionProps`. The underlying [grid-list composition](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria/src/gridlist/useGridListItem.ts#L424-L434) uses its slot ID in `aria-labelledby`, not `aria-describedby`. Review new slot semantics separately rather than assuming it provides the requested description automatically.

The [documented anatomy](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/dev/s2-docs/pages/react-aria/TagGroup.mdx#L165-L183) places description text under TagGroup, outside TagList; that group description is not a per-file status solution. [Existing tests](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria-components/test/TagGroup.test.js#L148-L164) verify the group-level association, not the reported per-row attribute.

[AI Attachment](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/@react-spectrum/ai/src/AttachmentList.tsx#L661-L684) already forwards the caller's description to Tag, supporting the consumer scope. No additional S2 component defect is inferred.

Reported versions: RAC 1.22.1 / hook package 3.53.1; Chrome/Safari, macOS, with no exact browser/OS versions or known working release. PR #11109 head at read time: `10579b8d6fc941e939c310bf4ea99600fe482a83`; its body claims two tests fail on main and pass with the fix. Only its metadata, body, file list and comments were read; no independent test/CI or full diff assessment is claimed.

## Run notes

### Scope and discovery

Digest date: checkout-local `2026-12-09`, PST (UTC-08:00). Run cutoff: `2026-12-09T18:01:58.234Z`. Previous issue digest cutoff: `2026-12-08T16:40:55.949Z`; discovery conservatively includes that boundary second.

- `gh issue list --repo adobe/react-spectrum --state open --search 'created:2026-12-08T16:40:55Z..2026-12-09T18:01:58Z' --limit 100` returned #11112 and #11105.
- Last-24-hours cross-check, `created:>=2026-12-08T18:01:58Z`, returned the same two issues, both before the cutoff.
- Paginated GET `repos/adobe/react-spectrum/issues?state=open&since=2026-12-08T16%3A40%3A55Z&sort=created&direction=desc&per_page=100`, excluding PRs and filtering creation timestamps, agreed. Nine older updated issues were not made eligible by updates.

Both eligible issues were still open, unlabelled and without comments at the final eligibility check. Membership was checked before analysis: REST `author_association` was `NONE` for both `alanhajo-ui` and `jchorley-bts`. No CODEOWNERS file exists at the standard root, .github or docs paths on main, and no verified write/maintain/admin permission or maintainer-confirmed core list was established. Membership remains unverified; normal triage applies rather than assuming external status.

### Duplicate and label coverage

Read repository labels through paginated GET. Every proposed label exists; no missing labels need creation.

GET `search/issues` covered open and closed issues and PRs, repository-scoped, 100 results per request:

- `"radio" "disabled"`: 47 results; `"radio" "rendered"`: 34; `"radio" "selected" "tab"`: 32.
- `"tag" "aria-describedby"`: 39; `"TagGroup" "description"`: 39.
- Exact `"11112"`: only the issue; exact `"11105"`: the issue and fixing PR #11109.

All responses reported `incomplete_results: false`, with counts below the page size. Candidate bodies/discussions were read for #2886, #5747, #6771, #7310 and #4278; relevant PR descriptions were read for #4985, #5755, #11067, #10702 and #11109. Search is indexed discovery, not proof of an exhaustive duplicate census.

### Checkout and synchronization

Verified the existing dedicated `/Users/darobins/dev/react-spectrum-triage` checkout on `triage_support`, no merge state, empty index and absent target digest. App-wide activity showed this as the only active triage session before synchronization and again before digest generation; no concurrent triage process was identified.

`git fetch origin` succeeded. The prescribed tracked-change check outside `.github/triage` was empty. `git merge origin/main --no-edit` succeeded with "Already up to date." Incorporated origin/main: `9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4`; pre-digest HEAD: `cdbd348a551f9c559d8df29ed5bc5c56a40df193`.

The pre-existing local `.github/triage/setup.md` adaptation was preserved unstaged. Source/docs/test inspection used read-only main tree listings and `git show origin/main:<path>`. An unnecessary optional lookup of `packages/react-aria/src/utils/useFocusableRef.ts` failed because the path does not exist; it was not needed for either finding, and no required step depended on it. Large search/discussion outputs were read in bounded sections with long reproduction URLs omitted from display; those URLs were never opened.

The first validation chain stopped before staging because `git diff --no-index --check /dev/null <digest>` returned status 1 for the new-file difference, with no whitespace diagnostic. Structural checks and the normal staged `git diff --cached --check` were used for the subsequent validation.

### Commit bookkeeping and boundaries

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-issues-2026-12-09.md`. Only this exact new file is selected for `chore: add issue triage digest 2026-12-09`, with the required Copilot co-author trailer. The resulting hash and exact committed-file verification are reported after commit rather than inserting a self-referential hash here.

Dry run: GitHub access used only allowed `gh issue list/view`, `gh pr view` and `gh api --method GET` reads. No comments, labels, closures, edits, assignments, gists, PR creation or other GitHub writes; no push. No issue-supplied code, commands, URLs, tests or reproductions were executed or opened. No source changes, dependency installation or browser execution were performed. Recommendations are proposals for maintainers, not notifications or completed actions.
