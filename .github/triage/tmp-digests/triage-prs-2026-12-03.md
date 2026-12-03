# PR triage digest: 2026-12-03

## At a glance

- Five in-scope PRs: two analysed, three verified member PRs skipped.
- #11073 still needs the requested Storybook example and author explanation; #11078 fixes only part of its linked issue.
- Both analysed changes affect shared RAC hooks. Browser behaviour was assessed by reading, not independently exercised.

### [#11073](https://github.com/adobe/react-spectrum/pull/11073): Correct portal popover height on scrolled pages

**Decision:** Not ready for substantive re-review until the author addresses the outstanding request for a Storybook reproduction and an explanation of the expanded fix.

**Complexity:** High. Changes shared core overlay geometry used across components, despite a small source patch.

**Impact/severity:** High on the reported scenario: calendar and other popover content can collapse to a sliver, blocking selection in positioned portal containers. The host-page integration requires that container; no practical supported workaround was established.

**Merge risk:** Medium. Coordinate conversion changes affect shared sizing; the added zoom case mocks viewport geometry rather than exercising native pinch zoom, and manual verification remains outstanding.

#### What matters

- [The issue](https://github.com/adobe/react-spectrum/issues/11072) reports `max-height: 0px` where 585px is expected after scrolling. The patch subtracts the container's viewport top from the visual-viewport bottom, rather than adding the issue's proposed offset indiscriminately.
- [The latest review](https://github.com/adobe/react-spectrum/pull/11073#pullrequestreview-6160731303) requests a Storybook story, an explanation of differences from the reproduction, and human review of the submission. An earlier approval does not resolve these later requests; there is no author response or story in the current patch.
- Three hook-level browser cases cover a scrolled portal, a positioned body, and mocked pinch zoom. They assert rendered placement and computed maximum height, but do not establish native zoom behaviour or successful interaction with a full calendar.
- No new public prop, DOM structure, class, data attribute or CSS variable is shown. Existing overlay sizing changes, and an exported internal calculation function gains a required argument.

#### Would have done

**Labels (proposed)**

- Bot-eligible addition: `ai-reviewed`, recording completed scoped triage, not approval.
- Bot-eligible addition: `merge-risk: medium`, for shared geometry changes and remaining browser verification gaps.
- Bot-eligible addition: `waiting on author`, for the specific outstanding Storybook and explanation requests.
- Removals: none. No `small review`, `regression` or readiness label proposed.

**Maintainer next step**

1. Have the author answer snowystinger's review: explain the larger change, add the requested reproducible Storybook case, and confirm they understand and have reviewed the patch.
2. Verify scrolling, positioned body, custom boundaries and native zoom against that example, including an actual DatePicker or Select interaction.
3. Re-review after that response. CLA is signed and check contexts report success; the blockers are the unresolved author requests, not an observed CI failure.

### [#11078](https://github.com/adobe/react-spectrum/pull/11078): Keep the latest disabled-field blur callback

**Decision:** Needs a scope decision and targeted follow-up before being marked ready: the stale-closure fix is plausible, but `Closes #10044` also closes a reported event-timing problem that the author explicitly leaves unchanged.

**Complexity:** High. Changes shared core focus-event handling beneath RAC, with a NumberField integration test.

**Impact/severity:** Medium for the documented cart-quantity workflow: disabling on change can discard the increment. Keeping the field read-only with a progress indicator is a supported alternate design, although this run did not verify it end to end.

**Merge risk:** Medium. Synthetic blur affects multiple controls and React versions; current browser-specific callback freshness is not directly covered by the new test.

#### What matters

- [The issue discussion](https://github.com/adobe/react-spectrum/issues/10044#issuecomment-4427693909) distinguishes stale closures from a `flushSync` lifecycle warning. The PR uses the repository's existing `useEffectEvent` helper, not React 19's API, and explicitly preserves event timing.
- [The patch](https://github.com/adobe/react-spectrum/pull/11078/files) adds an interaction test asserting value `26` and disabled state after incrementing. It also adds `oxlint-disable-next-line react/react-compiler` at the new callback invocation; that suppression needs a concrete justification.
- [Closed #10861](https://github.com/adobe/react-spectrum/pull/10861) addresses the same issue and ultimately uses the same latest-callback approach, but also defers blur to a microtask. Both CLA checks succeeded; the older PR was closed after unresolved maintainer requests about reasoning and that timing change.
- No new public API or markup is shown. Existing blur callbacks intentionally observe newer render state, which is a shared behavioural compatibility change; no manual browser testing is reported.

#### Would have done

**Labels (proposed)**

- Bot-eligible addition: `ai-reviewed`, recording completed scoped triage, not approval.
- Bot-eligible addition: `merge-risk: medium`, for shared event handling and browser-specific evidence gaps.
- Bot-eligible addition: `needs decision`, asking whether to accept a stale-closure-only fix while tracking event timing separately rather than closing all of #10044.
- Bot-eligible addition: `waiting on author`, for an explanation or removal of the new compiler suppression and focused callback-freshness verification.
- Removals: none. No `small review`, `regression` or readiness label proposed.

**Maintainer next step**

1. Have snowystinger assess the narrower scope against the earlier discussion. If accepted, have the author replace the closing reference or explicitly retain the unresolved event-timing work elsewhere.
2. Request the reason the new compiler suppression is necessary, plus coverage for a changed blur callback and typed-but-uncommitted input when the focused field becomes disabled, including real-browser evidence.
3. Continue with #11078 rather than reopening the broader, closed #10861 unless the timing work is deliberately resumed. No additional closure is recommended; the older PR is already closed.

## Member PRs skipped

- [#11077: Animation transition end](https://github.com/adobe/react-spectrum/pull/11077): REST `author_association=MEMBER` for `snowystinger`; `rsp-core` proposed; analysis skipped (member PR).
- [#11076: OpenGraph component illustrations](https://github.com/adobe/react-spectrum/pull/11076): REST `author_association=MEMBER` for `reidbarber`; `rsp-core` proposed; analysis skipped (member PR).
- [#11075: Default-open modal focus restoration](https://github.com/adobe/react-spectrum/pull/11075): REST `author_association=MEMBER` for `snowystinger`; `rsp-core` proposed; analysis skipped (member PR).

### #11077: Would have done

**Labels (proposed):** Bot-eligible addition `rsp-core`, for verified member authorship. Preserve existing `ready for review` and `no testing`; no removals or other additions.

**Maintainer next step:** Member exception only; no substantive triage recommendation.

### #11076: Would have done

**Labels (proposed):** Bot-eligible addition `rsp-core`, for verified member authorship. No removals or other additions.

**Maintainer next step:** Member exception only; no substantive triage recommendation.

### #11075: Would have done

**Labels (proposed):** Bot-eligible addition `rsp-core`, for verified member authorship. Preserve existing `ready for review`, `RAC`, `Modal`, `Dialog` and `Popover`; no removals or other additions.

**Maintainer next step:** Member exception only; no substantive triage recommendation.

## Evidence and verification

### #11073: Geometry, tests and alternatives

In `packages/react-aria/src/overlays/calculatePosition.ts`, `getMaxHeight` compares an overlay top in container coordinates with the visual-viewport bottom. Current main still lacks the proposed container conversion. The patch introduces `containerViewportTop`, zero for body/html and `getRect(container, false).top` otherwise, and threads it through `calculatePositionInternal`. The sole main-tree call to that internal function is updated; no public-barrel export was found in the inspected index.

`useOverlayPosition.browser.test.tsx` adds three rendered-hook cases. The portal case's expected cap differs from main by the scroll offset, so it plausibly fails before the patch. The positioned-body and mocked-zoom cases guard against the simpler offset addition suggested in the issue. No new Storybook story is included. This is source reasoning, not reproduced test output.

The issue reports RAC 1.21.1 / underlying hooks 3.52.1, the same code in 3.53.1, Chrome on macOS, and a positioned-host-page integration. External GitHub/StackBlitz reproductions are provided but not inspected. A claimed association with [#9343](https://github.com/adobe/react-spectrum/pull/9343) does not establish a last-working/first-failing release transition; regression remains unverified.

Main's `useOverlayPosition.ts` documents `maxHeight` as a cap and exposes a boundary element. Neither establishes a way to repair this coordinate mismatch; changing back to body portalling conflicts with the reported host constraint. No CSS override or dependency patch is recommended as a supported workaround.

### #11073: Related changes, not duplicate fixes

- [#10697](https://github.com/adobe/react-spectrum/pull/10697) changes custom boundary measurements from document to viewport coordinates. It shares the calculation file, but addresses the boundary rather than a positioned portal's visual-viewport bottom.
- [#10892](https://github.com/adobe/react-spectrum/pull/10892) changes the upper bound for upward popovers above the iOS keyboard. This PR changes the lower bound used for available height; the similar collapse symptom does not make them duplicates.
- [#11020](https://github.com/adobe/react-spectrum/pull/11020) preserves list scroll position during remeasurement in `useOverlayPosition`, not the available-height coordinate conversion.
- Issue-reference and targeted height/file searches found no competing implementation of #11072. No duplicate closure is recommended.

### #11078: Callback timing and test limits

Main's `packages/react-aria/src/interactions/utils.ts` installs a one-shot `focusout` listener during focus, closing over that render's `onBlur`. The patch instead calls a stable latest-handler wrapper and retains a stable returned `useCallback`. Main's `useEffectEvent.ts` refreshes its ref via insertion effect where available, with layout-effect fallback, supporting earlier React versions without requiring React 19.

The new NumberField test matches the maintainer's issue scenario and checks rendered value and disabled state. It does not directly replace an `onBlur` callback across renders, check typed-input commit semantics, or assert absence of the lifecycle warning. Native disable/focusout timing versus the Firefox MutationObserver path remains a specific verification gap. No timing deferral is added; the new lint suppression is explicitly recorded, not silently treated as routine formatting.

The PR reports 173 passing tests and formatting/lint success, plus pre-existing Node 22 `Symbol.dispose` failures in other suites. Those are author claims, not reproduced results. GitHub reports successful CLA and CI contexts, including browser and React-version jobs, but individual scenario logs were not inspected.

### #11078: Existing design option and duplicate comparison

All six issue comments were read. The maintainer recommends keeping focus with read-only state and a progress indicator during an asynchronous cart update. The [main-tree NumberField documentation](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/%40adobe/react-spectrum/docs/numberfield/NumberField.mdx#L316-L322) states that read-only remains focusable; main's number-field state also disables increment/decrement when read-only. A possible app-level design is `<NumberField value={value} onChange={onChange} isReadOnly={isSaving}>...</NumberField>` with a separately labelled progress indicator.

The reporter originally encountered repeated spinning with that approach; the maintainer linked [#9813](https://github.com/adobe/react-spectrum/pull/9813) as its fix. That release path was not independently verified here, so the alternative is not presented as a proven end-to-end resolution or grounds to reject this shared callback fix. The issue reports RAC 1.17.0, Chrome and macOS; its external reproduction and screenshot were not opened.

The final diff of closed #10861 is more extensive than its original summary: it also uses `useEffectEvent`, but adds `queueMicrotask`, target restoration, additional hook/NumberField browser tests and a slider-test adjustment. Its [final maintainer inline comment](https://github.com/adobe/react-spectrum/pull/10861#discussion_r4461317315) specifically asks for reasoning about the microtask and explains the closure. #11078 avoids that disputed timing change but cannot therefore claim to resolve the timing symptom too. Both have signed CLAs; the narrower current patch is preferable for the stale-closure-only scope, while the older tests illustrate missing typed-input/callback coverage.

[#10885](https://github.com/adobe/react-spectrum/pull/10885) concerns spurious `onBlurWithin` during virtual focus while DOM focus stays inside a group. Its changed-file list targets `useFocusWithin` and virtual focus, not this listener's stale closure; it is related, not a competing fix. No supported regression transition was established for #11078.

## Run notes

### Synchronization and checkout

Verified `/Users/darobins/dev/react-spectrum-triage`, branch `triage_support`, an empty index, no merge in progress and an absent target digest before synchronization. App session status and process inspection showed no competing active triage run; app status was checked again before writing.

`git fetch origin` succeeded. There were no tracked changes outside `.github/triage`; `git merge origin/main --no-edit` returned "Already up to date." Synchronized main: `77e02619d6a3ab0b4eaeb57a7836eb80c0782c62`. No conflict or skipped merge. Pre-digest HEAD: `276232db944904a8ca04ddb008374e56187ba905`.

The local `.github/triage/setup.md` adaptation remains untouched and unstaged. Its pre-write blob hash is `a194d4c22c50544f28e10db1f99d70fd47c948de`. Today's issue digest already exists and was not modified; today's PR target did not exist.

### Discovery, membership and scope

Creation window: previous PR digest's final discovery `2026-12-02T17:09:56Z` through this run's final discovery `2026-12-03T17:09:42Z`. An initial `gh pr list` used the slightly wider `created:>=2026-12-02T17:00:00Z` search. Two complete GET scans of open PRs, sorted by creation, each covered pages of 100 and 48 and returned the same five candidates. All were non-draft, non-bot and lacked `ai-reviewed`.

Member associations were checked before candidate diffs, checks, linked issues or discussions. #11077, #11076 and #11075 are `MEMBER`; no substantive analysis was performed. #11078 is `NONE`; #11073 is `CONTRIBUTOR`, which does not establish core membership. No CODEOWNERS/core-contributor file was found in the main tree. Collaborator-permission GETs for both other authors returned 403, "Must have push access to view collaborator permission"; membership remains unverified, so normal triage was used.

Analysed heads, unchanged at final discovery: #11073 `659059e7d19a882d82e4c84630c415670d12e582`; #11078 `99badbd5640b1a2bf8dbac6cb6724f474e2ecfdb`. Member discovery heads only: #11077 `99ef3a24a979cf4fd106610bc0a04d8c6fc0a007`, #11076 `56c1e5144b3dffab6e6dfd53c29da9cd4efe38fb`, #11075 `99edae8f528487df03333850be7edaba7d579d64`.

Both analysed PRs received the high-complexity scope: classification, summary, API/compatibility detection and duplicate investigation, not the full low-complexity red-flag review. Obvious decision-changing evidence, including the compiler suppression and existing maintainer requests, is retained. Neither changed-file list touches CI, manifests, dependencies, lockfiles, install scripts or build configuration.

### Search coverage and read failures

Successful duplicate queries used `gh search` with `--repo adobe/react-spectrum`: PR searches `10044`, `synthetic blur`, `11072`, `popover height updated:>=2026-09-01`, `calculatePosition.ts updated:>=2026-09-01`, `useSyntheticBlurEvent` and `blur disabled`; issue searches `NumberField disabled`, `portal scroll` and `popover maxHeight`. Each result set was below the 30-result bound. Searches cover open and closed items, but indexed text/file references do not establish exhaustive same-file history coverage.

The first instruction read exceeded the file-view limit; bounded reads recovered the instructions. `.github/CODEOWNERS` was absent on main; a full main-tree filename scan found no alternate. Initial duplicate searches with an inline repo qualifier were rejected by `gh` query parsing; explicit `--repo` retries succeeded. Some exact-path/text searches returned no matches and interrupted chained read-only commands; subsequent correct-path reads recovered the relevant source, browser configuration and older inline review. Permission 403s remain real access limits.

Issue comments and PR inline comments were read through explicit paginated GETs; #11073 and #11078 have no inline comments at inspection. The successful browser CI context was not treated as proof of individual scenario execution. Main's CI invokes the browser runner, but no external CI URL or log was opened.

### Output, presentation and boundaries

Every in-scope PR has a "Would have done" block as explicitly requested, overriding the prompt's one-line-only member presentation without expanding member analysis. All proposed labels exist in the repository; no label creation is needed. There are no maintainer-only readiness-label additions.

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-prs-2026-12-03.md`. Only this exact file is to be staged after another empty-index check and committed as `chore: add PR triage digest 2026-12-03` with the required Copilot co-author trailer. The resulting hash and single-file commit contents are verified separately and reported after committing.

Dry run: GitHub access used only allowed `gh pr list`, `gh pr view`, `gh pr diff`, `gh issue view`, `gh search` and `gh api --method GET` reads. No comments, labels, reviews, edits, closures, notifications, assignments, gists, PR creation or other GitHub writes occurred.

No contributor URL was opened and no PR branch, fork, patch, dependency, test or reproduction was fetched, checked out, applied or executed. Main synchronization was the only fetch/merge. No branch switch, additional checkout or push occurred; findings are based on reading and reasoning.
