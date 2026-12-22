# Issue triage digest: 2026-12-21 (backfill)

## At a glance

- **5 eligible open issues** analyzed in this backfill; **0** verified team-authored issues skipped and **2** closed issues excluded ([#11168](https://github.com/adobe/react-spectrum/issues/11168), [#11167](https://github.com/adobe/react-spectrum/issues/11167)).
- **Top priorities:** a tab-freezing `FocusScope` cycle under Suspense ([#11173](https://github.com/adobe/react-spectrum/issues/11173)), `O(visible * N)` virtualized `Tree` freezes ([#11175](https://github.com/adobe/react-spectrum/issues/11175)), and unlabelled `Dialog` headings inside `TabPanel` ([#11178](https://github.com/adobe/react-spectrum/issues/11178)); three of the five issues already have open external PRs (`#11174`, `#11179`, `#11177`).
- **Key decision & caveats:** [#11163](https://github.com/adobe/react-spectrum/issues/11163) needs a maintainer call on scroll-anchoring vs. sticky/fixed triggers before a contributor opens a PR; linked StackBlitzes were not inspected, and author membership could not be verified.

### [#11173](https://github.com/adobe/react-spectrum/issues/11173): FocusScope hangs the page after a Modal suspends and resumes below another Modal

When a `Modal` wrapped in `<Suspense>` suspends while a second `Modal` is open above it and later resumes, opening a third `Modal` freezes the tab with `RangeError: Maximum call stack size exceeded` in `Tree.traverse()`. The reporter provides a minimal React 19 reproduction and pinpoints stale `node.children` left behind by `removeTreeNode`.

**Status:** Ready for review · **Severity:** High · **Complexity:** Low
**Next:** Review open PR [#11174](https://github.com/adobe/react-spectrum/pull/11174) (clearing `node.children` in `removeTreeNode`) and confirm whether `node.parent` should also be cleared on removal.
**Labels:** +`FocusScope`, +`Modal`, +`RAC`, +`ai-reviewed` *(maintainer: `ready for review`)*

<details><summary>Details & verification</summary>

- **Source confirmed:** In [`FocusScope.tsx`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/focus/FocusScope.tsx#L1133-L1141), `removeTreeNode` re-parents `node.children` onto `parentNode` but never clears `node.children`. When React Suspense re-runs the layout effect on resume with the same `TreeNode`, `activeScope.addChild(node)` creates a cycle (`A ↔ B`) that makes `Tree.traverse()` recurse infinitely.
- **Severity & mitigation:** Rated High because a missed Suspense placement freezes the entire tab with an uncaught `RangeError`. Placing `<Suspense>` inside `<Dialog>` avoids the cycle (discussed in [comments](https://github.com/adobe/react-spectrum/issues/11173#issuecomment-7880581127)), but does not preserve the reporter's requirement of delaying dialog presentation until data/title load.
- **Related PR & duplicates:** Open external PR [#11174](https://github.com/adobe/react-spectrum/pull/11174) targets `#11173` directly (note: its author reports full suite/typecheck were not run locally). No duplicate issues found; no known-working version establishes a regression.

#### Would have done

- **Bot-eligible labels:** +`FocusScope`, +`Modal`, +`RAC`, +`ai-reviewed` (affects `FocusScope` tree management via RAC `Modal`).
- **Maintainer-only labels:** recommend `ready for review` (complete inline reproduction, versions, Chrome/macOS, and verified source cause). Do not add `regression` without a known-working version.
- **Maintainer steps:**
  1. Review [#11174](https://github.com/adobe/react-spectrum/pull/11174) for edge cases (e.g. clearing `node.children` via `.clear()` and resetting `node.parent`, plus Suspense resume/unmount test coverage) and verify CI passes.
  2. Keep `#11173` open until `#11174` (or a replacement fix) merges.

</details>

### [#11175](https://github.com/adobe/react-spectrum/issues/11175): Virtualized Tree freezes during keyboard scrolling due to O(N) scans in `useGridListItem`

Holding `PageDown`/`PageUp` or arrow keys in a virtualized `Tree` with an expanded parent containing thousands of child items freezes painting until the key is released. Every visible row runs multiple full-collection `O(N)` walks per render to compute `aria-setsize` and `aria-rowindex`, turning virtualized rendering into `O(visible * N)`.

**Status:** Ready for review · **Severity:** High · **Complexity:** Medium
**Next:** Confirm the caching direction (`WeakMap` in `useGridListItem` vs. collection-level precomputation) and invite the reporter's PR with `perf/` benchmark results.
**Labels:** +`Tree`, +`Virtualizer`, +`RAC`, +`performance`, +`ai-reviewed` *(maintainer: `ready for review`)*

<details><summary>Details & verification</summary>

- **Source confirmed:** On `origin/main`, [`useGridListItem.ts`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/gridlist/useGridListItem.ts#L155-L189) calls `getDirectChildren()` (which materializes `Array.from(children)` and then re-walks siblings) and filters `[...siblings]` / `[...state.collection]` on every render; lines [451–460](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/gridlist/useGridListItem.ts#L451-L460) also spread `[...collection]` and scan for sections on every virtualized row.
- **Severity & complexity:** Rated High because keyboard pagination freezes the UI on large virtualized trees with no supported workaround (even with memoized `TreeItem`s and fixed `rowHeight`). Rated Medium complexity because `useGridListItem` serves both `ListState` and `TreeState` and any fix should preserve section/content-node indexing semantics and be validated with the benchmark harness.
- **Related work:** Distinct from open PR [#11114](https://github.com/adobe/react-spectrum/pull/11114) (confirmed in [comment](https://github.com/adobe/react-spectrum/issues/11175#issuecomment-7888939224); `#11114` does not touch `useGridListItem.ts`) and closed [#9626](https://github.com/adobe/react-spectrum/issues/9626) (which did not identify this root cause).

#### Would have done

- **Bot-eligible labels:** +`Tree`, +`Virtualizer`, +`RAC`, +`performance`, +`ai-reviewed`.
- **Maintainer-only labels:** recommend `ready for review` (complete inline TSX reproduction, versions, Chrome/macOS, and verified source cause).
- **Maintainer steps:**
  1. Tell the reporter (`nima-taheri-mongodb` offered a PR in comments) whether a `WeakMap` cache in `useGridListItem.ts` is acceptable or if maintainers prefer caching metrics on `TreeCollection`/`ListCollection` directly.
  2. Ask that the PR include confirmed before/after results from the `perf/` benchmark harness and unit tests covering `aria-setsize`, `aria-posinset`, and `aria-rowindex` with and without sections/parent content nodes.

</details>

### [#11178](https://github.com/adobe/react-spectrum/issues/11178): Dialog is not labelled by a title heading inside a TabPanel

A `<Heading slot="title">` rendered in a later commit than its `Dialog` (such as inside a `TabPanel` or wizard step) never receives an `id` and never labels the dialog. Standalone dialogs log a false missing-title warning, while dialogs inside `DialogTrigger` + `Modal` silently fall back to `aria-labelledby` pointing at the `inert` trigger button, producing an empty accessible name in Chrome.

**Status:** Ready for review · **Severity:** Medium · **Complexity:** Medium
**Next:** Review the reporter's open PR [#11179](https://github.com/adobe/react-spectrum/pull/11179), paying particular attention to its new `titleRef` return on `DialogAria` and its `setTimeout`-deferred dev warning.
**Labels:** +`Dialog`, +`Tabs`, +`RAC`, +`accessibility`, +`has workaround`, +`ai-reviewed` *(maintainer: `ready for review`)*

<details><summary>Details & verification</summary>

- **Source confirmed:** [`useDialog.ts`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/dialog/useDialog.ts#L62-L63) uses [`useSlotId()`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/utils/useId.ts#L113-L127), which checks `document.getElementById(id)` once on mount. When the heading mounts in a later commit, `titleId` has already resolved to `undefined`, removing the `id` from `titleProps` and triggering [`Dialog.tsx`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria-components/src/Dialog.tsx#L154-L164)'s fallback to the trigger button's id.
- **Severity & workaround:** Rated Medium because an empty accessible dialog name is a clear screen-reader defect masked by the silent `DialogTrigger` fallback, while passing an explicit `aria-label` or `aria-labelledby` on `<Dialog>` is a supported workaround when the active step's title is known to the parent.
- **Related PR & caveats:** The linked StackBlitz is **provided but not inspected** under security rules; written steps, versions (`react-aria-components 1.23.0`, `react-aria 3.54.0`), and source inspection establish the mechanism. Related to closed [#5402](https://github.com/adobe/react-spectrum/issues/5402) (same mount-only `useSlotId` limitation in a different hook composition). Open PR [#11179](https://github.com/adobe/react-spectrum/pull/11179) adds `titleRef` to `DialogAria` and uses `setTimeout` for the dev warning.

#### Would have done

- **Bot-eligible labels:** +`Dialog`, +`Tabs`, +`RAC`, +`accessibility`, +`has workaround`, +`ai-reviewed`.
- **Maintainer-only labels:** recommend `ready for review`.
- **Maintainer steps:**
  1. Review [#11179](https://github.com/adobe/react-spectrum/pull/11179) for API surface (`titleRef` on `DialogAria` and `useSlotIdWithRef`) and evaluate whether the `setTimeout`-based dev warning deferral is acceptable or can be avoided.
  2. Verify the linked StackBlitz in an approved environment before merging; if needed as an interim workaround, consumers can pass `aria-label` or `aria-labelledby` directly to `<Dialog>`.

</details>

### [#11165](https://github.com/adobe/react-spectrum/issues/11165): Table remounts server-rendered `<thead>` and `<tbody>` right after hydration

A server-rendered `Table` replaces its `<thead>`, `<tbody>`, and rows ~40ms after `hydrateRoot` even when server and client markup match, with no React hydration warning. Focus, pending presses on newly hydrated row buttons, and DOM measurements taken in that window are lost.

**Status:** Ready for review · **Severity:** Medium · **Complexity:** Medium
**Next:** Review open PR [#11177](https://github.com/adobe/react-spectrum/pull/11177) against `Document.ts` hydration invariants and coordinate with open hydration PR [#10656](https://github.com/adobe/react-spectrum/pull/10656).
**Labels:** +`Table`, +`RAC`, +`ssr`, +`ai-reviewed` *(maintainer: `ready for review`)*

<details><summary>Details & verification</summary>

- **Source confirmed:** [`Document.resetAfterSSR()`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/collections/Document.ts#L640-L648) resets `this.nodeId = 0`, and [`setProps()`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/collections/Document.ts#L349-L352) assigns `id ?? \`react-aria-${++this.ownerDocument.nodeId}\``. Because SSR builds top-down while client refs attach bottom-up, branch nodes without explicit `id`s (`TableHeader`, `TableBody`) receive different keys and remount.
- **Workaround gap:** Passing `id` to `TableHeader` and `TableBody` works at runtime, but neither [`TableHeaderProps`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria-components/src/Table.tsx#L965-L986) nor [`TableBodyProps`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria-components/src/Table.tsx#L1493-L1507) types `id` (so do not propose `has workaround` for an untyped cast).
- **Related PRs & issues:** Open PR [#11177](https://github.com/adobe/react-spectrum/pull/11177) targets `#11165` directly by preserving positional generated keys across `resetAfterSSR()`. Its author notes that open PR [#10656](https://github.com/adobe/react-spectrum/pull/10656) does not fix this case; closed [#10613](https://github.com/adobe/react-spectrum/issues/10613) concerned dropped `queueUpdate` notifications rather than key-order remounts.

#### Would have done

- **Bot-eligible labels:** +`Table`, +`RAC`, +`ssr`, +`ai-reviewed`.
- **Maintainer-only labels:** recommend `ready for review` (complete inline SSR + `hydrateRoot` reproduction, versions `1.23.0`/`1.22.1`, React `19.3.1`, Chrome/Linux).
- **Maintainer steps:**
  1. Review [#11177](https://github.com/adobe/react-spectrum/pull/11177) for edge cases (conditional/dynamic branches between SSR and client rebuild, strict mode, and interaction with [#10656](https://github.com/adobe/react-spectrum/pull/10656)).
  2. Decide separately whether `TableHeaderProps` and `TableBodyProps` should also expose typed `id` props.

</details>

### [#11163](https://github.com/adobe/react-spectrum/issues/11163): ComboBox popover closes when browser scroll anchoring scrolls the page

When content above an open `ComboBox` changes height, browser scroll anchoring fires a `scroll` event to keep the viewport stable without moving the input on screen. `useCloseOnScroll` treats that event as a user scroll, closing the popover and resetting unselected typed text.

**Status:** Needs decision · **Severity:** Medium · **Complexity:** Medium
**Next:** Decide whether `useCloseOnScroll` should ignore scroll events that do not move the trigger's viewport rect (and how sticky/fixed triggers should behave on manual scroll) before contributor `nima000006` opens a PR.
**Labels:** +`ComboBox`, +`Overlays`, +`RAC`, +`needs decision`, +`ai-reviewed` *(maintainer: hold `ready for review`)*

<details><summary>Details & verification</summary>

- **Source confirmed:** [`useCloseOnScroll.ts`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/overlays/useCloseOnScroll.ts#L40-L67) closes unconditionally whenever any ancestor of `triggerRef` fires `scroll` (except `input`/`textarea`/`contenteditable` targets), without checking whether the trigger moved on screen. Closing the ComboBox menu then resets uncommitted text via [`useComboBoxState.ts`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-stately/src/combobox/useComboBoxState.ts#L372-L376).
- **Unresolved product decision:** In [comment](https://github.com/adobe/react-spectrum/issues/11163#issuecomment-7892712610), a contributor asks whether a `position: sticky` or `position: fixed` ComboBox should stay open or still dismiss when the user scrolls manually and the trigger does not move. Note also that in closed [#9467](https://github.com/adobe/react-spectrum/issues/9467), a maintainer previously rejected adding a `shouldCloseOnScroll` prop (the reporter's second proposed option).
- **Related issues & caveats:** Narrower than open [#6609](https://github.com/adobe/react-spectrum/issues/6609) and [#1852](https://github.com/adobe/react-spectrum/issues/1852) because scroll anchoring keeps the trigger stationary, avoiding popover-repositioning drift. The reporter's [StackBlitz](https://stackblitz.com/edit/vitejs-vite-mstkbybq?file=src%2FApp.tsx) (added in [comment](https://github.com/adobe/react-spectrum/issues/11163#issuecomment-7875449455)) is **provided but not inspected**; inline code, versions (`1.23.0`, React `19.3.1`), and Chromium/Firefox/Playwright WebKit on Windows 10 are provided.

#### Would have done

- **Bot-eligible labels:** +`ComboBox`, +`Overlays`, +`RAC`, +`needs decision`, +`ai-reviewed`.
- **Maintainer-only labels:** hold `ready for review` until the `useCloseOnScroll` behavior for stationary vs. sticky/fixed triggers is decided.
- **Maintainer steps:**
  1. Answer `nima000006`'s question on [#11163](https://github.com/adobe/react-spectrum/issues/11163#issuecomment-7892712610): should `useCloseOnScroll` skip closing when the trigger's viewport rect is unchanged (which keeps scroll-anchored and sticky/fixed triggers open), or should sticky/fixed triggers still close on manual scroll?
  2. Reconfirm whether a `shouldCloseOnScroll` opt-out prop remains out of scope (per [#9467](https://github.com/adobe/react-spectrum/issues/9467)).
  3. Verify the linked StackBlitz in an approved environment before reviewing any resulting PR.

</details>

## Excluded and skipped issues

- **Team-authored issues skipped:** None (0). No author could be verified as a repository member/codeowner (see Run notes).
- **Closed issues excluded under current-state rules (2):**
  - [#11168](https://github.com/adobe/react-spectrum/issues/11168) (*Select with Autocomplete: Enter selects a different option than the focused one...*, `hamidelgendy`, `NONE`, created `2026-12-18T15:32:08Z`, closed `2026-12-18T15:39:30Z` as `not_planned`, unlabelled): Author closed 7 minutes after opening, reporting their own test read `aria-activedescendant` before list update and placed `disabledKeys` on `ListBox` instead of `Select`.
  - [#11167](https://github.com/adobe/react-spectrum/issues/11167) (*[RAC] Animated panel switcher without tab semantics*, `SimenB`, `CONTRIBUTOR`, created `2026-12-18T11:33:19Z`, closed `2026-12-21T09:39:51Z` as `not_planned`, unlabelled): After maintainer `snowystinger` questioned why RAC would render non-semantic animated divs, the author agreed and closed in favor of React `ViewTransition`.

## Evidence and verification

### #11173
- **Environment:** `react-aria-components@1.23.0`, `react-aria@3.54.0` (also `3.50.0`), `react@19.3.1`, Chrome, macOS.
- **Source (`origin/main` `881262e`):** [`FocusScope.tsx#L131-L134`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/focus/FocusScope.tsx#L131-L134) (re-attaches memoized `node` on layout effect), [`FocusScope.tsx#L194-L207`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/focus/FocusScope.tsx#L194-L207) (cleanup calls `removeTreeNode`), [`FocusScope.tsx#L1109-L1154`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/focus/FocusScope.tsx#L1109-L1154) (`removeTreeNode` leaves `node.children` populated; `traverse()` recurses without cycle guard).

### #11175
- **Environment:** `react-aria-components@1.22.1`, `react-aria@3.53.1`, `react-stately@3.51.0`, Chrome, macOS.
- **Source (`origin/main` `881262e`):** [`useGridListItem.ts#L152-L190`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/gridlist/useGridListItem.ts#L152-L190) (`hasChildRows`, `getDirectChildren`, `[...siblings].filter(...)`, `[...state.collection].filter(...)`), [`useGridListItem.ts#L451-L460`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/gridlist/useGridListItem.ts#L451-L460) (virtualized `[...collection]` and `nodes.find`), [`useGridListItem.ts#L537-L549`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/gridlist/useGridListItem.ts#L537-L549) (`getDirectChildren` double walk).

### #11178
- **Environment:** `react-aria-components@1.23.0`, `react-aria@3.54.0`, Chrome, macOS. External StackBlitz provided but not inspected.
- **Source (`origin/main` `881262e`):** [`useId.ts#L113-L127`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/utils/useId.ts#L113-L127) (mount-only `useSlotId`), [`useDialog.ts#L62-L63`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/dialog/useDialog.ts#L62-L63) & [`L104-L118`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/dialog/useDialog.ts#L104-L118), [`Dialog.tsx#L90-L98`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria-components/src/Dialog.tsx#L90-L98) & [`L154-L164`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria-components/src/Dialog.tsx#L154-L164) (trigger-button fallback).

### #11165
- **Environment:** `react-aria-components@1.23.0` / `1.22.1`, `react-aria@3.53.1`, `react@19.3.1`, `react-dom@19.3.1`, Chrome, Linux.
- **Source (`origin/main` `881262e`):** [`Document.ts#L349-L355`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/collections/Document.ts#L349-L355) (generated `react-aria-<n>` keys), [`Document.ts#L640-L648`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/collections/Document.ts#L640-L648) (`resetAfterSSR` resets `nodeId = 0`), [`Table.tsx#L965-L986`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria-components/src/Table.tsx#L965-L986) & [`L1493-L1507`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria-components/src/Table.tsx#L1493-L1507) (`id` omitted from `TableHeaderProps` / `TableBodyProps`).

### #11163
- **Environment:** `react-aria-components@1.23.0`, `react@19.3.1`, Chromium, Firefox, Playwright WebKit (not verified in native Safari), Windows 10. External StackBlitz provided in comment but not inspected.
- **Source (`origin/main` `881262e`):** [`useCloseOnScroll.ts#L32-L70`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/overlays/useCloseOnScroll.ts#L32-L70), [`useOverlayPosition.ts#L388-L395`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-aria/src/overlays/useOverlayPosition.ts#L388-L395), [`useComboBoxState.ts#L372-L376`](https://github.com/adobe/react-spectrum/blob/881262e6fd6c425207965b4f2d5d30388049db94/packages/react-stately/src/combobox/useComboBoxState.ts#L372-L376).

<details><summary>Run notes</summary>

### Scope and discovery

- **Type:** Consolidated backfill, current-state triage (not a reconstruction of past daily states).
- **Window:** `2026-12-17T21:00:57Z` inclusive through `2026-12-22T07:59:59Z` inclusive (end of 2026-12-21 `America/Los_Angeles`; excludes 2026-12-22 PT creations because local automation was re-enabled). The previous digest (`triage-issues-2026-12-18.md`) used Australian local date and stopped at `2026-12-17T21:00:57Z`, so this backfill covers the gap cleanly.
- **Discovery:** Shared `GET search/issues` for `repo:adobe/react-spectrum is:issue created:2026-12-17T21:00:57Z..2026-12-22T07:59:59Z` returned `total_count: 7`, `incomplete_results: false`. Re-verified current state, labels, and comments for all 7 issues via `GET repos/adobe/react-spectrum/issues/<n>` and `gh issue view`: 5 open and unlabelled (`#11178`, `#11175`, `#11173`, `#11165`, `#11163`), 2 closed (`#11168`, `#11167`).
- **Label verification:** Checked all proposed labels against paginated `GET repos/adobe/react-spectrum/labels`; every proposed label exists in the repository (0 missing labels).
- **Duplicate/related searches:** Targeted open+closed `gh search issues` and `gh search prs` covered Dialog/TabPanel/`useSlotId`, `useGridListItem`/virtualized Tree perf, `FocusScope` Suspense/stack overflow/`removeTreeNode`, `resetAfterSSR`/Table hydration, and `useCloseOnScroll`/ComboBox scroll anchoring. Referenced items `#5402`, `#9626`, `#11114`, `#10613`, `#10656`, `#6609`, `#1852`, `#9467`, plus candidate open PRs `#11179`, `#11177`, and `#11174` were inspected via read-only `gh` calls.

### Team membership and access limits

- Checked all 6 authors (`SimenB`, `nimatrueway`, `kanasva`, `UsamaHameed1`, `sebthom`, `hamidelgendy`):
  - `author_association`: `CONTRIBUTOR` for `SimenB`; `NONE` for the other five. (`CONTRIBUTOR` alone is not team membership.)
  - `GET repos/adobe/react-spectrum/collaborators/<user>/permission`: HTTP 403 (`Must have push access to view collaborator permission.`) for all six.
  - `GET orgs/adobe/public_members/<user>`: HTTP 404 for all six.
  - `git show origin/main:.github/CODEOWNERS`: file does not exist on `origin/main`.
- Membership therefore remains unverified (not disproved), and all 5 open issues followed normal triage per `.github/triage/issues.md` and `.github/triage/pull-requests.md` step 0.

### Checkout and synchronization

- **Checkout:** `/Users/danilu/dev/react-spectrum-triage`, repository `adobe/react-spectrum`, branch `triage_support`, clean working tree (verified by parent).
- **Synchronization:** Parent `git fetch origin` succeeded (`origin/main` at `881262e6fd6c425207965b4f2d5d30388049db94`), but `git merge origin/main` failed with an add/add conflict in `.github/triage/issues.md` and was aborted cleanly. Local `HEAD` remains `e927bb8d665568c620473c3cae5f09895cb202cc`.
- **Analysis source:** All repository source reads used `git show origin/main:<path>` at `881262e6fd6c425207965b4f2d5d30388049db94`, **not** local `HEAD`.

### Commit bookkeeping and boundaries

- **Digest written:** `.github/triage/tmp-digests/triage-issues-2026-12-21.md`.
- **Commit authorization:** User explicitly approved fetching, safe merging, and digest-only commits in this interactive backfill; no push. The resulting digest-only commit hash is reported separately after committing.
- **Final coverage check:** Coordinator repeated the exact discovery query after both digests were written; the same 7 issues remained, with 5 open/unlabelled and 2 closed.
- **Model:** Both triage workers ran with the configured `gemini-4-neon` model.
- **Formatting limitation:** `yarn format` could not start (`yarn: command not found`); neither `node` nor `corepack` is available on PATH to run the checked-in Yarn release. Formatting and `yarn format:check` therefore remain unverified; no dependencies or runtimes were installed for this digest-only backfill.
- **Dry-run & security boundaries:** GitHub access used read-only `gh` GET/view/search calls only; no comments, labels, closures, edits, gists, or remote writes were made. No external reproductions (StackBlitz URLs in `#11178` and `#11163`) were fetched or executed; no PR code was checked out and no tests/builds were run. No suspected prompt injection was observed in the issue or comment text read.

</details>
