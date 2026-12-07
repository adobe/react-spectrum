# PR triage digest: 2026-12-06

## At a glance

- Four non-member PRs analysed; one draft excluded; no verified member PRs in scope.
- RadioGroup name updates and PreviewTrigger naming are already approved. Dialog focus needs an explanation; Sheet autofocus needs a committed verification story.
- Sheet's fix changes shared overlay effect timing but retains the old behaviour on React 16/17. Successful CI does not establish coverage of that fix on those versions.

## PR notes

### [#11095](https://github.com/adobe/react-spectrum/pull/11095): Preserve menu focus after virtual-click dialog opening

**Decision:** Not ready for re-review; the author has not answered the maintainer's request to explain the focus-tracking design.

**Complexity:** High. Changes shared focus behaviour, dialog entry/refocus, and an exported utility signature across hook and component layers.

**Impact/severity:** Unknown. The reported race misplaces focus for virtual-click users, but essential-task blockage and a practical supported workaround are not established.

**Merge risk:** Medium. The cancellation guard affects deferred focus and the existing iOS refocus path; design rationale and physical VoiceOver verification remain missing.

#### What matters

- `useDialog` tracks intervening `focusin` events and supplies a cancellation predicate to `focusSafely`. This targets the body-focus gap described in [the linked issue](https://github.com/adobe/react-spectrum/issues/11089), rather than introducing a new delay.
- [The maintainer review](https://github.com/adobe/react-spectrum/pull/11095) asks for an actual overview of how the code works and how the solution was reached. Inline questions cover `focusVersion`, `disposed`, and the constant-zero comparison.
- `focusSafely(element, shouldFocus?)` adds an optional argument to an exported utility. Existing one-argument calls remain supported, but cancellation semantics need API assessment.
- The author reports browser regression coverage, not physical VoiceOver testing. This high-complexity triage did not perform the full low-complexity red-flag review.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for this revision's recorded triage; `merge-risk: medium` for shared focus behaviour and verification gaps; `waiting on author` for the unanswered design explanation.
- Existing-label addition: `needs API review` for the optional cancellation argument on exported `focusSafely`.
- Removals: none.

**Maintainer next step**

1. Have the author explain what increments the focus version, what cleanup invalidates, and why initial versus delayed refocus use different snapshots; address the three inline questions.
2. Review the cancellation contract and preservation of iOS VoiceOver refocus before marking this ready for re-review. Physical assistive-technology behaviour is not established by simulated virtual clicks.

### [#11091](https://github.com/adobe/react-spectrum/pull/11091): Install Sheet's focus override before React autofocus

**Decision:** Not ready for re-review; the maintainer requested the actual verification story, which is not included in the diff.

**Complexity:** High. Moves the entire shared `usePreventScroll` effect into the mutation phase, affecting overlay setup and cleanup beyond Sheet.

**Impact/severity:** Medium. Opening a native-autofocused Sheet moves the background page and loses the user's position; the issue demonstrates a supported TextField autofocus alternative.

**Merge risk:** Medium. Shared effect ordering changes, while React 16/17 retain layout-effect timing and mobile WebKit remains unverified.

#### What matters

- `React['useInsertionEffect'] ?? useLayoutEffect` moves scroll locking, focus interception, and the restore chain together. It does not add a prop, but changes the timing of existing overlay behaviour.
- [Issue discussion](https://github.com/adobe/react-spectrum/issues/10878#issuecomment-6507597394) supports investigating insertion effects. That direction is not a blanket approval of moving all scroll-prevention work.
- The [current review](https://github.com/adobe/react-spectrum/pull/11091) asks for the story used to verify browsers and input methods. The [React-version caveat](https://github.com/adobe/react-spectrum/pull/11091#discussion_r4819325428) explicitly says there is nothing for the author to do about that caveat yet.
- The new test is gated to React 18+ and observes `focus({preventScroll: true})`, not actual page displacement. The author supplies Chromium measurements, but no retained story or physical iOS verification; full red-flag review was outside this high-complexity triage.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for this revision's recorded triage; `merge-risk: medium` for shared timing and browser/version gaps; `waiting on author` for the missing verification story; `needs decision` to decide whether the React 18+ partial fix and whole-effect timing change are acceptable.
- Existing-label addition: `needs API review` for the changed timing of existing shared overlay behaviour.
- Removals: none.

**Maintainer next step**

1. Have the author include the actual tall-page Sheet story, initial scroll positions, autofocus variants, and browser/input verification instructions requested in review.
2. Ask the overlay maintainers, including the reviewers already participating, to resolve whole-effect scope and React 16/17 expectations. Do not turn the explicitly informational version caveat into a demand for an immediate legacy implementation.
3. Verify background scroll preservation and nested-overlay setup/cleanup using that story before marking ready for re-review.

### [#11088](https://github.com/adobe/react-spectrum/pull/11088): Give PreviewTrigger's dialog a default accessible name

**Decision:** Ready; the current head is already maintainer-approved and follows the agreed default-label and explicit-example-label approach.

**Complexity:** Low. Three hook lines implement a single-component correction, with directly related tests, docs, and a story; no new public prop is introduced.

**Impact/severity:** Medium. Unnamed preview dialogs degrade screen-reader orientation; an explicit Popover accessible label is a supported workaround.

**Merge risk:** Low. Rendered accessible-name tests cover the default, an existing trigger ID, and explicit label precedence; maintainer approval covers the current head.

#### What matters

- `usePreviewTrigger` adds a trigger ID and returns it as `popoverProps['aria-labelledby']`. Docs and the story supply explicit labels, matching [the maintainer's requested direction](https://github.com/adobe/react-spectrum/issues/10917#issuecomment-6642744541).
- Four keyboard-opening tests check actual rendered dialog naming. Existing label-precedence support from [#10789](https://github.com/adobe/react-spectrum/pull/10789) is already on synchronized main; it does not itself supply PreviewTrigger's missing fallback.
- Existing-ID and explicit-label tests address compatibility of the new DOM attributes. No renamed/removed prop, export, class, data attribute, or CSS variable was found.
- The maintainer's comment-removal request is reflected in the final diff, followed by approval. Physical screen-reader listening was not performed by the author or this triage.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for this revision's recorded triage; `small review` for the localized correction; `merge-risk: low` for the focused change and rendered naming coverage.
- Maintainer-only recommendation: `ready for review`, if useful to the queue, reflecting readiness rather than another required review round.
- Removals: none.

**Maintainer next step**

1. No outstanding author correction was found at the approved head; continue the normal maintainer merge process.
2. Retain explicit Popover labels in examples. Related fork work mentioned in issue comments was not inspected and is not a basis to close this upstream PR.

### [#11090](https://github.com/adobe/react-spectrum/pull/11090): Follow RadioGroup name changes

**Decision:** Ready; the author addressed the review suggestions and the current head is maintainer-approved.

**Complexity:** Low. A localized two-line hook correction and one rendered-input regression test; no new public prop.

**Impact/severity:** Medium. Positional form rows can submit under another row's name and collapse separate native groups; remounting by name is a reported workaround that resets validation display.

**Merge risk:** Low. The change reads the existing prop directly while retaining generated names for absent values; the test checks every rendered radio after rerender.

#### What matters

- Main currently uses `useId(name)`, whose initial value is captured in state. The fix uses `name ?? defaultGroupName`, avoiding a change to the shared ID utility.
- The new test renders with `foo`, rerenders with `bar`, and asserts each input's `name`; it would fail against the unchanged hook. This verifies the direct stale-name defect, not the entire row-removal/native-validation workflow.
- [The issue](https://github.com/adobe/react-spectrum/issues/11087) supplies the dynamic-row scenario and version/browser information. It has no discussion comments; no unsupported regression claim or competing same-behaviour PR was established.
- The source now follows all three maintainer suggestions and was approved. The PR body still describes the earlier `||` implementation and old test names; that documentation mismatch is non-blocking, not an unanswered code-review concern.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for this revision's recorded triage; `small review` for the localized correction; `merge-risk: low` for the direct prop fix and rendered regression coverage.
- Maintainer-only recommendation: `ready for review`, if useful to the queue, reflecting the already-approved revision.
- Removals: none.

**Maintainer next step**

1. Continue the normal maintainer merge process; no outstanding author blocker was found.
2. Optionally have the author align the body with `??` and the final `foo`/`bar` test. This does not justify `waiting on author`.

## Evidence and verification

### #11095: Focus API and related reports

The source diff adds `shouldFocus?: () => boolean` to `focusSafely`; synchronized main exports that function through `packages/@react-aria/interactions/src/index.ts`. Its predicate is used for both transition-deferred and immediate focus, while `useDialog` invalidates stale requests through captured focus versions and cleanup. The existing 500ms VoiceOver workaround remains but its body-focus eligibility changes.

The issue reports RAC 1.23.0, hooks 3.54.0, React 19, Chromium/Linux, and a self-contained transition/virtual-click harness. The author reports Chromium, Firefox, and WebKit tests and matched-baseline investigations of Windows failures. These are attributed results, not independent execution. No earlier working version establishes a regression.

[#10696](https://github.com/adobe/react-spectrum/pull/10696) instead handles default-open overlays recording body as their restore target; it changes FocusScope and overlay-trigger restore coordination. [#10713](https://github.com/adobe/react-spectrum/pull/10713) handles cancelled StrictMode scrolling of focused collection items. [#11074](https://github.com/adobe/react-spectrum/issues/11074) concerns retained detached transition nodes, not a menu's intervening body-focus window. These are related focus/transition paths, not established duplicates. No same-behaviour competitor was found.

The reporter's passive-effect workaround depends on ordering relative to library effects. It was not established as a supported solution and is not recommended here.

### #11091: Scope, workaround and browser limits

Synchronized main's `usePreventScroll` effect counts active calls and manages the document's scroll styles, standard-browser focus override, mobile WebKit listeners, and final restoration. The PR moves that whole lifecycle earlier, not only the interceptor. The same React-version fallback exists in `useEffectEvent`, but that prior art does not verify scroll-lock lifecycle behaviour.

The issue reports RAC 1.22.1, React 19.2.4, Chromium/macOS at a phone-width viewport. It contrasts native textarea autofocus with a supported alternative:

```tsx
<TextField autoFocus aria-label="Message">
  <Input />
</TextField>
```

The issue's effect-focusing alternative may also avoid commit-phase autofocus. Its proposed ref callback was challenged with contrary measurements in the next comment, so it is not presented as a verified workaround. The maintainer-supplied StackBlitz is provided but not inspected under the no-contributor-URL rule.

The author reports the background scroll remaining at 0 or 500 after the patch in Chromium. Their new Jest test only inspects focus options; actual browser scroll preservation needs the requested story. React 16/17 deliberately retain old timing. Desktop Firefox/Safari and iOS Safari were not manually tested; an overall successful browser job does not show that this scenario ran.

[#10805](https://github.com/adobe/react-spectrum/issues/10805) reports iOS Brave keyboard opening and Sheet content overshooting. That is different from Chromium background scrolling during commit-phase autofocus. The shared component and word "focus" do not establish duplication.

### #11088: Existing solution and compatibility

Synchronized main's `Popover.tsx` already removes a context fallback `aria-labelledby` when an explicit `aria-label` is supplied. `usePreviewTrigger` still returns no trigger ID or label relationship, so main has not incorporated this fix.

A supported existing solution is an explicit label:

```tsx
<PreviewTrigger>
  <Link href="/item">Item</Link>
  <Popover aria-label="Item preview"><p>Summary</p></Popover>
</PreviewTrigger>
```

See the [main Popover label handling](https://github.com/adobe/react-spectrum/blob/944367b885a082ad63b680f5152724af54f12dc0/packages/react-aria-components/src/Popover.tsx#L182-L188). This workaround does not make the approved default-label correction redundant: the issue discussion explicitly agrees on the fallback and separately requests manually named examples. No unresolved product decision was found.

The new tests use keyboard focus and accessible-role/name queries. Default naming and existing-ID cases would fail before the patch; explicit-label cases protect previously supported precedence. No added suppression, production timing workaround, accessibility regression, dependency, build, or CI modification was found in this low-complexity diff.

The issue mentions [sallwilso-lang/react-spectrum#2](https://github.com/sallwilso-lang/react-spectrum/pull/2) and [lucasbuck/react-spectrum#7](https://github.com/lucasbuck/react-spectrum/pull/7). The maintainer says those are not PRs to this repository. Their solutions, tests, and CLA status were not inspected because contributor-supplied URLs cannot be opened; the author's comparison is attributed only. No upstream duplicate or closure recommendation is established. #10789 is a merged prerequisite, not a competing fix.

### #11090: Source match and test boundary

Synchronized main's `useId.ts` uses `useState(defaultId)`; `useRadioGroup.ts` passes the name into it, and `useRadio.ts` copies stored group data into each input's `name`. In contrast, `useCheckboxGroup` stores the current name directly each render. There is no current-main fix for the radio path.

The test's helper remains the same component across rerender and runs for both existing radio variants. It checks user-visible form attributes, not internal state or call counts. It does not independently establish multi-row FormData, selection, or required-validation behaviour.

The issue reports RAC 1.23.0, hooks 3.54.0, React 19.3.1, Windows 11, Chromium and WebKit, and supplies complete reproduction source. That source was read, not installed or run. The reporter's `key={name}` workaround uses supported remounting but loses validation display; no supported in-place correction was found on main. No earlier working/failing transition supports a `regression` label.

No added suppression, timing workaround, accessibility removal, or dependency/build/CI modification was found in this low-complexity diff. No prop/export was added or removed; following a changed `name` is the intended correction to existing behaviour. The maintainer has already assessed and approved that direction.

## Run notes

### Synchronization and checkout

Verified the dedicated checkout `/Users/darobins/dev/react-spectrum-triage`, branch `triage_support`, empty index, absent target digest, and no merge in progress before synchronization. App status and process inspection showed no competing active triage run; app status was checked again before writing.

`git fetch origin` succeeded. No tracked changes existed outside `.github/triage`; `git merge origin/main --no-edit` returned "Already up to date." Synchronized main: `944367b885a082ad63b680f5152724af54f12dc0`. No merge conflict or skipped synchronization. Pre-digest HEAD: `895717c4e6b98ebb8b50b14e8831c58f82f7a32f`.

The local `.github/triage/setup.md` adaptation remains untouched and unstaged; its blob hash before and after investigation was `a194d4c22c50544f28e10db1f99d70fd47c948de`. No unrelated user changes were modified.

### Discovery and membership

Creation window: previous PR digest's final discovery began `2026-12-04T16:41:00Z`; this run's final discovery began `2026-12-07T00:25:43Z` (still December 6 in the checkout's PST timezone). The since-last-digest window deliberately covers the missed December 5 run.

Complete paginated open-PR GET discovery initially returned 155 PRs (100 and 55) and finally 151 (100 and 51). The same five creation-window candidates remained: four eligible PRs and excluded draft #11096. No candidate was a bot or had `ai-reviewed`; no verified member PR needed a skipped entry.

All four author associations were `NONE`, checked before diffs/checks/issues/reviews. A collaborator-permission GET returned HTTP 403, "Must have push access to view collaborator permission." That endpoint cannot establish membership with this token; no main-tree CODEOWNERS/core-contributor filename was found. Membership remains unverified, so normal triage was followed rather than inferring core status from usernames.

Analysed heads, unchanged at final inspection: #11095 `173ca5e3976d22de6d1d58dad56e6f2560d16a44`; #11091 `4266d87c6cec85f10b2c03ab1cedb230bee3434a`; #11088 `82a501c7a9d8689dfdab6fa1586f7b9a788d8935`; #11090 `1e87c9eccd3f59cb528d8a7ebd965f8dedf93697`. Draft discovery head: #11096 `2ab56c180eefccb1d6187f2edd1cc5b505e3482a`.

### Search and read coverage

All searches used `gh search` scoped to `adobe/react-spectrum`, including open and closed results. PR queries: `11089`, `focusSafely`, `10878`, `usePreventScroll`, `11087`, `RadioGroup name`, `10917`, `PreviewTrigger`; issue queries: `dialog virtual focus`, `Sheet autoFocus`, `RadioGroup name`, `PreviewTrigger name`.

The broad `usePreventScroll` PR search reached 30 results; its `--updated >=2026-09-01` refinement returned five. Additional recent PR searches for quoted `useRadioGroup`, `usePreviewTrigger`, and `useDialog`, and recent issue searches for `Sheet`, `focusSafely`, `PreviewTrigger`, and `RadioGroup`, were below the 30-result bound. Text/symbol search is not exhaustive same-file history, and no duplicate is claimed from title similarity alone.

Full candidate diffs, descriptions, reviews, and paginated inline comments were read. All four original issues and their paginated comments were read. Comparison PRs #10789, #10696, and #10713 and related issues #10805 and #11074 were inspected through permitted GitHub reads.

Final candidate check/status results were all successful, including CLA. No individual browser scenario was inferred from that aggregate status. Contributor-reported test results were not independently executed; high-complexity entries received classification, summary, compatibility and duplicate analysis rather than the full low-complexity red-flag review.

Oversized tool outputs were recovered through bounded local parsing. An invalid instruction-file range and a Python 2 parser failure were corrected. Assumed main-tree export paths were absent; filename discovery located the actual interactions export. The no-match CODEOWNERS scan returned exit 1; synchronization itself succeeded. The permission-read failure above remains an explicit access limitation, not a successful membership check.

### Output and boundaries

Every analysed PR has a "Would have done" block. All proposed labels exist in the repository; no unsupported impact or regression label is proposed. Existing labels are preserved.

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-prs-2026-12-06.md`. Only this exact file is to be staged after another empty-index check and committed as `chore: add PR triage digest 2026-12-06`, with the required Copilot co-author trailer. The resulting hash and single-file commit contents are verified separately and reported after committing.

Dry run: GitHub access used only allowed `gh pr view`, `gh pr diff`, `gh issue view`, `gh search`, and explicit `gh api --method GET` reads. No GitHub comments, labels, reviews, edits, closures, gists, notifications, assignments, PR creation, or other writes occurred.

No PR branch, fork, patch, dependency, test, benchmark, or reproduction was fetched, checked out, applied, installed, or executed. No contributor-supplied URL was opened. Main synchronization was the only fetch/merge. No branch switch, additional checkout, or push occurred; findings are based on reading and reasoning.
