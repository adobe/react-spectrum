# PR triage digest: 2026-11-26

## At a glance

- Five eligible open PRs: three analysed and two verified member PRs skipped.
- Mobile ComboBox forwards div focus events as input events; Slider still needs the application scenario requested by a maintainer.
- The auto-height layout fix is ready for specialist review, not approval; its tests do not establish rendered TableView behaviour.

### [#11038](https://github.com/adobe/react-spectrum/pull/11038): Wire mobile ComboBox focus callbacks

**Decision:** Not ready: resolve the callback event contract and explain the added compiler suppression; CLA is also unsigned.

**Complexity:** Low: one component's callback wiring and one interaction test, without new exported props or types.

**Impact/severity:** Medium: mobile blur-driven form validation is degraded. Built-in validation on form submission offers an alternate path for some forms, but is not equivalent to every custom blur handler.

**Merge risk:** Medium: the patch exposes a real event-type mismatch, and callback behaviour beyond keyboard opening/closing is unverified.

#### What matters

- The [patch](https://github.com/adobe/react-spectrum/pull/11038/files) treats the trigger and tray input as one field, matching the [maintainer's direction on the issue](https://github.com/adobe/react-spectrum/issues/7737#issuecomment-2641476964).
- Both `props.onFocus?.(e as FocusEvent<HTMLInputElement>)` and the corresponding blur call can receive the trigger div's event. The [inherited public contract](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/react-stately/src/combobox/useComboBoxState.ts#L56-L68) specifies `FocusableProps<HTMLInputElement>`; a cast does not make `currentTarget` an input.
- The added test uses real focus movement and callback assertions through Tab, Enter, Escape and final Tab-out, but does not inspect the callback event target or cover touch selection and underlay dismissal. The author explicitly has not checked physical mobile hardware.
- A new `oxlint-disable-next-line react/react-compiler` is introduced before `buttonProps`, without explaining why it is necessary. CLA reports `ACTION_REQUIRED`; no other failing check was reported.

#### Would have done

**Labels (proposed)**

- Bot-eligible addition: `ai-reviewed` for this analysed revision.
- Bot-eligible addition: `small review` for the localized implementation effort, not an assurance of safety.
- Bot-eligible addition: `merge-risk: medium` for the event contract and mobile verification gaps.
- Bot-eligible addition: `needs API review` for the element type and semantics of newly delivered mobile focus events.
- Recommendation: `waiting on author` for event-contract coverage and a compiler-suppression explanation, not for CLA.
- Removals: none; there are no existing labels.

**Maintainer next step**

1. Establish an intentional, type-safe callback target contract rather than casting a div event to an input event; request assertions for the trigger and searchbox event targets.
2. Request an explanation of the added compiler suppression or a formulation that avoids it. Existing suppressions nearby do not explain this new instance.
3. Extend callback assertions to touch opening/selection, underlay dismissal, and keyboard-hiding focus transfers inside the tray. Check physical mobile focus restoration and screen reader behaviour before relying on desktop/jsdom results.
4. CLA remains a readiness blocker handled by separate automation.

### [#11034](https://github.com/adobe/react-spectrum/pull/11034): Clamp Slider drag commits to updated bounds

**Decision:** Not ready for substantive review: the maintainer's application-context request is unanswered, and the release callback semantics need API assessment.

**Complexity:** High: changes shared `useSliderState` behaviour beneath RAC and styled consumers, despite a small source diff.

**Impact/severity:** Unknown: the PR demonstrates a stale out-of-range commit when bounds change during a drag, but the affected real-world workflow, consequence and practical workaround are not established.

**Merge risk:** Medium: shared release-time state and callback behaviour changes; this run did not perform the full low-complexity red-flag review.

#### What matters

- The [patch](https://github.com/adobe/react-spectrum/pull/11034/files) keeps current bounds in a ref and clamps all committed thumb values, including release listeners holding an older state object.
- It adds no public symbol, but release can now call `setValues` and consequently `onChange`, even without an `onChangeEnd` consumer. This is observable behaviour beyond changing the value passed to `onChangeEnd`.
- The [maintainer asks for the actual application scenario](https://github.com/adobe/react-spectrum/pull/11034#issuecomment-7182971652); no response is present. The PR supplies clear mechanical reproduction steps, so absence of a linked issue is not itself a blocker.
- Five authored interaction cases cover controlled/uncontrolled scalar bounds and an uncontrolled range. The reported focused result is five passed and 32 skipped; no test execution was performed by this triage.

#### Would have done

**Labels (proposed)**

- Bot-eligible addition: `ai-reviewed` for this analysed revision.
- Bot-eligible addition: `merge-risk: medium` for shared state/callback changes and limited assessment.
- Bot-eligible addition: `needs API review` for release-time `onChange`/`onChangeEnd` semantics under changing bounds.
- Recommendation: `waiting on author` for the concrete application setup requested by Snowystinger.
- Removals: none; there are no existing labels.

**Maintainer next step**

1. Obtain the requested application scenario: what changes the bounds during the drag, what consumes the commit, and what breaks with the stale value.
2. Assess whether release should emit `onChange` when clamping, including with no `onChangeEnd` listener, and how this interacts with controlled values and step-aligned bounds.
3. After that context establishes direction, review the shared-state implementation and broaden verification as appropriate. Do not infer rejection solely from high complexity.

### [#11039](https://github.com/adobe/react-spectrum/pull/11039): Preserve measured sizes in auto-height virtualized layouts

**Decision:** Ready for specialist maintainer review of the proposed direction, not merge approval; the rendered auto-height TableView fix remains author-reported rather than independently verified.

**Complexity:** High: changes core ListLayout invalidation and its TableLayout subclass, affecting shared virtualized consumers.

**Impact/severity:** Medium: wrapped rows become blank or unreachable through page scrolling. The issue's maintainer identifies a fixed table height with internal scrolling as a practical alternative when that UX is acceptable.

**Merge risk:** Medium: shared cache invalidation changes with no rendered-table test in the patch; this run did not perform the full low-complexity red-flag review.

#### What matters

- The [patch](https://github.com/adobe/react-spectrum/pull/11039/files) preserves measurements when only the scrolling axis changes size. TableLayout marks column-width and column-definition changes as width invalidations.
- The [issue discussion](https://github.com/adobe/react-spectrum/issues/11035#issuecomment-7176896778) supports investigating a real sizing bug but explicitly calls the original explanation speculative. The author now supplies a concrete invalidation explanation and reports Chromium verification.
- Three ListLayout tests cover vertical/horizontal measurement retention and cross-axis invalidation. They do not render the auto-height S2 table or exercise the changed TableLayout branches.
- No new public API or DOM/CSS contract is added; resize invalidation behaviour changes. The supplied StackBlitz is provided but not inspected under the URL restriction.

#### Would have done

**Labels (proposed)**

- Bot-eligible addition: `ai-reviewed` for this analysed revision.
- Bot-eligible addition: `merge-risk: medium` for shared invalidation changes and the rendered-table verification gap.
- Maintainer-only recommendation: `ready for review` for a layout specialist to assess the direction and implementation.
- Removals: none; there are no existing labels.

**Maintainer next step**

1. Review the scroll-axis retention rule alongside TableLayout's column invalidation and protected subclass behaviour.
2. Verify the described auto-height wrapping/page-scroll scenario and column changes in a trusted review environment; add rendered coverage if needed. The layout unit tests alone do not prove the reported symptom is fixed.
3. Compare the older measured-height work below for architectural overlap, without treating it as a competing fix or closing either item on current evidence.

## Member PRs skipped

- [#11037: SideNavPanel collapse toggle export](https://github.com/adobe/react-spectrum/pull/11037): REST `author_association: MEMBER`; `rsp-core` proposed; analysis skipped (member PR).

#### Would have done: #11037

**Labels (proposed)**

- Bot-eligible addition: `rsp-core` for verified member authorship.
- Removals: none; preserve `ready for review` and `S2`.

**Maintainer next step**

No substantive triage recommendation; member analysis skipped.

- [#11036: Automate example app testing](https://github.com/adobe/react-spectrum/pull/11036): REST `author_association: MEMBER`; `rsp-core` proposed; analysis skipped (member PR).

#### Would have done: #11036

**Labels (proposed)**

- Bot-eligible addition: `rsp-core` for verified member authorship.
- Removals: none; there are no existing labels.

**Maintainer next step**

No substantive triage recommendation; member analysis skipped.

## Evidence and verification

### #11038: Existing behaviour, test boundaries and compatibility

All comments on [#7737](https://github.com/adobe/react-spectrum/issues/7737) were read: the single maintainer response points to the shared hook's focus handling. The report specifies RSP 3.30.0, combobox types 3.10.0, Chrome/all browsers and macOS Sonoma 14.2.1, with mobile-view reproduction steps and a CodeSandbox. The external example was provided but not inspected. No known-working version establishes a regression.

On `origin/main`, MobileComboBox passes no user focus handlers to its div trigger. The tray already receives the user props through `useComboBox`; therefore the PR's blanket statement that neither element calls the callbacks is broader than source evidence establishes. The new logical-field tracker plausibly fixes missing trigger entry/exit handling.

The shared [useComboBox blur handler](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/react-aria/src/combobox/useComboBox.ts#L272-L301) already ignores focus moving into the tray popover before calling the supplied blur callback. MobileComboBox intentionally moves focus to the dialog to hide the keyboard during touch scrolling; the [existing interaction test](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/@adobe/react-spectrum/test/combobox/ComboBox.test.js#L4322-L4353) covers that transfer but not user callback counts. This is a verification gap, not evidence that the new handler necessarily fires a false blur on every internal transfer.

The added integration test would fail before the patch because trigger focus does not reach `onFocus`. It observes focus and event delivery rather than private state. Its keyboard-only sequence cannot establish all mobile dismissal paths, and its callback-count assertions miss the div/input event-target mismatch.

No added arbitrary timers, accessibility attribute removal, DOM poking or user-agent sniffing was found. Timers, existing assertions and pre-existing compiler suppressions elsewhere are not attributed to this patch. Public signatures and DOM/class/data/CSS structure do not change; the compatibility concern is newly delivered callbacks with an input-typed div event.

The [trusted validation docs](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/@adobe/react-spectrum/docs/combobox/ComboBox.mdx#L688-L715) describe `<Form validationBehavior="native">` with `<ComboBox isRequired>` and submit validation. That can support ordinary required-field validation, not replace arbitrary custom blur callbacks. No documented prop or supported composition was found that repairs this mobile event contract without library changes; no `has workaround` or `needs decision` label is proposed solely from this partial alternate path.

Searches found no competing implementation of #7737. [#11003](https://github.com/adobe/react-spectrum/pull/11003) changes non-field presses in desktop popovers and explicitly excludes mobile trays. [#10885](https://github.com/adobe/react-spectrum/pull/10885) addresses synthetic `useFocusWithin` blur while actual focus remains inside, not missing mobile trigger callbacks. Merged [#6008](https://github.com/adobe/react-spectrum/pull/6008) fixes the optional-button check in the shared hook; that logic is already in the baseline and does not wire the mobile trigger.

### #11034: API behaviour and related Slider work

The full diff was read for classification, summary, API/compatibility and duplicate assessment only. It adds a React-version/environment-dependent early effect for the bounds ref, changes drag-release commits, and adds RAC interaction tests. No public type, DOM structure, class, data attribute or CSS variable changes are present.

Baseline `updateDragging` directly emits `valuesRef.current` when an `onChangeEnd` consumer exists. The patch can instead update state on release and notify `onChange` before `onChangeEnd`; the public numerical behaviour also changes from retaining the drag value to clamping against current bounds. Its use of clamping rather than the baseline's ordinary `snapValueToStep` makes non-step-aligned bounds an API-review question, not a verified test failure in this run.

Merged [#10952](https://github.com/adobe/react-spectrum/pull/10952) changes the same hook but avoids repeated unchanged `onChange` emissions during pointer movement; its early return is already present in `origin/main`, while the stale release path remains. Merged [#10978](https://github.com/adobe/react-spectrum/pull/10978) adds editable Slider values in the component layer and does not change this hook. Closed, unmerged [#10498](https://github.com/adobe/react-spectrum/pull/10498) adds tick/snap-point APIs and a pointer-offset fix, not current-bound release clamping. None is established as a duplicate or an already-merged solution.

No working/failing version transition is supplied. The author calls the cases regression tests, which is not evidence that previously released behaviour regressed; no `regression` label is proposed.

### #11039: Related cache work and verification limits

Both comments on [#11035](https://github.com/adobe/react-spectrum/issues/11035) were read. The report concerns S2 1.8.2, RAC 1.22.1 and React 19.3.1 on Chrome/macOS, with a 128-row wrapping table and page-scroll steps. The fixed-height workaround changes the desired UX but is explicitly supported by the maintainer when internal scrolling is acceptable.

The full diff was read for classification, summary, API/compatibility and duplicate assessment, not a full red-flag review. The baseline still invalidates all measurements on `sizeChanged`. The patch changes that protected invalidation policy without changing its signature, so custom subclasses and both orientations deserve attention even though no new public prop is introduced.

Closed, unmerged [#10647](https://github.com/adobe/react-spectrum/pull/10647) and its open [#10708](https://github.com/adobe/react-spectrum/issues/10708) concern preserving previous heights across column resizes and allowing content to shrink. #11039 instead retains measurements for scroll-axis-only resizing and deliberately continues invalidating column changes. These share cache machinery but have different triggers and scope; neither is established as a duplicate, and no closure recommendation or CLA-based ranking is warranted.

The reported Chromium reproduction result is attributed to the author. All three analysed heads report no failing CI context other than #11038's CLA, but job logs and actual browser-job coverage were not inspected. Successful contexts do not prove these particular interactions ran. No PR tests, reproduction code or scripts were executed.

## Run notes

### Scope and discovery

Window: the previous PR digest's final discovery cutoff, `2026-11-25T17:17:26Z`, through final discovery at `2026-11-26T16:24:00Z`. Discovery time avoids a gap between the previous scan and its later commit.

Initial and final explicit GETs of the open-pulls endpoint each paginated all 138 open PRs in pages of 100 and 38. Both found the same five in-window PRs, all non-draft, non-bot, without `ai-reviewed`; none was release preparation. The two verified members were identified before reading diffs, CI, linked issues or discussions, and received no substantive analysis.

For the other authors, `CONTRIBUTOR` (okeken) and `NONE` (itisrmk and Xapollon430) do not verify core membership. Each collaborator-permission GET failed with HTTP 403, "Must have push access to view collaborator permission." No CODEOWNERS exists in the standard `.github/`, root or `docs/` locations on `origin/main`; membership therefore remains unverified and normal triage was used.

Duplicate discovery used paginated all-state exact issue references (`7737`, `11035`), behaviour searches (`ComboBox onBlur`, `TableView blank`, `slider bounds`, `onChangeEnd`), `ListLayout`, and recent `MobileComboBox`, `useSliderState` and Slider/maxValue searches since 2026-10-26. Searches reported `incomplete_results: false`; the 113-result ListLayout search required two pages. Indexed searches are not proof that no duplicate exists.

Analysed heads were unchanged at final discovery: #11038 `3b0db3419e11e463a126a85b1511031994360d0f`; #11034 `bc31eb8b3d63c44229ede6987ffb603bcc9d1a23`; #11039 `b7c4f6c8adf449d1ce3db0b8ba3ae6dbc280e01f`. Member discovery heads: #11037 `c7c62a3948dd2e63db9aa1d13e7fbb9039b59c95`; #11036 `115f579958692492989d001bd2a6dd435313cb3c`. Analysed PR comments, reviews and paginated inline review comments were read; there were no inline comments.

### Boundaries, failures and formatting

Dry run: GitHub access used only allowed `gh pr view`, `gh pr diff`, `gh issue view` and explicit `gh api --method GET` calls. No GitHub writes, notifications, labels, comments, reviews, gists or PR creation occurred. No PR branch, patch, contributor URL, dependency, build, test or reproduction was fetched, checked out, opened or executed. Repository synchronization fetched only the configured origin as prescribed by setup.

All proposed labels already exist in the repository. Each analysed PR has exactly one merge-risk proposal. No analysed diff changes CI workflows, manifests, dependencies, lockfiles, install scripts or build configuration, so no file-triggered "needs security review" flag applies. Member PRs remain exempt from substantive analysis, including file-triggered flags.

The user's explicit requirement for a "Would have done" block for every PR overrides the prompt file's one-line-only member presentation: member blocks contain only the `rsp-core` proposal, label preservation and confirmation of skipped analysis. No other member triage label or substantive recommendation is added.

Read failures: an initial oversized prompt-file read was rejected, then a continuation assumed a nonexistent line 181; bounded reads recovered the full instructions, including lines 145-164. Collaborator permission failures are recorded above. A source search included nonexistent `SpectrumComboBoxProps.ts`; the actual interface was recovered in `ComboBox.tsx`. Large shell outputs were read locally in bounded/compact form. Required synchronization, PR/issue retrieval and discovery succeeded; access failures are not represented as verified membership.

### Synchronization and commit bookkeeping

Verified the sole dedicated checkout `/Users/darobins/dev/react-spectrum-triage` on `triage_support`, no merge in progress or index lock, empty index and absent target digest. Process/session inspection found no other active triage run; app session activity and branch/index/target checks were repeated before writing. Today's issue digest exists but its run is idle and the file was not modified.

`git fetch origin` succeeded. No tracked changes existed outside `.github/triage`; `git merge origin/main --no-edit` returned "Already up to date." Synchronized `origin/main`: `aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2`. Pre-digest HEAD: `7b916e9a741119a80f8391e34bb8a42d312c79af`. There was no conflict or skipped merge.

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-prs-2026-11-26.md`.

Only this exact digest is to be staged after another empty-index check and committed as `chore: add PR triage digest 2026-11-26`, with the prescribed Copilot co-author trailer. The resulting hash and single-file contents are verified separately and reported in the final response to avoid a self-referential edit. The local setup adaptation remains untouched and unstaged; its blob hash before writing is `a194d4c22c50544f28e10db1f99d70fd47c948de`. No branch switch, additional checkout or push occurred.
