# Issue triage digest: 2026-12-01

## At a glance

- Four eligible issues analysed; one already-triaged issue excluded. No verified team authors.
- Two focus-management reports have source-supported failure paths; TokenField's reported exception can become a non-terminating walk on current main.
- Japanese NumberField naming has a supported per-field workaround. External reproductions were provided but not inspected; no regression transition is established.

### [#11056](https://github.com/adobe/react-spectrum/issues/11056): Tab leaves a shadow-root overlay at the wrong place

**Decision:** Ready for focused maintainer investigation; separate the shadow-aware focus bug from the unresolved suitability of the non-modal composition.

**Impact/severity:** Unknown. Keyboard navigation loses its expected destination and leaves the overlay open; task completion, recovery and a practical supported workaround inside the required shadow root are not established.

**Complexity:** Low for the identified active-element inconsistency, with shared focus-restoration regression coverage needed.

#### What matters

- The report contrasts shadow and page rendering: Chromium shadow gives "`focus=BODY open=true`", while page rendering gives "`focus=after open=false`".
- Main's [Tab restoration handler](https://github.com/adobe/react-spectrum/blob/41437456ac83aa4ede752cc1496057da79a765c5/packages/react-aria/src/focus/FocusScope.tsx#L697-L747) reads `ownerDocument.activeElement` before its scope-membership guard, unlike adjacent shadow-aware reads.
- A [member asked about the non-modal use case](https://github.com/adobe/react-spectrum/issues/11056#issuecomment-7297857508); the [author answered with filter/help popovers](https://github.com/adobe/react-spectrum/issues/11056#issuecomment-7311260788). This does not yet resolve the accessibility/design question.
- The supplied StackBlitz and repository reproduction were not inspected. Browser results and the successful local patch are reporter claims, not independently reproduced results.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `FocusScope`, `accessibility`, `needs investigation`, `needs decision`, `ai-reviewed`. The specific decision is whether this non-modal composition is supported while addressing the independent shadow-root discrepancy.
- Maintainer-only recommendation: `ready for review` for investigation, not acceptance of the proposed composition. No removals.

**Maintainer next step**

1. Review the author's existing use-case answer with the member who raised the concern; no repeat author request is currently blocking progress.
2. Verify Tab and Shift+Tab around a portaled, restoring, non-containing scope in page and shadow-root rendering. The description includes versions, browser/OS details and expected/actual destinations.
3. If confirmed, use the existing shadow-aware active-element helper and cover both directions without changing modal semantics. Do not prescribe a modal conversion as an equivalent workaround.

### [#11065](https://github.com/adobe/react-spectrum/issues/11065): A stale toast index pulls focus off the page

**Decision:** Ready for source-led investigation; compare the exact close-then-timeout sequence with the open toast work before recommending a separate fix or duplicate closure.

**Impact/severity:** Unknown. Keyboard users unexpectedly lose their place, but essential-task blockage and a practical supported workaround are not established.

**Complexity:** Medium. Focus identity, DOM removal, interaction modality and timer bookkeeping interact in shared toast behavior.

#### What matters

- The reported sequence closes a toast with the mouse, then later times out a toast at the same index while keyboard focus is outside. The report contrasts focus remaining on "`Add short`" with moving to the "`alertdialog` of 'Kept'".
- Main [matches removal by stored index](https://github.com/adobe/react-spectrum/blob/41437456ac83aa4ede752cc1496057da79a765c5/packages/react-aria/src/toast/useToastRegion.ts#L83-L153), while [resetting that index on blur](https://github.com/adobe/react-spectrum/blob/41437456ac83aa4ede752cc1496057da79a765c5/packages/react-aria/src/toast/useToastRegion.ts#L215-L223). The layout effect does not first establish that focus still belongs to the region.
- The [browser follow-up](https://github.com/adobe/react-spectrum/issues/11065#issuecomment-7313253274) reports a related same-update close/add case in Chromium and WebKit, explicitly not the timeout case.
- A [reviewer points to #10786](https://github.com/adobe/react-spectrum/issues/11065#issuecomment-7313502026). Its key-based focus changes overlap materially, but it is open and exact-case coverage is not demonstrated.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `Toast`, `RAC`, `accessibility`, `needs investigation`, `ai-reviewed`. No removals.
- Maintainer-only recommendation: `ready for review` for investigation; do not mark as a duplicate or supported regression yet.

**Maintainer next step**

1. Compare both reported sequences with the toast scenarios in [#10786](https://github.com/adobe/react-spectrum/pull/10786), especially its "focus is pulled back into the toast region later" case.
2. Request a real-browser result for the exact timeout sequence, with browser/version and whether the region unmounts when empty. Inline steps and package/macOS details already exist; do not call the reproduction missing.
3. Preserve deliberate next-toast focus after removing an actually focused toast, alongside the outside-focus assertion. Do not recommend forcing blur, dropping focus restoration or arbitrary delays.

### [#11061](https://github.com/adobe/react-spectrum/issues/11061): Japanese NumberField actions have broken word order

**Decision:** Actionable with an existing-API workaround; keep default naming and translation coordination open rather than treating two word substitutions as a complete fix.

**Impact/severity:** Low on available evidence. Japanese accessible names are awkward or grammatically broken, but explicit stepper labels provide a supported workaround; no blocked essential task is reported.

**Complexity:** Medium for the complete default fix. Two translations are local, but label-reference ordering is shared behavior and also appears in the reported TagGroup/ComboBox cases.

#### What matters

- The example contrasts "`を縮小 数量`" with "`数量を減らす`". Main's [Japanese messages](https://github.com/adobe/react-spectrum/blob/41437456ac83aa4ede752cc1496057da79a765c5/packages/react-aria/intl/numberfield/ja-JP.json) place the field label first, but the fallback [references action before field label](https://github.com/adobe/react-spectrum/blob/41437456ac83aa4ede752cc1496057da79a765c5/packages/react-aria/src/numberfield/useNumberField.ts#L369-L407).
- RSP S2 renders its visible label separately from the RAC props, making the label-reference path relevant even for the simple string-label example.
- A [member already said](https://github.com/adobe/react-spectrum/issues/11061#issuecomment-7297689177), "I will pass this along to our globalisation team." This is evidence of existing coordination, not a notification from this run.
- Chrome observations cover a downstream S2-based implementation and separate RAC controls. The standalone S2 example has not been run, and the NumberField package version and OS are absent.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `NumberField`, `S2`, `RAC`, `accessibility`, `internationalization`, `has workaround`, `waiting on maintainer`, `ai-reviewed`.
- No removals. Do not recommend `ready for review` for a complete default fix until the standalone behavior/environment are verified.

**Maintainer next step**

1. Suggested answer for maintainer review: override both action names with the supported NumberField props while default naming is corrected. Keep the visible field label and localise these full strings with the application.

   ```tsx
   <NumberField
     label="数量"
     defaultValue={2}
     decrementAriaLabel="数量を減らす"
     incrementAriaLabel="数量を増やす"
   />
   ```

   [RSP S2 NumberField API](https://react-spectrum.adobe.com/s2/NumberField#api). This is derived from main's public types and naming logic, not the issue's suggested implementation.
2. Continue through the existing globalisation contact recorded by the member. Distinguish the requested verb changes from locale-correct ordering when the label is not available as a string.
3. Verify the standalone S2 case and record package/Chrome versions and OS. Check full accessible names, including the field label, rather than translation text alone.

### [#11063](https://github.com/adobe/react-spectrum/issues/11063): TokenField selection escapes its container

**Decision:** Ready for maintainer investigation with an existing fix PR; assess the shared selection boundary and the current-main hang, not just the published triple-click exception.

**Impact/severity:** Unknown overall. The reporter says the published failure leaves the app working and only breaks triple-click selection; main's null-tolerant helper makes the same outside-container path non-terminating if reached. Natural reachability and a supported workaround need browser verification.

**Complexity:** Medium for complete coverage. A guard for the reported path is local, but other selection-reading callers have different validation and return contracts.

#### What matters

- The report states "`the app keeps working, only the triple-click line-select fails`", so an uncaught error alone is not evidence that the published app crashes.
- Main's [selection conversion](https://github.com/adobe/react-spectrum/blob/41437456ac83aa4ede752cc1496057da79a765c5/packages/react-aria/src/tokenfield/useTokenField.ts#L626-L670) does not validate both range endpoints before walking to the container; [the parent helper returns null for null input](https://github.com/adobe/react-spectrum/blob/41437456ac83aa4ede752cc1496057da79a765c5/packages/react-aria/src/utils/shadowdom/DOMFunctions.ts#L13-L22), so the loop cannot terminate for an unrelated node.
- [#11064](https://github.com/adobe/react-spectrum/pull/11064) explicitly closes this issue and adds endpoint containment checks to `getSelection`. It is open, not a released or main-branch fix.
- The supplied StackBlitz is **provided but not inspected**. Its "Stage stale selection" step does not by itself establish how normal token removal produces the state in a browser.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `TokenField`, `RAC`, `needs investigation`, `ai-reviewed`. No removals.
- Maintainer-only recommendation: `ready for review` for investigation of the issue and linked fix, not a PR approval.

**Maintainer next step**

1. Examine the existing [#11064](https://github.com/adobe/react-spectrum/pull/11064) rather than requesting a second patch. Verify both range endpoints, including a selection crossing the field boundary.
2. Confirm a natural token-removal/triple-click sequence and ordinary outside-text selection in a safely reviewed browser reproduction. Versions, Chrome/macOS, a repro link and expected/actual behavior are already supplied.
3. Check keyboard movement, input/composition and drop callers separately. The PR's guard does not change all direct `getPosition` or `rangeToPositions` callers.

## Evidence and verification

### #11056: scope of the source finding

The [shadow-aware helper](https://github.com/adobe/react-spectrum/blob/41437456ac83aa4ede752cc1496057da79a765c5/packages/react-aria/src/utils/shadowdom/DOMFunctions.ts#L92-L109) descends through nested active shadow roots when enabled. The restore handler instead tests the document's active element against the child scope before walking from the restoring trigger. This supports the stated host-versus-inner-focus discrepancy, not an independently verified browser outcome.

The inspected existing shadow-root test at `packages/react-aria/test/focus/FocusScope.test.js:2369` exercises containment, not this exact portaled, non-containing exit scenario. The reported environment is RAC hooks `react-aria` 3.53.1, `react-stately` 3.51.0, React 19.2.0, Playwright 1.53.2 Chromium/WebKit, macOS.

[#6033](https://github.com/adobe/react-spectrum/issues/6033) reports missing `data-focused` behavior inside a web component on RAC 1.1.1. It shares the shadow-root setting but does not establish this portaled Tab/Shift+Tab failure; no duplicate closure is justified.

### #11065: related work is not a confirmed duplicate or fix

The permitted GET of [#10786's changed files](https://github.com/adobe/react-spectrum/pull/10786/files) shows a change from numeric index to toast key, an `isFocused` guard, and active-element-aware timer reconciliation. These plausibly address stale identity, but its documented case starts with a newer toast hiding the focused one, rather than an earlier mouse-close followed by timeout. No patch was applied or executed.

[#8053](https://github.com/adobe/react-spectrum/issues/8053) says "Toast timers get stuck when exit animated with Framer Motion"; this differs from stealing outside keyboard focus when a later toast times out. Historical merged toast-focus PRs also do not demonstrate this exact case is fixed. Reported versions: RAC 1.21.1, `react-aria` 3.52.1, macOS; exact timeout outcome only in Vitest/jsdom.

### #11061: supported workaround and remaining default behavior

Main declares `decrementAriaLabel` and `incrementAriaLabel` in [the public hook props](https://github.com/adobe/react-spectrum/blob/41437456ac83aa4ede752cc1496057da79a765c5/packages/react-aria/src/numberfield/useNumberField.ts#L54-L65). The [RSP S2 props](https://github.com/adobe/react-spectrum/blob/41437456ac83aa4ede752cc1496057da79a765c5/packages/@react-spectrum/s2/src/NumberField.tsx#L60-L69) preserve those fields and forward them to RAC. Explicit action labels suppress the fallback `aria-labelledby`, so each supplied full name retains the field context without relying on DOM manipulation.

S2 separates `label` from `numberFieldProps` at lines 183-197, forwards the latter at lines 217-222, and renders `FieldLabel` at lines 237-246. Changing the Japanese verbs alone leaves the action-first reference order in that path. The report's broader TagGroup/ComboBox examples were read as context, not independently verified. Those RAC observations cite version 1.22.1; the NumberField version remains unspecified. Japanese/NumberField and translation searches found no separate matching duplicate or existing fixing PR.

### #11063: distinguish the related crash and narrow patch

The triple-click handler at `useTokenField.ts:432-448` already tolerates a null selection; `getSelectedRange` at lines 635-654 already validates anchor/focus containment. In contrast, `moveSelection` calls `getPosition` directly at line 469, and drop handling calls it at lines 378 and 383. These distinctions justify checking more than the helper patched by #11064 without claiming those other paths are reproduced.

The PR's added test stages text selected in an outside paragraph and checks that triple-click is not prevented and produces no error. It does not show the original React token-removal sequence or establish complete coverage of the other callers. PR test results are author claims; no tests were run here.

[#10761](https://github.com/adobe/react-spectrum/issues/10761), fixed by [#10763](https://github.com/adobe/react-spectrum/pull/10763), involves `Range.setStart` on a trailing `<br>` during caret scrolling, not an ancestry walk from outside the field. Its fix does not establish resolution of this report. Reported versions: RAC 1.22.1, `react-aria` 3.53.1, React 19.2.8, Chrome on macOS.

## Run notes

### Scope and discovery

Cutoff: `2026-12-01T16:13:23Z`, the supplied run timestamp at second precision. The previous issue digest records `2026-11-30T16:03:37Z`; this run covers the interval since that digest, with a separate last-24-hours cross-check from `2026-11-30T16:13:23Z`.

Both `gh issue list --state open` searches, each limited to 100 and bounded by the cutoff, returned #11065, #11063, #11061, #11059 and #11056. A GET of recently updated open repository issues, excluding pull requests, independently confirmed the new reports; its page contained only nine issues, so it was not truncated. #11059 is excluded because `bug` is not a component label. Older updated issues were not added to the creation-time scope. No eligible issue was skipped because of human comments or a linked PR.

Pre-write GETs confirmed all four analysed issues remained open, unlabeled, with unchanged update timestamps and comment counts. All six available comments across them were read. Open and closed issue/PR searches covered toast focus/timeouts, TokenField selection/stale selections, Japanese NumberField translations, and shadow-root focus/overlay Tab behavior. Search results were evaluated by behavior, not title alone.

### Membership, labels and access limitations

All four eligible authors have `author_association: NONE`. Collaborator-permission GETs for `areddon`, `pobochiigo`, `yuheiy` and `poolodhi` each returned HTTP 403, "Must have push access to view collaborator permission." A tracked-path search under `.github`, `docs` and root `CODEOWNERS` found no codeowner or maintainer/core-contributor list. Membership is unverified, not disproved; normal triage followed. No team-authored skipped entries were established.

Every proposed label exists in the paginated repository label inventory. No new label is proposed. No issue establishes last-working versus first-failing versions; no `regression` label is proposed.

### Synchronization and verification limits

Verified the existing `/Users/darobins/dev/react-spectrum-triage` checkout on `triage_support`, an empty index, no merge in progress and no existing target digest. App status checks before synchronization and writing showed only this run active in the shared triage checkout. The index-lock check also passed. No checkout was created and no branch was switched.

`git fetch origin` succeeded. With no tracked changes outside `.github/triage`, `git merge origin/main --no-edit` succeeded. Merged main: `41437456ac83aa4ede752cc1496057da79a765c5`, verified as an ancestor of pre-digest HEAD `297e1e157b9e6183487c00c3000e39dcd0522b86`. Source and workaround conclusions use that main revision.

Routine read limitations: direct reads of `.github/CODEOWNERS` and the initially guessed `utils/DOMFunctions.ts` path failed because those paths do not exist; tree searches resolved the latter to `utils/shadowdom/DOMFunctions.ts`. One previous-digest range exceeded EOF and was corrected. A process-CWD probe returned partial results/nonzero as runtimes disappeared; app status supplied the active-run check. A documentation text search had no match and stopped its chained reads; subsequent source/test reads supplied the relevant evidence. No required source or discussion read remains outstanding beyond the explicit membership and reproduction restrictions.

Dry run: GitHub access used only allowed `gh issue list|view`, `gh pr view`, `gh search` and GET-only `gh api`. No comments, labels, closures, edits, assignments, gists, PRs or other GitHub writes. No issue-supplied URL was opened, no linked code was fetched into the checkout, and no issue/PR/reproduction code, tests, builds or scripts were executed. External reproductions remain provided but not inspected. Severity uncertainty above reflects missing consequence/recovery evidence, not implementation complexity.

### Commit bookkeeping

The sole generated file is `.github/triage/tmp-digests/triage-issues-2026-12-01.md`. The local `.github/triage/setup.md` adaptation remains unstaged. The commit procedure rechecks the empty index, stages only this exact digest, verifies the staged path, and commits with message `chore: add issue triage digest 2026-12-01` and trailer `Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>`. The actual hash and digest-only commit contents are verified after committing and reported separately. No push.
