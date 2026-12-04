# PR triage digest: 2026-12-04

## At a glance

- Three in-scope PRs: two analysed, one verified member skipped. One additional draft was excluded.
- The Table ARIA fix is otherwise ready, with CLA outstanding; the cell-performance RFC needs architecture and compatibility decisions.
- The RFC also needs security review of its new benchmark build script. Its interaction-preservation and performance claims remain unverified by this read-only run.

### [#11083](https://github.com/adobe/react-spectrum/pull/11083): Lighter Table cells without press handling

**Decision:** Ready for an initial architecture discussion, not substantive implementation approval; establish the optimisation boundary and compatibility policy before treating this as review-ready.

**Complexity:** High. Refactors shared selection/grid hooks and switches RAC Table cells to a private path, affecting RSP S2 through RAC.

**Impact/severity:** Medium. Large, frequently updated tables incur meaningful rendering overhead; supported virtualization reduces mounted-cell work, but does not remove collection-building cost. No evidence establishes an essential task being blocked.

**Merge risk:** High. Shared focus/keyboard/selection behaviour and previously working untyped cell actions are exposed; the author explicitly leaves interaction verification outstanding.

#### What matters

- The [implementation diff](https://github.com/adobe/react-spectrum/pull/11083/files) adds `useTableCellWithoutPress`, factors shared focus logic out of `useSelectableItem`/`useGridCell`, and uses the new hook in RAC `Cell`. The RFC supplies benchmark results rather than new interaction tests.
- The RFC's **Backwards Compatibility Analysis** acknowledges that untyped `onCellAction` and cell `href` presses stop working. A development warning is not behavioural compatibility; this needs an explicit API/compatibility decision even though public types are unchanged.
- [Existing maintainer direction](https://github.com/adobe/react-spectrum/issues/10775#issuecomment-6197625560) welcomes simplifying long press but leans toward a cheap disabled path, not this broader cell-specific bypass. [#10795](https://github.com/adobe/react-spectrum/pull/10795) addresses overlapping overhead with a narrower shared press-handler approach; neither alternative has established precedence for this RFC.
- **Needs security review:** `rfcs/2026-table-cell-without-press/bench/build.mjs` adds executable build configuration. The PR reports successful CLA/CI, but its own **Test Instructions** leave draggable rows, child-focus modes, virtualized focus restoration and touch long press unverified.

#### Would have done

**Labels (proposed)**

- Bot-eligible addition: `ai-reviewed`, recording completed high-complexity triage, not approval.
- Bot-eligible addition: `merge-risk: high`, for shared interaction changes, compatibility exposure and incomplete interaction verification.
- Bot-eligible addition: `needs decision`, asking whether RAC should bypass cell press handling and discontinue the acknowledged untyped behaviours, or retain them while reducing shared-hook overhead.
- Existing-label addition: `needs API review`, for the private entry point and changed observable cell-action/link behaviour.
- Removals: none. Preserve all existing labels; no maintainer-only readiness label is recommended yet.

**Maintainer next step**

1. Reconcile this approach with #10795 and the direction in #10775; decide whether the two optimisations should coexist. Prefer assessing #10795 first for the shared long-press cost, while retaining this RFC for the distinct removal of all unused cell press machinery; do not close either as a duplicate on present evidence.
2. Resolve the cell-action/link compatibility policy. The signed CLA does not settle that decision.
3. If the direction is accepted, request focused rendered-interaction coverage for nested controls/collections, both cell focus modes, draggable rows, virtualized focus restoration and row touch long press. Request the outstanding manual evidence before readiness.
4. Have a maintainer inspect the new benchmark build/run scripts for security and assess measurements using the existing performance methodology. No security conclusion or benchmark result was independently validated here.

### [#11084](https://github.com/adobe/react-spectrum/pull/11084): Omit aria-level outside treegrids

**Decision:** Otherwise ready; CLA handled by separate automation. The small fix plausibly resolves both rows in the reported accessibility issue without changing treegrid values.

**Complexity:** Low. Two conditional attributes and two rendered-output assertions in one component package.

**Impact/severity:** Unknown. The issue establishes invalid ARIA and failing axe checks for loading/reorderable plain tables, but not a specific assistive-technology task failure or practical supported workaround. That missing consequence evidence prevents a stronger severity rating.

**Merge risk:** Low. The condition matches the existing table-role/row convention, leaves styling attributes untouched, and is covered by targeted integration assertions.

#### What matters

- [#11080](https://github.com/adobe/react-spectrum/issues/11080) reports `aria-conditional-attr` failures on loading-more rows and keyboard-drag indicators in a plain `role="grid"`. The [diff](https://github.com/adobe/react-spectrum/pull/11084/files) applies `state.treeColumn != null ? ... : undefined` to both, matching the existing regular-row/treegrid boundary.
- The added assertions inspect actual rendered rows after keyboard drag and while loading. They would fail against main's unconditional attributes; existing stories/tests already supply concrete verification scenarios.
- No new prop/type/export, DOM element, class name or styling hook is introduced. Plain-grid `aria-level` is intentionally removed; treegrid levels and loader `data-level` remain unchanged.
- CLA is `ACTION_REQUIRED`; no other failing check was observed. The author's earlier workflow-approval request is not evidence that checks remain blocked: reported CI contexts are now successful.

#### Would have done

**Labels (proposed)**

- Bot-eligible addition: `ai-reviewed`, recording completed low-complexity triage.
- Bot-eligible addition: `small review`, for the narrowly scoped attribute correction.
- Bot-eligible addition: `merge-risk: low`, for an existing guard convention and scenario-level assertions.
- Removals: none. No `waiting on author` for CLA alone, and no `regression` without a working-to-failing transition.
- Maintainer-only recommendation: defer `ready for review` until CLA clears; there is no other identified readiness blocker.

**Maintainer next step**

1. Once separate CLA handling completes, review the two guards and the rendered assertions. No additional issue or reproduction request is necessary.
2. Consider positive treegrid loader/drop-indicator assertions as a coverage improvement; existing treegrid tests assert regular-row levels, not both newly guarded branches. This is not treated as an author blocker for the contained change.

## Member PRs skipped

- [#11085](https://github.com/adobe/react-spectrum/pull/11085), OG image emoji rendering: discovery reports `author_association=MEMBER`; `rsp-core` proposed; analysis skipped (member PR). Preserve existing `small review`.

#### Would have done

**Labels (proposed):** Bot-eligible addition `rsp-core`, because GitHub verifies member association. No removals or other additions.

**Maintainer next step:** No substantive triage action; member analysis skipped.

## Evidence and verification

### #11083: Compatibility, overlapping work and measurement limits

The public hook signatures are retained, but `packages/react-aria/src/grid/useGridCell.ts` adds `useGridCellWithoutPress`, always returns `isPressed: false`, and warns when `onCellAction` or a cell link is present. `packages/react-aria/exports/private/table/useTableCellWithoutPress.ts` exposes the private path. The RFC explicitly acknowledges previously functional untyped props; this is a compatibility question, not proof of a documented public API removal.

The author reports substantial nonvirtualized savings, but near-zero virtualized mount/update benefit because collection-building dominates. Measurements use a custom esbuild/Chromium harness. The repository's `perf/README.md` instead documents production Parcel snapshots, alternating comparisons across browser launches, fingerprint checks and confirmation runs. Those methodologies are not interchangeable evidence; the author measurements were read, not rerun or endorsed. The contributor-supplied HTML report link was not opened.

[#10775](https://github.com/adobe/react-spectrum/issues/10775) describes the same unconditional long-press cost. All three issue comments were read: LFDanLu reproduced slowness, asked about virtualization, then invited a PR while favouring the second proposed solution. That supports investigating the problem, not blanket approval of this implementation.

Both #11083 and #10795 have successful CLA checks. #10795 reuses the existing press instance for long-press timers across selectable items, changes `useLongPress.ts`/`useSelectableItem.ts`, and adds a cancellation interaction test and performance story. #11083 removes more machinery specifically for RAC cells, refactors `useGridCell`/`useTableCell`, and supplies no new interaction test. These are partially overlapping approaches, not interchangeable patches; CLA gives neither a preference, and the narrower shared approach has a clearer focused test.

[#10816](https://github.com/adobe/react-spectrum/pull/10816) also touches RAC `Table.tsx`, but memoizes unchanged rows/cells using render keys and latest-state plumbing. It reduces how often cells rerender rather than the hooks paid by each mounted cell, so no duplicate closure is justified. Its CLA is successful. [#11079](https://github.com/adobe/react-spectrum/issues/11079) proposes lazy hidden-collection rows, addressing a separate collection-construction cost, not the press-hook bypass.

This received the prescribed high-complexity review: classification, summary, API/compatibility and duplicate investigation. It did not receive the full low-complexity red-flag review. Security review is a pending maintainer task because executable benchmark/build files were added, not a finding of an exploitable vulnerability.

### #11084: Source match, tests and existing-API check

In synchronized main, `packages/react-aria/src/table/useTable.ts` chooses `treegrid` when `state.treeColumn != null`; `useTableRow.ts` only builds its treegrid ARIA properties inside that same guard. RAC `Table.tsx` still unconditionally sets the two attributes addressed by the PR, so main has not already incorporated this correction.

`packages/react-aria-components/test/Table.test.js` contains the existing **should render drop indicators** case: it tabs to the drag button, presses ArrowRight/Enter, then checks rendered indicator rows. The new absence assertion covers the first indicator. The **should render the load more element with the expected attributes** case renders `LoadingMoreTable` and checks the loader row; the second assertion directly covers that branch. Neither is merely an internal-state or call-count test.

The main-tree [Table loading documentation](https://github.com/adobe/react-spectrum/blob/31ed275a14724d0db4b26f4ff4b5c135c9a3d9af/packages/dev/s2-docs/pages/react-aria/Table.mdx#L310-L312) recommends `TableLoadMoreItem`; it does not supply a prop to override this internally assigned ARIA attribute. The loader's explicit assignment follows prop spreading, so passing an ARIA override cannot remove it. No supported workaround was established; suppressing axe or manipulating the DOM is not recommended.

All linked-issue comments were checked: #11080 has none. It reports RAC 1.22.1, Chrome/macOS, axe-core 4.12.1, and includes self-contained loading and keyboard-reorder snippets; these were read but not executed. The PR reports 186 tests passed and one skipped, which was not independently verified. Existing treegrid tests check regular-row `aria-level`; preservation of the loader/indicator treegrid branches follows from the unchanged conditional values, not newly executed coverage.

No added suppression, timing workaround, accessibility removal beyond the invalid attributes, dependency/build/CI change, or source-level red flag was found in the six-line patch. No same-behaviour competing PR was found. Other broad ARIA matches concern different components or behaviours; a shared attribute or file name alone does not establish duplication. No version transition supports a regression label.

## Run notes

### Synchronization and checkout

Verified `/Users/darobins/dev/react-spectrum-triage`, branch `triage_support`, an empty index, no merge in progress and an absent target digest before synchronization. App session status and process inspection showed no competing active triage run; app status was checked again before writing.

`git fetch origin` succeeded. No tracked changes existed outside `.github/triage`; `git merge origin/main --no-edit` returned "Already up to date." Synchronized main: `31ed275a14724d0db4b26f4ff4b5c135c9a3d9af`. No skipped merge or conflict. Pre-digest HEAD: `1ad7b438a68fc5d4c277d655011ba5efec55eba9`.

The local `.github/triage/setup.md` adaptation remains untouched and unstaged; its pre-write blob hash is `a194d4c22c50544f28e10db1f99d70fd47c948de`. Today's issue digest already exists and was not modified.

### Discovery, membership and scope

Creation window: previous PR digest's final discovery `2026-12-03T17:09:42Z` through this run's final discovery begun at `2026-12-04T16:41:00Z`. Complete paginated GET discovery returned 151 open PRs, in pages of 100 and 51. The four creation-window candidates were unchanged across discovery reads: three non-drafts and draft #11082, excluded. No in-window bot or `ai-reviewed` exclusion was needed.

Member associations were checked before candidate diffs/checks/issues/discussions. #11085 is `MEMBER` and received no substantive analysis. Both analysed authors have association `NONE`; collaborator-permission GETs returned HTTP 403, "Must have push access to view collaborator permission." A main-tree filename scan found no CODEOWNERS/core-contributor list. Membership could not otherwise be verified, so normal triage was used.

Analysed heads, unchanged at final inspection: #11083 `2713f7ca7de3f826837ea148be3d3279e4910f8a`; #11084 `791755ab7f5d0ddb1e509c79e7cc662923a16ba4`. Member discovery head only: #11085 `4f66165f9abb716ad47fac53de00dfba8ef2881d`. Draft exclusion head: #11082 `ca80e4e95c51e08d83f10c6400351e83adc3a149`.

### Search coverage and read limitations

All searches used `gh search` with `--repo adobe/react-spectrum`, including open and closed results. Queries: PRs `11080`, `aria-level Table`, `Table.tsx aria` with `--updated >=2026-09-01`, `useTableCellWithoutPress`, `Table cell performance`, and `useSelectableItem` with `--updated >=2026-09-01`; issues `aria-level Table`, `loading drop indicator`, and `Table performance`. Each was below the 30-result bound. Broad `aria-level` searches reached the bound; title-only retries returned one PR and two issues. Search indexing and text references are not exhaustive same-file history coverage.

The initial instruction read exceeded the file-view limit; bounded reads recovered the full instructions, including labels/output rules. Two out-of-range file views were corrected with valid ranges. Large API/diff outputs were recovered through focused per-file and field-filtered reads; the RFC did not receive a full correctness review. An assumed old Table docs path was absent; the main-tree filename listing located `packages/dev/s2-docs/pages/react-aria/Table.mdx`, which was then read. Filename searches with no match returned exit 1; this was not treated as an API or synchronization success.

PR discussion/review data and paginated inline-comment GETs were read for both analysed PRs; neither had inline comments or reviews at inspection. #11084 had one author comment; #11083 had no discussion comments. The main linked issue #11080 and relevant original performance issue #10775 were read with all comments. Comparison #10795's inline-comment GET was empty. Existing CI success was not treated as proof that individual browser scenarios ran; no external CI URL/log or contributor-supplied URL was opened.

### Output and boundaries

Every in-scope PR has a "Would have done" block as explicitly requested, overriding only the member one-line presentation rule without expanding member analysis. All proposed labels exist in the repository. No impact label or unsupported regression label is proposed.

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-prs-2026-12-04.md`. Only this exact file is to be staged after another empty-index check and committed as `chore: add PR triage digest 2026-12-04`, with the required Copilot co-author trailer. The resulting hash and single-file commit contents are verified separately and reported after committing.

Dry run: GitHub access used only allowed `gh pr view`, `gh pr diff`, `gh issue view`, `gh search` and `gh api --method GET` reads. No comments, labels, reviews, edits, closures, notifications, assignments, gists, PR creation or other GitHub writes occurred.

No PR branch, fork, patch, dependency, test, benchmark or reproduction was fetched, checked out, applied or executed. Main synchronization was the only fetch/merge. No branch switch, additional checkout or push occurred; findings are based on reading and reasoning.
