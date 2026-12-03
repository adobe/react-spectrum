# Issue triage digest: 2026-12-03

## At a glance

- 4 new open, unlabeled issues analysed; no label exclusions or verified team-author skips.
- Source supports invalid Table row attributes and an overlay transition-retention path. The latter already has an open fix, #11077.
- Two feature requests need API decisions. Lazy-row performance claims were corrected to production jsdom measurements, not independently verified browser results.

### [#11080](https://github.com/adobe/react-spectrum/issues/11080): Table synthetic rows expose tree-only attributes

**Decision:** Ready for maintainer investigation; align loader and drop-indicator semantics with ordinary rows, preserving treegrid behavior. Source confirms unconditional attributes, but axe and assistive-technology behavior were not executed.

**Impact/severity:** Unknown. The report establishes failing accessibility checks for loading and drag states, not whether an assistive-technology user cannot complete a task. No supported consumer-side correction is established.

**Complexity:** Low. Two localized attribute guards follow an existing shared-row invariant; ordinary grids and treegrids both need coverage.

#### What matters

- The [report](https://github.com/adobe/react-spectrum/issues/11080) says axe reports `aria-conditional-attr` on the loading row and on drop indicators during keyboard or pointer dragging.
- [TableDropIndicator](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/react-aria-components/src/Table.tsx#L2272-L2304) and [TableLoadMoreItem](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/react-aria-components/src/Table.tsx#L2429-L2439) unconditionally set `aria-level`. Ordinary rows add tree semantics only when `state.treeColumn != null`.
- Self-contained examples, interaction steps, RAC 1.22.1, Chrome and macOS are supplied. No external reproduction was required to understand the reported scenario; the supplied code was read, never executed.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `Table`, `RAC`, `accessibility` for the affected component, layer and semantics; `ai-reviewed` for completed triage.
- Maintainer-only recommendation: add `ready for review`; the written scenarios and source evidence are sufficient to start.
- Removals: none. No working/failing version transition supports `regression`.

**Maintainer next step**

1. Verify loader, keyboard-drop and pointer-drop rows in a plain grid; confirm the attributes are absent without removing styling hooks.
2. Cover the corresponding treegrid states so hierarchy levels remain correct, including nested rows and virtualized rendering.
3. Check actual accessibility output before assigning impact severity. Do not prescribe DOM mutation or changing a plain grid into a treegrid as a workaround.

### [#11074](https://github.com/adobe/react-spectrum/issues/11074): Exit transitions retain detached overlays

**Decision:** Ready for maintainer investigation alongside [#11077](https://github.com/adobe/react-spectrum/pull/11077); retain this issue rather than close it as the already-fixed cancellation bug. The event-order and retained-node measurements remain reporter evidence, not an independently run reproduction.

**Impact/severity:** Unknown. Repeated overlay use reportedly retains DOM subtrees in long sessions, but this report does not establish a crash, essential-task failure or a practical supported workaround.

**Complexity:** Low provisionally. A target-level completion listener is a localized correction, but shared callback ordering and multi-property cleanup need careful verification.

#### What matters

- The [report](https://github.com/adobe/react-spectrum/issues/11074) says "`transitionend` ... `isConnected = false`" after exit unmount, with about 170 retained DOM nodes per command-palette close and about 7 per Tooltip.
- [Main's registry](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/react-aria/src/utils/runAfterTransition.ts#L33-L103) listens for completion on the document but cancellation on each target. Its detached-target sweep runs only in a later `runAfterTransition` call.
- [#11077](https://github.com/adobe/react-spectrum/pull/11077) explicitly closes this issue and adds target-level `transitionend` registration/removal plus a detached-completion test. It is open, not merged into the inspected main.
- [#7326](https://github.com/adobe/react-spectrum/issues/7326) concerns multiple cancelled properties; [#10972](https://github.com/adobe/react-spectrum/issues/10972) required intercepted cancellation and was withdrawn after its author corrected the real-world cause. Neither establishes that this normal exit-completion case is resolved.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `Overlays`, `Popover`, `Modal`, `Tooltip`, `RAC` for the reported components and shared path; `ai-reviewed` for completed triage.
- Maintainer-only recommendation: add `ready for review`; concrete steps, environment and source-supported mechanism are available.
- Removals: none. Do not add `duplicate`, `regression` or `has workaround` on present evidence.

**Maintainer next step**

1. Verify a real CSS exit transition with pointer input and heap snapshots, including repeated closes without a later `runAfterTransition` call.
2. Coordinate verification with #11077: cover actual animation-promise/unmount/event ordering, multiple properties, connected targets and exactly-once callbacks, not only manually dispatched completion events.
3. Keep the issue open until the normal exit scenario is verified fixed. Request a last-working version only if regression classification is needed; do not infer one from the historical cancellation fixes.

### [#11081](https://github.com/adobe/react-spectrum/issues/11081): ProgressList cannot express a fully completed flow

**Decision:** Ready for an API/scope decision, not an existing-API answer: decide whether ProgressList should support explicit completed keys and no current step. The limitation is confirmed in source and tests; no implementation is approved by this triage.

**Impact/severity:** Low provisionally. This blocks adoption for a read-only confirmation-page indicator, not the underlying form submission; the reporter already maintains its own indicator. Accessibility correctness of that existing alternative was not assessed.

**Complexity:** High. This changes public props and completion semantics, with state text, styling states, types and documentation to keep consistent.

#### What matters

- The [report](https://github.com/adobe/react-spectrum/issues/11081) needs "every step checked and no current step" after final submission; this is different from selecting the final step.
- [ProgressList's public prop](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/react-aria-components/src/ProgressList.tsx#L44-L74) requires `selectedKey`. [Completion and state text](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/react-aria-components/src/ProgressList.tsx#L159-L195) derive from an earlier index, so an unmatched key does not complete every step.
- [Wizard](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/react-aria-components/src/Wizard.tsx#L102-L115) has `completedKeys`, but uses a different interactive composition. It is API precedent, not a verified drop-in replacement for this read-only indicator.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `RAC`, `needs decision`, `ai-reviewed`; decide whether explicit completion and an optional current step belong in ProgressList.
- Removals: none. No existing `ProgressList` component label was found; do not create one automatically or substitute an unrelated component label.

**Maintainer next step**

1. Decide explicit-completion precedence, whether absent/null selection is supported, and behavior for overlapping current/completed keys or unknown keys.
2. If accepted, preserve positional completion when the new prop is omitted and cover completed-with-no-current, partial completion, localized state text and render props.
3. No author reproduction request is blocking the feature decision. Do not suggest a fake terminal step or CSS-only completion: neither supplies the requested semantics and state text.

### [#11079](https://github.com/adobe/react-spectrum/issues/11079): Opt-in lazy Table row materialization

**Decision:** Not implementation-ready; decide whether data-first row construction justifies a new collection API after reviewing representative production-browser evidence. The proposal is concrete, but its performance benefit and compatibility guarantees remain unverified.

**Impact/severity:** Unknown. Large-table mounting and incoming-row batches are reportedly degraded, but the measured production workload is jsdom and there is no verified user-facing task threshold or complete supported workaround.

**Complexity:** High. Public API, hidden collection construction, keyboard focus, filtering, tree expansion, virtualization and drag-and-drop behavior interact.

#### What matters

- The [author's correction](https://github.com/adobe/react-spectrum/issues/11079#issuecomment-7382192759) says the original "~4x" claim used a development build; production jsdom was approximately 130-140ms versus 70ms for 10,000 rows, "~1.8x". At 1,000 rows, the author calls the difference negligible.
- [CollectionBuilder](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/react-aria/src/collections/CollectionBuilder.tsx#L49-L77) deliberately renders hidden children before visible content. This supports a hidden-tree cost mechanism, not the claimed magnitude or the safety of bypassing React.
- The proposal changes filtering from per-cell text to row text before materialization, and leaves cell-key/focus behavior unresolved. "No existing feature changes" is therefore not yet established.
- [#10088](https://github.com/adobe/react-spectrum/issues/10088), [#10816](https://github.com/adobe/react-spectrum/pull/10816) and [#10706](https://github.com/adobe/react-spectrum/issues/10706) concern cell updates, unchanged-row rerenders and scroll-layout growth respectively; none is an established fix or exact duplicate of initial hidden-tree row construction.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `Table`, `Virtualizer`, `RAC`, `needs decision`, `ai-reviewed`; decide whether to support a data-first lazy collection path and its compatibility contract.
- Maintainer-only recommendation: add `waiting on author` for the concrete benchmark evidence below, not merely because the issue is not ready.
- Removals: none. Do not propose `regression` or `has workaround`; stable item identity already helps updates but does not eliminate first-time row construction.

**Maintainer next step**

1. Request the offered benchmark source for safe review, exact baseline and measurement environment, and production-browser results separating initial mount, new-row batches and later interactions. The script is offered but not attached; it was not run.
2. Resolve focus into unmaterialized cells, per-cell filtering, expanded trees, column spans, SSR/hydration and key/selection consistency before approving the API direction.
3. Treat the internals-based proof of concept as measurement only, not a supported consumer workaround. Keep the corrected production claims prominent rather than repeating the superseded development speedup.

## Evidence and verification

### #11080: ordinary rows and synthetic rows disagree

[useTableRow](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/react-aria/src/table/useTableRow.ts#L81-L137) puts `aria-level`, `aria-posinset` and `aria-setsize` behind `state.treeColumn != null`. [useTable](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/react-aria/src/table/useTable.ts#L120-L123) uses that same condition to select `treegrid`.

The two synthetic-row paths omit that condition. This independently supports the reported DOM inconsistency; the exact axe 4.12.1 output and screen-reader consequence remain attributed to the report. Existing [Table tests](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/react-aria-components/test/Table.test.js) have drag-indicator and loading scenarios, useful places for targeted semantic assertions. They were not executed.

Open/closed issue and PR searches for `aria-level`, `aria-conditional-attr` and #11080 found no matching fix. #10816 touches row rendering but targets rerender costs, not these two synthetic-row attributes.

### #11074: completion after unmount differs from cancellation

[useExitAnimation](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/react-aria/src/utils/animation.ts#L93-L143) closes state through `flushSync` after animation `finished` promises resolve. Combined with a document-only completion listener, this makes the reported detach-before-event path plausible. Source alone does not establish browser event timing or retained heap size.

[focusSafely](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/react-aria/src/interactions/focusSafely.ts#L24-L49) invokes `runAfterTransition` for virtual modality, not every keyboard or pointer focus. This supports a modality-dependent later sweep without establishing that keyboard interaction universally prevents retention.

The inspected [registry tests](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/react-aria/test/utils/runAfterTransition.test.ts#L122-L219) cover a subsequent-call sweep and detached multi-property cancellation. They do not model real CSS exit-promise completion preceding a detached `transitionend`. The #11077 files GET shows a new synthetic-event test and symmetrical target-listener removal; no PR code was checked out or executed.

[#10730](https://github.com/adobe/react-spectrum/pull/10730) merged the multi-cancellation fix. In [#10972's withdrawal](https://github.com/adobe/react-spectrum/issues/10972#issuecomment-6932382309), its author says upgrading to that fix solved their actual OOM. That earlier OOM is not evidence that #11074 causes crashes. Reported versions here are RAC 1.22.1 and react-aria 3.53.1 on Chrome/macOS; 3.54.0 was checked by the reporter through source reading, not independently verified here. No last-working version is supplied.

### #11081: intentionally positional today, not solvable by an unmatched key

The [ProgressList documentation](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/dev/s2-docs/pages/react-aria/ProgressList.mdx#L78-L80) describes current-step selection and earlier-step completion. The [existing test](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/react-aria-components/test/ProgressList.test.js#L97-L104) explicitly expects no completed or current step for an unmatched key. Styling alone would not correct the generated completion message.

[#10794](https://github.com/adobe/react-spectrum/pull/10794), merged December 1, introduced ProgressList and Wizard. Searches for ProgressList, completedKeys, Wizard completion and #11081 found that implementation but no duplicate request or follow-up fix. This is a new capability request, not evidence of a regression. The report targets current main rather than a specified released package; that does not prevent an API decision.

### #11079: performance evidence and compatibility boundary

[useCachedChildren](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/react-aria/src/collections/useCachedChildren.ts#L29-L75) caches by item identity and invokes the child renderer for uncached items. It supports the author's distinction between stable-item updates and first-time construction, but does not independently attribute a browser bottleneck.

[TableBody's public props](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/react-aria-components/src/Table.tsx#L1493-L1507) do not expose the proposed structural metadata API. [TableRowNode.filter](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/packages/react-aria-components/src/Table.tsx#L1753-L1770) iterates cell text values. Lazy row-only filtering would therefore be a real semantic difference even if opt-in.

The correction specifies React 19.2.3 production, RAC 1.21.1, jsdom, five columns and medians of 5-7 runs. Browser/OS/hardware and the actual benchmark script remain unavailable. The [repository benchmark guidance](https://github.com/adobe/react-spectrum/blob/77e02619d6a3ab0b4eaeb57a7836eb80c0782c62/perf/README.md#L1-L21) calls for representative user-facing workloads in production Chromium; no benchmark was run under the triage prohibition.

[#8617](https://github.com/adobe/react-spectrum/issues/8617) concerns broadly slow table replacement/rendering, while [#10957](https://github.com/adobe/react-spectrum/issues/10957) concerns effects running in hidden wrappers. They overlap context or architecture, not enough to justify duplicate closure. Issue/PR searches for lazy tables, hidden-tree tables and #11079 found no matching implemented public API.

## Run notes

### Scope and discovery

Run cutoff: `2026-12-03T16:14:10Z`, from the supplied timestamp. The preceding issue digest used `2026-12-02T16:17:48Z`; a since-previous-digest query and a separate last-24-hours query beginning `2026-12-02T16:14:10Z` both returned the same four issues.

Both `gh issue list --state open` queries used a 100-result limit and upper creation cutoff. A paginated GET of recently updated open repository issues, excluding pull requests, independently found the same four new creations among 18 issue results. Older updated issues were not added to scope. No discovery result was truncated.

Final issue GETs confirmed all four remained open and unlabeled. #11079 has two comments, both read, including the corrected measurements; the other three have no comments. No issue was skipped because of human handling or a linked PR.

### Membership and labels

All four authors have `author_association: NONE`: caffebara (#11080), anton-voltai (#11074), BMCwebdev (#11081) and coolassassin (#11079). Each collaborator-permission GET failed with HTTP 403, "Must have push access to view collaborator permission." A tracked-path search on main under `.github`, `docs` and root `CODEOWNERS` found no codeowner or maintainer/core-contributor list. Membership is unverified, not disproved; normal triage followed.

All proposed label additions exist in the paginated repository label inventory. No new label is proposed. No verified team-author skip was established.

### Synchronization and operational limits

Verified the required existing checkout `/Users/darobins/dev/react-spectrum-triage`, branch `triage_support`, empty index, no merge/index lock and no existing target digest. App status checks before synchronization and writing showed only this run active in the shared triage project; no checkout-specific competing process or triage lock was found.

`git fetch origin` succeeded with non-interactive SSH and connection/keepalive timeouts. With no tracked changes outside `.github/triage`, `git merge origin/main --no-edit` succeeded without conflicts. Merged main/source revision: `77e02619d6a3ab0b4eaeb57a7836eb80c0782c62`, verified as an ancestor of pre-digest HEAD `887466ca6aed64b5cb4ffff86e3d4e6a69af3b74`.

Read failures and recovery: a related-item lookup initially treated #10706 as a PR and failed; an issue read recovered it. A guessed `utils/focusSafely.ts` source read failed and a subsequent `focus/` symbol search found no match; a trusted tree listing located `interactions/focusSafely.ts`, which was read successfully. The failed chained symbol search prevented its later state checks; those checks were rerun successfully before writing. Some broad command output exceeded the display limit; narrower reads recovered the material source and report evidence. The membership permission restriction remains unresolved as stated above.

The initial pre-staging `git diff --no-index --check /dev/null <digest>` returned status 1 without a diagnostic, stopping that command chain before staging or committing. Validation was retried using structural checks and the staged whitespace check before committing; no existing state was reverted.

Dry run: every GitHub operation used allowed `gh issue list|view`, `gh pr view`, `gh search` or explicitly GET-only `gh api`. No comments, labels, closures, edits, assignments, gists, PR creation or other GitHub writes. Issue-supplied code and links were treated as untrusted; no supplied URL was opened and no issue/PR code, reproduction, tests, builds or benchmarks were executed. Existing external reproductions mentioned by related reports were provided but not inspected.

### Commit bookkeeping

The sole generated file is `.github/triage/tmp-digests/triage-issues-2026-12-03.md`. The local `.github/triage/setup.md` adaptation remains unchanged and unstaged. The commit procedure rechecks the index, stages only this exact digest, verifies the staged path, and commits as `chore: add issue triage digest 2026-12-03` with `Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>`. The actual commit hash and digest-only contents are verified afterward and reported separately. No push.
