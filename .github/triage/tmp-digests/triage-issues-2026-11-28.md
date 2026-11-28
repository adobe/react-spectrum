# Issue triage digest: 2026-11-28

## At a glance

- 5 open issues discovered; 4 analyzed, 1 excluded by an existing non-component label, and 0 verified team-authored skips.
- Prioritize the inaccessible nested modal and Autocomplete's wrong-option activation; both have targeted open fixes.
- Findings are supported by source inspection, not executed reproductions. ListBox's invalid separator role does not establish a critical user-impact rating.

### [#11041](https://github.com/adobe/react-spectrum/issues/11041): Nested shadow-root modal becomes inert

**Decision:** Ready for maintainer investigation; prioritize the blocked inner dialog and assess the targeted fix in [#11043](https://github.com/adobe/react-spectrum/pull/11043).

**Impact/severity:** High, provisionally: the reported inner dialog cannot be clicked or focused, blocking its action with no established supported workaround.

**Complexity:** Low: the source-supported defect is localized to the observer wrapper's pause/resume lifecycle, with nested-overlay compatibility to verify.

#### What matters

- The report states, "Nothing in it can be clicked or focused." It supplies a complete component, sequential opening steps, versions, Chrome/Chromium and Linux details.
- [The observer wrapper](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/react-aria/src/overlays/ariaHideOutside.ts#L254-L273) disconnects only the document observer while separately created shadow-root observers remain active until cleanup.
- [The candidate fix](https://github.com/adobe/react-spectrum/pull/11043) pauses and resumes both kinds of observer. Its test checks visibility and resumed outside hiding, but not the exact inert Popover interaction.
- The reproduction and reporter's patched-build results were read, not run. The top-layer-attribute workaround depends on internal hiding behavior and is not recommended.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `Popover`, `Overlays`, `RAC`, `accessibility` for the affected layers and blocked interaction; `ai-reviewed` for completed triage.
- Maintainer-only addition: `ready for review`, based on the complete reproduction and source-supported cause.
- Removals: none. No `regression` proposal: a previously working version of this same shadow-root scenario is not established.

**Maintainer next step**

1. Reproduce the sequential nested Popover case, including pressing the inner action and closing/reopening with Escape.
2. Evaluate #11043 against inert behavior, observer resumption and ordinary non-shadow overlays; retain this issue until the fix is verified.
3. If assessing regression status, establish the last working and first failing releases for the same setup.

### [#11040](https://github.com/adobe/react-spectrum/issues/11040): Autocomplete activates the wrong highlighted option

**Decision:** Ready for maintainer investigation; prioritize keyboard/assistive-technology correctness and assess [#11044](https://github.com/adobe/react-spectrum/pull/11044), rather than treating [#8938](https://github.com/adobe/react-spectrum/issues/8938) as an exact duplicate.

**Impact/severity:** High, provisionally: keyboard users activate a different destination from the highlighted option, with a conflicting screen-reader target and no established supported workaround.

**Complexity:** Low for the reported navigation path: a localized typing-delay reset is plausible; broader virtual-focus changes would increase the scope.

#### What matters

- The report says, "A fast ... Enter opened a different site than the highlighted one." It supplies a minimal component and the discriminating two-character filter, settled delay, then ArrowDown/ArrowUp within 500 ms.
- [The focus listener](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/react-aria/src/autocomplete/useAutocomplete.ts#L188-L216) can return before resetting the delay flag. Navigation does not reset it, and Enter targets the queued descendant rather than the visual focus.
- #8938 reports "Enter does nothing" after refiltering; this report activates a still-present wrong option after navigation. [#11019](https://github.com/adobe/react-spectrum/pull/11019) targets the refilter/focus-first path; #11044 targets navigation.
- The reporter's 10-run results are attributed evidence, not independent confirmation. The synthetic-focus/DOM-query workaround is not a supported solution and is not recommended.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `Autocomplete`, `ListBox`, `RAC`, `accessibility` for the affected interaction; `ai-reviewed` for completed triage.
- Maintainer-only addition: `ready for review`, based on reproducible timing steps, environment details and a source-supported mechanism.
- Removals: none. No `regression` proposal: no last-known-working release is supplied or independently established.

**Maintainer next step**

1. Check that visual focus, `aria-activedescendant` and the Enter action agree after the reported navigation sequence.
2. Evaluate #11044 together with #11019 without assuming either replaces the other; preserve the intentional typing-announcement delay.
3. Verify keyboard and screen-reader behavior, including longer arrow intervals and the single-character negative control. Do not close this as a duplicate solely because both reports involve delayed virtual focus.

### [#11045](https://github.com/adobe/react-spectrum/issues/11045): ListBox exposes an invalid separator child role

**Decision:** Source-actionable, but not fully ready under the environment checklist; resolve ListBox-only separator semantics and record a concrete browser/OS accessibility result.

**Impact/severity:** Unknown: invalid ARIA ownership and an axe failure are reported, but no specific assistive-technology task failure or supported workaround is established.

**Complexity:** Medium: contextual semantics must coordinate ListBox, Separator and hook/filter behavior while preserving valid Menu separators.

#### What matters

- The report quotes axe's failure: "Element has children which are not allowed: [role=separator]." This is an accessibility-rule severity, not evidence of critical user harm.
- [The existing sections story](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/react-aria-components/stories/ListBox.stories.tsx#L88-L102) places a Separator between sections. ListBox supplies `elementType: 'div'`, and `useSeparator` emits `role: 'separator'` for a non-`hr` element.
- A context-only `role`/`aria-hidden` override is not sufficient in the inspected path: [prop filtering](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/react-aria/src/utils/filterDOMProps.ts#L15-L42) does not retain those attributes, and the hook sets the role.
- The report supplies a minimal composition and versions, but only "All (DOM/ARIA issue)" for browsers and no OS. Its axe result was not rerun; a concrete screen-reader consequence remains unverified.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ListBox`, `Separator`, `RAC`, `accessibility` for contextual ARIA semantics; `needs decision` for the presentation-versus-role-omission choice; `ai-reviewed` for completed triage.
- Removals: none. Do not propose `ready for review` until concrete environment details are recorded; do not propose `waiting on author` when maintainers can investigate the existing story.

**Maintainer next step**

1. Decide whether ListBox separators should be presentational or omitted from the accessibility tree, preserving `role="separator"` in Menu and standalone usage.
2. Inspect the existing sections story in a named browser/OS, capture the accessibility-tree/axe result and assess the effect on option navigation.
3. Verify Select and ComboBox compositions using ListBox. Request the reporter's concrete browser/OS only if needed to reproduce a differing result.

### [#11047](https://github.com/adobe/react-spectrum/issues/11047): Table consumes Escape when selection cannot clear

**Decision:** Ready for maintainer investigation, with an existing supported mitigation; fix the grid's selection-policy mismatch without changing Escape defaults for clearable collections.

**Impact/severity:** Medium: modal dismissal is degraded for a selected, non-empty Table, but `escapeKeyBehavior="none"` supplies an explicit supported alternate path.

**Complexity:** Low: the mismatch is localized between grid options and selection-manager policy; shared collection behavior needs compatibility checks.

#### What matters

- The report says, "The selection stays ... but the Dialog stays open too." A complete Table-in-Modal component, focus steps, package versions, Chrome and macOS are supplied.
- [useGrid's options](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/react-aria/src/grid/useGrid.ts#L161-L169) omit `disallowEmptySelection`; the collection defaults it to false and treats Escape as handled when selected keys exist.
- [SelectionManager.clearSelection](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/react-stately/src/selection/SelectionManager.ts#L439-L445) then refuses the clear. The public Escape override bypasses that handler, consistent with the reported workaround.
- [#2407](https://github.com/adobe/react-spectrum/issues/2407) describes earlier unconditional Escape handling, while [#7963](https://github.com/adobe/react-spectrum/issues/7963) concerns intentional clearing of an allowed selection. Neither establishes this grid-specific omission as fixed or proves a regression.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `Table`, `RAC`, `accessibility` for keyboard dismissal; `has workaround` for the public Escape override; `ai-reviewed` for completed triage.
- Maintainer-only addition: `ready for review`, based on the complete composition, environment and source-supported mismatch.
- Removals: none. No `regression` proposal without a known working/failing transition.

**Maintainer next step**

1. Suggested answer for maintainer review: for this non-empty-selection Table inside a dialog, use the public Escape option so dismissal can be handled externally:

   ```tsx
   <Table
     aria-label="Options"
     selectionMode="single"
     disallowEmptySelection
     escapeKeyBehavior="none">
     {/* TableHeader and TableBody */}
   </Table>
   ```

   See the [Table selection documentation](https://react-aria.adobe.com/Table#selection) and [the public prop contract](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/react-stately/src/table/useTableState.ts#L38-L47). This is a mitigation, not evidence that the default mismatch is intentional.

2. Verify a fix using the selection manager's established non-empty policy or correct forwarding; avoid introducing an unnecessary new public API.
3. Cover Escape propagation for non-empty selection, normal selection clearing, empty selection and the explicit override. The reproduction was not executed in this run.

## Evidence and verification

### #11041: Observer lifecycle and related reports

On the inspected main revision, nested calls pause the preceding wrapper at `ariaHideOutside.ts:165-169`; shadow observers are created at `210-250`, but wrapper methods at `254-263` affect only the document observer. This independently supports the reported lifecycle gap, not the claimed runtime patch results.

The candidate #11043 stores observers with their roots and routes initial observation, pause, resumption and final cleanup through the wrapper. Its added test verifies `aria-hidden`, not an inert Popover's click/focus behavior; all reported test passes remain PR-author claims.

#8268 concerns a portal wrapper already hidden before a subsequent call; #10662 concerns two overlays opening in the same commit and explicitly says later opening works. This issue requires shadow-root observers and sequential opening, so closure as a duplicate is not justified. Merged [#10288](https://github.com/adobe/react-spectrum/pull/10288) documents prior shadow-DOM repairs, but does not establish a release in which this exact scenario worked.

### #11040: Delayed state versus virtual focus

`useAutocomplete.ts:257` sets the delay flag; `189-190` can return before its reset at `216`. Navigation at `369-405` does not clear it. `virtualFocus.ts:5-14,27-35` compares the next element with the input's delayed active descendant and suppresses equal-target focus events. Enter at `442-447` resolves the queued ID. These paths support the reported persistent visual/action mismatch.

The existing Autocomplete Select test at `791-832` exercises one filtering character and Enter, not the settled multi-character filter plus fast down/up sequence. #11044 adds that navigation case and clears the delay before dispatching collection focus; #11019 instead modifies collection focus-first behavior. Their execution claims were not verified.

#8938's discussion confirms a related same-target virtual-focus blind spot but a different observable result: an item is filtered out and Enter does nothing. Its external StackBlitz is provided but not inspected, as URL retrieval is prohibited.

### #11045: Contextual role handling

`ListBox.tsx:422` supplies the div element type. `Separator.tsx:76-87` merges filtered props with `useSeparator`; `useSeparator.ts:46-52` explicitly supplies the separator role. Simply injecting context props does not implement the reported desired semantics.

The reporter's S2 comparison is not treated as blanket evidence that Divider is always role-free: S2's standalone `Divider.tsx:117-133` delegates to RAC Separator, and S2's `ListBox.tsx:21-26` delegates to RAC ListBox. Merged [#9815](https://github.com/adobe/react-spectrum/pull/9815) fixes virtualized separator height in `ListLayout`, not invalid ARIA ownership; it is not a duplicate fix.

### #11047: Handled-event contract and compatibility

`useSelectableCollection.ts:158,363-373` defaults the option to false and returns undefined for the attempted clear. `createKeyboardShortcutHandler.ts:203-215` treats a matching undefined return as handled and prevented; false permits propagation. Combined with the manager's refusal to clear, this supports the reported behavior.

The public Table contract allows the explicit Escape override when handling is external. In #7963, a maintainer explained that an option would disable collection clearing and expose it across components; that supports the mitigation without requiring an internal DOM/event hack. #2407's original shared-hook unconditional-prevention report is related history, not proof that this current grid policy mismatch is a duplicate or regression.

## Run notes

### Scope, discovery and membership

Run cutoff: `2026-11-28T16:00:31Z`, from the supplied timestamp at second precision. Filename date is November 28 in the checkout's PST timezone. Previous issue digest cutoff: `2026-11-27T16:12:38Z`, read from `triage-issues-2026-11-27.md`.

Two open-issue list queries, each limited to 100 results, covered `2026-11-27T16:00:31Z` through the cutoff (last 24 hours) and `2026-11-27T16:12:38Z` through the cutoff (since the previous digest). Both returned the same five issues. An independent GET of the newest 100 open issues/PRs reached back to `2026-10-23T03:40:54Z`; excluding PRs confirmed the same five, so discovery needed no further page.

[#11042](https://github.com/adobe/react-spectrum/issues/11042) was excluded before investigation because its existing `has workaround` label is non-component. The four analyzed issues remained open, unlabeled and without comments at the final state check. No eligible issue was skipped because it had a linked PR.

All four eligible authors have `author_association: NONE`. Membership checks preceded analysis: collaborator-permission GETs returned HTTP 403, "Must have push access to view collaborator permission," for each author. No CODEOWNERS file was found in the main tree. Membership therefore remains unverified, rather than disproven; normal triage followed and no team-authored skipped list is applicable.

Duplicate discovery used open/closed issue and PR searches for shadow/popover, Autocomplete/focus, separator/ListBox and Escape/selection, then narrower queries and specific related-item reads. Broad searches used limits of 30-40 and some PR results reached those limits; these are leads, not exhaustive proof of absence. Exact issue-reference PR searches returned #11043 and #11044 only. The full paginated label inventory contains every proposed label; no missing-label creation is suggested.

### Synchronization and checkout

Verified `/Users/darobins/dev/react-spectrum-triage` on `triage_support`, no in-progress merge, an empty index and no existing target digest. App status checks before synchronization and writing showed only this run active in the shared triage checkout. No checkout was created or branch switched.

`git fetch origin` succeeded. With no tracked changes outside `.github/triage`, `git merge origin/main --no-edit` succeeded with "Already up to date." Included main revision: `aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2`, also verified as an ancestor of HEAD. Pre-digest HEAD: `555a0b7b6c4a22a391ff9a52d47794e86a78784a`. The local `.github/triage/setup.md` adaptation remained unstaged.

### Access failures and recovered reads

The initial membership GET timed out during TLS negotiation; independent retries reached the explicit permission denial above. Initial `gh search` calls with embedded repository qualifiers were rejected; equivalent searches using `--repo` and narrower GET search requests succeeded.

The initial `.github/CODEOWNERS` lookup failed because that path does not exist; a full main-tree name check found no CODEOWNERS. A guessed keyboard-utility path failed and was resolved to `interactions/createKeyboardShortcutHandler.ts`. Some text filters found no matching test/doc text and returned a nonzero status; authoritative source/API reads supplied the required behavior evidence. Large related-item outputs were read through narrowed extracts. No synchronization or digest-generation failure is concealed by these recoveries.

### Boundary and commit bookkeeping

Dry run: all GitHub access used read-only `gh issue view/list`, `gh pr view`, `gh search` or GET-only `gh api`. No GitHub comments, labels, edits, closures, assignments, notifications, gists, PRs or other writes were made. No issue-supplied URL was opened, and no issue/PR/reproduction code or tests were executed. Source reasoning used `origin/main`; candidate PR patches were read only as evidence, never applied or used as copied solution code.

The sole generated file is `.github/triage/tmp-digests/triage-issues-2026-11-28.md`. The commit procedure requires an empty index before staging and only this exact digest staged before committing, with message `chore: add issue triage digest 2026-11-28` and trailer `Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>`. The actual digest-only commit hash is verified and reported separately rather than embedded in its own contents. No push.
