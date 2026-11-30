# Issue triage digest: 2026-11-30

## At a glance

- 2 eligible issues analyzed; 0 verified team-authored skips and no matching duplicate or fixing PR identified.
- The hydration report has a source-supported regression path that can lose programmatic descriptions; the calendar report concerns incorrect future Persian dates.
- Both are actionable for maintainer investigation, but neither reproduction was executed. Browser/assistive-technology impact and the calendar's external reference results remain unverified.

### [#11055](https://github.com/adobe/react-spectrum/issues/11055): Hydration can leave a shared description unreferenced

**Decision:** Ready for maintainer investigation; prioritize the hydration regression without undoing the ordinary client-mount optimization.

**Impact/severity:** Unknown. Losing a programmatic description is an accessibility defect, but the report does not establish a blocked user task or screen-reader consequence, and no supported workaround is established.

**Complexity:** Medium. The shared hook must preserve hydration consistency, description changes, reference counting and ordinary-mount performance across multiple consumers.

#### What matters

- The reporter observed "subsequently hydrated root: aria-describedby is absent" when another root had already mounted the same description. They explicitly report no production application or end-to-end drag/resize failure.
- The [current hook](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/react-aria/src/utils/useDescription.ts#L20-L52) initializes state from the client registry, then sets that same ID in its effect. Unlike the pre-optimization path, this need not trigger the corrective render after mismatched hydration.
- [The optimization PR](https://github.com/adobe/react-spectrum/pull/10754) changed exactly that initialization. The regression is supported by a before/after code-path comparison, not an independently executed hydration test; no published working/failing package pair is established.
- The supplied inline sequence is detailed enough to investigate. Its harness removed imports and types and substituted a layout-effect binding, so the real imported hook and a full browser still need verification.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `accessibility`, `needs investigation`, `ai-reviewed` for the lost description relationship and completed source triage.
- Bot-eligible addition: `regression`, supported by the initializer change in #10754 and its pre-change state transition.
- Maintainer-only recommendation: `ready for review`; the root ordering, expected/actual result and environment are specified.
- Removals: none. Preserve any labels added after this read.

**Maintainer next step**

1. Recreate the two-root hydration sequence using the repository's actual hook in the supported test harness, retaining ordinary client mount and isolated hydration as controls.
2. Verify a real affected control in a browser and with assistive technology before rating user impact. Establish the first affected release before considering a patch release.
3. Keep the existing ordinary-mount performance and cleanup assertions while adding hydration coverage. The main branch already has hydration detection via `useIsSSR`; assess its suitability rather than prescribing an unverified patch.
4. Do not treat #11042's author-supplied `aria-description` request as a duplicate or an established workaround for this internal description path.

### [#11048](https://github.com/adobe/react-spectrum/issues/11048): Persian leap-year corrections diverge from modern ICU

**Decision:** Ready for maintainer investigation; validate the reported correction boundaries and update calendar arithmetic consistently if confirmed.

**Impact/severity:** Unknown. Future Persian dates can be represented or converted incorrectly, but the report establishes neither an essential workflow blocked today nor a practical supported workaround.

**Complexity:** Medium. Conversion in both directions and Esfand month lengths need coordinated changes and boundary/round-trip coverage; no public API change is established.

#### What matters

- The reporter's concrete mismatch is Gregorian `2124-03-20`: the library returns `1502-12-30`, while their ICU 78 result is `1/1/1503 AP`. They report 28,548 affected days across 78 correction years, not all dates after 2124.
- The [current arithmetic](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/@internationalized/date/src/calendars/PersianCalendar.ts) contains only the 33-year formulas and no correction table. Its month-length expression treats 1502 as leap and 1503 as non-leap, matching the reported library-side discrepancy.
- A [CodePen reproduction](https://codepen.io/arshaw/pen/MYmZJVO) is provided but not inspected. The ICU/ICU4X and downstream implementation links were also not opened, so their correction list and claimed exhaustive comparison are reporter evidence, not independent verification.
- [The older conversion fix](https://github.com/adobe/react-spectrum/pull/6118) addressed contemporary dates and a different month-calculation error. This report does not establish a library regression merely because newer ICU results differ.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `internationalization`, `needs investigation`, `ai-reviewed` for the calendar arithmetic discrepancy and completed source triage.
- Maintainer-only recommendation: `ready for review`; the report supplies a minimal conversion, expected/actual output, package/runtime versions and platform scope.
- Removals: none. Do not add `regression` without a known-working library version and a supported transition.

**Maintainer next step**

1. Independently validate the first correction boundary against a trusted calendar reference and confirm how supported ICU versions differ.
2. Cover both conversion directions, the last/first day around corrected years, Esfand lengths and round trips. Retain the current 1399/1403/1404 AP cases.
3. Validate the complete correction range before accepting the reporter's proposed compressed list. No author action currently blocks beginning this investigation.

## Evidence and verification

### #11055: Regression boundary and related work

The main-branch ancestor merged by #10754 is `0a78fa2e774ebd4879ae3d13e81cdf8af7161c5f`, merged October 13. Its parent initializes with `useState<string | undefined>()`; the merged version reads `descriptionNodes.get(description)?.element.id`. The effect's existing-node branch still calls `setId(desc.element.id)`.

With an initially empty server registry and a populated client registry, the old first hydration render starts without an ID, then transitions to the existing ID. The new initializer can start with that ID, leaving the effect with no state change to repair retained server markup. This supports the regression mechanism but does not independently confirm React's observed DOM retention in the reporter's environment.

The [current SSR test](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/react-aria/test/dnd/dnd.ssr.test.js) renders one draggable/droppable pair; it does not explicitly arrange a separately mounted description consumer before hydration. The optimization's added test checks ordinary later mounts and cleanup, not that ordering. [Existing hydration detection](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/react-aria/src/ssr/SSRProvider.tsx#L201-L222) documents that it returns whether a component is server-rendered or hydrated.

The hook is shared by drag-and-drop, table descriptions, tags and date controls, among others. This identifies potential exposure, not confirmed failures in every consumer.

Searches across open and closed issues for `useDescription` and `"aria-describedby" hydration`, and PRs for `useDescription`, hydration/description and `11055`, found no matching duplicate or fixing PR. #2504 and #10754 concern extra mounts/renders. [#11042](https://github.com/adobe/react-spectrum/issues/11042) concerns forwarding an explicitly supplied attribute; its [maintainer comment](https://github.com/adobe/react-spectrum/issues/11042#issuecomment-7235047049) questions assistive-technology support and recommends a hidden element plus `aria-describedby`, not replacing the internal hook.

Reported environment: main source at the revision recorded below; React/React DOM 19.3.1, jsdom 29.1.1, Node 25.2.0, macOS. No browser or screen reader was tested by the reporter. No reproduction or test code was executed during triage.

### #11048: Reference uncertainty and older fixes

The source computes Esfand length from `mod(25 * date.year + 11, 33) < 8`. For 1502 and 1503, the remainders are 7 and 32 respectively; this statically supports the library-side leap assignment described in the report. It does not independently establish the astronomical/ICU reference answer.

[Current Persian conversion tests](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/@internationalized/date/tests/conversion.test.js#L455-L483) exercise 2020 and 2025, including 1403 AP Esfand 30 and 1404 AP Farvardin 1. A search of the date package found no `1502`, `1503`, `2124`, `2987` or `NON_LEAP_CORRECTION` references.

[#3757](https://github.com/adobe/react-spectrum/issues/3757) reported several consecutive Gregorian dates collapsing to Persian day 30 and asymmetric day comparisons. [#5960](https://github.com/adobe/react-spectrum/issues/5960) reported month starts displaying 30/31 around 1404 AP. Both were closed by #6118, which ported the arithmetic still present today. They are historical context, not evidence that the new 1502 AP boundary has already been fixed.

Open/closed issue searches for `Persian`, `Persian leap` and `"Persian" "leap"`, plus PR searches for `Persian`, `"Persian" "correction"` and `11048`, identified no duplicate covering these future correction years or fixing PR. The reported upstream correction and downstream fix were not fetched.

Reported environment: `@internationalized/date` 3.12.4 against Node 24.15 / ICU 78.2; pure arithmetic, any OS and no browser-specific dependency. The number of affected days, external correction list and native Temporal comparison remain unverified. No existing-API answer or supported general workaround was established for either issue.

## Run notes

### Scope and discovery

Run cutoff: `2026-11-30T16:03:37Z`, from the supplied timestamp at second precision. Filename date is November 30 in the checkout's PST timezone. The previous issue digest records cutoff `2026-11-29T16:02:04Z`.

Read-only discovery used `gh issue list --repo adobe/react-spectrum --state open`, limited to 100 results:

- Since the previous digest: `created:>=2026-11-29T16:02:04Z created:<=2026-11-30T16:03:37Z`.
- Last 24 hours: `created:>=2026-11-29T16:03:37Z`; neither result was after the run cutoff.

Both searches returned exactly #11055 and #11048. An independent GET of `repos/adobe/react-spectrum/issues?state=open&sort=created&direction=desc&per_page=100`, excluding PRs, confirmed both. That page spanned November 30 at 13:12:20Z through October 27 at 10:29:51Z, so no additional page was needed. Both issues remained open, unlabeled and without comments at the pre-write recheck. Neither was skipped because of maintainer activity or a linked PR.

### Team membership and access

Both issue authors have `author_association: NONE`. Read-only collaborator-permission requests for `fernandezbaptiste` and `arshaw` each failed with HTTP 403, "Must have push access to view collaborator permission." A main-tree path search under `.github`, root `CODEOWNERS` and `docs` found no CODEOWNERS or maintainer/core-contributor list. Membership could not be verified; both were triaged normally, without inferring membership from employer, username or contribution history.

The paginated label inventory was read. Every proposed label exists; no label creation is needed. Two related-report reads were interrupted by connection resets: the hydration issue search and the #6118 PR view. Both were successfully retried with GET-only API requests, and later commands that the interruptions prevented were run separately. No required read remains outstanding.

### Synchronization and checkout

Verified `/Users/darobins/dev/react-spectrum-triage` on `triage_support`, an empty index, no merge in progress, no index lock and no existing target digest. App status checks before synchronization and writing showed only this run active in the shared triage checkout. No checkout was created and no branch was switched.

`git fetch origin` succeeded. There were no tracked changes outside `.github/triage`; `git merge origin/main --no-edit` succeeded with "Already up to date." Included main revision: `aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2`, verified as an ancestor of HEAD. Pre-digest HEAD: `ae0239215406534559fd457255417ee175c69992`. Source conclusions above use that main revision, not issue-supplied implementations.

The pre-existing local `.github/triage/setup.md` adaptation remains unstaged and is excluded from the digest commit.

### Boundary and commit bookkeeping

Dry run: GitHub access used only `gh issue list|view`, `gh pr view`, `gh search` and GET-only `gh api`. No comments, labels, edits, closures, assignments, gists, PRs or other GitHub writes were made. No issue-supplied URL was opened, and no issue, PR or reproduction code was executed. Reproduction claims were assessed through source reading and reasoning, not tests or builds.

The sole generated file is `.github/triage/tmp-digests/triage-issues-2026-11-30.md`. The commit procedure rechecks the empty index, stages only that exact file, verifies the staged path, and commits with message `chore: add issue triage digest 2026-11-30` and trailer `Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>`. The actual commit hash and digest-only contents are verified after committing and reported separately. No push.
