# PR triage digest: 2026-12-11

## At a glance

- Five eligible PRs analysed; no verified member PRs or competing duplicate fixes found.
- The pointer filter suppresses legitimate root-element mouse clicks on touch-capable devices; the render-context fix includes a duplicate test in a stray directory.
- Calendar timezone precedence needs API direction. Table testing has an outstanding maintainer request; BC parsing has a supported composition workaround worth weighing.

### [#11127](https://github.com/adobe/react-spectrum/pull/11127): Mirrored pointer events

**Decision:** Not ready; preserve genuine outside dismissal before accepting the broad touch-device exception.

**Complexity:** High. A shared RAC interaction hook changes behaviour for every overlay consumer, despite the small diff.

**Impact/severity:** Medium. Mirroring makes dismissable overlays unusable, but direct finger input remains a working alternate path according to the report.

**Merge risk:** High. The new predicate rejects real mouse/pen root-element events on any device exposing touch support, not just phantom Mirroring events.

#### What matters

- The [new `isValidEvent` condition](https://github.com/adobe/react-spectrum/pull/11127/files) rejects `documentElement` targets whenever `pointerType !== 'touch'` and `ontouchstart` exists. A genuine mouse click below a short body meets the same condition on a touch-capable device.
- [The historical outside-body fix](https://github.com/adobe/react-spectrum/pull/1369) deliberately accepts root-element targets. Its [supporting maintainer discussion](https://github.com/adobe/react-spectrum/issues/1367#issuecomment-742842524) establishes why discarding those interactions is a compatibility concern, not merely a theoretical alternative.
- The new test simulates only phantom events followed by inside touch events. It does not establish that real outside mouse input still dismisses; the author reports no local execution or device verification.
- [The issue discussion](https://github.com/adobe/react-spectrum/issues/11099#issuecomment-7504418701) confirms a maintainer reproduced the symptom in the docs, although not in the supplied example. The external reproduction was provided but not inspected.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for recorded limited analysis; `merge-risk: high` for the genuine-outside-click compatibility concern; `needs decision` to settle the acceptable scope of the root-event exception.
- Maintainer recommendation: add `waiting on author` for a narrower implementation and outside-dismissal coverage.
- Removals: none.

**Maintainer next step**

1. Decide how to distinguish the Mirroring sequence while preserving the outside-body contract, with input from the interactions/overlays maintainers.
2. Request coverage for genuine root-targeted mouse input on a touch-capable device and genuine outside touch input, plus real Mirroring verification.
3. Consider the existing `shouldCloseOnInteractOutside` escape hatch for an application-scoped workaround rather than prescribing global event interception. CLA is signed; it is not a blocker.

### [#11126](https://github.com/adobe/react-spectrum/pull/11126): Context for custom render roots

**Decision:** Not ready; remove the misplaced duplicate test and resolve the missing CLA result before substantive compatibility review.

**Complexity:** Medium. Provider placement changes across four RAC components, with tests, a story and documentation.

**Impact/severity:** Medium. Custom field roots can lose accessible labels/descriptions; placing those elements in ordinary children is a supported alternate composition described in the issue.

**Merge risk:** Medium. Context reaches new descendants and Popover clears inherited contexts around the custom root; this run did not perform the full low-complexity review.

#### What matters

- [The provider changes](https://github.com/adobe/react-spectrum/pull/11126/files) expose field and arrow contexts to custom roots without adding public signatures or DOM wrapper elements. Moving Popover context clearing outward also changes what nested custom-root content inherits.
- The file list adds the same 39-line browser test at both `packages/react-aria-components/test/TextField.browser.test.tsx` and `react-spectrum/packages/react-aria-components/test/TextField.browser.test.tsx`. The latter is a stray nested repository path, and its relative imports do not target the real component sources.
- Tests cover accessible names/descriptions, arrows and nested popovers; the story and docs explain the composition. [The author reports signing the CLA](https://github.com/adobe/react-spectrum/pull/11126#issuecomment-7615253507), but neither the rollup nor the head check-runs GET contains a CLA result.
- [The issue mirrors the original discussion](https://github.com/adobe/react-spectrum/issues/10626), including the children-composition workaround. Original discussion replies could not be retrieved with the permitted GET attempt, so any additional maintainer scope constraints remain unverified.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for recorded limited analysis; `merge-risk: medium` for cross-component context visibility changes; `needs API review` for custom-root context inheritance and clearing semantics.
- Maintainer recommendation: add `waiting on author` for removing the duplicate nested-path test, not for CLA.
- Removals: none.

**Maintainer next step**

1. Request deletion of the stray `react-spectrum/packages/...` test while keeping the correctly located browser test.
2. Confirm field/arrow context and Popover clearing semantics against the original discussion before reviewing the implementation.
3. Have the separate CLA process verify the absent result; do not infer a signature from the author's statement alone.

### [#11124](https://github.com/adobe/react-spectrum/pull/11124): Table sort announcements

**Decision:** Not ready; the current test still uses the live-region inspection that a maintainer asked the author to replace, and CLA requires action.

**Complexity:** High. Shared table accessibility behaviour changes across hook and RAC layers.

**Impact/severity:** Low. A redundant assertive announcement adds noise when a sorted table mounts; the report does not establish a blocked task.

**Merge risk:** Medium. The dependency change intentionally suppresses announcements caused only by column-name updates, with no full low-complexity review or screen-reader verification here.

#### What matters

- [The effect now depends on sort column/direction](https://github.com/adobe/react-spectrum/pull/11124/files), rather than description text. Public types and DOM structure are unchanged; renaming the sorted column no longer re-announces sorting.
- The interaction test checks silence on mount and announcements after changing direction and column. It still calls `destroyAnnouncer()` and queries `[data-live-announcer]`, despite [snowystinger's request to use existing announcer mocks](https://github.com/adobe/react-spectrum/pull/11124#discussion_r4880662767).
- [The issue](https://github.com/adobe/react-spectrum/issues/11123) was observed in jsdom, not with a screen reader. The PR reports 77 local failures also present on its base; that is the author's comparison, not this run's execution result.
- The CLA check is `ACTION_REQUIRED`. The outstanding testing request is independent of CLA.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for recorded limited analysis; `merge-risk: medium` for changed shared announcement triggers.
- Maintainer recommendation: add `waiting on author` for addressing the existing test-review request and completing the unchecked human-understanding checklist item.
- Preserve `unsigned CLA`; removals: none.

**Maintainer next step**

1. Request the existing announcer-mock pattern, retaining mount silence and both sort-change assertions.
2. Review whether description-only changes should stay silent and verify the resulting experience with a screen reader.
3. Leave CLA follow-up to the separate automation; do not request another CLA comment.

### [#11128](https://github.com/adobe/react-spectrum/pull/11128): Explicit calendar timezone

**Decision:** Ready for API direction, not yet ready for substantive implementation review; settle precedence and supply usable verification guidance.

**Complexity:** High. A new public calendar prop changes shared state behaviour and flows into RAC.

**Impact/severity:** Medium. Business-timezone date selection shows a different "today"; an application can compute `today(timeZone)` and select the intended date, but that does not correct the built-in marker or announcement.

**Merge risk:** Medium. The omitted-prop path is preserved, but value-versus-prop precedence is an unresolved contract and browser/assistive-technology behaviour is unverified.

#### What matters

- [The new `timeZone?: string` API](https://github.com/adobe/react-spectrum/pull/11128/files) chooses the selected value's zone, then the prop, then the device zone. It changes `state.timeZone`, initial focus and existing today consumers without introducing new DOM/data attributes.
- [Devon accepted the feature direction](https://github.com/adobe/react-spectrum/issues/11092#issuecomment-7491081875). The author's subsequent precedence question remains unanswered; this is a specific API question, not evidence the feature is unwanted.
- Hook tests cover fallback, prop changes, precedence and initial focus; RAC tests inspect the today marker/name in two zones. There is no story or docs-page example, and the test instructions list generic commands rather than steps to verify the timezone boundary.
- The author explicitly did not perform browser or screen-reader verification and left the human-understanding checklist item unchecked. CLA is absent from both exposed check sources, so readiness cannot assume it is signed.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for recorded limited analysis; `merge-risk: medium` for a new cross-layer option; `needs API review` for the new prop; `needs decision` for whether a zoned value or explicit prop wins.
- Maintainer recommendation: add `waiting on author` for a runnable example/manual verification instructions and completing the human-review checklist.
- Removals: none.

**Maintainer next step**

1. Ask the calendar API maintainers, with Devon's existing direction as context, to settle timezone precedence.
2. Request a calendar/range-calendar example showing expected today/focus behaviour across a timezone boundary, and an explanation confirming human review of the changes.
3. Verify CLA through its separate process. Keep DatePicker forwarding as a later scope decision rather than expanding this PR implicitly.

### [#11125](https://github.com/adobe/react-spectrum/pull/11125): BC date parsing

**Decision:** Implementation appears otherwise reviewable; decide whether to take direct `parseDate` parity despite the existing public composition workaround.

**Complexity:** Low. Five added source lines localise year/era conversion to one parser in one package.

**Impact/severity:** Low. Historical-date restoration is affected; explicit era construction or supported date-time parsing/conversion offers an alternate path.

**Merge risk:** Low. The conversion follows adjacent parser logic, retains month/day validation and has focused public round-trip/boundary tests; BC leap-year arithmetic remains a separate known limitation.

#### What matters

- [The parser diff](https://github.com/adobe/react-spectrum/pull/11125/files) accepts astronomical years down to `-9998` and converts nonpositive years to BC era years. It corrects `0000` from AD 1 to BC 1, without adding exports or changing signatures.
- Tests exercise public `parseDate`/`toString` round trips at BC/AD boundaries and reject out-of-range years/components. Reasoning from current main shows the BC cases fail before the change; no PR code was executed.
- [Documented public APIs](https://github.com/adobe/react-spectrum/blob/8dbf0253bf4e3a4c0c6a90082f8633eed0b4dc2d/packages/%40internationalized/date/docs/CalendarDateTime.mdx) allow `toCalendarDate(parseDateTime('-000001-01-01T00:00'))` for the reported BC 2 example. This is not a drop-in replacement for `parseDate`'s stricter validation.
- The CLA check now succeeds although `unsigned CLA` remains. [The maintainer's human-review request](https://github.com/adobe/react-spectrum/pull/11125#issuecomment-7604927288) is followed by a currently completed understanding checklist, with no outstanding inline code-review request visible.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for the low-complexity review; `small review` for the localised fix; `merge-risk: low` for the contained parser correction; `has workaround` for public parsing/conversion; `needs decision` to confirm direct parser parity remains wanted despite that workaround.
- Maintainer recommendation: remove stale `unsigned CLA`, supported by the successful CLA check.
- No other removals.

**Maintainer next step**

1. Decide whether direct ISO date round-tripping should be fixed rather than documenting only the composition workaround. The stricter bounds/validation are a reason to retain this PR.
2. If accepted, apply `ready for review` for substantive review. Keep BC leap-year arithmetic tracked separately rather than broadening this parser patch.

## Evidence and verification

### #11127: Compatibility and workaround boundaries

The reported sequence is a phantom mouse press on HTML followed by touch events on the actual element. The implementation uses touch capability plus target/type, not correlation with a following touch sequence. Reading its predicate establishes the broader suppression; its real-device frequency was not measured.

The closed [#10511](https://github.com/adobe/react-spectrum/pull/10511) addresses a different cause: an element disappearing mid-press. It scopes filtering to modal overlays, explicitly preserving non-modal HTML dismissal. Both authors have successful CLA checks; #10511 was closed as stale and was not merged. It is related evidence, not a better competing Mirroring fix or an existing main-branch solution.

Current main's `useOverlay` invokes `shouldCloseOnInteractOutside` at both interaction stages, permitting an app-scoped predicate such as `target => target !== target.ownerDocument.documentElement`. That public escape hatch is preferable to a global capture listener, but has the same root-click tradeoff in that app and does not fix direct `useInteractOutside` consumers.

### #11125: Existing APIs and independent leap-year work

Current main still passes `parseNumber(m[1], 0, 9999)` into the AD-default constructor. Its serializer already emits `0000` for BC 1 and signed extended years for older dates, establishing the round-trip mismatch by inspection. Adjacent `parseDateTime` already converts astronomical years to BC, and `toCalendarDate` is exported and documented.

The composition example above is appropriate for known-valid ISO input. `parseDateTime` currently permits day zero and a wider negative bound, so it must not be presented as an equivalent strict validator for arbitrary input. `new CalendarDate('BC', 2, 1, 1)` is another documented-era construction path when applications already have date fields.

[#10979](https://github.com/adobe/react-spectrum/pull/10979) changes Gregorian leap-year arithmetic and derived calendars, not `string.ts` parsing. Its changed-file list and problem statement establish that it is complementary, not a duplicate. This PR still inherits existing BC February/leap-year behaviour and does not claim to repair it.

No new lint/type suppressions, timing callbacks, weakened configuration, DOM manipulation or accessibility red flags were found in this low-complexity diff. Public parser round trips are the relevant integration boundary for this non-UI utility; a UI test is not required.

### Other related work

[#10900](https://github.com/adobe/react-spectrum/issues/10900) concerns an empty S2 DatePicker losing `placeholderValue` timezone in submitted values; #11128 concerns the calendar's current-day timezone and does not forward picker options.

[Table context issue #10632](https://github.com/adobe/react-spectrum/issues/10632) concerns collection rendering losing an external header provider, not the field/overlay custom-root provider placement in #11126.

[#10996](https://github.com/adobe/react-spectrum/pull/10996) changes sortable header names to buttons in starters only. It does not change `useTable` announcement dependencies and is not a competing #11124 fix.

## Run notes

### Scope and discovery

Used the since-last-PR-digest window starting `2026-12-10T16:42:00Z`, the final discovery start recorded in the previous digest, through this run's final discovery at `2026-12-11T17:35:38Z` to `17:35:40Z`. Digest date uses the checkout's PST calendar date.

Initial recent-PR search was cross-checked against complete paginated REST open-PR discovery. Both complete inventories returned 162 open PRs across pages of 100 and 62, with exactly the same five created in the window. None was a draft, bot/release PR or labelled `ai-reviewed`. Older PRs already considered by the previous digest were not reselected just because the broad initial search also returned them.

Membership was checked before diffs/checks/discussions. All five REST associations were `NONE`; no CODEOWNERS file was found. The collaborator-permission GET for Siser-Pratap returned HTTP 403, "Must have push access to view collaborator permission." No core membership was inferred from usernames, employers or prior contributions; unverified membership remains a limitation and normal triage was used.

Duplicate discovery searched all-state issues/PRs by linked issue numbers, parser/behaviour symbols and related descriptions. Recent symbol queries used `updated:>=2026-09-11`; targeted issue-number, phantom-event and parser queries were not time-limited. Every search returned `incomplete_results: false`, with all results fitting its 100-item page. These are indexed-text searches, not an exhaustive changed-file index.

Only #11125 received the full low-complexity red-flag review. #11126 received limited medium-complexity analysis; #11124, #11127 and #11128 received limited high-complexity analysis. Each nevertheless has separate readiness, impact, API/compatibility and duplicate findings. No `regression` label is proposed: no working-to-failing released-version transition was established.

All proposed additions already exist in the repository label inventory. No missing label creation is needed. None of the five file lists touches CI, manifests/dependencies, lockfiles, install scripts or build configuration, so the mandatory security-review flag for those paths was not triggered.

### Source revisions

Synchronized `origin/main`: `8dbf0253bf4e3a4c0c6a90082f8633eed0b4dc2d`. Final inventory confirmed all analysed heads unchanged and the same base revision:

- #11128: `f763b5a89f5b9466690a39ca20b4201557af1907`
- #11127: `b18dc997613d7beb1ad667badd314b874ca968a4`
- #11126: `52ed30a3e5dd00e8482d99ae0caf99d4e28e94c1`
- #11125: `545ad5f363efd8b8602a4eaa0cced8af9e62c0c8`
- #11124: `add004f0fd202fe8167ce243ba0ba738c9a7616c`

### Synchronization and safeguards

Verified `/Users/darobins/dev/react-spectrum-triage`, branch `triage_support`, empty Git index, absent target digest and no in-progress merge. Process inspection and two app status snapshots found no competing active triage run. The issue triage session was idle; its existing December 11 digest was not modified.

`git fetch origin` succeeded. The tracked-change check outside `.github/triage` was empty, so `git merge origin/main --no-edit` ran and returned "Already up to date." The synchronized main revision was verified as an ancestor of HEAD. No merge was skipped and no conflict occurred.

Pre-digest HEAD: `d15c73d9c62846dba8de229e3a9c058e67f54262`. The only pre-existing local change was `.github/triage/setup.md`, left untouched and unstaged; its blob hash was `a194d4c22c50544f28e10db1f99d70fd47c948de`. The final pre-write check again found an empty index, no index lock and no existing target digest.

### Access and verification limits

The optional collaborator-permission read failed as recorded above; other authors were not assumed to have verified permissions. An explicit GET GraphQL query for discussion #10155 returned schema introspection rather than the requested discussion. Its replies remain unverified; issue #10626's mirrored opening and all issue comments were read instead. No POST was used to bypass the read-method restriction.

Initial local instruction reads exceeded the tool size limit or requested a range beyond EOF; bounded reads completed the PR rules. A guessed GregorianCalendar source path did not exist; its actual `src/calendars/` path was subsequently read. Oversized tool output was inspected in bounded sections or filtered locally. No required synchronization or digest step was left failed.

All analysed PR conversations and available reviews were read with `gh pr view`; paginated GETs read every inline review comment and every linked-issue comment. Absent CLA results were double-checked with head check-runs GETs. CircleCI reports successful exposed statuses for all five; those status summaries do not independently establish each test's execution or real-device coverage. Trusted main's browser job invokes `yarn test:browser`; no CI logs or contributor previews were opened.

Contributor reproduction URLs and media were not fetched or opened. The Mirroring repro is provided but not inspected, not missing or invalid. No contributor-supplied execution instructions were followed, and no suspected instruction override was acted on. Author-reported test outcomes are not this run's results.

### Output and boundaries

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-prs-2026-12-11.md`. Only this exact file is to be staged after another empty-index check and committed as `chore: add PR triage digest 2026-12-11`, with the required Copilot co-author trailer. Commit hash and single-file contents are verified separately after committing.

Dry run: GitHub access used only allowed `gh pr list|view|diff`, `gh issue view` and explicit `gh api --method GET` reads. No comments, labels, reviews, edits, closures, gists, assignments, notifications, PR creation or other GitHub writes occurred.

No PR code, test, build, dependency or reproduction was executed. No PR branch, fork or patch was fetched, checked out or applied. Main synchronization was the only fetch/merge; no checkout creation, branch switch, history rewrite or push occurred.
