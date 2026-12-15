# PR triage digest: 2026-12-15

## At a glance

- Two eligible PRs analysed; no member, draft, bot, or previously `ai-reviewed` PRs in the discovery window.
- Slider's proposed accessibility API follows the latest maintainer suggestion, but leaves the earlier single-source formatting requirement unresolved.
- Tree-data's small diff changes shared core mutation behaviour: an existing review question and unsigned CLA still block readiness.

### [#11135](https://github.com/adobe/react-spectrum/pull/11135): Custom Slider value announcements

**Decision:** Needs an API decision before substantive implementation review; confirm whether separately formatting visible output and spoken values is acceptable.

**Complexity:** High. Adds public hook/RAC API and changes thumb announcements across the shared Slider implementation.

**Impact/severity:** Unknown. Named-level sliders currently announce numbers rather than meaningful level names; neither an essential-task blockage nor a practical supported workaround is established.

**Merge risk:** Medium. Optional fallback preserves default formatting, but the new accessibility API and visible/spoken-value consistency need review. Limited high-complexity triage, not a full red-flag review.

#### What matters

- Adds `formatAriaValueText?: (value: number) => string` to `AriaSliderProps`; each thumb uses it instead of the numeric formatter when supplied. No existing prop, numeric value, or default output is removed.
- [The latest maintainer direction](https://github.com/adobe/react-spectrum/pull/6411#issuecomment-3757195842) explicitly suggests this API shape without modifying `useNumberFormatter`. [Earlier team requirements](https://github.com/adobe/react-spectrum/pull/6411#issuecomment-2277011033) also sought a single formatting source; this PR requires applications to repeat formatting in `SliderOutput`.
- Two added RAC tests cover keyboard-updated names and distinct range-thumb announcements, with a story and docs example. The author reports DOM inspection, not screen-reader verification, and did not render the new story/docs locally.
- [#6411](https://github.com/adobe/react-spectrum/pull/6411) is a closed, unmerged predecessor for the same issue, not a second open fix to close. The current proposal avoids its rejected formatter changes and has a verified signed CLA.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for completed limited triage; `merge-risk: medium` for shared accessibility behaviour and API verification gaps.
- Bot-eligible addition: `needs decision` to settle whether independently formatting `SliderOutput` and `aria-valuetext` satisfies the team's requirements.
- Additional allowed repository label: `needs API review` for the new public formatter prop.
- Removals: none. No maintainer-only readiness label yet.

**Maintainer next step**

- Resolve the single-source formatting question against the earlier team requirements and latest suggested API. High complexity alone is not a rejection.
- If direction is accepted, review the public contract and verify named-level and range-slider output/announcements with assistive technology. Do not treat successful CI or DOM attributes as proof of spoken behaviour.

### [#11134](https://github.com/adobe/react-spectrum/pull/11134): Forget removed tree descendants

**Decision:** Not ready for substantive re-review; the author needs to answer the existing test question. The unsigned CLA is a separate readiness blocker handled by its own automation.

**Complexity:** High. Although only three source lines are added/replaced, this changes shared core state mutation in `useTreeData`, not merely a local component.

**Impact/severity:** Unknown. Replacing a subtree leaves removed nodes discoverable and movable through the public API; no affected application, essential workflow, or supported-workaround evidence establishes a stronger rating.

**Merge risk:** Medium. The old subtree is now deleted and rebuilt for non-null replacements in a shared helper used by several mutations; the added hook-level test covers one removal scenario, not the broader caller surface.

#### What matters

- The [source/test diff](https://github.com/adobe/react-spectrum/pull/11134/files) moves `deleteNode(node, map)` outside the deletion-only branch, then re-adds a replacement subtree. This corrects stale `getItem` results and prevents moving an already-removed descendant.
- [The reviewer asks](https://github.com/adobe/react-spectrum/pull/11134#discussion_r4921069137), "This reads a bit weirdly, what is this doing?" about moving the removed child in the new test. No reply was present.
- No new public signature or DOM contract is introduced; observable lookup/move behaviour changes intentionally. The author supplies a concrete problem statement and hook-test instructions, but no browser/component verification.
- The merged falsy-parent fix [#10908](https://github.com/adobe/react-spectrum/pull/10908) and open performance refactor [#11114](https://github.com/adobe/react-spectrum/pull/11114) touch the same helper but do not implement this stale-subtree cleanup. Neither is grounds to close this PR as a duplicate.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for completed limited triage; `merge-risk: medium` for the shared mutation helper and bounded test coverage.
- Addition: `waiting on author` for the unanswered, specific non-CLA review question about test intent.
- Removals: none; preserve `unsigned CLA`. No `small review`, `regression`, or maintainer-only readiness label is proposed.

**Maintainer next step**

- Have the author answer the existing thread and make the test's intent explicit: after replacement removes Suzie, moving that key should leave only the original David root, not resurrect Suzie.
- On the response, re-review replacement/removal/move behaviour and retained or nested descendants. Confirm how maintainers want this data-only fix verified beyond the supplied hook case.
- CLA remains unsigned; separate automation handles follow-up. The author-response label above is not proposed for CLA.

## Evidence and verification

### #11135: API, tests, and previous proposals

The six-file diff adds 94 lines and removes three. The new prop flows through the existing `sliderData` WeakMap into `useSliderThumb`; the nullish fallback remains `state.getThumbValueLabel(index)`. On main, RAC `SliderProps` extends `AriaSliderProps`, passes props to `useSlider`, and `SliderOutput` defaults to `state.getFormattedValue()`. Thus the new callback affects thumb text, not the default output. This is additive API, not automatic output/announcement synchronisation.

The keyboard test asserts `aria-valuetext` changes from Medium to High after ArrowRight. The range test checks separate "30 donuts" and "60 donuts" inputs. By reading the old fixed numeric-format assignment, these assertions plausibly distinguish the proposed behaviour; no tests were executed in triage.

[#6402](https://github.com/adobe/react-spectrum/issues/6402) requests arbitrary per-thumb text and records the difficulty of deriving strings from a ReactNode output. Its one comment and all #6411 conversation, review, and inline comments were read. The latest maintainer comment supersedes a blanket rejection of custom formatting, but does not explicitly settle all earlier requirements.

[#9254](https://github.com/adobe/react-spectrum/issues/9254), about a pricing slider needing arbitrary units such as teachers, was closed as a duplicate of #6402. #6411 changed the broader formatter API and lacked committed tests/docs according to its description. Prefer progressing #11135, which has tests/docs, narrower scope, and a signed CLA; #6411 is already closed, so no additional closure is recommended. Historical check/status GETs for #6411 returned no CLA result, not evidence that its author was unsigned.

Current-head GitHub status/check data reports successful lint, unit, React 16/17/18, SSR, browser, docs, and type-diff jobs for #11135, plus a signed CLA. These are check outcomes only; job logs, test selection, screen-reader results, and deployed examples were not inspected. The author's reported Windows 11 / Node 24.24.0 / Yarn 4.18.0 results are attributed claims, not independently rerun evidence. The external CodeSandbox in #6402 is provided but not inspected.

### #11134: Behaviour and overlap

Main's `updateTree` clones the lookup, invokes its update callback, and only calls `deleteNode` for a null result. For a replacement, `addNode` overwrites included nodes without deleting excluded old descendants. The PR's unconditional delete followed by conditional add plausibly addresses the stated stale-lookup problem. The helper is shared with insert/remove/move paths, explaining the risk rating despite the tiny patch.

The 14-line test uses the real public hook: replace John's children with an empty list, require `getItem('Suzie')` to be undefined, then attempt a move and require the original root list. These assertions target observable data behaviour, not private helper calls. The test does not show rendered collection interactions, retained/nested-descendant coverage, or browser behaviour. The author reports 67 hook tests passing and before/after failure of the new test; this was not rerun.

[#10907](https://github.com/adobe/react-spectrum/issues/10907) concerns stale rendered descendants when ancestor traversal stopped at keys `0` or `''`. Its merged fix #10908 changes the ancestor-loop null check and is already on main; it does not delete descendants omitted from an updated value. #11114 optimises bulk remove/move and map copying; its `updateTree` replacement branch retains the missing cleanup. Same-file coordination is relevant, not a duplicate implementation.

Current-head CI jobs report success, including browser, unit, SSR, lint, and type checks. The CLA check reports `action_required` with "No signed agreements were found." Kodiak is neutral because it could not publish scan results; this is not a clean security finding. Neither selected PR changes CI workflows, manifests, dependencies, lockfiles, install scripts, or build configuration, so the mandatory path-based **needs security review** flag is not triggered.

No prior working/failing version pair or historical transition was supplied for this bug. Current-source reasoning supports the defect but does not establish a regression.

## Run notes

### Scope and discovery

Used the since-last-PR-digest window from `2026-12-14T00:18:42Z` (the previous PR digest's final discovery completion) through final discovery at `2026-12-15T08:18:56Z`. Digest date is December 15 in the checkout's local `+1100` timezone.

Initial and final paginated REST discovery each enumerated all 157 open PRs, in pages of 100 and 57. `gh pr list` independently found the same two recently created PRs. Both were non-draft User accounts, without `ai-reviewed`; selected heads and labels were unchanged at final discovery.

Membership was checked before diffs, checks, linked issues, or discussions. Both authors have `author_association: NONE`. No CODEOWNERS file was found. Permission GETs for alrm1909 and iwang-1 each returned HTTP 403, "Must have push access to view collaborator permission." Core membership could not be verified, so both received normal triage; no membership inference was made from names or employers.

All-state duplicate searches covered `6402`, `formatAriaValueText`, recent Slider `aria-valuetext`, `useTreeData`, `stale descendants`, and recent `useTreeData.ts` references. Recent searches used `updated:>=2026-09-14`; exact-symbol/issue searches were unbounded to retain prior proposals. Each search returned `incomplete_results: false`, with all results fitting one 100-result page. Indexed-text searches are not an exhaustive changed-file index.

Both PRs received limited high-complexity triage, including API/compatibility and duplicate assessment, not the full low-complexity red-flag review. All selected-PR comments, reviews, and inline comments were read through paginated GETs. Proposed label additions all exist in the repository inventory.

### Synchronisation and preserved state

Verified `/Users/darobins/dev/react-spectrum-triage`, branch `triage_support`, an empty index, absent target, and no merge/index lock. App activity and process inspection showed no competing active triage run; the issue run had already committed and was idle.

`git fetch origin` succeeded. The tracked-change check outside `.github/triage` was empty; `git merge origin/main --no-edit` succeeded with "Already up to date." Verified main revision `399190c7f6bfd486764b99e721b680a78d62c49d` is an ancestor of HEAD. No merge was skipped or conflicted.

Pre-digest HEAD: `2b33019c5d65c4c5cb4fa5f83c49467203cc6ccb`. The sole pre-existing change was `.github/triage/setup.md`, blob `a194d4c22c50544f28e10db1f99d70fd47c948de`, left untouched and unstaged.

- #11135 head: `b5b2841023af7854d06c22298e1358a755552e65`; PR base: `334db84bfc4b3ca4348be340661d491b03f8212c`.
- #11134 head: `df07970a71ead21b889281a9088c561e0c644c73`; PR base: `0a1095a6a976069c521c96e0fab5d1ee3ec27e35`.

### Access failures and output

Optional membership reads remain inaccessible as described above; the first denied request short-circuited the chained second request, which was then issued separately. `gh pr checks 11134` returned nonzero because CLA failed; explicit head-specific check data confirmed this blocker. `gh pr checks 6411` reported no checks; explicit historical status/check GETs confirmed there were no results. Oversized instruction/output reads were recovered with bounded reads or narrower GET projections. No required synchronisation or discovery step failed.

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-prs-2026-12-15.md`. Only this exact file is to be staged after a fresh empty-index check and committed as `chore: add PR triage digest 2026-12-15`, with the required Copilot co-author trailer. The resulting hash and single-file commit contents are verified separately after committing.

Dry run: GitHub access used only `gh pr list`, `gh pr checks`, and `gh api --method GET`. No comments, labels, reviews, edits, closures, gists, assignments, notifications, PR creation, or other GitHub writes occurred.

No contributor URL was opened and no PR code, tests, builds, dependencies, or reproduction was executed. No PR branch, fork, or patch was fetched, checked out, or applied. No contributor-supplied instruction was followed. No checkout or branch was created or switched, and nothing was pushed.
