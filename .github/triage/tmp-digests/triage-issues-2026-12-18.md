# Issue triage digest: 2026-12-18

## At a glance

- 5 eligible issues analysed; none excluded or verified as team-authored.
- DateField's silent date correction needs an API decision. Two other reports already have open fixing PRs; the UAE weekend correction has maintainer agreement.
- Main synchronization conflicted and was aborted. Analysis uses fetched `origin/main`; reproductions were read, never executed.

### [#11150](https://github.com/adobe/react-spectrum/issues/11150): Reject impossible dates rather than silently correcting them

**Decision:** Ready for a maintainer API decision, not implementation review; coordinate with the existing invalid-display discussion in #9624 before choosing an opt-in contract.

**Impact/severity:** Unknown. The reporter describes incorrect birth dates being saved, but downstream consequences, frequency and recovery are not established; no supported way to recover the original invalid entry was found.

**Complexity:** High. Preserving invalid segments while withholding a value and reporting validation crosses state, hooks and component APIs.

#### What matters

- The [report](https://github.com/adobe/react-spectrum/issues/11150) says `02/30/2001` becomes `02/28/2001` on blur and asks to retain the typed segments and report invalidity.
- [The original change](https://github.com/adobe/react-spectrum/pull/9510) explicitly says values are constrained on blur. Current source still does this; the transition is supported history, but is not by itself evidence of an unintended regression.
- [An earlier discussion](https://github.com/adobe/react-spectrum/issues/9624#issuecomment-4546648490) describes the same inability to tell users their impossible date was corrected. Its original report concerns incomplete fields, so the newer, complete-invalid-date scope should not be discarded as an exact duplicate.
- A StackBlitz is **provided but not inspected** under the URL restriction. Written steps and environment details are sufficient to discuss the API; the healthcare consequence remains reporter evidence.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `DateField`, `needs decision`, `ai-reviewed`. The unresolved question is whether to support preserving complete invalid input, and how validation and controlled values would behave.
- Maintainer-only: no `ready for review` yet; no `regression` recommendation solely from the intentional blur change.
- Removals: none.

**Maintainer next step**

1. Coordinate the complete-invalid-date request with #9624 and the analogous NumberField feedback in #1879. Decide between an opt-in validation mode and a supported display-validity signal.
2. Specify what happens to the last valid controlled value, `onChange`, native/ARIA validation and visible segments. Avoid clearing all segments as a side effect of returning `null`.
3. Before implementation review, verify the supplied reproduction in an approved environment and establish the actual record-integrity impact. No existing-API answer was established.

### [#11157](https://github.com/adobe/react-spectrum/issues/11157): First press lost after re-enabling a disabled button

**Decision:** Sufficient detail for maintainer investigation, but already covered by item 13 of open PR #10786; coordinate that fix rather than request a competing implementation.

**Impact/severity:** Medium. Refresh and resend-code interactions lose a press; another press works, and pending state provides a supported alternate path for asynchronous actions only.

**Complexity:** Low for the reported defect. The stale-state path is localized in `usePress`; the broader linked PR's scope is not a complexity rating for this issue.

#### What matters

- The [report](https://github.com/adobe/react-spectrum/issues/11157) describes pressing while disabled, keeping the pointer in place, then losing the first enabled `onPress`. Its written reproduction includes versions, Chrome and macOS.
- Current `onPointerDown` sets press state without a disabled guard, while `triggerPressStart` exits when disabled. The pointer-up fallback calls `.click()` but does not independently clear the state in that branch.
- [The linking comment](https://github.com/adobe/react-spectrum/issues/11157#issuecomment-7809020414) points to #10786; its item 13 says, "Tapping a disabled button leaves a press open, so the first press after it's enabled is ignored." That PR is open, not a released fix.
- [A contributor reports](https://github.com/adobe/react-spectrum/issues/11157#issuecomment-7806099547) browser-test results and a resend-code example that is not pending. Those results were not independently run; no known-working version establishes regression.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `usePress`, `Button`, `RAC`, `has workaround`, `ai-reviewed`. The workaround applies to pending async actions, not every legitimately disabled control.
- Maintainer-only: `ready for review`, based on sufficient written reproduction detail, with browser verification still outstanding.
- Removals: none. Do not add `regression` without a known-working/failing version transition.

**Maintainer next step**

1. Review item 13 of #10786 against both pointer and subsequent keyboard presses; retain the issue as the user-facing report rather than close it merely because a PR covers it.
2. Suggested answer for the loading example only: use the documented pending state, which retains focus and announces state changes:

   ```jsx
   <Button isPending={loading} onPress={refresh}>Refresh</Button>
   ```

   See [Button pending state](https://react-aria.adobe.com/Button#pending). This does not resolve disabled countdowns or other non-pending cases.
3. Verify the supplied inline steps in real browsers through an approved workflow. Do not adopt the report's capture-phase event suppression as a general workaround.

### [#11156](https://github.com/adobe/react-spectrum/issues/11156): UAE weekend override is stale

**Decision:** Ready for review of a minimal contribution; follow the maintainer-approved removal of the UAE override and focused tests, not a broad `Intl.Locale` migration.

**Impact/severity:** Low on available evidence. The booking example demonstrates wrong availability, but the reporter explicitly found this outside production; a supported custom availability predicate exists.

**Complexity:** Low. One regional constant and focused date-query tests address the established source discrepancy.

#### What matters

- Current [weekend data](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/@internationalized/date/src/queries.ts#L378-L413) has `AE: [5, 6]`; removing it selects the existing Saturday/Sunday default `[6, 0]`.
- The [report](https://github.com/adobe/react-spectrum/issues/11156) supplies Friday/Sunday examples for `ar-AE` and `en-AE`, controls, version and environment. Its CLDR/Intl comparison is reporter-verified evidence, not independently fetched evidence.
- [A member agrees](https://github.com/adobe/react-spectrum/issues/11156#issuecomment-7814554136): "Let's stick with the more minimal change for this." No matching fixing PR was identified by the searches.
- The StackBlitz is **provided but not inspected**. This is stale regional data, not a supported library regression; no previous correct package version was supplied.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `internationalization`, `has workaround`, `ai-reviewed`.
- Maintainer-only addition: `ready for review`; the written cases and current constant establish a focused review target.
- Removals: none.

**Maintainer next step**

1. Follow the existing invitation to contribute: remove only `AE` and test Friday, Saturday and Sunday for both UAE locales, keeping Saudi Arabia and US controls.
2. Confirm the current regional standard through an approved source-verification workflow before merging; the external CLDR link was not opened here.
3. Suggested interim answer for a UAE business with Saturday/Sunday closure: use the public weekday API in the DatePicker availability callback:

   ```jsx
   import {getDayOfWeek} from '@internationalized/date';

   <DatePicker
     aria-label="Booking date"
     isDateUnavailable={date => getDayOfWeek(date, 'en-US', 'mon') >= 5}
   />
   ```

   Explicit Monday-first numbering makes Saturday/Sunday indices 5/6. See [DatePicker date availability](https://react-aria.adobe.com/DatePicker#date-availability) and [date APIs](https://react-spectrum.adobe.com/internationalized/date/index.html). This application-specific predicate does not fix `isWeekend` itself.

### [#11153](https://github.com/adobe/react-spectrum/issues/11153): Seven S2 components drop unsafe styling props

**Decision:** Ready for review via existing PR #11154; the missing forwarding is supported by current source and the maintainer has already invited the contribution.

**Impact/severity:** Low. Custom appearance disappears, including across layout changes; no essential workflow or accessibility failure is demonstrated.

**Complexity:** Medium. The fix spans seven component paths, shared slider rendering and quiet/collapsed variants without requiring new public props.

#### What matters

- The [report](https://github.com/adobe/react-spectrum/issues/11153) includes an inline reproduction, affected/control components and version/browser/OS details; a hosted sandbox is absent, not required to understand these specific paths.
- Current source does not map the unsafe props consistently: ColorSwatch replaces style/class, ActionMenu filters its trigger props, sliders and ColorSwatchPicker omit style mapping, and quiet CardPreview/collapsed TabList drop the relevant values.
- [The maintainer response](https://github.com/adobe/react-spectrum/issues/11153#issuecomment-7795867810) says, "Seems fairly straightforward, want to open a PR?" [PR #11154](https://github.com/adobe/react-spectrum/pull/11154) explicitly closes this issue and covers all seven paths; it is still open.
- Claimed pre/post-fix test results in that PR are author evidence only. No issue code or linked PR tests were executed here, and no prior working release establishes regression.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `S2`, `ColorSwatch`, `ActionMenu`, `Slider`, `RangeSlider`, `ColorSwatchPicker`, `Card`, `Tabs`, `ai-reviewed`. `Card` and `Tabs` cover the CardPreview and TabList paths.
- Maintainer-only addition: `ready for review`, for the issue's clear reproduction and established fixing PR.
- Removals: none; no unsupported `regression` proposal.

**Maintainer next step**

1. Review #11154 against the documented unsafe-style contract and all reported layouts; preserve swatch background and quiet-card press effects when merging custom styles.
2. Confirm that tests observe classes and inline styles on the intended elements, including the ActionMenu trigger and collapsed TabList wrapper.
3. Prefer documented `styles` overrides where supported, but do not present them as a universal replacement for the missing unsafe props or recommend internal-DOM styling.

### [#11160](https://github.com/adobe/react-spectrum/issues/11160): Global setup outlives an unmounted application

**Decision:** Ready for a lifecycle/API decision, not implementation review; establish ownership across concurrent roots and library copies before promising a public teardown.

**Impact/severity:** Unknown. Source supports surviving global effects, but retained heap size, accumulation and user-visible failures are not demonstrated.

**Complexity:** High. A safe contract spans focus tracking, transition/keyboard utilities, shared prototype patches and multi-copy compatibility.

#### What matters

- The [report](https://github.com/adobe/react-spectrum/issues/11160) asks for cleanup after `root.unmount()` in micro-frontends and embedded widgets, ideally "One `teardown()` that covers all of it."
- Focus tracking installs an anonymous `beforeunload` listener that its teardown does not remove. Transition/keyboard setup discards cleanup functions; Hidden patches four template-prototype members at module evaluation.
- These paths support the lifecycle concern, not the stronger claim that an entire app bundle is retained or that retention grows with each unmount. No runnable reproduction, heap evidence or full environment inventory is supplied.
- [Landmark singleton PR #3966](https://github.com/adobe/react-spectrum/pull/3966) is relevant ownership precedent, not a complete teardown solution. No exact duplicate or already-complete fix was identified.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `RAC`, `Focus`, `needs decision`, `ai-reviewed`. Decide whether global lifecycle cleanup is supported, and who may tear down effects still needed by another root/copy.
- Maintainer-only: no `ready for review` until the contract and reproduction scope are established.
- Removals: none. Do not add `waiting on author` solely because the API decision is pending.

**Maintainer next step**

1. Decide whether to offer public cleanup, reference-counted setup, or an explicit documented page-lifetime ownership model. Restoring another copy's live prototype patch must be avoided.
2. Request a minimal single-copy and two-copy unmount example, versions/browser/OS, and heap-retainer evidence identifying what remains reachable. Do not treat a public export of private focus teardown as a complete fix.
3. Separate the removable focus-unload listener from the wider lifecycle guarantee, with hydration/focus compatibility reviewed before changing shared patches.

## Evidence and verification

### #11150: Intentional constraint versus validation API

[State confirmation](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/react-stately/src/datepicker/useDateFieldState.ts#L422-L435) explicitly converts complete invalid display state to a real date and calls `setDate`; [the hook](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/react-aria/src/datepicker/useDateField.ts#L104-L115) calls it before blur validation. The report specifies `react-aria` 3.53.1, `react-stately` 3.51.0, Chrome and macOS 26.7.3.

#9510, merged 2026-01-29, establishes the intended transition. In #9624, [a member confirms invalid dates are coerced](https://github.com/adobe/react-spectrum/issues/9624#issuecomment-3887552473), and [another suggests marking partial input invalid](https://github.com/adobe/react-spectrum/issues/9624#issuecomment-3978396970). Later complete-invalid-date comments overlap #11150 directly, while #9624's original incomplete-field case differs. [#1879](https://github.com/adobe/react-spectrum/issues/1879) concerns NumberField parsing/clamping transparency, not a date implementation duplicate.

### #11157: Stale press state, not the older propagation issue

[Press start/end guards](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/react-aria/src/interactions/usePress.ts#L227-L279), [disabled cancellation](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/react-aria/src/interactions/usePress.ts#L336-L346), [pointer-down state](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/react-aria/src/interactions/usePress.ts#L562-L612) and [pointer-up fallback](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/react-aria/src/interactions/usePress.ts#L673-L710) support the proposed stale-state mechanism by reading, not execution. Reported failing versions are RAC 1.22.1 / `react-aria` 3.53.1; the reporter also identifies the same code in 1.23.0 / 3.54.0. Neither is a known-working baseline.

[Button's pending event filtering](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/react-aria-components/src/Button.tsx#L200-L214) supports the limited pending answer. Closed [#6128](https://github.com/adobe/react-spectrum/issues/6128) concerns nested disabled-control propagation; its closure rationale does not resolve first-press loss after re-enabling.

### #11156: Constant, supported alternative and external-data limit

`queries.ts` retains the UAE override; its public `getDayOfWeek` accepts an explicit first day and returns 0-6 relative to it ([source](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/@internationalized/date/src/queries.ts#L84-L100)). The DatePicker docs use `isWeekend` inside `isDateUnavailable`. The existing date-query test file does not import or contain `isWeekend`.

Reported environment: `@internationalized/date` 3.12.4, Node 26.8.2 and macOS. Neither the external CLDR source nor the StackBlitz was accessed; source inspection confirms the current result mechanism, while the regional-policy correction is supported by the reporter and maintainer agreement.

### #11153: Specific forwarding gaps

[ColorSwatch](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/@react-spectrum/s2/src/ColorSwatch.tsx#L82-L124) installs its own style/class without incorporating the unsafe props; [ActionMenu](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/@react-spectrum/s2/src/ActionMenu.tsx#L59-L79) does not explicitly forward them to ActionButton. [SliderBase](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/@react-spectrum/s2/src/Slider.tsx#L431-L442), shared by RangeSlider, and [ColorSwatchPicker](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/@react-spectrum/s2/src/ColorSwatchPicker.tsx#L63-L92) map the class but not `UNSAFE_style`.

[Quiet CardPreview](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/@react-spectrum/s2/src/Card.tsx#L599-L617) substitutes press-scale style; [collapsed TabList](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/@react-spectrum/s2/src/Tabs.tsx#L291-L315) supplies neither unsafe prop. The [UnsafeStyles contract](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/@react-spectrum/s2/src/style-utils.ts#L401-L412) documents these as last-resort element styles/classes.

Reported environment: S2 1.9.0, React/React DOM 19.3.1, RAC 1.23.0, Chrome 159.0.8154.59 and macOS 27.2.1. The inline reproduction was read only; #11154's implementation, checks and test results were not independently reviewed as a PR triage.

### #11160: Cleanup functions exist but are not owned collectively

[Focus tracking](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/react-aria/src/interactions/useFocusVisible.ts#L228-L315) provides teardown but leaves its anonymous unload listener; the public focus-visible export omits `addWindowFocusTracking`, while the private interactions export includes it. The historical claim that it was previously public was not independently established.

[Transition setup](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/react-aria/src/utils/runAfterTransition.ts#L89-L114) and [keyboard setup](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/react-aria/src/utils/keyboard.tsx#L258-L279) ignore `addEvent` cleanup returns. The callback cancellation returned by `runAfterTransition` is not teardown of those global listeners. [Hidden](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/react-aria/src/collections/Hidden.tsx#L24-L62) patches template prototypes without a copy-ownership guard.

Closed, unmerged [#9665](https://github.com/adobe/react-spectrum/pull/9665) concerns shadow-root focus-event scope, not app-unmount cleanup. Merged [#5569](https://github.com/adobe/react-spectrum/pull/5569) concerns Strict Mode transition handling; current source still installs page-level listeners. Neither establishes a fix for the requested lifecycle contract.

## Run notes

### Scope and discovery

Date: `2026-12-18`, Australian local date. Frozen discovery upper boundary: `2026-12-17T21:00:57Z`. The previous digest records cutoff `2026-12-16T21:01:06Z`; this run uses the since-last-digest option, including that boundary second.

Initial `gh issue list --repo adobe/react-spectrum --state open --search 'created:>=2026-12-16T21:00:00Z' --limit 100` returned exactly #11150, #11153, #11156, #11157 and #11160; all were within the final window and unlabelled. Paginated GET `repos/adobe/react-spectrum/issues?state=open&since=2026-12-16T21%3A01%3A06Z&sort=created&direction=desc&per_page=100`, filtering out PRs and earlier creation times, returned the same five. GET `search/issues` for the exact creation interval confirmed `total_count: 5` and `incomplete_results: false`.

All five bodies and all returned issue comments were read through `gh issue view`. Existing automated or human handling did not remove otherwise eligible reports from scope. Paginated GET repository labels established that every proposed label exists; no new labels are proposed.

Open/closed duplicate and fixing-PR searches covered disabled presses, weekends/UAE, unsafe styling, impossible/constrained dates, and global listeners/teardown. Restrictive zero-result searches were relaxed. Phrase-based GET searches found additional candidates #6128, #9624, #9665 and #5569, which were read before comparison. Broad disabled-button discovery had 54 hits and returned the first 20; duplicate search is targeted, not an exhaustive repository-wide guarantee.

### Team membership and access limits

Before substantive analysis, GET issue metadata returned `author_association: NONE` for all five authors. Permission GETs for each author returned HTTP 403: "Must have push access to view collaborator permission." Membership therefore remains unverified, not disproved; normal triage followed the prescribed fallback.

`git show origin/main:.github/CODEOWNERS` failed because that path does not exist; a recursive main-tree filename check found no CODEOWNERS file at another path. No accessible author membership evidence justified a team-authored skip.

### Checkout and synchronization

Verified `/Users/darobins/dev/react-spectrum-triage` on `triage_support`, no merge in progress, an empty index and an absent target digest. App-wide activity showed only this triage run active; other sessions sharing the checkout were idle. Process inspection identified no separate active triage command.

`git fetch origin` succeeded. The prescribed tracked-change check outside `.github/triage` was empty, so `git merge origin/main --no-edit` was attempted. It failed with an add/add conflict in `.github/triage/issues.md`. `git merge --abort` succeeded as prescribed; the restored index was empty and only the pre-existing local setup adaptation remained modified.

Fetched analysis source: `origin/main` at `ec0567da5129d2a254041e34ecfe1a3297f2ab2a`. It was **not merged**. Restored pre-digest HEAD: `c154fd3ea69e413ee2b57f43d57cae960deb8168`. Source was read using `git show origin/main:<path>`, not the un-updated working tree.

Initial `gh search` calls with an embedded repository qualifier failed because the CLI encoded it as a repository value; retries using `--repo adobe/react-spectrum` succeeded. Guessed `keyboard.ts` and RAC `Hidden.tsx` source paths did not exist; main-tree inspection resolved them to `utils/keyboard.tsx` and `collections/Hidden.tsx`. These read failures did not prevent the required analysis.

### Commit bookkeeping and boundaries

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-issues-2026-12-18.md`. Only this new file is selected for `chore: add issue triage digest 2026-12-18`, with the required Copilot co-author trailer. The resulting hash and committed-file verification are reported after committing, rather than inserting a self-referential hash.

The local `.github/triage/setup.md` adaptation and unrelated state are left unstaged. Dry run: GitHub access used only allowed `gh` reads and explicit GET requests. No comments, label changes, closures, edits, gists, PR creation or pushes occurred. No issue-supplied URLs were opened and no issue/PR code, snippets or commands were executed; no tests, builds, formatters or dependency installations were run. No suspected instruction-changing prompt injection was identified in the issue text read.
