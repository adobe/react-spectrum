# Issue triage digest: 2026-12-08

## At a glance

- 3 eligible issues analysed; 1 new issue excluded by an existing non-component label; no verified team-authored issues skipped.
- Prioritise the reported ComboBox crash and the source-supported S2 Calendar landmark defect. The crash's scheduling explanation is not independently confirmed.
- Firefox link-tab failure needs an emulator-support decision, not an immediate broad change to platform detection.

### [#11103](https://github.com/adobe/react-spectrum/issues/11103): Empty ComboBox update-depth crash

**Decision:** Not yet ready for a fix review; obtain the exact runnable event sequence and verify the scheduling cause before accepting setter guards as the solution.

**Impact/severity:** Unknown, potentially high. The author reports a production crash during typing on macOS and Windows, but the essential workflow affected, recovery behaviour and practical supported workaround are not established.

**Complexity:** Unknown. The proposed guard is small, but the cause and necessary fix are not established; focus state, collection registration and React scheduling must be distinguished.

#### What matters

- The [report](https://github.com/adobe/react-spectrum/issues/11103) says an empty, controlled ComboBox with `allowsEmptyCollection` and `ListBoxLoadMoreItem` crashes on the 18th automated input event and on the 19th production keystroke.
- [The autofocus effect](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria/src/selection/useSelectableCollection.ts#L611-L659) runs after every commit and retains its autofocus flag while the collection is empty. The source supports repeated setter calls, not the claimed pending-lane accumulation or crash threshold.
- The author reports that `autoFocus={false}` on ListBox survives 80 events. This is a provided workaround claim, not independently verified, and its effect when options arrive needs keyboard and screen-reader checks.
- [#9803](https://github.com/adobe/react-spectrum/issues/9803) concerns an empty Select list stealing DOM focus from a sibling input. It shares the persistent autofocus path, but does not establish this ComboBox virtual-focus crash as a duplicate.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ComboBox`, `RAC`, `needs investigation`, `waiting on author`, `ai-reviewed`. The specific author blocker is a complete runnable reproduction of the event queue and collection updates.
- Removals: none. All proposed labels exist.
- Do not recommend `regression` or `ready for review` yet: no working-to-failing version transition or independently usable crash reproduction has been established. Defer `has workaround` until focus behaviour is verified.

**Maintainer next step**

1. Request a minimal StackBlitz/CodeSandbox or complete self-contained example with the controlled input handler, loader props and exact event-dispatch/microtask sequence. Request recovery behaviour and whether ordinary typing also reproduces it outside the app.
2. In a maintainer-controlled environment, compare empty/nonempty collections and autofocus enabled/disabled. Establish whether unchanged focus setters actually keep work pending, rather than assuming every setter call forces a render.
3. If confirmed, review the smallest fix while preserving deferred autofocus when items arrive and child-focus strategy updates. Add real-input coverage for continued typing, no exception and empty-to-populated keyboard navigation.
4. Evaluate the reported ListBox autofocus override as temporary mitigation, not a blanket recommendation. Do not remove focus indicators or disable keyboard access.

### [#11100](https://github.com/adobe/react-spectrum/issues/11100): S2 Calendar adds a banner landmark

**Decision:** Ready for maintainer review using the existing story; review a local semantic-container fix shared by Calendar and RangeCalendar.

**Impact/severity:** Medium. Extra banner landmarks degrade landmark navigation for screen-reader users; the named heading and previous/next controls remain available as alternate navigation. No blocked date-selection task is demonstrated.

**Complexity:** Low. Both S2 components share one header renderer, and the problematic semantic element is localized without requiring a public API change.

#### What matters

- The [report](https://github.com/adobe/react-spectrum/issues/11100) supplies an existing S2 Calendar story and an accessibility-tree excerpt with `application` containing `banner`. Chrome and the exact main revision are supplied; the axe result is attributed, not independently executed.
- [CalendarHeader](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/@react-spectrum/s2/src/Calendar.tsx#L532-L552) renders S2 Header, which delegates to [RAC's literal header element](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria-components/src/Header.tsx#L23-L31). The application wrapper does not itself provide a sectioning element.
- [RangeCalendar uses the same renderer](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/@react-spectrum/s2/src/RangeCalendar.tsx#L123-L132), so review and coverage should include both components and multiple visible months.
- No matching duplicate or fixing PR was found. The author's separate Dialog/Card slot observation is not analysed or folded into this fix.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `Calendar`, `RangeCalendar`, `S2`, `accessibility`, `waiting on maintainer`, `ai-reviewed`, for the shared component defect and source-supported review direction.
- Maintainer-only recommendation: add `ready for review`; the existing story, expected/actual semantics and revision provide enough detail to start.
- Removals: none. All proposed labels exist. No `regression` label: there is no known working version.

**Maintainer next step**

1. Confirm the banner mapping in a maintainer-controlled browser and record the Chrome version and axe rule output. Check standalone and embedded calendars, since ancestor semantics can affect mapping.
2. Invite the offered fix and test. Review a neutral container using the existing header styles, preserving heading names, button order, context isolation and multi-month layout.
3. Cover both S2 components' accessible semantics and existing date/keyboard navigation. Keep user-provided Header/Footer semantics in Dialog and Card as a separate scope decision.

### [#11102](https://github.com/adobe/react-spectrum/issues/11102): Firefox iPhone-profile link tabs do nothing

**Decision:** Ready for a scope decision, not an implementation review; determine whether mixed-UA desktop emulation is supported before changing shared link activation.

**Impact/severity:** Low. The author limits the failure to QA emulation, says real devices work, and reports desktop/Android profiles work; reloading in desktop mode restores navigation.

**Complexity:** Medium. A fix could change shared synthetic-link activation or cached platform checks across collection components, with Safari modifier-key compatibility to preserve.

#### What matters

- The [report](https://github.com/adobe/react-spectrum/issues/11102) describes Safari user-agent plus `MacIntel` platform in Firefox responsive mode and states, "Real devices work." Its StackBlitz and recording are provided but not inspected because issue-supplied URLs cannot be opened.
- [openLink](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria/src/utils/openLink.tsx#L106-L127) selects WebKit-style synthetic keydown using cached platform checks; [useSelectableItem](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria/src/selection/useSelectableItem.ts#L451-L460) prevents native link clicks. This supports the proposed failure path, not independent Firefox reproduction.
- Closed [#6748](https://github.com/adobe/react-spectrum/issues/6748) reports nonresponsive MenuItem links in Chrome device emulation at the same openLink condition. A [member closed it as possibly emulator-specific](https://github.com/adobe/react-spectrum/issues/6748#issuecomment-2248983906) after checking Android.
- This report adds Firefox, Tabs and first-use cache persistence. Treat it as related, not a confirmed duplicate; the older closure does not by itself decide the new support question.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `Tabs`, `RAC`, `needs investigation`, `needs decision`, `ai-reviewed`. The decision is whether to support mixed-UA responsive emulation while retaining native WebKit modifier-key behaviour.
- Removals: none. All proposed labels exist.
- Defer `browser bug`, `regression` and `ready for review`: neither a browser defect nor a version transition is established, and implementation scope remains unresolved.

**Maintainer next step**

1. Compare with #6748 and decide the emulation-support boundary. If out of scope, review explaining that boundary and recommending desktop reload or Android-profile QA; any closure is a maintainer decision, not a bot action.
2. If in scope, verify the supplied reproduction in an approved environment, obtain the Firefox version, and record user agent, platform, touch capability and first-use ordering. Preserve Safari plain-click and modifier-key behaviour.
3. Consider documented RouterProvider routing only for apps already using a same-origin client-side router. It bypasses synthetic activation for eligible plain navigation, but is not a fix for external or modifier-key links.

## Evidence and verification

### #11103: Scheduling and existing coverage

Source inspection used origin/main `9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4`. [useComboBox](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria/src/combobox/useComboBox.ts#L542-L549) supplies `autoFocus: state.focusStrategy || true` and virtual focus. ListBox merges supplied props after context props, so the reported override has a source-supported route to the hook.

[SelectionManager](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-stately/src/selection/SelectionManager.ts#L91-L120) delegates to [state setters](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-stately/src/selection/useMultipleSelectionState.ts#L119-L135). Those update refs and invoke React setters; the source alone does not prove how React's same-value bailout, concurrent pending work and collection re-registration interact. A focused-key guard also needs to account for child-focus strategy, which the setter updates separately.

The inspected [collection tests](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria/test/selection/useSelectableCollection.test.js#L52-L83) cover populated autofocus/selection. [ComboBox's empty-state test](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria-components/test/ComboBox.test.js#L604-L615) includes a loader but not the rapid-input threshold. The browser file inspected tests scroll dismissal, not this crash.

Reported versions: RAC 1.23.0, hook package 3.54.0, state package 3.52.0, React 19.3.0, Chrome 157 on macOS/Windows. No last known working version. [PR #11019](https://github.com/adobe/react-spectrum/pull/11019) addresses refiltering onto the same nonempty item and stale virtual-focus activation, not empty-list update depth; it is open, not an already-merged fix.

### #11100: Semantic scope

S2 [Content.Header](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/@react-spectrum/s2/src/Content.tsx#L73-L90) forwards to RAC Header. [Calendar's base hook](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria/src/calendar/useCalendarBase.ts#L117-L122) supplies `role: 'application'`; RAC renders its wrapper as a div. The neutral header-container direction follows this source chain, rather than adopting or executing the issue's proposed code.

Reported environment: S2 1.9.0, main `9e1fb0a`, Chrome, axe-core 4.x; OS and precise Chrome version are not supplied. Browser accessibility-tree mapping and the quoted axe rule were not independently verified. No dedicated S2 Calendar/RangeCalendar test file was found in the inspected main test tree; RAC Calendar tests use explicit header markup, so they are not sufficient coverage of S2's internal renderer.

### #11102: Compatibility and conditional existing-API answer

[Platform detection](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria/src/utils/platform.ts#L31-L86) caches results outside test mode. Its iPad heuristic includes `navigator.maxTouchPoints > 1`, so the actual emulated touch state matters. Ordinary test-mode link tests bypass the production keydown branch and cannot independently validate this browser scenario.

[useTab](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria/src/tabs/useTab.ts#L64-L74) uses selection-style links. [RouterProvider](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/react-aria/src/utils/openLink.tsx#L49-L78) directly invokes configured navigation for same-origin, plain, self-targeted links; other links still use openLink. Conditional suggested answer, derived from source and [framework routing documentation](https://github.com/adobe/react-spectrum/blob/9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4/packages/dev/s2-docs/pages/react-aria/frameworks.mdx#L167), for an app with an existing client-side router:

```tsx
import {RouterProvider} from 'react-aria-components';
import {useNavigate} from 'react-router';

function RoutedApp() {
  let navigate = useNavigate();
  return (
    <RouterProvider navigate={navigate}>
      <App />
    </RouterProvider>
  );
}
```

This is a maintainer-reviewed suggestion, not an independently tested workaround or a recommendation to add a router solely for QA. Retain normal link semantics and keyboard access.

Reported environment: RAC 1.23.0; also hook package 3.48.0 / tabs package 3.12.0; Firefox, macOS 26.5.1. No Firefox version or known working package version. Merged [PR #10312](https://github.com/adobe/react-spectrum/pull/10312) audited iOS platform detection; the current source still contains the relevant synthetic-keydown branch, so that merge does not establish a fix for this report.

## Run notes

### Scope and discovery

Digest date: checkout-local `2026-12-08`, PST (UTC-08:00). Run cutoff: `2026-12-08T16:40:55.949Z`. Previous issue digest cutoff: `2026-12-07T16:22:39.849Z`.

- Last-24-hours discovery: `gh issue list --state open --search 'created:>=2026-12-07T16:40:55Z'`, repository `adobe/react-spectrum`, limit 100.
- Since-previous-digest discovery: `created:2026-12-07T16:22:39Z..2026-12-08T16:40:55Z`, same repository and limit. Both searches returned #11103, #11102, #11100 and #11099; all were created before the run cutoff.
- An independently paginated GET of `repos/adobe/react-spectrum/issues?state=open&since=2026-12-07T16%3A22%3A39Z&sort=created&direction=desc&per_page=100`, excluding PRs and filtering creation times, agreed. Four older updated issues were not made eligible by their updates.

### Scope exclusion

[#11099](https://github.com/adobe/react-spectrum/issues/11099), iPhone Mirroring overlay dismissal, already has `bug`, a non-component label. Excluded without reading its body/comments or analysing it.

#### Would have done

**Labels (proposed):** None; preserve `bug` and all existing state.

**Maintainer next step:** No automated triage action under the current time-window/label policy.

### Membership and duplicate coverage

Membership was checked before issue analysis. Issue GET associations were `NONE` for `richardgorman` and `sl-alexisbonnet`, and `CONTRIBUTOR` for `harshrajput018`. No CODEOWNERS file or maintainer-confirmed core list was established; no verified write/maintain/admin permission was available. Membership remains unverified, so normal triage applies; `CONTRIBUTOR` was not treated as team membership. All three eligible issues had no labels and no comments at the issue-view snapshot.

Repository labels were read through a paginated GET. All proposed labels exist. Searches included open and closed issues and PRs, through explicit GET `search/issues`:

- `"Maximum update depth"`: 14 results; `"useSelectableCollection" "focus"`: 124 results over two pages.
- `"Firefox" "tab"`: 177 results over two pages; `"openLink"`: 12; `"responsive" "Firefox" "link"`: 12.
- `"calendar" "banner"`: 1 result; `"landmark"`: 63.
- Exact references `"11103"`, `"11102"` and `"11100"` each returned only the issue itself.

All search responses reported `incomplete_results: false`, and all returned pages were inspected for relevant candidates. This is indexed discovery, not proof of an exhaustive duplicate census. Related candidates #9803, #6748, #11019 and #10312 were read with all available comments; no issue-supplied URL was opened.

### Checkout and synchronization

Verified `/Users/darobins/dev/react-spectrum-triage` on `triage_support`, absent merge state, empty index and absent target digest. Process working-directory checks and app activity showed no other active triage run; app activity was checked again before digest generation.

`git fetch origin` succeeded. `git merge origin/main --no-edit` succeeded without conflicts, incorporating `9e1fb0a7fdb7bd41fcd6750ade74c6072fc739e4`; resulting merge commit: `aafea7382727c0e4e7660d7621be9920ea8c5fd7`.

The existing local `.github/triage/setup.md` adaptation was the only pre-existing working-tree change and was preserved unstaged. Source/test/documentation inspection used `git show`, tree listings and source searches on origin/main; no source or existing digest was manually changed.

Optional source lookups initially failed for `.github/CODEOWNERS`, `packages/@react-spectrum/s2/src/Header.tsx`, `packages/react-aria/test/useSelectableCollection.test.js`, `packages/dev/s2-docs/pages/react-aria/routing.mdx` and `packages/react-aria-components/src/index.ts` because those paths do not exist. Tree/import/manifest inspection located Header in Content, the selection test subdirectory, framework routing documentation and RouterProvider's public export in `exports/index.ts`; CODEOWNERS remains absent. A local app-status wrapper initially used an invalid tool name; correcting the wrapper obtained the status successfully. The first local validation chain stopped at the incorrect export path before running digest checks; validation was rerun against the resolved export. These failures were not treated as empty findings or concealed.

### Commit bookkeeping and boundaries

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-issues-2026-12-08.md`. Only this exact file is selected for the digest commit, with message `chore: add issue triage digest 2026-12-08` and the required Copilot co-author trailer. The verified hash and exact committed file list are reported after committing, avoiding a self-referential hash in the digest.

Dry run: GitHub access used only allowed `gh issue list/view`, `gh pr view` and `gh api --method GET` reads. No comments, labels, closures, edits, assignments, gists, PR creation or other GitHub writes; no push. No issue-supplied code, commands, links, recordings, builds or tests were executed or opened. Browser behaviour and reported scheduling measurements remain unverified; conclusions and suggested solutions derive from permitted reads of main source and documentation.
