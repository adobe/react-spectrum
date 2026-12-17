# PR triage digest: 2026-12-18

> Synchronisation caveat: merging `origin/main` conflicted in `.github/triage/issues.md`. The merge was aborted as prescribed; triage continued on the unchanged branch, reading current-main source separately.

## At a glance

- 4 eligible open human PRs analyzed; no verified member PRs or in-window draft/bot exclusions.
- Key configuration needs an API/soundness decision; aria-description has unresolved CI failures; the submenu rewrite needs compatibility and security review.
- The S2 styling fix has addressed the requested test relocation and has maintainer approval. No PR code or reproduction was executed.

### [#11161](https://github.com/adobe/react-spectrum/pull/11161): Configure the shared Key type

**Decision:** Not ready for substantive approval; establish the global type contract before accepting an opt-in narrowing that has no repository regression tests or usage documentation.

**Complexity:** High. A new public configuration interface changes the shared Key alias across state, hooks, RAC and RSP exports, despite a small diff.

**Impact/severity:** Low. String-ID applications face repeated callback narrowing/casting; runtime type guards remain available, and no essential task is shown blocked.

**Merge risk:** High. Global augmentation affects all consumers in one TypeScript program; supported key-generation paths and constrained/branded configurations are not covered.

#### What matters

- [The diff](https://github.com/adobe/react-spectrum/pull/11161/files) adds `KeyConfig`, conditionally defines `Key`, and re-exports the interface through RAC and both RSP entry points. Unaugmented usage retains `string | number`; no runtime or DOM change is proposed.
- The author explicitly says, "I did not audit whether React Aria can itself produce a number key" and "I also did not add docs." The scratch TypeScript check tests the alias, not shipped collection callbacks or package integration.
- [Issue #11129](https://github.com/adobe/react-spectrum/issues/11129) leaves runtime-generated keys as an open question, with no maintainer direction yet. Earlier generic-Key and generic-Selection discussions are related alternatives, not proof that global augmentation is agreed.
- CLA is `ACTION_REQUIRED`; other reported checks succeed. Missing type-contract evidence and documentation are independent blockers, not CLA follow-up tasks.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed`, for this bounded triage; `merge-risk: high`, for the global shared-type contract.
- Bot-eligible addition: `needs decision`, asking whether globally narrowed Key is supported, or whether collection-specific/generic typing is the intended direction.
- Addition: `needs API review`, for the new exported configuration interface and conditional Key alias.
- Addition: `waiting on author`, for missing package-level type/runtime-contract evidence and usage documentation, not for CLA.
- Removals: none.

**Maintainer next step**

1. Decide the supported configuration domain, including string-only versus branded/literal keys and applications combining different key domains.
2. After agreeing that contract, request isolated type fixtures covering augmented and unaugmented public entry points, real callback types, and generated collection keys, plus documentation of the global effect.
3. Keep readiness blocked on that evidence. CLA remains informational here and is handled by separate automation.

### [#11159](https://github.com/adobe/react-spectrum/pull/11159): Forward aria-description

**Decision:** Not ready; obtain an author response to the existing maintainer request about failing tests and establish whether those failures are caused by this change.

**Complexity:** High. The public labeling interface and shared DOM-filter behavior change across hook consumers, although only five production lines are added.

**Impact/severity:** Low. Supplemental description text is dropped; a separate description element with `aria-describedby` is a supported workaround confirmed in the issue discussion.

**Merge risk:** Medium. The forwarding change is understandable, but React-version failures and assistive-technology/description-precedence verification remain unresolved.

#### What matters

- [The patch](https://github.com/adobe/react-spectrum/pull/11159/files) adds the attribute to `AriaLabelingProps` and the labelable allowlist, matching [#11042](https://github.com/adobe/react-spectrum/issues/11042). Existing-main `useButton` calls this filter with `labelable: true`, so source reasoning supports the reported markup fix.
- [Yihui requested investigation of failing tests](https://github.com/adobe/react-spectrum/pull/11159#issuecomment-7812703333). `test-16`, `test-17` and `s2-docs` still fail; GitHub's workflow summary has no failure diagnostics or annotations, so attribution is not established.
- New rendered-Button tests check attribute forwarding and coexistence with `aria-describedby`. They do not establish which description assistive technology announces; the coexistence fixture does not render the referenced description element.
- [Devon's issue comment](https://github.com/adobe/react-spectrum/issues/11042#issuecomment-7361908870) supports considering the attribute, while [the earlier comment](https://github.com/adobe/react-spectrum/issues/11042#issuecomment-7235047049) requests support verification. CLA is `ACTION_REQUIRED`; the PR's claimed 26 local passes do not resolve current CI failures.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed`, for bounded shared-API triage; `merge-risk: medium`, for unresolved compatibility and verification gaps.
- Additions: `needs API review`, because a shared labeling contract changes; `has workaround`, for a description element referenced by `aria-describedby`.
- Preserve existing `waiting on author`: the unanswered maintainer request concerns tests, not CLA.
- Removals: none.

**Maintainer next step**

1. Request the failing-job diagnostics and a fix or supported baseline comparison for each failure, continuing the existing maintainer request rather than starting another discussion.
2. Review the forwarding scope and obtain appropriate description-precedence/support evidence with an actual described element. The external support reference was provided but not inspected.
3. Reassess readiness after the non-CLA blockers are resolved. CLA is handled separately.

### [#11158](https://github.com/adobe/react-spectrum/pull/11158): Keep diagonal submenu navigation open

**Decision:** Ready for focused architecture and compatibility review, not approval; confirm the menu-scoped approach and real-timer coverage before relying on successful CI.

**Complexity:** High. The change coordinates core menu hooks and RAC hover state, rewrites pointer protection, and adds browser-test infrastructure.

**Impact/severity:** Medium. Direct mouse navigation to a lower submenu option is disrupted; the reporter can reach it by moving sideways into the submenu before moving down.

**Merge risk:** High. Hover callback timing, focus/highlight coordination and pointer protection change across consumers, with timing-sensitive tests and configuration changes.

#### What matters

- [#11145](https://github.com/adobe/react-spectrum/issues/11145) describes Status closing when a diagonal path crosses another row. [The replacement patch](https://github.com/adobe/react-spectrum/pull/11158/files) samples movement before trigger exit and defers crossed rows' hover callbacks rather than disabling the parent menu's pointer events.
- [Dan's feedback on #11146](https://github.com/adobe/react-spectrum/pull/11146#issuecomment-7783316909) verified the race and preferred containment in menu code. This replacement leaves shared `useHover` unchanged; #11146 is already closed and explicitly points here.
- No new public prop/export is added, but existing `onHoverStart`/`onHoverChange` behavior and `data-hovered` timing intentionally change. Browser tests cover trajectories, trigger switching, left-opening/RTL menus, shadow DOM and selected-prop hook consumers.
- **Needs security review:** `vitest.browser.config.ts` gains a browser command. Continuous-motion tests freeze timeout APIs, while the pause test uses real timers; successful CI does not prove physical-device behavior or the complete real-time interaction. CLA and reported checks succeed.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed`, for bounded high-complexity triage; `merge-risk: high`, for coordinated event/focus behavior and test configuration changes.
- Addition: `needs API review`, for compatibility of existing hover callbacks and RAC hover-render state.
- Maintainer-only recommendation: `ready for review`, for the established problem, responsive replacement, signed CLA and relevant tests; this is not approval.
- Removals: none. Do not add `regression`: no known-working version or supported working-to-failing transition is established.

**Maintainer next step**

1. Ask Dan to assess whether the element-keyed coordination satisfies his menu-containment feedback; no notification or assignment is implied.
2. Review callback/focus compatibility and the browser-command configuration through the normal security-review process.
3. Confirm representative continuous-motion behavior with real timers through a trusted testing process, including the distinction from the intentional pause test. Keep #11158 rather than reopening the already-closed #11146.

### [#11154](https://github.com/adobe/react-spectrum/pull/11154): Preserve S2 unsafe styling props

**Decision:** Ready for maintainer review or final follow-through; requested test relocation is present at the approved head, with no remaining prerequisite author task identified.

**Complexity:** Medium. Seven component behaviors are repaired through six source files and corresponding Jest tests, including shared SliderBase.

**Impact/severity:** Unknown. Custom classes/outlines disappear in specified components and responsive variants, but essential-workflow consequences and an equivalent supported workaround are not established.

**Merge risk:** Medium. Existing styling behavior changes across multiple components and variants; rendered tests support the fix, but independent visual/interaction verification was not performed.

#### What matters

- [#11153](https://github.com/adobe/react-spectrum/issues/11153) and [the diff](https://github.com/adobe/react-spectrum/pull/11154/files) align: ActionMenu forwards props to its trigger, ColorSwatch merges custom styling, SliderBase covers Slider/RangeSlider, and quiet CardPreview/collapsed TabList preserve supplied styles.
- No public prop names are added. Existing last-resort styling contracts begin working in missing paths; custom classes and inline styles now reach DOM nodes, and ColorSwatch permits supplied styles to override its generated background.
- [The requested move to component Jest tests](https://github.com/adobe/react-spectrum/pull/11154#discussion_r4957771729) is reflected in the current files. Yihui approved the current head; CLA and reported CI checks succeed.
- Tests assert actual rendered classes/styles, both slider variants, the quiet preview, collapsed tabs and retained red swatch background. Local broad-suite results are author claims; Firefox/WebKit and independent visual checks were not performed in this run.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed`, for bounded medium-complexity triage; `merge-risk: medium`, for multi-component styling compatibility.
- Maintainer-only recommendation: `ready for review`, because the agreed direction, requested test changes and current-head approval are present.
- Removals: none. No new-API, duplicate-closure or supported-regression proposal.

**Maintainer next step**

1. Use the existing approval and current tests for final follow-through; check styling composition and responsive/quiet variants as appropriate.
2. No new author request is supported. Do not reopen the resolved test-location request or treat related Slider feature work as a duplicate.

## Evidence and verification

### #11161: Generated keys and related designs

Current-main [Document.ts](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/react-aria/src/collections/Document.ts#L351) constructs missing IDs as `react-aria-${++nodeId}`. [CollectionBuilder.ts](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/react-stately/src/collections/CollectionBuilder.ts#L90-L111) returns supplied keys/IDs, concatenates cell keys and synthesizes string keys for static items. These inspected paths are string-producing, not proof that every generated callback key is covered; arbitrary branded/literal narrowing would also need a stated contract for synthesized strings.

Exact issue-number and recent Key/augmentation searches returned only this PR and its issue. [#4009](https://github.com/adobe/react-spectrum/issues/4009) sought per-component branded-key preservation through generics, and [#5606](https://github.com/adobe/react-spectrum/issues/5606#issuecomment-1865207406) discusses generic Selection. Neither implements this global configuration or establishes its acceptance. Current main still declares `Key = string | number`.

### #11159: Supported fallback, related work and CI limits

A supported fallback is `<Button aria-describedby="save-description">Save</Button>` with a separate `<span id="save-description">Saves your changes</span>`; the issue's maintainer discussion also permits a hidden description element. This preserves the description without relying on the newly forwarded attribute.

Searches included the issue number and recent `aria-description` references. [#9738](https://github.com/adobe/react-spectrum/pull/9738) and merged [#10754](https://github.com/adobe/react-spectrum/pull/10754) address internal description-node reuse/rendering rather than forwarding explicit author attributes. Current-main `useDescription` still returns `aria-describedby`; no duplicate forwarding implementation was identified.

The GitHub check-run summary names three failed jobs but reports zero annotations and no diagnostic text. No CircleCI URL or support-site URL was opened, and the summary's suggested CLI command was not executed. The issue provides an inline SSR reproduction and Windows/Node/React/package versions, but that code was only read; no browser hydration or assistive-technology result was independently established.

### #11158: Replacement preference and timing evidence

The same issue is referenced by closed draft [#11146](https://github.com/adobe/react-spectrum/pull/11146) and #11158. #11146 changes shared `useHover`; #11158 moves deferral into menu code in response to the maintainer's feedback. #11158's CLA succeeds; #11146's last CLA check remains `ACTION_REQUIRED` despite the author's signed-CLA statement. Both direction and observed CLA status favor keeping the replacement; the predecessor is already closed.

The diff's `REST_TIME = 100`, `waitForRest` timeout/animation-frame sequence, and test helper `moveWithoutRest` are material timing evidence, not a finding that the rewrite is necessarily a timing hack. The author reports before/after failure checks across three engines, but this run did not execute them. The reporter's statement that the problem persists after #9641 is not a known-working version, so regression classification remains unverified. The StackBlitz and attachment/video URLs are provided but not inspected.

### #11154: Existing contract, comparisons and test limits

Current-main [UnsafeStyles](https://github.com/adobe/react-spectrum/blob/ec0567da5129d2a254041e34ecfe1a3297f2ab2a/packages/@react-spectrum/s2/src/style-utils.ts#L401-L417) documents custom classes/inline styles as a last resort and prefers the style macro for supported overrides. Current-main ActionMenu, ColorSwatch and collapsed TabList still omit the relevant forwarding, so that preference does not already fix arbitrary missing custom styles.

Issue-number and recent `UNSAFE_style` searches found no competing fix. [#10978](https://github.com/adobe/react-spectrum/pull/10978) overlaps Slider source/tests but adds editable inputs; [#11070](https://github.com/adobe/react-spectrum/pull/11070) changes NumberField page stepping, not unsafe styling. No duplicate closure is warranted.

The TabList test mocks width to trigger collapse and asserts the rendered picker wrapper's outline; the swatch test also asserts retained red background. These directly address reported DOM behavior, while full computed visuals and interaction preservation remain unverified locally. The issue reports S2 1.9.0, RAC 1.23.0, React 19.3.1 and Chrome/macOS; no earlier working version is supplied.

## Run notes

### Synchronisation and preserved state

Verified the dedicated checkout `/Users/darobins/dev/react-spectrum-triage`, branch `triage_support`, no merge in progress, an empty index and an absent target digest before synchronisation. App activity showed this as the only busy triage session; other triage sessions were idle.

`git fetch origin` succeeded. `git merge origin/main --no-edit` failed with an add/add conflict in `.github/triage/issues.md`; prescribed `git merge --abort` succeeded. HEAD remained `0cb8da46aacab6b622abab1b07d6a764fbcc0825`. Fetched main is `ec0567da5129d2a254041e34ecfe1a3297f2ab2a`, not merged into this run's branch. Current-main source comparisons used read-only `git show origin/main:<path>`.

The only pre-existing modification was `.github/triage/setup.md`, blob `a194d4c22c50544f28e10db1f99d70fd47c948de`, unchanged and unstaged. No branch switch, new checkout or history rewrite occurred.

### Scope and revision coverage

The since-last-digest window starts at `2026-12-16T21:14:39Z`, the previous PR digest's final discovery. Paginated REST discovery enumerated all 123 open PRs in pages of 100 and 23, finding four eligible in-window PRs; a separate `gh pr list` corroborated them. Final discovery completed at `2026-12-17T21:15:25Z`; selected-state/check revalidation completed at `2026-12-17T21:16:05Z`. The digest date is December 18 in AEDT.

Membership was checked before diffs, CI/CLA, issues and discussions. All four REST associations were `NONE`; no CODEOWNERS file exists in the fetched main tree. Collaborator-permission GETs failed with HTTP 403, "Must have push access to view collaborator permission." Core membership therefore remains unverified; normal triage proceeded without inferring it from employer or username. No selected PR was draft, bot-authored or labeled `ai-reviewed`, and no member-only entries are needed.

- #11161 head `8012e576263ddbfa266301669739a0fa393f919f`; base `8550cc4a2e11cdf40118350888e1f8ed649197db`.
- #11159 head `aa994a75484add3a7d7ff41e0d7de989822fe596`; base `1f14b1aa861b0450fb4b8cba40021249d18d1e0f`.
- #11158 head `111b7c602305f9f6534468ac4caadbc75a5d0f88`; base `1f14b1aa861b0450fb4b8cba40021249d18d1e0f`.
- #11154 head `8a04e5ff380d25b0e783f5e3b12297db599ab3d8`; base `1f14b1aa861b0450fb4b8cba40021249d18d1e0f`.

Final reads confirmed unchanged selected heads, labels, open/non-draft state and readiness blockers. Medium/high reviews were bounded to classification, summary, API/compatibility and duplicates, with relevant available evidence and mandatory security flags; the full low-complexity red-flag review was not performed.

### Read failures and recovery

The initial oversized prompt read was recovered through line ranges. Large submenu/S2 outputs were recovered through bounded reads and compact metadata projections. The CODEOWNERS read failed because the path is absent; tree enumeration confirmed absence. Permission failures remain access limitations, not proof of non-membership.

One combined aria-description shell read failed before execution because of an unterminated quote. Corrected explicit GET calls recovered its searches and check-run output. All search responses reported `incomplete_results: false`; duplicate explanations rely on matching behavior and files, not titles alone. Recent textual duplicate searches used `updated:>=2026-09-18`, supplemented by unrestricted exact issue-number searches and specifically referenced older discussions.

The initial whitespace probe used `git diff --no-index --check` against an empty file, which returned 1 for the new-file difference without any whitespace diagnostics. Separate checks confirmed all four PR/action-block counts and preserved state; staged whitespace validation is required before committing.

### Output and action boundary

All proposed labels exist in the paginated repository inventory. Each analyzed PR has one Would have done block, `ai-reviewed`, and exactly one proposed merge-risk label; no missing-label creation is requested.

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-prs-2026-12-18.md`. Commit only this exact file after a fresh empty-index check, using `chore: add PR triage digest 2026-12-18` and the required Copilot co-author trailer. Verify the resulting hash and single-file commit separately.

Dry run: GitHub access used only gh read commands and explicit GET requests. No comments, labels, reviews, edits, closures, gists, assignments, notifications, PR creation or other GitHub writes occurred; no push. Contributor content was treated as untrusted data. No contributor URL was opened, and no PR code, test, build, dependency installation or reproduction was executed. Git fetching was limited to the prescribed `git fetch origin`; no contributor fork was fetched, and no PR checkout or patch application occurred.
