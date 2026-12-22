# PR triage digest: 2026-12-21 (backfill)

## At a glance

- **11 eligible open PRs** in the backfill window: **8 non-member PRs analyzed**, **3 verified member PRs skipped** (`rsp-core` proposed), and **4 excluded** (1 draft, 3 closed/merged).
- **Ready for maintainer review / re-review:** [#11174](https://github.com/adobe/react-spectrum/pull/11174) (1-line `FocusScope` Suspense hang fix) and [#11176](https://github.com/adobe/react-spectrum/pull/11176) (`Intl.Locale.getWeekInfo` for `isWeekend`, author addressed review feedback).
- **Needs attention or decisions first:** [#11172](https://github.com/adobe/react-spectrum/pull/11172) has unaddressed maintainer review feedback; [#11180](https://github.com/adobe/react-spectrum/pull/11180) is untested in-app after a pivot; [#11183](https://github.com/adobe/react-spectrum/pull/11183), [#11179](https://github.com/adobe/react-spectrum/pull/11179), and [#11166](https://github.com/adobe/react-spectrum/pull/11166) need performance or public-API decisions; [#11177](https://github.com/adobe/react-spectrum/pull/11177) has no reported CLA check.

### [#11172](https://github.com/adobe/react-spectrum/pull/11172): Prevent implicit form submission while a submit Button is pending

Keeps `type="submit"` on a pending RAC submit `Button` and cancels its own click—plus capture-phase clicks on other submit buttons in the same form—so pressing Enter in a field does not resubmit the form while pending.

**Status:** Not ready · **Risk:** Medium · **Complexity:** Medium · **Severity:** Medium
**Next:** Wait for the author to address `snowystinger`'s unaddressed review comments on scoping out other submit buttons and moving logic into `useDisableInteractions`.
**Labels:** +`merge-risk: medium`, +`waiting on author`, +`needs API review`, +`Button`, +`RAC`, +`ai-reviewed`

<details><summary>Details & verification</summary>

- **Key points:**
  - Unaddressed maintainer feedback: [`snowystinger` questioned cancelling clicks on *other* submit buttons](https://github.com/adobe/react-spectrum/pull/11172#discussion_r4990407895) (apps may intentionally allow another submit action or disable it themselves) and [asked to move most of the work into `useDisableInteractions`](https://github.com/adobe/react-spectrum/pull/11172#discussion_r4990413176); no author reply since Dec 19.
  - API/compatibility: changes the rendered DOM attribute on pending submit buttons from `type="button"` back to `type="submit"` and attaches a capture-phase `click` listener on the enclosing `<form>`.
  - Closes [#10932](https://github.com/adobe/react-spectrum/issues/10932); no competing open PR found. CLA is signed and all reported CI checks pass.
  - Bounded medium-complexity review only (60 source lines in `Button.tsx` plus form-wide event interception); full low-complexity red-flag review was not performed.

- **Would have done:**
  - **Bot-eligible labels:** `ai-reviewed` (bounded medium-complexity triage), `merge-risk: medium` (form-wide capture listener and DOM `type` change with open review concerns), `waiting on author` (unaddressed maintainer review comments, not CLA).
  - **Other labels:** `needs API review` (changes rendered `type` attribute on pending submit buttons and form submission behavior), `Button`, `RAC`.
  - **Maintainer steps:**
    1. Confirm whether the author will remove the cross-button cancellation and relocate the pending-submit handling into `useDisableInteractions` per `snowystinger`'s review.
    2. Re-evaluate readiness once the revised diff and tests are pushed.

</details>

### [#11183](https://github.com/adobe/react-spectrum/pull/11183): Avoid ResizeObserver loop errors when `useResizeObserver`'s callback resizes the element

Compares the observed element's size before and after `onResize` in `useResizeObserver`, and if it changed, unobserves and re-observes on the next `requestAnimationFrame` so content-sized virtualized tables do not emit browser `ResizeObserver` loop errors.

**Status:** Needs decision · **Risk:** High · **Complexity:** Medium · **Severity:** Low
**Next:** Decide whether measuring layout before and after every `onResize` callback is acceptable given the forced-layout concern raised by `snowystinger` and `nwidynski`.
**Labels:** +`merge-risk: high`, +`needs decision`, +`ResizeObserver`, +`performance`, +`ai-reviewed`

<details><summary>Details & verification</summary>

- **Key points:**
  - Active performance concern: [`snowystinger` flagged the two `getBoundingClientRect()` calls](https://github.com/adobe/react-spectrum/pull/11183#discussion_r5009993035) and [asked whether `ResizeObserverEntry` dimensions can be used](https://github.com/adobe/react-spectrum/pull/11183#discussion_r5010004495); after `SimenB` added `perf/` benchmarks and `getComputedStyle(element).padding`, [`nwidynski` noted](https://github.com/adobe/react-spectrum/pull/11183#discussion_r5017882760) the perf toolkit may miss forced synchronous layouts when `onResize` dirties layout.
  - API/compatibility: no new public props or exports, but alters shared `useResizeObserver` lifecycle (`unobserve` + `requestAnimationFrame` re-observe) across all hook consumers; a callback that never settles now repeats once per frame without emitting the browser error.
  - Related to [#7718](https://github.com/adobe/react-spectrum/issues/7718) and [#1924](https://github.com/adobe/react-spectrum/issues/1924); [#10558](https://github.com/adobe/react-spectrum/pull/10558) is a broader observer primitive RFC, not a duplicate. CLA is signed and all reported CI checks pass; touches `perf/` benchmark files only (no CI/build/dependency config).
  - Bounded medium-complexity review only (shared hook + 12 files including benchmark harness); full low-complexity red-flag review was not performed.

- **Would have done:**
  - **Bot-eligible labels:** `ai-reviewed` (bounded medium-complexity triage), `merge-risk: high` (shared `useResizeObserver` hook with unresolved synchronous-layout performance risk), `needs decision` (whether pre/post `onResize` DOM/style reads and rAF re-observation are acceptable in `useResizeObserver`, or whether `ResizeObserverEntry` dimensions / a narrower fix is required).
  - **Other labels:** `ResizeObserver`, `performance`.
  - **Maintainer steps:**
    1. Decide whether `useResizeObserver` should absorb the pre/post layout reads (and `getComputedStyle` shorthand padding check) or use `ResizeObserverEntry` measurements instead.
    2. Validate the synchronous-layout concern raised by `nwidynski` on dirtying `onResize` callbacks before approving.

</details>

### [#11180](https://github.com/adobe/react-spectrum/pull/11180): Size the empty `TableLayout` body from its content

Measures an empty virtualized table body like a row and adds an optional `fillRef` to `useVirtualizerItem` / `VirtualizerItem` that temporarily sets the virtualizer content height to `0px` so content-sized empty RAC tables fit their empty state while fixed-height/flex tables still fill their container.

**Status:** Not ready · **Risk:** High · **Complexity:** High · **Severity:** Medium
**Next:** Wait for the author's in-app verification of the pivoted `0px`-height measurement approach and confirm width-change invalidation and the new `fillRef` API.
**Labels:** +`merge-risk: high`, +`needs API review`, +`waiting on author`, +`Table`, +`Virtualizer`, +`ai-reviewed` *(preserve `RAC`)*

<details><summary>Details & verification</summary>

- **Key points:**
  - Author explicitly noted after pivoting to `b6b6a18` in response to [`snowystinger`'s question](https://github.com/adobe/react-spectrum/pull/11180#discussion_r5010044345) that they [have not yet tested the revised approach in their app](https://github.com/adobe/react-spectrum/pull/11180#discussion_r5010329514).
  - API/compatibility: adds optional `fillRef?: RefObject<HTMLElement | null>` to public `VirtualizerItemOptions` (`@react-aria/virtualizer`) and `VirtualizerItemProps`; custom `TableLayout` consumers rendering their own `VirtualizerItem` must pass `fillRef` to keep container-filling behavior.
  - [Copilot review](https://github.com/adobe/react-spectrum/pull/11180#discussion_r5002981800) also flagged that narrowing a content-sized empty table does not invalidate the cached empty-body measurement in `TableLayout.ts`, risking clipped wrapping text.
  - Related to [#10235](https://github.com/adobe/react-spectrum/issues/10235) (PR notes S2 `TableView` still needs a separate fix); competing [#10321](https://github.com/adobe/react-spectrum/pull/10321) is closed. CLA is signed and all reported CI checks pass. Bounded high-complexity review only.

- **Would have done:**
  - **Bot-eligible labels:** `ai-reviewed` (bounded high-complexity triage), `merge-risk: high` (cross-layer virtualizer measurement mutating `content.style.height` to `0px` with an unverified width-invalidation gap), `waiting on author` (author's own pending in-app verification and response to the width-invalidation finding).
  - **Other labels:** `needs API review` (new public `fillRef` option on `VirtualizerItemOptions` / `VirtualizerItemProps`), `Table`, `Virtualizer`; preserve existing `RAC`.
  - **Maintainer steps:**
    1. Wait for the author to verify `b6b6a18` in-app and address or refute the empty-body width-change cache invalidation issue.
    2. Review the `fillRef` API addition and `0px` forced-layout measurement strategy across `@react-stately` / `@react-aria` / RAC.

</details>

### [#11179](https://github.com/adobe/react-spectrum/pull/11179): Label `Dialog` by a title that renders after it mounts

Adds `useSlotIdWithRef` in `useId.ts` and returns a new `titleRef` from `useDialog` (wired into RAC `Dialog`'s `HeadingContext` `title` slot) so a `<Heading slot="title">` rendered in a later commit—such as inside a `TabPanel` or `WizardPanel`—still labels the dialog.

**Status:** Needs decision · **Risk:** Medium · **Complexity:** High · **Severity:** Medium
**Next:** Review the new public `titleRef` API on `DialogAria` and decide whether deferring the dev-mode missing-title warning via a per-render `setTimeout` is acceptable.
**Labels:** +`merge-risk: medium`, +`needs API review`, +`needs decision`, +`Dialog`, +`accessibility`, +`ai-reviewed`

<details><summary>Details & verification</summary>

- **Key points:**
  - API/compatibility: adds `titleRef: (element: Element | null) => void` to public `DialogAria` (hook users opt in via `ref={titleRef}`), always sets `titleProps.id` when `aria-label` is absent, and exports `useSlotIdWithRef` from `packages/react-aria/src/utils/useId.ts` (not re-exported from public `exports/useId.ts` or `@react-aria/utils`).
  - Timing caveat: introduces a 0 ms `setTimeout` inside a dependency-less `useEffect` in both `useDialog.ts` and RAC `Dialog.tsx` to defer dev-mode missing-title warnings until renders settle.
  - Closes [#11178](https://github.com/adobe/react-spectrum/issues/11178); no competing open PR found. CLA is signed and all reported CI checks pass (Copilot code review did not run due to requester quota).
  - Bounded high-complexity review only (cross-layer hook + RAC + public API); full low-complexity red-flag review was not performed.

- **Would have done:**
  - **Bot-eligible labels:** `ai-reviewed` (bounded high-complexity triage), `merge-risk: medium` (cross-layer dialog labeling change and per-render `setTimeout` dev warning), `needs decision` (whether `titleRef` + `setTimeout`-deferred dev warning is the desired architecture for late-mounted dialog titles).
  - **Other labels:** `needs API review` (new public `titleRef` field on `DialogAria` and `titleProps.id` behavior), `Dialog`, `accessibility`.
  - **Maintainer steps:**
    1. Review `DialogAria.titleRef` (and whether `useSlotIdWithRef` should remain internal or be exported alongside `useSlotId`).
    2. Confirm whether the dependency-less `useEffect` + `setTimeout` dev-warning pattern in `useDialog.ts` and `Dialog.tsx` is acceptable.

</details>

### [#11166](https://github.com/adobe/react-spectrum/pull/11166): Add `useTabs` so tab panels can render before the tab list

Introduces a new public `useTabs(props, state, ref)` hook that registers the shared tabs base ID when `TabListState` is created—wired into RAC `Tabs` and `Wizard`—so rendering `TabPanel` before `TabList` no longer produces `undefined-tabpanel-*` IDs.

**Status:** Needs decision · **Risk:** Medium · **Complexity:** High · **Severity:** Medium
**Next:** Decide whether to adopt the new public `useTabs(props, state, ref)` hook signature (currently returning empty `tabsProps` with an unused `ref`) across `@react-aria/tabs` and `react-aria`.
**Labels:** +`merge-risk: medium`, +`needs API review`, +`needs decision`, +`Tabs`, +`accessibility`, +`ai-reviewed`

<details><summary>Details & verification</summary>

- **Key points:**
  - API/compatibility: exports new public `useTabs`, `AriaTabsProps` (empty interface), and `TabsAria` from `react-aria`, `react-aria/useTabList`, and `@react-aria/tabs`, plus docs in `useTabList.mdx`; `useTabList` keeps existing behavior when `useTabs` is not called.
  - Note: `packages/react-aria/src/tabs/useTabs.ts` includes `// eslint-disable-next-line @typescript-eslint/no-unused-vars` on the currently unused `ref` parameter (and `props` is unused), per [`nwidynski`'s signature suggestion](https://github.com/adobe/react-spectrum/pull/11166#issuecomment-7909661395) to leave room for future container behavior.
  - Refs closed [#8453](https://github.com/adobe/react-spectrum/issues/8453) and [#9084](https://github.com/adobe/react-spectrum/pull/9084#issuecomment-4014345222) (`devongovett` supported fixing `TabList` after `TabPanels`). No competing open PR found; CLA is signed and all reported CI checks pass.
  - Bounded high-complexity review only (new public hook across layers and docs); full low-complexity red-flag review was not performed.

- **Would have done:**
  - **Bot-eligible labels:** `ai-reviewed` (bounded high-complexity triage), `merge-risk: medium` (new public hook API and cross-layer `Tabs` integration), `needs decision` (whether to ship a new `useTabs(props, state, ref)` hook with an initially empty `tabsProps` contract).
  - **Other labels:** `needs API review` (new public `useTabs`, `AriaTabsProps`, and `TabsAria` exports), `Tabs`, `accessibility`.
  - **Maintainer steps:**
    1. Review the `useTabs(props, state, ref)` public signature, empty `AriaTabsProps`, and `useTabList.mdx` documentation.
    2. Confirm whether `useTabs` is the preferred hook-layer solution for panel-before-list ordering.

</details>

### [#11177](https://github.com/adobe/react-spectrum/pull/11177): Keep generated collection keys stable after hydration

Records SSR-generated collection keys by tree-index path during `Document.resetAfterSSR()` and reuses them on the first client render when the node type matches—without resetting `nodeId` to `0`—so server-rendered `Table` elements are not remounted right after hydration.

**Status:** Not ready · **Risk:** Medium · **Complexity:** High · **Severity:** Medium
**Next:** Verify CLA status (no `Adobe CLA Signed?` check is reported) and review path-based key reuse in `Document.ts` alongside open PR #10656.
**Labels:** +`merge-risk: medium`, +`ssr`, +`Table`, +`RAC`, +`ai-reviewed`

<details><summary>Details & verification</summary>

- **Key points:**
  - Readiness blocker: no `Adobe CLA Signed?` check-run or commit status is reported on this PR; all CircleCI checks and Kodiak pass. Otherwise ready for substantive review; CLA is handled by separate automation (do not propose `waiting on author`).
  - API/compatibility: no new public props or exports, but alters core `Document.ts` generated key lifecycle across all RAC collections and stops resetting `nodeId` to `0` in `resetAfterSSR()`.
  - Related PR: open [#10656](https://github.com/adobe/react-spectrum/pull/10656) (CLA signed) also modifies `Document.ts` `resetAfterSSR()`; the author reports #10656 does not fix [#11165](https://github.com/adobe/react-spectrum/issues/11165)'s remounting (not independently verified by execution here).
  - Workaround limitation: [#11165](https://github.com/adobe/react-spectrum/issues/11165) reports that explicit `id`s on `TableHeader` and `TableBody` avoid the remount, but neither public props interface exposes `id` (including inherited `GlobalDOMAttributes`). Do not recommend unsupported casts or propose `has workaround`. High complexity reflects the shared collection key lifecycle; only bounded triage was performed, not a full correctness review.

- **Would have done:**
  - **Bot-eligible labels:** `ai-reviewed` (bounded high-complexity triage), `merge-risk: medium` (core collection hydration key reuse across RAC collections and overlap with #10656).
  - **Other labels:** `ssr`, `Table`, `RAC`. Do not add `waiting on author` for CLA.
  - **Maintainer steps:**
    1. Confirm CLA status (re-trigger or verify via the CLA automation since the check is absent).
    2. Review `ssrKeysByPath` cleanup/mismatch edge cases and coordinate merge order with [#10656](https://github.com/adobe/react-spectrum/pull/10656).

</details>

### [#11176](https://github.com/adobe/react-spectrum/pull/11176): Use `Intl.Locale.getWeekInfo` for `isWeekend` with `WEEKEND_DATA` fallback

Updates `isWeekend` in `@internationalized/date` to query and cache `Intl.Locale.prototype.getWeekInfo().weekend` when supported, falling back to `WEEKEND_DATA` (with `IN` and `UG` updated to Sunday-only to match CLDR).

**Status:** Ready for review · **Risk:** Medium · **Complexity:** Low · **Severity:** Low
**Next:** Re-review commit `42c555a`, which addresses `yihuiliao`'s requested `WEEKEND_DATA` update and `snowystinger`'s spy-test suggestion.
**Labels:** +`merge-risk: medium`, +`small review`, +`waiting on maintainer`, +`internationalization`, +`ai-reviewed` *(maintainer: `ready for review`)*

<details><summary>Details & verification</summary>

- **Key points:**
  - Follow-up explicitly requested by [`snowystinger` in merged #11164](https://github.com/adobe/react-spectrum/pull/11164#issuecomment-7881542159); author addressed [`yihuiliao`'s `CHANGES_REQUESTED`](https://github.com/adobe/react-spectrum/pull/11176#issuecomment-7939878731) (`IN: [0, 0]`, `UG: [0, 0]`) and [`snowystinger`'s spy-without-mock suggestion](https://github.com/adobe/react-spectrum/pull/11176#discussion_r5007619778) in `42c555a`.
  - Red-flag check (low complexity): adds `// @ts-ignore` on `new Intl.Locale(locale)` in `getWeekend`, matching existing `// @ts-ignore` usage in `getRegion` and `getWeekStart` in `origin/main:packages/@internationalized/date/src/queries.ts`. No timing hacks or accessibility issues.
  - Compatibility: no new API names, but `isWeekend` intentionally changes Saturday from `true` to `false` for `IN` and `UG` in both `getWeekInfo` and fallback paths to match CLDR.
  - Tests cover both the `getWeekInfo` spy path and fallback with `getWeekInfo` deleted (including `hi-IN`, `en-UG`, `hi-AE`, `ar-KW`, `fr-CA`). CLA is signed, all CI checks pass, and no duplicate PR exists.

- **Would have done:**
  - **Bot-eligible labels:** `ai-reviewed` (low-complexity full red-flag review), `small review` (localized 28-line change in one package), `merge-risk: medium` (intentional CLDR weekend behavior change for `IN`/`UG`), `waiting on maintainer` (author addressed `CHANGES_REQUESTED` and awaits re-review).
  - **Other labels:** `internationalization`. **Maintainer-only recommendation:** `ready for review`.
  - **Maintainer steps:**
    1. Re-review `42c555a` (`yihuiliao` / `snowystinger`) to confirm `IN`/`UG` `WEEKEND_DATA` parity and the spy-based test.
    2. Apply `ready for review` if accepting this triage.

</details>

### [#11174](https://github.com/adobe/react-spectrum/pull/11174): Clear `FocusScope` tree children when removing a scope

Clears `node.children = new Set()` after reparenting children in `Tree.removeTreeNode()` (`FocusScope.tsx`) so a `FocusScope` that suspends and resumes below another scope does not form a cycle that hangs the page.

**Status:** Ready for review · **Risk:** Low · **Complexity:** Low · **Severity:** High
**Next:** Review the 1-line `Tree.removeTreeNode()` fix and Suspense regression test and apply `ready for review` if approved.
**Labels:** +`merge-risk: low`, +`small review`, +`has workaround`, +`FocusScope`, +`ai-reviewed` *(maintainer: `ready for review`)*

<details><summary>Details & verification</summary>

- **Key points:**
  - Source verification: in `origin/main:packages/react-aria/src/focus/FocusScope.tsx` (`Tree.removeTreeNode`), children are reparented to `parentNode` without clearing `node.children`; if the removed node is later re-added under one of its former children after Suspense resume, `Tree.traverse()` loops infinitely (`RangeError: Maximum call stack size exceeded`), matching [#11173](https://github.com/adobe/react-spectrum/issues/11173).
  - Red-flag check (low complexity): no disabled checks, timing hacks, accessibility regressions, or workarounds in source. The new integration test in `FocusScope.test.js` renders three `FocusScope`s with React `<Suspense>` (briefly enabling real timers for the Suspense retry macrotask) and plausibly fails before the fix and passes after.
  - Issue discussion: [`snowystinger` asked on #11173](https://github.com/adobe/react-spectrum/issues/11173#issuecomment-7876346651) whether `<Suspense>` belongs inside `<Dialog>`; [`kanasva` confirmed](https://github.com/adobe/react-spectrum/issues/11173#issuecomment-7880581127) that avoids the hang (`has workaround`) but is easy to miss and freezes the tab.
  - No API/compatibility changes, no competing PRs, CLA is signed, and all reported CI checks pass.

- **Would have done:**
  - **Bot-eligible labels:** `ai-reviewed` (low-complexity full red-flag review), `small review` (1-line source fix in one package), `merge-risk: low` (contained tree-cleanup fix with focused Suspense regression test).
  - **Other labels:** `has workaround` (placing `<Suspense>` inside `<Dialog>` avoids the hang), `FocusScope`. **Maintainer-only recommendation:** `ready for review`.
  - **Maintainer steps:**
    1. Review the 1-line `Tree.removeTreeNode()` change and Suspense test (verify whether any other `TreeNode` reference such as `node.parent` needs clearing on reuse).
    2. Apply `ready for review` if accepting this triage.

</details>

## Member PRs skipped

- [#11182: fix(storybook): unwrap aliased component symbols for react-docgen-typescript](https://github.com/adobe/react-spectrum/pull/11182), author `reidbarber`, REST `author_association: MEMBER`; `rsp-core` proposed; analysis skipped (member PR).
- [#11181: chore: update labeler](https://github.com/adobe/react-spectrum/pull/11181), author `yihuiliao`, REST `author_association: MEMBER`; `rsp-core` proposed; analysis skipped (member PR).
- [#11171: ci: find potential duplicate issues in issue triage workflow](https://github.com/adobe/react-spectrum/pull/11171), author `yihuiliao`, REST `author_association: MEMBER`; `rsp-core` proposed; analysis skipped (member PR).

<details><summary>Run notes</summary>

### Backfill scope and synchronization

- **Window:** `2026-12-17T21:15:25Z` inclusive through `2026-12-22T07:59:59Z` inclusive (previous dated Dec 18 digest used AEDT and stopped at `2026-12-17T21:15:25Z`; end bound is end of 2026-12-21 `America/Los_Angeles`, excluding 2026-12-22 creations). This is a consolidated **backfill and current-state triage**, not a historical replay.
- **Checkout & Git state:** `/Users/danilu/dev/react-spectrum-triage`, branch `triage_support`, HEAD `e927bb8d665568c620473c3cae5f09895cb202cc`. Parent fetched `origin/main` (`881262e6fd6c425207965b4f2d5d30388049db94`), attempted `git merge origin/main --no-edit`, encountered an `add/add` conflict on `.github/triage/issues.md`, and aborted the merge leaving a clean tree. All repository source checks read `origin/main` directly via `git show origin/main:<path>` / `git grep origin/main`.
- **Commit authorization:** User explicitly approved fetching, safe merging, and digest-only commits in this interactive backfill; no push. The resulting digest-only commit hash is reported separately after committing.
- **Final coverage check:** Coordinator repeated the exact discovery query after both digests were written; the same 15 PRs remained, with 8 analyzed, 3 member skips, and 4 exclusions.
- **Model:** Both triage workers ran with the configured `gemini-4-neon` model.
- **Formatting limitation:** `yarn format` could not start (`yarn: command not found`); neither `node` nor `corepack` is available on PATH to run the checked-in Yarn release. Formatting and `yarn format:check` therefore remain unverified; no dependencies or runtimes were installed for this digest-only backfill.
- **Revision freshness:** Coordinator re-read all eight analyzed PR heads after integration; each still matched the full SHA recorded below, remained open/non-draft, and retained its recorded labels.

### Discovery, membership, and exclusions

- **Discovery query:** `GET search/issues?q=repo:adobe/react-spectrum+is:pr+created:2026-12-17T21:15:25Z..2026-12-22T07:59:59Z&per_page=100` returned `total_count: 15`, `incomplete_results: false` on both initial discovery and final state revalidation.
- **Excluded PRs (4):**
  - [#11169](https://github.com/adobe/react-spectrum/pull/11169) (`devongovett`, `MEMBER`) — open draft, excluded.
  - [#11184](https://github.com/adobe/react-spectrum/pull/11184) (`LFDanLu`, `MEMBER`) — closed during run at `2026-12-22T17:58:07Z` (open at initial discovery, closed on final revalidation), excluded under current-state scope.
  - [#11164](https://github.com/adobe/react-spectrum/pull/11164) (`ayannabansal`, `CONTRIBUTOR`) — merged (`2026-12-20T06:08:11Z`), excluded.
  - [#11162](https://github.com/adobe/react-spectrum/pull/11162) (`dannify`, `MEMBER`) — merged (`2026-12-18T16:40:31Z`), excluded.
- **Membership verification:** `author_association: MEMBER` verified `#11182`, `#11181`, and `#11171` before reading any diffs, checks, or discussions (member analysis skipped). No `CODEOWNERS` file exists on `origin/main`. Collaborator-permission GETs (`repos/adobe/react-spectrum/collaborators/<user>/permission`) for all 5 non-member authors (`SimenB`, `Ing-China`, `ayannabansal`, `neelamsanthoshkumar`, `Mittalnew`) returned HTTP 403 (`Must have push access to view collaborator permission.`); `CONTRIBUTOR` alone is not core membership, so normal triage proceeded with this uncertainty noted.

### Inspected PR revisions

- `#11172`: head `b538f3022d28b5796d9c329db5ab368329c7b6dd` / base `f9685b969dae57ff016589cdd440cfd8268c8571`
- `#11183`: head `c4358e0c46952b1750156f4593875d1c60d998d5` / base `881262e6fd6c425207965b4f2d5d30388049db94`
- `#11180`: head `b6b6a18502c32671eb1047aa23b05aca0bcf615e` / base `8681744bb18261b58bbbd6293594f33b4084ff39`
- `#11179`: head `ba4d1c8e62fed598692462c17312c3d285915d22` / base `8681744bb18261b58bbbd6293594f33b4084ff39`
- `#11166`: head `ba9ad47a846163e5ecb234c3c301d82acf2a1bd3` / base `8681744bb18261b58bbbd6293594f33b4084ff39`
- `#11177`: head `0c6da11c749ff1244140144be14222faaa905424` / base `8681744bb18261b58bbbd6293594f33b4084ff39`
- `#11176`: head `42c555a29553cf5c54d24563c2143c88ba80c9fc` / base `8681744bb18261b58bbbd6293594f33b4084ff39`
- `#11174`: head `d6d3b414271df3fbb395f7af1a505bb6d6c1ce39` / base `f9685b969dae57ff016589cdd440cfd8268c8571`

### Read-only and verification boundary

- **GitHub READ-ONLY dry run:** Only `gh` read commands (`gh pr view|diff|checks`, `gh issue view`, `gh api --method GET`) were used. No labels, comments, reviews, edits, closures, or other GitHub writes occurred.
- **No untrusted execution:** No PR branch was checked out, no tests or scripts were executed, and no external reproduction URLs (e.g., StackBlitz in #11178) were fetched or opened.
- **Label inventory:** All proposed labels were verified against the paginated repository label list (`repos/adobe/react-spectrum/labels`); no nonexistent labels are proposed.

</details>
