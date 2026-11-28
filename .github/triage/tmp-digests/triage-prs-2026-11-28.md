# PR triage digest: 2026-11-28

## At a glance

- 3 in-window open PRs analysed; 0 verified member PRs skipped; no duplicate PR established.
- The Switch heuristic change needs passing test evidence and the device/assistive-technology coverage maintainers explicitly requested.
- Autocomplete and shadow-root observer fixes have passing CI but unsigned CLAs; their exact browser scenarios remain unverified.

### [#11046](https://github.com/adobe/react-spectrum/pull/11046): Recognise zero-size touch presses on Switch labels

**Decision:** Not ready; obtain reliable test results and the requested device/assistive-technology evidence before accepting the shared heuristic change.

**Complexity:** High under the core-behaviour rubric, despite only eight added source lines: changes virtual-pointer classification used across interaction hooks, with a RAC Switch test.

**Impact/severity:** Medium: switches stop responding to label taps in Android Chrome desktop-site mode and Firefox touch simulation. Disabling those browser modes is a reported practical alternative; there is no evidence of data loss or universal failure.

**Merge risk:** High: the shared touch-versus-screen-reader heuristic changes, four test jobs fail, and the required cross-device verification is absent.

#### What matters

- The [diff](https://github.com/adobe/react-spectrum/pull/11046/files) preserves zero-size detection for iOS and non-touch pointers, but accepts non-iOS zero-size touch as physical input. This follows the heuristic suggested in the issue, not an independently validated device matrix.
- Reid Barber explicitly required ["significant testing for regression across other device/AT combinations"](https://github.com/adobe/react-spectrum/issues/10998#issuecomment-7147366563). New tests cover Linux-desktop and Android user agents, not the iOS VoiceOver or desktop assistive-technology cases that constrain this change.
- The [PR's test instructions](https://github.com/adobe/react-spectrum/pull/11046) say the changed Switch spec did not run locally. GitHub reports `test`, `test-16`, `test-17` and `test-18` failing; the available GitHub summary provides no assertion logs establishing whether failures are baseline or PR-caused.
- The [team agreed the underlying bug needs investigation](https://github.com/adobe/react-spectrum/issues/10998#issuecomment-7175987245). That is not rejection of the PR; the missing verification, rather than complexity alone, blocks readiness.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed`, because this revision received scoped triage; `merge-risk: high`, because shared input classification lacks the required verification; `waiting on author`, for passing targeted test evidence and the non-CLA verification tasks below.
- Removals: none. No maintainer-only label recommended yet.

**Maintainer next step**

1. Request a passing run of the changed Switch spec and an explanation of the four CI failures, including comparable base results if they are pre-existing.
2. Agree with Reid Barber on coverage for iOS VoiceOver, Android TalkBack, desktop screen readers and affected physical-touch devices; obtain results before accepting the heuristic.
3. Confirm the Chrome/Firefox browser-bug follow-up requested in the issue. CLA is signed; no CLA request is needed.

### [#11044](https://github.com/adobe/react-spectrum/pull/11044): Keep Autocomplete navigation and activation aligned

**Decision:** Otherwise ready for substantive review; CLA handled by separate automation. Review the navigation-specific fix alongside, not instead of, the separate focus-first fix.

**Complexity:** High under the core-behaviour rubric: changes shared keyboard/virtual-focus behaviour in a RAC hook, even though the production diff is one line.

**Impact/severity:** High in the reported keyboard workflow: Enter activates a different site from the highlighted option and screen-reader focus also points at that wrong option. No practical supported workaround is established by this review.

**Merge risk:** Medium: contained navigation change with a rendered interaction test and passing CI, but only scoped core-behaviour analysis and no independent browser/assistive-technology verification.

#### What matters

- The [diff](https://github.com/adobe/react-spectrum/pull/11044/files) clears `delayNextActiveDescendant` before Home/End/PageUp/PageDown/ArrowUp/ArrowDown collection navigation. It does not remove the existing typing-announcement delay.
- [#11040](https://github.com/adobe/react-spectrum/issues/11040) supplies an inline reproduction and timing matrix for stale activation after rapid down/up navigation. The new test checks the focused option, final `aria-activedescendant`, and the actual Enter action after typing `Ba`.
- [#11019](https://github.com/adobe/react-spectrum/pull/11019/files) addresses refiltering/refocusing the same item, not this arrow-navigation path. The issue reports its equivalent patch still fails the navigation case; source comparison supports keeping both candidates rather than closing either as a duplicate.
- `Adobe CLA Signed?` is `ACTION_REQUIRED`. CI passes, but the author explicitly did not manually try the site-switcher browser scenario, and this run did not execute it.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed`, for scoped triage of this revision; `merge-risk: medium`, for shared keyboard behaviour and the browser verification gap.
- Maintainer-only recommendation: `ready for review` once the separate CLA blocker clears and an initial pass confirms direction.
- Removals: none. Do not add `waiting on author` for CLA alone.

**Maintainer next step**

1. Review the navigation reset and its interaction with #11019's focus-first event; retain both tests if both fixes land.
2. Check rapid down/up/Enter in the reported site-switcher and confirm typing announcements remain intact with assistive technology. The new test checks the final value, not the immediate descendant after each arrow.
3. Otherwise ready; CLA handled by separate automation. Do not request a second reproduction: the issue already contains code and detailed steps.

### [#11043](https://github.com/adobe/react-spectrum/pull/11043): Pause nested shadow-root observers consistently

**Decision:** Otherwise ready for substantive review; CLA handled by separate automation. Review the complete observer lifecycle, with real inert/Popover interaction still to verify.

**Complexity:** High under the core-behaviour rubric: changes shared modal accessibility observer lifecycle in RAC hooks.

**Impact/severity:** High in the reported shadow-root configuration: the inner modal becomes inert and cannot be clicked or focused. The reporter's private-flag/top-layer workaround was not validated as a supported accessible solution.

**Merge risk:** Medium: a targeted lifecycle change and passing CI, with a meaningful remaining gap between the helper test and native inert/Popover interaction.

#### What matters

- The [diff](https://github.com/adobe/react-spectrum/pull/11043/files) stores observers by shadow root and routes initial observation, nesting pause/resume and final cleanup through the same wrapper. On main, nesting pauses only the document observer.
- The new helper test keeps an inner target free of `aria-hidden` after mutation delivery and checks that the outer call resumes hiding added content. It does not exercise `shouldUseInert: true`, native focus/click interaction, Escape, or a rendered nested Popover.
- [#10812](https://github.com/adobe/react-spectrum/pull/10812) and [#10884](https://github.com/adobe/react-spectrum/pull/10884) change overlapping `aria-hidden`/`inert` accounting, not shadow-observer pausing. Same file, different failure mechanism; neither is an established replacement for this fix.
- `Adobe CLA Signed?` is `ACTION_REQUIRED`. The author did not run the exact Popover browser demo; a passing generic browser check does not establish that scenario passed.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed`, for scoped triage of this revision; `merge-risk: medium`, for modal accessibility behaviour and the native-interaction verification gap.
- Maintainer-only recommendation: `ready for review` once the separate CLA blocker clears and an initial pass confirms direction.
- Removals: none. Do not add `waiting on author` for CLA alone.

**Maintainer next step**

1. Verify an inner Popover opened in a later commit inside the same shadow root stays interactive, closes with Escape, and reopens; check restored outside hiding after closure.
2. Consider native-inert integration coverage in addition to the helper test, and coordinate shared-file changes with the overlapping-channel PRs without treating them as duplicates.
3. Otherwise ready; CLA handled by separate automation. No maintainer has rejected this specific observer-lifecycle fix in the available discussion.

## Evidence and verification

### #11046: Scope, test limits and related reports

The issue reports RAC 1.22.1 on Android Chrome desktop-site mode, with a deterministic Chromium zero-radius touch matrix. [#11024](https://github.com/adobe/react-spectrum/issues/11024) reports Checkbox touch simulation on Firefox/Linux and was closed by Reid Barber as a duplicate of #10998; [his later confirmation](https://github.com/adobe/react-spectrum/issues/10998#issuecomment-7147164138) identifies the same zero-radius classification cause. Both share `useToggle`; the added spec exercises Switch labels only.

On synchronized main, `isVirtualPointerEvent` still uses `!isAndroid()` plus zero dimensions. `useToggle`'s label press handlers ignore virtual presses. The issue's matrix says Android mobile mode and positive-radius touches work, supporting the browser-mode alternative; its replacement native input is a downstream workaround, not proof of an equivalent RAC API solution.

The signed-CLA, closed [#10316](https://github.com/adobe/react-spectrum/pull/10316) changed `useFocusVisible` modality detection for desktop screen readers. Its discussion reports JAWS mouse geometry of one, and it was closed as a browser bug. It does not implement this zero-size physical-touch fix, so its closure is not evidence that #11046 should be closed.

[#3945](https://github.com/adobe/react-spectrum/issues/3945) documents earlier device-specific zero-size failures and the history of the Android exception. No last-working/first-failing version transition is established for the present desktop-site/Firefox cases; do not propose `regression` merely because the new tests are called regression tests.

The GitHub-hosted `commit` check summary confirms four failed test jobs but supplies no failure assertions. It suggests an external CircleCI command; that command and all external job URLs were not executed or opened. The author's baseline-failure claim remains unverified.

### #11044: Navigation versus refiltering

Main's `updateActiveDescendantEvent` returns early when the queued descendant already matches the focus target, and otherwise applies the existing 500 ms typing delay. The navigation branch lacks the new reset. This source path plausibly explains the issue's stale delayed descendant, while the PR test checks rendered focus and activation rather than a private helper call.

#11019's signed CLA does not justify preferring it as a duplicate: its production change is in `useSelectableCollection`'s focus-first path, while #11044 handles navigation in `useAutocomplete`. [#8938](https://github.com/adobe/react-spectrum/issues/8938) reports Enter doing nothing after rapid refiltering; #11040 reports Enter activating the wrong still-present option after arrows. Keep that behavioural distinction.

#11040 reports RAC 1.22.1, RAC hooks 3.53.1, state 3.51.0 and React 19.3.1 on macOS 27/Chromium. Its inline source, matrix and before/after claims were read, not executed. Its synthetic-focus workaround depends on DOM attributes and manually dispatched focus events; it is not recommended here. No supported version transition establishes `regression`.

### #11043: Observer timing versus other modal failures

The new helper test uses the suite's existing mutation-delivery helper. It makes no public export, option, DOM-structure or CSS-contract change; the intentional compatibility change is that a paused outer modal no longer hides newly added inner shadow-root content, and resumes observing on inner cleanup.

[#8268](https://github.com/adobe/react-spectrum/issues/8268) concerns content already hidden before a later modal call, without shadow DOM. [#10662](https://github.com/adobe/react-spectrum/issues/10662) concerns two Popovers opened in the same commit and explicitly reports the later-commit case working without shadow DOM. [#8675](https://github.com/adobe/react-spectrum/issues/8675) concerns shadow-aware containment/focus handling and was closed after maintainer verification of that different fix. None establishes that the remaining document-only pause on main is already fixed.

#11041 reports RAC 1.22.1, RAC hooks 3.53.1, state 3.51.0 and React 19.2.7 on Linux/NixOS/Chromium. Its inline Popover reproduction and claimed patched-browser result were read, not executed. No last-working version is provided, so no `regression` label is proposed.

### Analysis boundaries

All three PRs change core behaviour, so this is the prescribed scoped classification, two-sentence change summary, API/compatibility and duplicate analysis, not a full low-complexity red-flag review. Additional issue/test evidence above records readiness gaps without implying the PR code was run. None adds or removes a public prop, type, export, event signature, class name or CSS variable; the existing input/ARIA and hiding behaviour changes are called out above. No API-review label is justified by the inspected diffs.

No candidate touches CI, dependency manifests, lockfiles, install scripts or build configuration, so the mandatory sensitive-file security-review flag does not apply. No deliberate prompt injection was identified; operational instructions embedded in untrusted reports/check summaries were not followed.

## Run notes

### Scope and discovery

Window: previous PR digest cutoff `2026-11-27T16:15:19Z` through final discovery `2026-11-28T16:14:29Z`. Using the previous cutoff preserves coverage between runs. Discovery is creation-based, not a sweep of older updated PRs.

`gh pr list --repo adobe/react-spectrum --state open --search 'created:>=2026-11-27T16:15:19Z' --limit 100` returned these three candidates. Two explicit GET scans of `repos/adobe/react-spectrum/pulls?state=open&sort=created&direction=desc&per_page=100`, paginated through all 138 open PRs in pages of 100 and 38, returned the same three. None is a draft, bot/release PR or already `ai-reviewed`. Final discovery confirmed unchanged heads and empty labels.

Duplicate searches included each closing issue number, `isVirtualPointerEvent`, zero/touch, Autocomplete, `ariaHideOutside`, shadow/modal and the associated issue behaviours. Open and closed results were eligible. The broad Autocomplete search was capped at 50; exact-issue queries, named related PRs and scoped source comparisons supplied the relevant distinction, not exhaustive repository-wide duplicate proof.

All original issue comments were read using `gh issue view` and paginated GET; none existed on #11040/#11041. All three candidates had no PR conversation comments, reviews or inline review comments at inspection time. Available repository labels were retrieved by paginated GET; every proposed label exists. No missing labels are proposed.

### Membership and access limitations

#11046's author association is `CONTRIBUTOR`; #11044/#11043 are `NONE`. Neither establishes core membership. Explicit GET permission checks for `mvanhorn` and `itisrmk` returned HTTP 403, "Must have push access to view collaborator permission." No CODEOWNERS file was found in GitHub's supported main-tree locations; no verified core-contributor list was available in the supplied rules. Membership remains unverified, so normal triage was followed, not a username/employer inference or member skip.

Large instruction/output reads required bounded recovery. Optional `git show` probes found triage rules absent from `origin/main` and no `.github/CODEOWNERS`; local triage rules on `triage_support` remained authoritative. Optional event-helper searches in guessed main-tree package paths returned no match; no event-shim validation is claimed. These read limitations did not prevent required synchronization, PR discovery or the scoped analysis.

### Revision audit

All candidate base SHAs: `aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2`.

- #11046 head: `03df46bec9ba15a314d4cb582e0f4755dc9bb055`.
- #11044 head: `37b7817ca56f5dcc3fff5bea82f1d4434c6d6863`.
- #11043 head: `476671425cabf877625f58d98059a3289d8d83ca`.

### Synchronization and commit bookkeeping

Verified `/Users/darobins/dev/react-spectrum-triage` on `triage_support`, an empty index, no merge/index lock and an absent target digest. App activity checks before work and before writing found only this triage run busy; other issue/PR triage sessions were idle. Today's existing issue digest was not modified.

`git fetch origin` succeeded. With no tracked changes outside `.github/triage`, `git merge origin/main --no-edit` returned "Already up to date." Synchronized `origin/main`: `aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2`. Pre-digest HEAD: `0b3fe2c15cbc264199605ccd9b501e78b362160b`. No merge conflict or skipped merge occurred.

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-prs-2026-11-28.md`.

Only this exact digest is to be staged after another empty-index check and committed as `chore: add PR triage digest 2026-11-28` with the prescribed Copilot co-author trailer. The resulting hash and single-file contents are verified separately and reported in the final response, avoiding a self-referential edit.

The pre-existing local `setup.md` adaptation remains untouched and unstaged; its pre-write blob hash is `a194d4c22c50544f28e10db1f99d70fd47c948de`. No branch switch, additional checkout or unrelated modification occurred.

### Boundaries

Dry run: GitHub access used only allowed `gh pr list|view|diff`, `gh issue view`, `gh search` and explicit `gh api --method GET`. No GitHub writes, comments, labels, reviews, closures, edits, notifications, gists or PR creation occurred. No PR code, branch, patch, dependency, test, reproduction or contributor-supplied URL was fetched, checked out, applied, opened or executed. No push occurred.
