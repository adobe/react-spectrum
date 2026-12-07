# Issue triage digest: 2026-12-06

## At a glance

- 7 new open issues discovered since the previous issue digest; 6 analysed, 1 excluded by existing labels, and 0 verified team authors skipped.
- Prioritise Sheet navigation blocking and multi-select ComboBox selection feedback. Button ordering, RadioGroup names, and dialog focus restoration already have open fix PRs.
- Sheet ownership remains a routing-lifecycle decision; the performance proposal lacks a realistic hydration case. Reproductions and claimed test results were read, not executed or independently confirmed.

### [#11086](https://github.com/adobe/react-spectrum/issues/11086): Sheet exit survives an Activity hide

**Decision:** Ready for a focused lifecycle decision, not an agreed fix; determine whether hiding a closing Sheet must complete its exit, rather than treating this as the previously closed application-scroll case.

**Impact/severity:** High, provisionally: returning to a cached route reportedly leaves a backdrop blocking the page until reload, with no verified supported workaround.

**Complexity:** Medium: observer cleanup, exit completion, and reactivation must agree without breaking ordinary sheet animations.

#### What matters

- The reporter describes normal Next.js cached navigation: "the page cannot be used until they reload." The supplied inline Activity reproduction reportedly hangs in Chromium on both touch and desktop viewports.
- [Main's Sheet lifecycle](https://github.com/adobe/react-spectrum/blob/696a92fccf42f075f0bcddcfbbe587c0098de506/packages/react-aria-components/src/Sheet.tsx#L287-L318) disconnects the observer during ref cleanup; exit completion separately waits for an event dispatched by that observer. This supports the proposed failure mechanism, not the claimed reproduction frequency.
- [The maintainer asks whether this belongs to Next.js](https://github.com/adobe/react-spectrum/issues/11086#issuecomment-7445194375): "Seems like the sheet should stay mounted and un-hidden ... at least until it's done animating out?" That compatibility question is unresolved.
- The inline reproduction was read only. No last-known-working version is supplied; occurrence in both 1.22.1 and 1.23.0 does not establish a regression.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `Sheet`, `RAC` for the component/layer; `needs decision` for Activity hide versus exit ownership; `ai-reviewed` for completed dry-run analysis.
- Maintainer-only recommendation: `ready for review` for the bounded lifecycle question and readable reproduction, not approval of either suggested fix.
- Remove none.

**Maintainer next step**

1. Decide whether a closed sheet hidden by Activity must settle its pending exit, or whether the router must keep it visible until completion; explicitly address the existing Next.js question.
2. In a trusted environment, reproduce close, hide, and reveal against unmodified packages, including a hide before completion and a hide after completion.
3. If library-owned, cover interrupted cleanup and reactivation without relying on arbitrary delays. Do not recommend the reporter's layout-cleanup remount technique as an established supported workaround.

### [#11097](https://github.com/adobe/react-spectrum/issues/11097): Multi-select ComboBox selection feedback

**Decision:** Ready for accessibility investigation; verify selection and deselection feedback on current VoiceOver before agreeing to additional live announcements.

**Impact/severity:** High, provisionally: affected screen-reader users reportedly cannot tell whether their selection changed and can reverse it by retrying; no validated supported workaround is established.

**Complexity:** Medium: selection-delta announcements need localisation, deselection/count coverage, and checks against native screen-reader announcements.

#### What matters

- The report says "picking or un-picking an option from the open list is not announced" on VoiceOver/Safari/macOS with RAC 1.23.0, and provides keyboard steps and a [StackBlitz reproduction](https://stackblitz.com/edit/jzv3eu7m?file=src%2FApp.tsx). The reproduction was provided but not inspected.
- [The selection effect on main](https://github.com/adobe/react-spectrum/blob/696a92fccf42f075f0bcddcfbbe587c0098de506/packages/react-aria/src/combobox/useComboBox.ts#L460-L475) still says "TODO: do we need to do this for multi-select?" and depends on the single selected item/key. Main's multi-select state sets that key to null.
- [Earlier VoiceOver investigation](https://github.com/adobe/react-spectrum/issues/10220#issuecomment-4735971934) found custom announcements "interrupting the original announcements." That concerned item navigation, not the new report's pick/un-pick feedback, but changes the safety requirements for a proposed fix.
- The reporter explicitly says the attachment shows an older, non-RAC control: "It shows the impact on people, not a React Aria bug." It is not verification of this defect, and was not opened.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ComboBox`, `RAC` for component/layer; `accessibility` for missing selection feedback; `needs investigation` for actual assistive-technology behaviour; `ai-reviewed`.
- Maintainer-only recommendation: `ready for review`; the description, versions, platform, and keyboard steps are sufficient to start a focused investigation.
- Remove none.

**Maintainer next step**

1. Verify both selecting and deselecting the focused option with current VoiceOver/Safari; distinguish missing native feedback from interruption by existing live announcements.
2. Agree which platforms require supplemental feedback and whether a selected-count announcement is necessary. Preserve the section-navigation behaviour established by the earlier fix.
3. Review the author's offered contribution against that result, including localised strings, removal/count changes, and protection against duplicate announcements. No regression label without a working/failing version transition.

### [#11089](https://github.com/adobe/react-spectrum/issues/11089): Deferred dialog focus defeats menu restoration

**Decision:** Ready for focused review alongside [#11095](https://github.com/adobe/react-spectrum/pull/11095); the current source supports a stale-focus race, and the PR proposes cancelling that request rather than adding another delay.

**Impact/severity:** Medium: screen-reader-originated dialog sessions lose the nested menu's return focus, degrading navigation; the report does not establish that the dialog's controls become unreachable.

**Complexity:** Medium: dialog focus intent, the shared safe-focus helper, and delayed refocus need coordinated lifecycle checks.

#### What matters

- The reported final focus is "the `<section role=\"dialog\">` element" instead of the menu trigger after Escape. The inline browser test includes the virtual click and a transition ending before the pending restoration frame; it was read, not run.
- [Safe focus on main](https://github.com/adobe/react-spectrum/blob/696a92fccf42f075f0bcddcfbbe587c0098de506/packages/react-aria/src/interactions/focusSafely.ts#L35-L45) accepts focus on body as lost focus; [FocusScope restoration](https://github.com/adobe/react-spectrum/blob/696a92fccf42f075f0bcddcfbbe587c0098de506/packages/react-aria/src/focus/FocusScope.tsx#L800-L827) waits one frame and restores only while focus remains on body. Those conditions explain the conflict.
- [#11095](https://github.com/adobe/react-spectrum/pull/11095) explicitly closes this issue and guards queued focus requests with intervening focus history. Its claimed browser passes include virtual-click simulation, not physical VoiceOver testing.
- The reporter's passive-effect workaround relies on effect ordering. The documented `autoFocus` path also calls the same deferred helper, so it is not established as a reliable solution to this race.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `Dialog`, `FocusScope`, `RAC` for affected component/shared behaviour; `accessibility`; `ai-reviewed`.
- Maintainer-only recommendation: `ready for review` for the readable reproduction and matching open fix.
- Remove none.

**Maintainer next step**

1. Review #11095 against the nested-menu race and the 500 ms refocus path, including deliberate focus movement, cleanup, genuine body-focus loss, and initial dialog announcement.
2. Validate physical VoiceOver behaviour in a trusted environment before concluding that virtual-click simulation covers the accessibility consequence.
3. Keep this separate from early focus restoration during exit animations; do not add timing workarounds or rely on descendant-effect ordering.

### [#11093](https://github.com/adobe/react-spectrum/issues/11093): Enter submits before the consumer click

**Decision:** Ready for review alongside [#11096](https://github.com/adobe/react-spectrum/pull/11096); retain the event-order bug while offering a supported separate-action pattern for passkey sign-in.

**Impact/severity:** Medium: Enter reportedly selects the wrong login path, but a non-submitting passkey action can avoid coupling authentication to submit-button click order.

**Complexity:** Medium: shared press handling must preserve native submission, cancellation, and one activation across keyboard and pointer inputs.

#### What matters

- The report says passkey preparation "ends up happening after the submit handler" on Enter, producing a username/password error. It identifies S2 1.9.0 and RAC 1.23.0 on Chrome/Firefox, Ubuntu.
- [The event-sequence comment](https://github.com/adobe/react-spectrum/issues/11093#issuecomment-7460691778) contrasts Enter's native click/submission before keyup with [main's synthetic click on keyup](https://github.com/adobe/react-spectrum/blob/696a92fccf42f075f0bcddcfbbe587c0098de506/packages/react-aria/src/interactions/usePress.ts#L513-L530). #11096 targets precisely that ordering.
- The author responded to the maintainer's editor-link request with a [StackBlitz source link](https://github.com/adobe/react-spectrum/issues/11093#issuecomment-7446641942). It is provided but not inspected, not missing.
- One native-control reproduction sentence says "Submit, click", contradicting the report's native-control table. Confirm that detail; it does not erase the separately supported hook timing difference.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `Button`, `Form`, `S2`, `RAC` for component/layers; `has workaround` for separating the passkey action from native submission; `ai-reviewed`.
- Maintainer-only recommendation: `ready for review`; request clarification of the contradictory native-control sentence during review, without treating the already-supplied editor link as absent.
- Remove none.

**Maintainer next step**

1. Review #11096 for consumer click-before-submit ordering, `preventDefault`, and exactly one click/press with Enter, Space, mouse, and virtual activation.
2. Suggested answer for the app-specific flow: use a non-submitting passkey button and the documented `onPress` action. `startPasskeySignIn` must own completion of that authentication path, rather than depend on an automatic form submit:

   ```tsx
   <Form onSubmit={onPasswordSubmit}>
     <Button type="button" onPress={startPasskeySignIn}>
       Sign in with a passkey
     </Button>
     <Button type="submit">Sign in with a password</Button>
   </Form>
   ```

   See [S2 Button events](https://react-spectrum.adobe.com/s2/Button#events) and [S2 Form](https://react-spectrum.adobe.com/s2/Form). Merely replacing `onClick` with `onPress` on the same submit button is not a demonstrated ordering fix.

### [#11087](https://github.com/adobe/react-spectrum/issues/11087): RadioGroup keeps its initial form name

**Decision:** Ready for focused review alongside [#11090](https://github.com/adobe/react-spectrum/pull/11090); the name's mount-only storage is supported by current source, and the proposed fix is local.

**Impact/severity:** Medium: reordered field-array rows can submit under the wrong key or share a native radio group; stable field identifiers are a practical alternate path only where the application's form contract permits them.

**Complexity:** Low: use the explicit current name while retaining a generated fallback; changing the shared ID helper is unnecessary for this issue.

#### What matters

- The report gives the concrete sequence "A removed -> Row B=rows.1.side" followed by B and C sharing that name. Consequences include native unchecking, lost submitted values, and required-validation grouping.
- [Main's RadioGroup hook](https://github.com/adobe/react-spectrum/blob/696a92fccf42f075f0bcddcfbbe587c0098de506/packages/react-aria/src/radio/useRadioGroup.ts#L144-L150) uses `useId(name)`; [the ID helper](https://github.com/adobe/react-spectrum/blob/696a92fccf42f075f0bcddcfbbe587c0098de506/packages/react-aria/src/utils/useId.ts#L35-L44) stores its default in state. A later name is not read through that path.
- [#11090](https://github.com/adobe/react-spectrum/pull/11090) closes the issue and changes the hook to `name ?? defaultGroupName`. Its description still shows `name || defaultGroupName`, so review the live diff rather than that stale example.
- A complete inline project, steps, package versions, Windows 11, and Chromium/WebKit details are supplied. It was read only; no last-known-working release establishes a regression.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `RadioGroup`, `RAC` for component/layer; `has workaround` for stable explicit names where the form contract allows them; `ai-reviewed`.
- Maintainer-only recommendation: `ready for review`.
- Remove none.

**Maintainer next step**

1. Review #11090 with a row removal/addition scenario that checks native exclusivity, submitted values, and required validation, not just the name attribute.
2. Check explicit-name changes and the generated fallback, including an empty string; the live nullish fallback differs from the PR description.
3. Suggested answer where stable field keys are accepted: keep the explicit name tied to the row's stable ID instead of its current position, for example:

   ```tsx
   <RadioGroup name={`rows.${row.id}.side`} aria-label="Delivery side">
     <Radio value="home">Home</Radio>
     <Radio value="away">Away</Radio>
   </RadioGroup>
   ```

   See [RAC RadioGroup](https://react-aria.adobe.com/RadioGroup). This requires a stable-ID form contract; it is not a drop-in fix for positional server field names. Avoid recommending remounts that discard focus or validation display.

### [#11094](https://github.com/adobe/react-spectrum/issues/11094): Viewport measurement during module evaluation

**Decision:** Not ready to endorse the proposed scheduling change; answer the maintainer's realistic-workload question and establish safe keyboard-baseline timing first.

**Impact/severity:** Unknown: synchronous measurement is supported by source, but the synthetic workload's shorter script task does not establish faster useful rendering or a blocked production workflow.

**Complexity:** Unknown: the necessary change is not established; a safe initial-baseline policy may affect shared keyboard detection and resize/focus ordering.

#### What matters

- [Main's keyboard setup](https://github.com/adobe/react-spectrum/blob/696a92fccf42f075f0bcddcfbbe587c0098de506/packages/react-aria/src/utils/keyboard.tsx#L258-L279) synchronously calls `getTouchScreen` at evaluation once the document is past loading; that helper reads viewport dimensions.
- The reporter's 20,000-element benchmark explicitly says "the work isn't saved, it moves out of the script task into the frame"; next-frame time is not improved by their reported numbers. The external reproduction repository is provided but not inspected.
- [A maintainer asks](https://github.com/adobe/react-spectrum/issues/11094#issuecomment-7465797640), "Under which realistic scenario would the style be dirty during module eval?" [Another asks](https://github.com/adobe/react-spectrum/issues/11094#issuecomment-7465476035), "Why both the raf and the settimeout?" Neither has an author answer in the available comments.
- Main already documents that WebKit may resize before focus. Delaying the baseline cannot be assumed safe merely because a frame usually precedes input.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `RAC` for the reported affected library consumers; `needs investigation` for the performance consequence; `waiting on author` for the specific unanswered workload/timing evidence; `needs decision` for when the keyboard baseline must be valid; `ai-reviewed`.
- No maintainer-only readiness recommendation yet. Remove none.

**Maintainer next step**

1. Request a minimal realistic hydration/import-order case, including where pending style invalidation originates, and a trace separating module work from next-frame and usable-interaction timing.
2. Request an explanation of both scheduling stages and evidence for focus, resize-before-focus, keyboard-already-open, and orientation events before the deferred baseline.
3. Decide the initialization guarantee before accepting a scheduling strategy. Do not recommend `requestAnimationFrame` plus `setTimeout` as an established workaround, or propose `regression` without a working/failing version comparison.

## Evidence and verification

### #11086: Distinct Sheet completion paths

[Exit completion on main](https://github.com/adobe/react-spectrum/blob/696a92fccf42f075f0bcddcfbbe587c0098de506/packages/react-aria-components/src/Sheet.tsx#L450-L455) returns a promise waiting for `react-aria-sheet-close`. The ref cleanup disconnects the observer without settling that promise; reattaching initializes a new local `hasEntered`. This is source support for the cleanup hole, not proof of React/Next.js runtime timing.

[#10877](https://github.com/adobe/react-spectrum/issues/10877) was closed after application code interrupted exit by writing scroll position; [the maintainer described that interference](https://github.com/adobe/react-spectrum/issues/10877#issuecomment-6482335035). Here the asserted interruption is Activity's ref cleanup, with no application scroll write. [#10897](https://github.com/adobe/react-spectrum/issues/10897) concerns an exit observer batch whose final entry is ignored, [#11015](https://github.com/adobe/react-spectrum/issues/11015) concerns interrupted entrance scrolling, and [#10937](https://github.com/adobe/react-spectrum/issues/10937) concerns visibility/entry detection. Shared symptoms do not make these duplicates. No matching fix PR was found by the targeted issue-number/Activity searches.

Reporter-only measurements: Chromium hangs before exit completion in development and production; WebKit does not hang when its exit finishes first. The application's additional local visibility patch is a confounder, but the inline stock-package example is separately supplied. None of these claims was executed.

### #11097: Selection feedback versus navigation feedback

[Multi-select state on main](https://github.com/adobe/react-spectrum/blob/696a92fccf42f075f0bcddcfbbe587c0098de506/packages/react-stately/src/combobox/useComboBoxState.ts#L281-L286) assigns `selectedKey` only for single selection. That excludes the current selection-announcement effect from multi-select; it does not prove what Safari announces natively.

[#10220](https://github.com/adobe/react-spectrum/issues/10220) concerned missing role/selection/position detail while navigating items and led to merged [#10503](https://github.com/adobe/react-spectrum/pull/10503), which restricts custom focus announcements to section changes. The new issue concerns changes to the selected set while focus stays on an option, including deselection and total selected count. Treat it as related, not a duplicate on title alone. Merged [#9525](https://github.com/adobe/react-spectrum/pull/9525) introduced multi-select, but no working multi-select announcement version was identified.

Main's component tests contain multiple-selection and deselection cases; those inspected case names establish existing interaction coverage, not audible feedback coverage. Manual assistive-technology evidence is still required.

### #11089: A merged transition fix is not this focus fix

[The current transition helper](https://github.com/adobe/react-spectrum/blob/696a92fccf42f075f0bcddcfbbe587c0098de506/packages/react-aria/src/utils/runAfterTransition.ts#L47-L85) listens on transitioning elements and runs callbacks when the tracked transitions finish. Closed [#11074](https://github.com/adobe/react-spectrum/issues/11074) concerned detached overlays retained by that tracking; main's listener change addresses that mechanism, not competing focus requests during a connected transition.

Closed [#10955](https://github.com/adobe/react-spectrum/pull/10955) proposed earlier focus restoration while an overlay is still exiting. That is different from this issue's deferred dialog request stealing focus during an already-pending menu restoration.

The supplied version inventory is RAC 1.23.0, react-aria 3.54.0, React 19, Linux/Chromium. #11095's live diff guards both initial focus and delayed refocus using focus history and disposal. Its stated test results are contributor claims, not tests run by this triage.

### #11093 and #11087: Supported application alternatives

[S2 Button documentation source](https://github.com/adobe/react-spectrum/blob/696a92fccf42f075f0bcddcfbbe587c0098de506/packages/dev/s2-docs/pages/s2/Button.mdx#L23-L25) recommends `onPress` for mouse, keyboard, and touch; [button types](https://github.com/adobe/react-spectrum/blob/696a92fccf42f075f0bcddcfbbe587c0098de506/packages/react-aria/src/button/useButton.ts#L68-L72) explicitly support non-submitting and submitting actions. The passkey example separates those actions rather than promising pre-submit asynchronous work.

[RAC RadioGroup documentation source](https://github.com/adobe/react-spectrum/blob/696a92fccf42f075f0bcddcfbbe587c0098de506/packages/dev/s2-docs/pages/react-aria/RadioGroup.mdx#L110-L116) documents an explicit form name; the hook forwards that stored group name to the native radios. The stable-ID example is an application-contract alternative, not a claim that dynamic positional names already work. The report's broader speculation about changing `id` in other hooks was not established and is outside this issue.

No duplicate issue was established for either report. Their matching open PRs are fixes in progress, not grounds to skip issue triage or claim that main already fixes them.

### #11094: Measurement limits

Source establishes a synchronous geometry read; forced style/layout work additionally depends on dirty document state. The reported 15-run medians and Chromium/WebKit comparisons were not independently verified. There is no demonstrated reduction in total rendering work or realistic hydration result.

Main's `perf/README.md` requires representative user-visible workloads and explicitly places hydration outside the existing harness coverage. Running an unrelated mounting benchmark would not verify this claim; no benchmark or issue-supplied script was run.

## Run notes

### Scope and discovery

Date uses the dedicated checkout's local time, `2026-12-06` (UTC-08:00). Run cutoff is the supplied `2026-12-07T04:38:14.129Z`; the preceding issue digest's cutoff is `2026-12-04T16:36:05Z`.

- Last-24-hours discovery, `created:2026-12-06T04:38:14Z..2026-12-07T04:38:14Z`, returned only #11097.
- Since-previous-digest discovery, `created:2026-12-04T16:36:05Z..2026-12-07T04:38:14Z`, returned 7 open issues. Six had no labels; [#11092](https://github.com/adobe/react-spectrum/issues/11092) already had `enhancement`, a non-component label, and was excluded without analysis or proposals.
- A paginated GET of `repos/adobe/react-spectrum/issues?state=open&since=2026-12-04T16%3A36%3A05Z&sort=created&direction=desc&per_page=100`, excluding PRs, independently found the same 7 creations plus 6 older updated issues. Updates alone did not make the older issues eligible.

The two 100-result creation-window queries were not truncated. Broad duplicate searches used 15-30 result limits and some hit their limits; they are bounded discovery, not an exhaustive duplicate census. Follow-up title, mechanism, and issue-number searches narrowed the relevant relationships. Open and closed results were included, and directly matching PRs were read through permitted views and GET file patches.

### Membership and labels

The discovery API returned `author_association: NONE` for all 7 new issues. Before analysis, that evidence was checked against the member/core-contributor criteria in `pull-requests.md` step 0. `git show origin/main:.github/CODEOWNERS` failed with exit 128 because the path does not exist; an origin/main tree listing found no CODEOWNERS file at another location. No verified write permission or maintainer-confirmed membership evidence was established for these authors. Membership remains unverified, so normal triage was followed; no authors were classified from usernames or employment.

Repository labels were read through a paginated GET. Every proposed label exists. No new label creation is proposed. No supported working/failing release transition was found for any analysed issue, so no bot-eligible `regression` label is proposed.

### Checkout and synchronization

Verified `/Users/darobins/dev/react-spectrum-triage` on `triage_support`, no merge in progress, an empty index, no existing target digest, and no other active triage session. Shared-checkout activity was checked again before writing; only this run was active.

`git fetch origin` succeeded. `git merge origin/main --no-edit` succeeded without conflicts, incorporating `696a92fccf42f075f0bcddcfbbe587c0098de506`; resulting merge commit: `fca12f16ecf8102d6c756898ebbfcbe5a0f9f3f2`. Source and documentation analysis used that origin/main revision only.

The pre-existing local `.github/triage/setup.md` adaptation was preserved and left unstaged. No source, tests, existing digest, or unrelated user file was edited.

Read-only PR snapshots: #11096 head `2ab56c180eefccb1d6187f2edd1cc5b505e3482a`; #11090 head `1e87c9eccd3f59cb528d8a7ebd965f8dedf93697`; #11095 head `173ca5e3976d22de6d1d58dad56e6f2560d16a44`. All three were open and reported base `944367b885a082ad63b680f5152724af54f12dc0`. PR descriptions and patches may change after this snapshot.

Digest path: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-issues-2026-12-06.md`. Only this file is selected for the digest commit, with message `chore: add issue triage digest 2026-12-06` and the required Copilot co-author trailer. The verified digest commit hash is reported in the final response, avoiding a self-referential commit hash in this file.

### Boundaries

Dry run: GitHub access used only `gh issue list/view`, `gh pr view`, `gh search issues/prs`, and `gh api --method GET`. No comments, labels, edits, closure, assignments, gists, issue/PR creation, or other GitHub writes; no push. Issue-supplied URLs, including attachments and reproduction repositories, were not opened. No untrusted code or tests were executed. Suggested examples were derived from origin/main APIs and docs, not copied from issue code.
