# PR triage digest: 2026-12-02

## At a glance

- Three in-scope PRs: one analysed, two verified member PRs skipped.
- #11067 needs revision to follow the maintainer's requested hook boundary; no competing fix was found.
- Keyboard-entry behaviour changes across RAC and RSP S2. Browser and assistive-technology behaviour was not independently verified.

### [#11067](https://github.com/adobe/react-spectrum/pull/11067): Focus the selected single-selection toggle on keyboard entry

**Decision:** Not ready for substantive re-review; the current toolbar helper option conflicts with the maintainer's request to keep this logic in `useToggleButtonGroup`.

**Complexity:** High. Changes core RAC focus behaviour through shared hooks, with RAC and RSP S2 integration coverage.

**Impact/severity:** Low on available evidence. Keyboard users enter on an unselected item instead of the active view, but arrow navigation and selection remain available; no essential task is reported blocked.

**Merge risk:** Medium. Shared toolbar focus code changes, the implementation boundary is disputed, and real-browser entry/exit behaviour remains unverified despite successful CI statuses.

#### What matters

- Fixes [the reported SegmentedControl entry mismatch](https://github.com/adobe/react-spectrum/issues/11059): initial Tab focuses Day and re-entry restores Year while Month remains selected. Current main still delegates to toolbar last-focus restoration.
- The [maintainer review](https://github.com/adobe/react-spectrum/pull/11067#pullrequestreview-6144045993) asks to keep the logic in `useToggleButtonGroup`; the [inline comment](https://github.com/adobe/react-spectrum/pull/11067#discussion_r4764139895) says, "We don't want to add a prop for this." The current patch exports `useToolbarInternal` with a `getInitialFocusTarget` option.
- No new public consumer prop or public-barrel export is shown, but existing single-selection Tab/Shift+Tab behaviour changes from first/last-focused to selected item. Multiple selection and nested toolbars are intended to retain their behaviour.
- Added interaction tests cover several entry modes, but manually calling `after.focus()` or `before.focus()` immediately after Tab masks whether Tab itself exits correctly. The author reports no manual browser or screen-reader testing; CI success alone does not establish that scenario was exercised.

#### Would have done

**Labels (proposed)**

- Bot-eligible addition: `ai-reviewed`, recording completed scoped triage, not approval or test execution.
- Bot-eligible addition: `merge-risk: medium`, for shared focus changes and the specific verification gaps above.
- Bot-eligible addition: `waiting on author`, for the outstanding non-CLA implementation revision and unmasked Tab-exit coverage.
- Existing-label addition: `needs API review`, for changed keyboard behaviour of an existing single-selection API, not a claimed new public prop.
- Removals: none. No `small review`, `regression`, or readiness label proposed.

**Maintainer next step**

1. Have the author address snowystinger's hook-boundary feedback without adding the toolbar option, or explain an alternative for snowystinger to assess.
2. Request assertions on the actual Tab destination before any manual focus placement, plus browser verification of forward/backward entry, re-entry and nested-toolbar behaviour.
3. Assess behavioural compatibility, then re-review. CLA is signed and current checks report success; the blockers are the unresolved implementation feedback and entry/exit evidence, not CLA or a demonstrated CI failure.

## Member PRs skipped

- [#11071: Fix flaky Chromatic test](https://github.com/adobe/react-spectrum/pull/11071): REST `author_association=MEMBER` for `snowystinger`; `rsp-core` proposed; analysis skipped (member PR).
- [#11070: Slider and NumberField paging](https://github.com/adobe/react-spectrum/pull/11070): REST `author_association=MEMBER` for `reidbarber`; `rsp-core` proposed; analysis skipped (member PR).

### #11071: Would have done

**Labels (proposed):** Bot-eligible addition `rsp-core`, because GitHub verifies member authorship and the label is absent. No removals or other labels.

**Maintainer next step:** Member exception only; no substantive triage recommendation.

### #11070: Would have done

**Labels (proposed):** Bot-eligible addition `rsp-core`, because GitHub verifies member authorship and the label is absent. Preserve existing `Slider` and `RAC`; no removals or other labels.

**Maintainer next step:** Member exception only; no substantive triage recommendation.

## Evidence and verification

### #11067: Scope, compatibility and test limits

The [four-file patch](https://github.com/adobe/react-spectrum/pull/11067/files) adds an internal toolbar helper and selected-radio tree walk, extends RAC ToggleButtonGroup tests, and adds an RSP S2 SegmentedControl test file. It does not touch CI workflows, manifests, dependencies, lockfiles, install scripts or build configuration. This high-complexity assessment includes classification, summary, API/compatibility detection and duplicate investigation, not the full low-complexity red-flag review.

In `packages/react-aria/src/toolbar/useToolbar.ts`, `options?.getInitialFocusTarget?.() ?? lastFocused.current` overrides remembered focus on keyboard entry. `packages/react-aria/src/button/useToggleButtonGroup.ts` supplies that option only for single selection and locates a focusable checked radio. No DOM structure, class, data attribute or CSS variable change is shown; the compatibility exposure is focus behaviour and the newly exported internal module helper.

The RAC test "should focus the selected item on Tab and Shift+Tab entry in single-selection mode" and the new S2 test both use `await user.tab(); act(() => { after.focus(); });` before checking focus. That confirms the post-manual-focus state, not the Tab exit destination. Other new cases cover pointer/virtual modality, disabled or empty selection, multiple selection, and nesting in Toolbar. This is a material test limitation, not a claim that Tab exit is broken.

The author reports five local suites passing and documents local type-check environment errors from missing generated icons and unpatched dependency definitions. These are author claims, not reproduced results. GitHub reports successful CLA, lint, test, browser-test and type-related contexts at the analysed head. No CI logs, browser scenario results or screen-reader evidence were inspected, and no contributor code was run. The issue's external docs/reproduction links were provided but not opened.

### #11067: Existing behaviour, impact and regression evidence

The complete linked issue discussion contains no comments. Its environment is live S2 docs with an unconfirmed deployed package version, Chrome 158 headless and macOS 27.2.1. The source on synchronized main still passes `useToggleButtonGroup` through `useToolbar`, whose entry handler restores `lastFocused.current`; this supports the reported mismatch but does not establish a working-to-failing release transition.

Main's SegmentedControl docs describe `selectedKey`/`defaultSelectedKey` as selection controls, and RAC docs describe `selectedKeys`/`selectionMode`. These are not a documented selected-focus-on-entry override. Arrow navigation provides an existing way to reach the selected item, limiting the evidenced consequence, but does not fix entry semantics. No supported configuration that removes the reported mismatch was established.

The issue attributes the behaviour to the earlier RadioGroup-to-ToggleButtonGroup migration in [#7264](https://github.com/adobe/react-spectrum/pull/7264). No last-working/first-failing package versions or historical behaviour comparison were verified. Regression remains unverified; any regression label needs that evidence.

### #11067: Related work, not duplicates

- [#10934](https://github.com/adobe/react-spectrum/issues/10934) concerns pointer clicks incorrectly restoring a different toolbar item's focus. It is closed and discusses pointer-versus-keyboard handling, not selected-radio keyboard entry. Main already gates restoration on keyboard modality. No duplicate closure is recommended.
- [#10712](https://github.com/adobe/react-spectrum/pull/10712) is merged and scrolls arrow-key-focused toolbar items fully into view. Its change targets keydown scrolling, not which selected item receives Tab entry.
- The original [#11059](https://github.com/adobe/react-spectrum/issues/11059) is the intended issue, not a competing implementation. Issue-number and targeted focus/file searches found no better PR to retain instead.

## Run notes

### Synchronization and checkout

Verified the existing dedicated checkout `/Users/darobins/dev/react-spectrum-triage`, branch `triage_support`, empty Git index, no merge in progress and an absent target digest before fetching. App session status and process inspection showed no competing active triage run; app status was checked again before writing.

`git fetch origin` succeeded. No tracked changes existed outside `.github/triage`; `git merge origin/main --no-edit` returned "Already up to date." Synchronized `origin/main`: `0621b6dddc9b9151ebbd809b3eb09b73cf26fb7c`. No conflict or skipped merge. Pre-digest HEAD: `746daafb4fae56ad6193191a8821dc2d41bb5d68`.

The existing local `.github/triage/setup.md` adaptation remains untouched and must remain unstaged. Its pre-write blob hash is `a194d4c22c50544f28e10db1f99d70fd47c948de`.

### Discovery and membership

Creation window: previous digest's final discovery `2026-12-01T16:20:02Z` through this run's final discovery `2026-12-02T17:09:56Z`. An initial date-wide PR list also returned #11064, created before the previous cutoff and already covered yesterday; it was excluded without reading its diff, checks or discussion.

Explicit GET pagination of `repos/adobe/react-spectrum/pulls?state=open&sort=created&direction=desc&per_page=100` covered all 144 open PRs in pages of 100 and 44, twice. Both scans found the same three in-window candidates. None was draft, bot-authored or already `ai-reviewed`. Membership was checked before any candidate diff, checks, linked issue or review discussion.

#11071 and #11070 have GitHub `MEMBER` associations. #11067 has `NONE`; no CODEOWNERS or dedicated core-contributor file was found in the main tree. Its collaborator-permission GET returned HTTP 403, "Must have push access to view collaborator permission." Membership could not be established through that route, so normal triage was used without inferring membership from identity.

Analysed #11067 head: `2e888bd5b8cb4408ac12b1f499eab0b0ff08c410`, unchanged with no labels at final discovery. Member discovery heads, recorded without substantive analysis: #11071 `ded82baec350ec540bfa0db1f9bc0706ab69a67c`; #11070 `52f3002626bbc30690c127576fe51e2aacda95d0`.

Duplicate discovery used PR searches for `ToggleButtonGroup`, `11059`, `"SegmentedControl" "focus"`, `"useToolbar" "focus" updated:>=2026-10-01`, `"useToggleButtonGroup.ts" updated:>=2026-10-01`, and `"selected" "focus" "toggle"`; issue searches used `ToggleButtonGroup focus`, `SegmentedControl`, and `ToggleButtonGroup`. All results were below the requested 30/50-result bounds. Search indexing and text-based file references do not establish exhaustive same-file history coverage.

### Read failures and presentation

The first instruction read exceeded the view limit; bounded reads recovered the full instructions, including final label and sorting rules. A direct main-tree `.github/CODEOWNERS` read failed because the path does not exist; a subsequent tree scan found no CODEOWNERS/core-contributor file. Those unsuccessful existence searches returned nonzero.

The first paginated API formatting attempt combined unsupported `--slurp` and `--jq`; retrying with per-page `--jq` succeeded and retained page counts. An oversized combined PR read was recovered by separate patch and compact metadata reads. The first compact check projection omitted legacy StatusContext fields; a follow-up read handled both check runs and status contexts. The collaborator-permission 403 remains an actual verification limit.

The explicit user request for a "Would have done" block for every PR overrides the prompt's one-line-only member presentation. Member blocks still propose only `rsp-core`; no member diff, checks, CLA, complexity, risk, API, readiness or duplicate analysis was performed. All proposed labels already exist in the repository.

### Output and boundaries

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-prs-2026-12-02.md`. Only this exact file is to be staged after another empty-index check and committed as `chore: add PR triage digest 2026-12-02` with the required Copilot co-author trailer. The resulting hash and single-file commit contents are verified separately and reported after committing, avoiding a self-referential digest edit.

Dry run: GitHub access used only allowed `gh pr list`, `gh pr view`, `gh pr diff`, `gh issue view`, `gh search` and `gh api --method GET` reads. No GitHub writes, comments, labels, reviews, edits, closures, notifications, gists or PR creation occurred.

No PR branch, fork, patch, dependency, test or reproduction was fetched, checked out, applied or executed. No contributor-supplied URL was opened. Main synchronization was the only fetch/merge; no branch switch, additional checkout or push occurred. Findings were assessed by reading and reasoning.
