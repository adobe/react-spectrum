# PR triage digest: 2026-12-10

## At a glance

- **10 PRs analysed; 4 verified member PRs skipped.** Two analysed PRs already have maintainer approval; one more is ready for API/compatibility review.
- The collection-performance refactor appears to introduce incorrect tree ordering; the ComboBox announcement fix has unresolved localisation feedback and failing builds.
- RadioGroup's unavailable-selection policy remains explicitly on hold. Findings are based on permitted reads, not execution of contributor code.

## PR notes

### [#11114](https://github.com/adobe/react-spectrum/pull/11114): Collection-performance refactor

**Decision:** Not ready; correct the tree-move index calculation before reviewing the performance trade-offs.

**Complexity:** High. Shared state algorithms, accessibility hiding, and benchmark tooling change together.

**Impact/severity:** Unknown. Large-list/tree operations are reportedly much faster, but no blocked user task or practical workaround is established.

**Merge risk:** High. A source-level counterexample indicates changed ordering, alongside sensitive overlay changes and dependency/build changes.

#### What matters

- In `useTreeData.ts`, the [new move loop](https://github.com/adobe/react-spectrum/pull/11114/files) uses `i < Math.min(toIndex, siblings.length)` while decrementing `toIndex`. The shrinking bound can stop counting moved siblings too early.
- Moving `a,b,c` before `e` in root siblings `a,b,c,d,e` appears to produce `d,e,a,b,c`, rather than `d,a,b,c,e`. This is a manual code-path trace, not an executed reproduction.
- **Needs security review:** `perf/package.json` adds dependencies and `perf/build.mjs` changes build hashing. The reported benchmark gains do not establish preservation of tree or overlay semantics.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for this recorded analysis; `merge-risk: high` for the ordering concern and broad sensitive changes; `waiting on author` for the non-CLA correctness task.
- Removals: none.

**Maintainer next step**

1. Request an index calculation based on the original insertion boundary, plus public-hook tests moving multiple earlier siblings before and after a target.
2. Obtain security review of the dependency/build changes and separate algorithm review of the overlay and tree changes before advancing.

### [#11108](https://github.com/adobe/react-spectrum/pull/11108): Multi-select ComboBox announcements

**Decision:** Not ready; address the maintainer's localisation request and failing builds, then verify the actual VoiceOver experience.

**Complexity:** High. Shared ComboBox selection announcements change and import another component's message bundle.

**Impact/severity:** High, based on the reported assistive-technology workflow. Blind users cannot reliably tell whether selection changed; no verified workaround for the supplied RAC example is established.

**Merge risk:** High. Builds fail, the proposed strings were reported incorrect locally, and duplicate speech remains an acknowledged trade-off.

#### What matters

- The [maintainer's inline review](https://github.com/adobe/react-spectrum/pull/11108#discussion_r4852021537) asks to copy the messages into ComboBox because translation context can differ. The current diff still imports `../../intl/grid/*.json`.
- `ci/circleci: test-build` and `ci/circleci: s2-docs` fail. GitHub's check output confirms the failed jobs but does not expose their underlying compiler diagnostics.
- The [linked issue discussion](https://github.com/adobe/react-spectrum/issues/11097#issuecomment-7472161479) confirms intermittent VoiceOver announcements and requests standalone-window testing. The PR explicitly says no real VoiceOver-device check has happened.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for this recorded analysis; `merge-risk: high` for unresolved builds/localisation/AT behaviour; `waiting on author` for the concrete outstanding changes and verification.
- Removals: none.

**Maintainer next step**

1. Request ComboBox-localised messages and resolution of the two failed build jobs, with the actual failure diagnostics.
2. Request standalone Safari/VoiceOver results for selection, deselection and count changes, including whether the new live region duplicates native speech.

### [#11115](https://github.com/adobe/react-spectrum/pull/11115): RadioGroup with an unavailable selection

**Decision:** On hold; resolve the existing product/accessibility question before treating the implementation as accepted.

**Complexity:** High. Shared radio hooks gain an enabled-value registry and change tab-stop policy.

**Impact/severity:** High for the reported configuration. Keyboard users cannot enter a group with enabled alternatives; no agreed supported pattern preserving the unavailable saved value is established.

**Merge risk:** High. Focus policy changes across Radio and RadioField, while native Safari parity and disabled-value semantics remain unsettled.

#### What matters

- The [PR's maintainer comment](https://github.com/adobe/react-spectrum/pull/11115#issuecomment-7564945796) explicitly holds the work pending the issue discussion; this is not an inference from complexity.
- In the [issue discussion](https://github.com/adobe/react-spectrum/issues/11112#issuecomment-7564556582), snowystinger questions a disabled selected option's contrast/form semantics and notes native Safari also skips it.
- The [consumer's response](https://github.com/adobe/react-spectrum/issues/11112#issuecomment-7586150776) explains a saved value that became unavailable and asks whether it should remain enabled until changed. The PR adds tabbing behaviour without a new public prop; Safari/Firefox/AT verification is still absent.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for this recorded analysis; `merge-risk: high` for shared focus-policy exposure; `needs decision` on whether an unavailable saved selection should stay enabled or receive the proposed focus fallback.
- Maintainer recommendation: add `on hold` to reflect the explicit pause, coordinated by snowystinger.
- Removals: none.

**Maintainer next step**

1. Have snowystinger settle the unavailable-value pattern with the consumer, including disabled form submission and Safari expectations.
2. After that decision, assess the implementation against the agreed behaviour and require corresponding browser/keyboard evidence.

### [#11121](https://github.com/adobe/react-spectrum/pull/11121): Empty-collection autofocus updates

**Decision:** Not ready; the guards plausibly address the reported crash, but the added test does not establish coverage of its essential trigger.

**Complexity:** High. A tiny diff changes shared collection focus-state behaviour used by ComboBox and other collections.

**Impact/severity:** Medium. The reported empty-popup interaction crashes; the reporter demonstrated a public `autoFocus={false}` mitigation, at the cost of changing focus behaviour.

**Merge risk:** Medium. The setters are guarded without API changes, but the exact rapid-input/collection-registration path is not covered.

#### What matters

- [The report](https://github.com/adobe/react-spectrum/issues/11103) involves controlled input, an empty open list, `ListBoxLoadMoreItem`, and input events without a macrotask yield. The supplied StackBlitz is provided but not inspected.
- The [added test](https://github.com/adobe/react-spectrum/pull/11121/files) separately rerenders an empty `List` 60 times, then adds items. It does not instantiate the reported ComboBox/collection-registration path, and the author explicitly has not verified that it fails before the fix.
- Main still calls both setters unconditionally in the autofocus effect. The reporter's mitigation avoids that path but is not an equivalent preservation of autofocus.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for this recorded analysis; `merge-risk: medium` for the shared focus change and evidence gap; `waiting on author` for a representative failing-before test.
- Removals: none.

**Maintainer next step**

1. Request a regression test using the reported empty ComboBox, controlled input and load-more item, preserving the rapid-event scheduling condition.
2. Request failing-before/passing-after evidence and confirmation that first/last/selected-item autofocus still works when data arrives.

### [#11109](https://github.com/adobe/react-spectrum/pull/11109): Tag descriptions

**Decision:** Not ready; strengthen the description/hint assertions and review the added hook API. CLA is also outstanding, handled separately.

**Complexity:** High. Hook return types and RAC text-slot wiring change across layers.

**Impact/severity:** Unknown. Attachment-status descriptions are lost for assistive-technology users, but task consequences and a supported workaround are not established; the reported DOM-mutation workaround is not recommended.

**Merge risk:** Medium. Prop forwarding is plausible, but the tests do not establish the claimed accessible description and remove-hint combination.

#### What matters

- The [diff](https://github.com/adobe/react-spectrum/pull/11109/files) adds public `TagAria.descriptionProps`, preserves labelable DOM props and introduces a Tag description slot. This exceeds a prop-filter-only fix and warrants API review.
- The test named “merges it with the remove hint” only checks that `status-1` remains; it neither renders that referenced description nor asserts the remove hint survives focus.
- The slot test follows `aria-labelledby`, not `aria-describedby`, consistent with the underlying GridList-item implementation. That distinction needs an explicit API/semantics assessment; the CLA check is `ACTION_REQUIRED`.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for this recorded analysis; `merge-risk: medium` for cross-layer description semantics; `needs API review` for the hook output/slot addition; `waiting on author` for the specific non-CLA test gaps.
- Removals: none.

**Maintainer next step**

1. Request a real referenced status element and assertions for both its accessible description and the keyboard remove hint.
2. Review whether the new slot intentionally contributes to the accessible name, and document/test that contract before adding it to the hook API.
3. Keep the unsigned CLA as a separate readiness blocker; no CLA follow-up comment or waiting label is proposed for it.

### [#11110](https://github.com/adobe/react-spectrum/pull/11110): Calendar banner landmark

**Decision:** Continue review on this PR rather than its already-closed duplicate; the requested real-AT comparison is still missing.

**Complexity:** Low. One internal S2 month-header wrapper changes, with focused Calendar/RangeCalendar tests.

**Impact/severity:** Unknown. Extra banner landmarks are evidenced, but their effect on actual AT task completion has not been measured.

**Merge risk:** Medium. The DOM/landmark change is intentional, but the maintainer's VoiceOver/TalkBack/NVDA question remains unanswered by observation.

#### What matters

- [The current diff](https://github.com/adobe/react-spectrum/pull/11110/files) replaces internal `<Header>` with `<div>` using the same styles, retains the application boundary and adds two rendered-output tests. The original “no new test” description is stale.
- [The author's latest update](https://github.com/adobe/react-spectrum/pull/11110#issuecomment-7574962186) reports the new tests pass with the fix and fail without it; the earlier response explicitly says no real screen-reader comparison was performed.
- Both this PR and [#11122](https://github.com/adobe/react-spectrum/pull/11122) have signed CLAs. Snowystinger [already closed #11122](https://github.com/adobe/react-spectrum/pull/11122#issuecomment-7581684242) in favour of continuing here; its additional two-month case is useful coverage, not a reason to reverse that decision.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for this recorded analysis; `small review` for the localised wrapper/test change; `merge-risk: medium` for the unverified AT effect; `waiting on author` for the outstanding requested AT comparison.
- Removals: none.

**Maintainer next step**

1. Request before/after AT observations addressing the [maintainer's specific questions](https://github.com/adobe/react-spectrum/pull/11110#issuecomment-7564914920), distinguishing axe/DOM assertions from actual announcements.
2. Continue on this PR, consider the duplicate's multi-month test coverage, and reconcile the stale description. No further duplicate closure is needed.

### [#11120](https://github.com/adobe/react-spectrum/pull/11120): Virtualized-table reveal rendering

**Decision:** Not ready while the PR-title check fails; after that, obtain a focused virtualizer review rather than treating benchmark gains as correctness proof.

**Complexity:** High. Shared measurement/scheduling and RAC table/virtualizer coordination change together.

**Impact/severity:** Unknown. The author reports slower cached-table reveal and a production long task, but user-task consequences and a practical supported workaround are not established.

**Merge risk:** High. Microtask coalescing, scrollbar remeasurement thresholds and same-commit table sizing change sensitive shared layout behaviour.

#### What matters

- The [diff](https://github.com/adobe/react-spectrum/pull/11120/files) adds internal `ScrollViewSizeContext`, batches width updates and changes measurement scheduling. No new public prop/export is introduced; hidden-to-visible and scrollbar behaviour can still change.
- Two new table tests and a benchmark fixture cover zero-size reveal. The claimed 34.4% reveal-time improvement is author-supplied, not independently reproduced here; it does not cover every layout/browser path.
- [Lint PR Title](https://github.com/adobe/react-spectrum/actions/runs/48474906152/job/148907986042) currently fails. Its GET-accessible annotation only says the process exited with code 1, so a specific title-rule diagnosis is not established.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for this recorded analysis; `merge-risk: high` for shared scheduling/layout changes; `waiting on author` for the failing title check.
- Removals: none.

**Maintainer next step**

1. Have the author inspect and resolve the title-check failure, rather than assuming it is stale from the present title alone.
2. Review zero-size reveal, scrollbar transitions, resize and initial paint in supported browsers, including interaction with the separate subpixel-measurement proposal.

### [#11119](https://github.com/adobe/react-spectrum/pull/11119): Empty TokenField line boundaries

**Decision:** Ready for normal maintainer processing; preserve the existing approval and readiness label.

**Complexity:** Low. An empty-value guard fixes one component's boundary lookup, with unit and browser interaction coverage.

**Impact/severity:** Low. The confirmed symptom is a console TypeError on narrow empty-field gestures, not demonstrated loss of editing; ordinary typing avoids that boundary path.

**Merge risk:** Low. Non-empty behaviour is untouched and the added browser test checks typing after triple-click and End.

#### What matters

- [The guard](https://github.com/adobe/react-spectrum/pull/11119/files) returns `{index: 0, offset: 0}` before the forward fallback can read `segments[-1].text`. No public signature, markup, default or event contract changes.
- The [issue discussion](https://github.com/adobe/react-spectrum/issues/11098#issuecomment-7548527117) confirms the maintainer reproduced the console error after the author clarified the human reproduction.
- Snowystinger has approved the PR. The unit test covers both directions; the browser test exercises the actual gestures and resumed typing, rather than only internal calls.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for this recorded analysis; `small review` for the focused guard; `merge-risk: low` for the contained change and relevant coverage.
- Preserve `ready for review`; removals: none.

**Maintainer next step**

- No additional author task identified. Continue normal processing with the existing approval; no new review or approval is posted by this run.

### [#11116](https://github.com/adobe/react-spectrum/pull/11116): Select-all selection boundaries

**Decision:** Ready for normal maintainer processing; preserve the existing approval and labels.

**Complexity:** High under the core-behaviour rubric, despite the two-line source fix: shared selection boundaries affect navigation and drag-and-drop consumers.

**Impact/severity:** Medium. Select-all can give incorrect keyboard-drag positioning; explicit selected keys provide an alternative for static collections, unlike the dynamic `all` sentinel.

**Merge risk:** Medium. Shared getters change behaviour for the sentinel, with a relevant RAC keyboard-drag test but only the limited high-complexity analysis here.

#### What matters

- The [getter changes](https://github.com/adobe/react-spectrum/pull/11116/files) iterate materialised `this.selectedKeys` instead of the raw string `all`. Public signatures are unchanged; the intended behavioural correction is to return real selected boundary keys.
- Tests cover disabled boundaries and explicit-selection ordering, plus the rendered GridList keyboard drag's initial insertion target.
- Snowystinger has approved. The related [#10947](https://github.com/adobe/react-spectrum/pull/10947) changes table-checkbox range selection, not expansion of the select-all sentinel; it is not a competing fix.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for this recorded analysis; `merge-risk: medium` for shared selection behaviour.
- Preserve `small review` and `ready for review`; removals: none. This run does not override the existing small-review judgement.

**Maintainer next step**

- No additional author task identified. Continue normal processing with the existing approval, accounting for shared selection consumers during substantive review.

### [#11111](https://github.com/adobe/react-spectrum/pull/11111): Radio change-event propagation

**Decision:** Ready for API/compatibility review, not an unqualified merge recommendation; assess the additional press/click callbacks from keyboard navigation.

**Complexity:** High. Shared Radio event propagation and keyboard activation behaviour change.

**Impact/severity:** Medium. Form-level change tracking misses radio updates; the documented RadioGroup `onChange` remains a supported direct-integration alternative.

**Merge risk:** Medium. The approach follows previous maintainer direction and has interaction tests, but native-browser/AT behaviour and new callback side effects remain unverified here.

#### What matters

- The [diff](https://github.com/adobe/react-spectrum/pull/11111/files) removes synthetic change-event suppression and replaces direct keyboard selection with `nextElem.click()`. Existing `onPress`, `onPressStart` and `onClick` handlers can consequently fire during arrow navigation.
- Both this PR and the closed predecessor [#10441](https://github.com/adobe/react-spectrum/pull/10441) have signed CLAs. The new implementation avoids the predecessor's prototype-setter/synthetic-event technique and follows [snowystinger's preference for `.click`](https://github.com/adobe/react-spectrum/pull/10441#discussion_r4043673438).
- The tests exercise form-level React `onChange`, focus and read-only behaviour. The author reports no manual browser, touch or screen-reader verification, which remains a compatibility-review limitation.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for this recorded analysis; `merge-risk: medium` for altered shared event behaviour; `needs API review` for the observable callback changes.
- Maintainer recommendation: add `ready for review` for substantive compatibility review.
- Removals: none.

**Maintainer next step**

1. Assess whether arrow-key activation of existing press/click handlers is the desired contract, with native-browser and read-only checks during review.
2. Keep this as the successor to #10441; the older PR is already closed and needs no additional closure action.

## Member PRs skipped

- [#11117](https://github.com/adobe/react-spectrum/pull/11117): reidbarber, REST `author_association: MEMBER`; `rsp-core` proposed; analysis skipped (member PR).
- [#11113](https://github.com/adobe/react-spectrum/pull/11113): reidbarber, REST `author_association: MEMBER`; `rsp-core` proposed; analysis skipped (member PR).
- [#11106](https://github.com/adobe/react-spectrum/pull/11106): reidbarber, REST `author_association: MEMBER`; `rsp-core` proposed; analysis skipped (member PR).
- [#11104](https://github.com/adobe/react-spectrum/pull/11104): reidbarber, REST `author_association: MEMBER`; `rsp-core` proposed; analysis skipped (member PR).

## Evidence and verification

### #11114: Tree ordering and overlapping work

Manual tracing of `moveBefore('e', ['a', 'b', 'c'])` starts with insertion index 4. The new loop decrements it to 3 at `i=0`, then 2 at `i=1`; it stops before visiting `i=2` because the bound itself is now 2. Detaching the three moved roots leaves `d,e`, and insertion at 2 puts them after `e`. Main instead compares against a fixed `originalToIndex`, counting all three earlier siblings. No PR code or executable model of it was run.

The existing merged [#10908](https://github.com/adobe/react-spectrum/pull/10908) concerns rebuilding ancestors with falsy parent keys, not bulk-move complexity. Open [#11043](https://github.com/adobe/react-spectrum/pull/11043) changes nested shadow-root observer lifecycle; [#10884](https://github.com/adobe/react-spectrum/pull/10884) and [#10812](https://github.com/adobe/react-spectrum/pull/10812) change overlapping hiding-channel restoration. They overlap `ariaHideOutside.ts` but do not replace this performance work. No duplicate closure is recommended.

### #11108 and #11109: Accessibility evidence limits

For #11108, the issue's video is explicitly described by its author as showing an older non-RAC component, not a recording of this RAC bug. The issue's text and maintainer's intermittent-announcement observations remain relevant evidence. Its external StackBlitz was supplied but not inspected; no observed AT result is inferred from that video or the mocked-announcer tests.

GitHub commit check-runs/status GETs for #11108 confirmed failed `test-build` and `s2-docs` jobs. The check output points to CircleCI for diagnostics; those external pages and the suggested CircleCI command were not opened/run. The exact build cause is therefore not independently established, unlike the explicit localisation request.

For #11109, main's `useGridListItem` associates its slot description through `aria-labelledby`, while the explicit caller status is meant for `aria-describedby`. The proposed tests cover neither a resolved external status ID nor survival of both IDs with the remove instruction. The issue reports RAC 1.22.1 / hooks 3.53.1 on macOS, in Chrome and Safari; no supported workaround was verified.

### #11119 and #11110: Focused low-complexity review

For #11119, main's `findText` returns null for an empty value, and the forward fallback then dereferences the absent final segment. The new guard directly prevents that path; normal text entry does not require the failing line-boundary lookup. Existing docs expose no equivalent empty-boundary configuration. [#11064](https://github.com/adobe/react-spectrum/pull/11064) concerns a selection outside the field; merged [#10763](https://github.com/adobe/react-spectrum/pull/10763) concerns DOM-range measurement at a trailing line break. Neither addresses the empty-segment fallback.

Both added TokenField test suites are React-19-gated, not universally enabled. Main's default dependency is React 19.3.0; CircleCI's default install runs `yarn test:browser`, whose configuration includes Chromium, Firefox and WebKit. The PR's browser status is successful. Individual test-result artefacts were not inspected, so this is not an independent claim that each new assertion ran on every engine; the author locally reported Chromium coverage and unrelated clipboard failures.

For #11110, main still hard-codes S2's internal `<Header>`; the S2 Calendar source/docs read exposes no supported internal-header override that solves this without changing source. The patch preserves the application role and calendar controls, changes the wrapper's DOM semantics intentionally and removes the now-unused Calendar-side Header context. No new suppression, timer, dependency/build change or obvious keyboard/focus removal was found in the focused diff. The new rendered-output tests would detect the original banner/header markup, but do not verify AT speech or visual equivalence. The duplicate adds a two-month case; both CLAs are signed, and the maintainer has already selected #11110.

### #11120, #11121, #11116 and #11111: Distinct issues and supported alternatives

For #11120, [#10489](https://github.com/adobe/react-spectrum/pull/10489) changes integer versus fractional viewport measurement, not reveal batching; [#10556](https://github.com/adobe/react-spectrum/pull/10556) introduces general scroll utilities without migrating callers. Neither is an equivalent fix for the zero-size reveal path.

For #11121, the report lists RAC 1.23.0, hooks 3.54.0, state 3.52.0, React 19.3.0 and Chrome 157 on macOS/Windows. Its `ListBox autoFocus={false}` comparison reportedly survives 80 input events, but deliberately changes focus behaviour rather than fixing redundant updates. The added separate `List` rerenders do not establish that React retains the nested-update counter as in the actual report.

For #11116, explicit selected-key sets avoid interpreting the `all` sentinel for a static collection, but are not an equivalent dynamic select-all replacement. The getters' expansion and disabled-key handling are covered by source-level tests; the GridList test adds a real keyboard-drag assertion.

For #11111, the existing [RadioGroup value documentation](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/dev/s2-docs/pages/react-aria/RadioGroup.mdx#L69-L72) supports direct integration such as `<RadioGroup value={value} onChange={setValue}>...</RadioGroup>`. That does not restore ancestor React form events. The predecessor discussion also distinguishes native mouse `change` listeners, which already work, from the suppressed React ancestor `onChange`; the new tests cover the latter.

### Unresolved policy feedback: #11115

The unresolved question is specifically whether a saved but now-unavailable radio value should remain enabled until the user changes it, or whether the library should preserve a disabled/missing selection while adding an independent enabled tab stop. This needs consumer and maintainer agreement; the native Safari observation alone does not settle the desired library policy. No other PR is treated as awaiting acceptance merely because it is complex.

## Run notes

### Scope and discovery

Used the since-last-PR-digest window from `2026-12-08T17:44:37Z`, the final discovery start in [the previous digest](triage-prs-2026-12-08.md), through final discovery beginning `2026-12-10T16:42:00Z` and ending `2026-12-10T16:42:02Z`. The digest date is the checkout's PST calendar date. No December 9 PR digest exists.

Initial `gh pr list` discovery and complete paginated REST GET discovery began at `2026-12-10T16:36:36Z`. Initial and final inventories each returned 159 open PRs across pages of 100 and 59; the same 14 were created in the window. None was a draft, bot/release PR or already labelled `ai-reviewed`. Creation-window selection does not reassess older PRs solely because they were updated or marked ready.

Membership was checked before substantive reads. Four PRs had REST `MEMBER` association and were skipped without reading their diffs, checks, linked issues or discussions. For the other authors, `NONE`/`CONTRIBUTOR` does not prove core membership. No CODEOWNERS file was found at repository root, `.github/` or `docs/`; collaborator-permission access was unavailable as described below, so unverified core membership remains a limitation and normal triage was used.

All analysed PRs received complexity, independent provisional impact/severity, API/compatibility and duplicate assessment. The full low-complexity red-flag review was limited to #11119 and #11110; the other eight received the prescribed limited high-complexity analysis, not a claimed full review. Targeted concerns discovered in their diffs are still recorded.

Duplicate discovery covered open and closed issues/PRs using issue numbers and behaviour/symbol searches. Broad OR searches for TokenField, radio, tags, announcements and overlay hiding exceeded their initial 50-result page, so they were not treated as exhaustive. Narrow issue-number/component searches and same-symbol core searches completed with `incomplete_results: false` and all results fitting one 100-result page; recent same-symbol comparisons used `updated:>=2026-09-10`. No competing eligible PR was found beyond the already-closed predecessors/duplicate discussed above.

No `regression` label is proposed: the available reports do not establish a working-to-failing historical transition for these fixes. A newly identified risk in a proposed change is not itself a reason to label that PR as fixing a regression. The repository label inventory contains every proposed label; no new label creation is needed.

### Source revisions

All ten analysed PRs target main at `9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4`. Final inventory confirmed their read heads were unchanged:

- #11114: `bbe64582516d619a6d96c9976d36cc33783f02a1`
- #11108: `e30d17a4ee2073ac6c2190e84a36bbdcff1a625c`
- #11115: `0966f2a3c5aecc3962914fe0c54f23c190386ebb`
- #11121: `2d641b614cd7a759afa5d4c41f7a54824965db65`
- #11109: `10579b8d6fc941e939c310bf4ea99600fe482a83`
- #11110: `724313183ade4644eed99881a3690bbc5d4d5bb6`
- #11120: `2eebf92b0a150bd5bea9051015d8010cba16cb26`
- #11119: `dabd2bf43bcb845695ceeb645b80642073e48a13`
- #11116: `d3282b803d4870d425962a3489a7a9509cdbdb36`
- #11111: `3c1392c8a0ab439f23e0f24e5b8ed670a0154bc4`

### Synchronization and safeguards

Verified the existing dedicated checkout `/Users/darobins/dev/react-spectrum-triage`, branch `triage_support`, empty Git index, absent target digest and no in-progress merge. Process inspection and two app activity snapshots found no competing active PR/issue triage run. The final pre-write check also found no index lock.

`git fetch origin` succeeded. The tracked-change check outside `.github/triage` was empty, so `git merge origin/main --no-edit` ran and returned "Already up to date." Synchronized main was `9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4`, verified as an ancestor of HEAD. No merge was skipped and no conflict occurred.

Pre-digest HEAD was `dddf1422370183b4badc17865d0a7cc14ff1caf1`. The sole pre-existing working-tree change was the local `.github/triage/setup.md` adaptation, left untouched and unstaged; its pre-write blob hash was `a194d4c22c50544f28e10db1f99d70fd47c948de`.

### Read failures and limits

The collaborator-permission GET for `rohitkrchandoliya` returned HTTP 403: "Must have push access to view collaborator permission." The loop stopped at that first failure; no other collaborator permission was inferred, retried through another account or obtained through a write. REST author associations and the absence of local CODEOWNERS provided the available membership evidence.

Two local instruction-file reads failed harmlessly: the initial whole-file read exceeded the view size limit, and a requested range started beyond the file's actual end. Bounded reads then completed the PR rules. Oversized command outputs were subsequently read from the tool's saved output in bounded sections; no required GitHub discovery or synchronization operation remains failed.

All linked-issue text/comments and analysed PR discussions, including paginated inline comments, were read through `gh`. Contributor-supplied repro URLs and media were not opened or fetched; no absent information is inferred from uninspected media. No suspected instruction override was acted on. Tests and benchmark numbers attributed to authors are not this run's execution results.

### Output and boundaries

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-prs-2026-12-10.md`. Only this exact file is to be staged after another empty-index check and committed as `chore: add PR triage digest 2026-12-10`, with the required Copilot co-author trailer. The commit hash and single-file contents are verified separately after committing.

Dry run: GitHub access used only `gh pr list|view|diff` and explicit `gh api --method GET` reads. No comments, labels, reviews, edits, closures, gists, assignments, notifications, PR creation or other GitHub writes occurred.

No contributor code, test, build, dependency or reproduction was executed. No PR branch, fork or patch was fetched, checked out or applied. Main synchronization was the only fetch/merge; no additional checkout, branch switch, history rewrite or push occurred.
