# PR triage digest: 2026-12-13

## At a glance

- Three PRs analysed; one draft excluded. Two shared-hook changes need maintainer decisions; the translation update is ready for substantive review.
- The ID optimisation removes a hydration render that can currently repair accessibility references. Its author acknowledges an uncovered public `mergeProps` case.
- The locale optimisation addresses a previously reported problem, but deliberately suppresses hook rules. Successful CI does not resolve either design question.

### [#11131](https://github.com/adobe/react-spectrum/pull/11131): Avoid hydration re-renders for generated IDs

**Decision:** Needs a compatibility decision before merge; review the acknowledged stale-ID path rather than treating successful CI as sufficient.

**Complexity:** High: shared SSR and ID-merging behaviour, with RAC integration coverage.

**Impact/severity:** Unknown: the author reports substantial extra rendering in real application pages, but supplies no latency or essential-workflow evidence sufficient for the severity rubric.

**Merge risk:** High: changes shared ID-update timing and removes a render that can repair `aria-controls`; the public merging case remains unresolved.

#### What matters

- Replaces the modern ID hook's changing SSR snapshot with a per-component snapshot, and adds a global pending-ID queue flushed by `useId` effects. Existing ID prefixes and public signatures are intended to remain unchanged.
- [The inline review](https://github.com/adobe/react-spectrum/pull/11131#discussion_r4893854279) identifies a committed ID owner whose new child calls `mergeProps` without `useId`: no relevant effect necessarily flushes the queue.
- [The author response](https://github.com/adobe/react-spectrum/pull/11131#discussion_r4894039336) accepts that case and explains that hydration previously supplied the missing render. The proposed commit-boundary approach avoids adopting IDs from abandoned renders, but its public-API scope needs agreement.
- Tests cover hydration, client prefixes, StrictMode and a custom-ID dialog, not the acknowledged no-`useId` child. CLA is signed and exposed CI is successful; author profiling used a different local implementation and both hydration PRs together.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for this revision's limited triage; `merge-risk: high` for shared accessibility-reference timing; `needs decision` to decide whether the public no-`useId` hydration case must be supported in this change.
- Existing-label recommendation: `needs API review` for observable `mergeProps`/ID propagation semantics, despite unchanged signatures.
- Removals: none. No `regression` label: no known-working to first-failing released-version transition was established.

**Maintainer next step**

1. Resolve the public merging contract using the linked review and author response. Do not require a microtask workaround that can publish abandoned-render state.
2. If the case is in scope, request a regression test with an already-committed owner and a later child that merges a custom ID without calling `useId`.
3. Coordinate with [#11054](https://github.com/adobe/react-spectrum/pull/11054), which moves the same registry and merging function into an RSC-safe module. Neither PR replaces the other.
4. Keep this out of the ready-for-review queue until the scope decision is recorded, then review commit-boundary behaviour and the remaining Suspense/multiple-root verification gaps.

### [#11130](https://github.com/adobe/react-spectrum/pull/11130): Avoid unused locale subscriptions during hydration

**Decision:** Needs a hook-policy decision; the supplied evidence supports the optimisation, but does not establish acceptance of the conditional hook and compiler suppression.

**Complexity:** High: a small source diff changes a shared RAC locale hook's subscription behaviour.

**Impact/severity:** Unknown: redundant rendering is reported in a production application, but response-time consequences and a practical supported workaround are not established.

**Merge risk:** Medium: output and public types are intended to stay stable, with focused hydration coverage, but hook-order invariants and compiler compatibility need maintainer attention.

#### What matters

- Reads the private context before invoking the fallback. [The source patch](https://github.com/adobe/react-spectrum/pull/11130/files) explicitly adds `oxlint-disable-next-line react/react-compiler, react-hooks/rules-of-hooks` before `return context || useDefaultLocale()`.
- The stated invariant has source support: both provider branches supply non-null context, and changing between explicit/default locale selects a different component type. This is a design justification, not a completed hooks/compiler review.
- [Issue #7344](https://github.com/adobe/react-spectrum/issues/7344) reports the same extra render with an explicit server locale. [Maintainer direction](https://github.com/adobe/react-spectrum/issues/7344#issuecomment-2864308424) proposed splitting provider components; main already does that, but consumers still invoke the unused fallback.
- Added tests check rendered locale/direction and one hydration render under an explicit locale, plus fallback language changes. CLA is signed and exposed CI is successful; React 16/17 skip the new hydration tests, and no provider-transition test is supplied.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for this revision's limited triage; `merge-risk: medium` for shared-hook verification gaps; `needs decision` to decide whether the conditional hook and its compiler/rules suppression are acceptable.
- Removals: none. No `small review`: shared core behaviour makes this high complexity under the prescribed rubric.

**Maintainer next step**

1. Confirm that the stable-provider invariant is acceptable under the repository's hooks/compiler policy, or request an alternative subscription design.
2. Request coverage for explicit locale changes and explicit/default-provider transitions if that invariant is the basis for accepting the suppression.
3. Compare the remaining consumer subscription with the earlier #7344 direction. Do not close this as already fixed merely because the issue is closed or provider splitting landed.
4. After the decision, recommend `ready for review` for substantive maintainer review; do not treat the separate ID PR as a dependency for the locale fix.

### [#11133](https://github.com/adobe/react-spectrum/pull/11133): Translation update

**Decision:** Ready for substantive localisation review, not automatic merge; unchanged keys and successful current checks support reviewability, but translated wording still needs domain/language review.

**Complexity:** Medium: 86 JSON files across RSP AI, S2, RAC and the number-field locale bundle.

**Impact/severity:** Low: improves localised control names and status text; no blocked essential task is reported.

**Merge risk:** Medium: string-only changes preserve the edited key sets, but affect accessible names and many languages without independent linguistic validation.

#### What matters

- Replaces English fallback strings for AI attachment/prompt controls and RAC progress-step states. [French progress text](https://github.com/adobe/react-spectrum/pull/11133/files) changes `Completed`/`Current`/`step` to localised values.
- S2 edits include loading punctuation and wording; Japanese number-field edits retain `{fieldLabel}` while refining increase/decrease wording. Across all 86 patches, removed and added key lists match.
- No public props, exports, DOM structure or CSS contracts change; translated accessible text intentionally changes. [#10701](https://github.com/adobe/react-spectrum/pull/10701) is an earlier merged translation batch, not evidence of a competing open fix.
- The empty description is offset by a clear string-only diff. CLA passes, CircleCI statuses are successful, and the latest title-lint result succeeds after an earlier failure; exact language quality and consumer rendering were not independently verified.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `ai-reviewed` for this revision's limited triage; `merge-risk: medium` for broad accessible-text changes and linguistic verification limits.
- Maintainer-only recommendation: `ready for review` for localisation review, with the specific remaining checks below.
- Removals: none. No `rsp-core`: `COLLABORATOR` and an organisation-based CLA pass do not verify repository core membership.

**Maintainer next step**

1. Review the AI attachment/prompt labels and progress-step states with the localisation owner.
2. Confirm placeholder/ICU preservation and representative rendered accessible names, including RTL languages; the key comparison alone does not prove translation correctness.
3. Confirm the successful latest title-lint run is the effective readiness result. Do not ask for a code fix solely because an older failed run remains in check history.

## Evidence and verification

### #11131: Compatibility boundary and test limits

[Main's modern ID hook](https://github.com/adobe/react-spectrum/blob/0a1095a6a976069c521c96e0fab5d1ee3ec27e35/packages/react-aria/src/ssr/SSRProvider.tsx) calls `useState(useIsSSR())`, so the initial state is stable while the external-store subscription still observes the server/client transition. The diff plausibly removes that redundant transition without changing the intended generated prefix.

[Main's ID merging](https://github.com/adobe/react-spectrum/blob/0a1095a6a976069c521c96e0fab5d1ee3ec27e35/packages/react-aria/src/utils/useId.ts) writes a pending ref that the owner applies in an effect. The new queue broadens which committing `useId` can flush it, but does not independently notify an owner when no such effect runs. The supplied delayed-child test calls `useId` itself, so it does not cover the reviewer's case. These are static observations, not executed reproductions.

The custom-ID dialog SSR test checks a rendered dialog and the trigger's `aria-controls`, an appropriate integration boundary. Prefix tests include a hydrated component, a post-hydration mount and a separate client root. New root tests skip React below 18; the author did not locally test React 16/17, multiple React copies or the browser/Storybook matrix. Exposed CI includes successful browser and older-React statuses, but logs were not inspected to establish individual scenario execution.

The author's application inventory is Next.js 16, React 19.3, RAC 1.22.1 and react-aria 3.53.1, production Chromium on warm load. Counts compare both PRs together, using a local prefix-dropping patch rather than this store implementation. They are reported supporting evidence, not independently verified timings or an isolated measurement of this PR.

[#4347](https://github.com/adobe/react-spectrum/pull/4347) introduced the modern React ID/SSR implementation and compatibility concerns about client prefixes. It is historical context, not a duplicate or proof of a released regression in this run. [Issue #9852](https://github.com/adobe/react-spectrum/issues/9852) concerns repeated finalization-registry registration; trusted main already guards registration and supplies an unregister token, a different path.

[#11054](https://github.com/adobe/react-spectrum/pull/11054) fixes the direct `mergeProps` import under React's server entry point by extracting `mergeIds` and its registry. #11131 changes pending update timing instead. Both touch `useId.ts` and the registry contract, requiring integration coordination rather than a duplicate closure recommendation. Its test-config edits are outside the selected PR set; it was read only as comparison evidence.

[Issue #11055](https://github.com/adobe/react-spectrum/issues/11055) concerns `useDescription`'s shared description registry across roots, not generated-ID merging. Its [closure rationale](https://github.com/adobe/react-spectrum/issues/11055#issuecomment-7325716661) requested a real application scenario rather than an isolated theoretical failure. Here, the author supplies application profiling for redundant rendering, while the unresolved public merging case remains narrower and warrants a scope decision rather than an invented user-impact claim.

### #11130: Existing provider split and test limits

[Main's provider](https://github.com/adobe/react-spectrum/blob/0a1095a6a976069c521c96e0fab5d1ee3ec27e35/packages/react-aria/src/i18n/I18nProvider.tsx) already splits explicit/default locale into separate components and memoises explicit locale context. Its `useLocale` still unconditionally calls the fallback. [The fallback](https://github.com/adobe/react-spectrum/blob/0a1095a6a976069c521c96e0fab5d1ee3ec27e35/packages/react-aria/src/i18n/useDefaultLocale.ts) calls `useIsSSR` and registers each consumer in a listener set; one window language listener is shared, not one separate window listener per consumer.

All #7344 comments were read. They include maintainer encouragement to try the split-provider approach; none independently approves this conditional consumer hook. Its external StackBlitz is provided but not inspected under the URL restriction. Current source and the PR's self-contained problem statement provide usable evidence without opening it.

[#6185](https://github.com/adobe/react-spectrum/pull/6185) memoised the locale dictionary to prevent updates from unchanged context identity. This PR targets the unused fallback's SSR subscription, which persists despite that earlier fix. #11131 targets generated IDs independently. No competing implementation for this specific consumer subscription was found in the searches.

The three new tests render real locale/direction output. The explicit-locale render-count assertion plausibly distinguishes the old subscription; fallback tests retain language-change behaviour. Hook-order transitions, compiler compatibility and React 16/17 behaviour were not independently established. No public locale type or default value changes, but subscription semantics intentionally change.

### #11133: String-only evidence

The complete file response contains 33 AI locale files, 19 S2 locale files, 33 RAC locale files and one number-field locale file, with 522 additions and 522 deletions. Inert patch-data comparison found no change in the edited key sequences. Representative French and Japanese patches were read; no claim is made that all translations were linguistically reviewed or that all ICU values were validated.

Title lint failed at `2026-12-13T22:20:01Z`, then succeeded at `22:49:06Z` on the same head. This distinguishes a superseded failure from an unresolved source failure. The organisation-based CLA result is successful, but is not evidence of repository write access or membership in its core-contributor set.

## Run notes

### Scope and discovery

Since-last-PR-digest window: `2026-12-11T17:35:38Z`, from the previous digest's final discovery start, through discovery completed at `2026-12-14T00:18:42Z`. Digest date uses PST, still December 13 at completion.

Initial complete REST discovery returned 163 open PRs on pages of 100 and 63; `gh pr list` independently found the same three recent PRs. During analysis #11133 was created. Final discovery returned 164 open PRs on pages of 100 and 64, with four in the window and unchanged analysed heads.

[#11132](https://github.com/adobe/react-spectrum/pull/11132) is a draft and was excluded before diff/check/discussion review. No selected PR has `ai-reviewed`. #11133's translation title alone was not treated as proof of a bot: its author is a `User`, so it received normal triage.

Membership was checked before each selected PR's diff or checks. #11130/#11131 have association `NONE`; #11133 has `COLLABORATOR`, not `MEMBER`/`OWNER`. No CODEOWNERS file exists in the checked main paths. Permission GETs for hacker-cb and rgeraghty each returned HTTP 403, "Must have push access to view collaborator permission." Core membership remains unverified; no member-only skip was inferred from names, employer or CLA.

All-state duplicate searches used hydration, `useLocale`, `useSSRSafeId`, `mergeIds`, `I18nProvider.tsx`, `SSRProvider.tsx` and translation-update text. Recent hydration/file/merge searches used `updated:>=2026-09-13`; older hook-symbol searches were unbounded to retain relevant history. Every successful search reported `incomplete_results: false`, with all results fitting one 100-item page. These indexed-text searches are not an exhaustive changed-file index.

### Analysis boundaries

#11130 and #11131 received limited high-complexity triage; #11133 received limited medium-complexity triage. No full low-complexity red-flag review is claimed. Ratings distinguish review effort, underlying user impact and merge risk.

Every selected PR has API/compatibility detection, duplicate comparisons, readiness evidence and one Would have done block. All proposed additions exist in the repository label inventory. No selected file list touches CI, package manifests/dependencies, lockfiles, install scripts or build configuration, so the mandatory path-based security-review flag was not triggered.

All selected PR conversation comments, reviews and inline comments were read through paginated REST GETs. Related issue #7344 and #11055 comments were read in full. No human review acceptance was inferred from an automated recommendation.

### Synchronization and source revisions

Verified the dedicated checkout `/Users/darobins/dev/react-spectrum-triage`, branch `triage_support`, empty index, absent target and no merge/index lock. Process inspection and app activity snapshots found no competing active triage run.

`git fetch origin` succeeded. The tracked-change check outside `.github/triage` was empty; `git merge origin/main --no-edit` succeeded with "Already up to date." Main revision `0a1095a6a976069c521c96e0fab5d1ee3ec27e35` was verified as an ancestor of HEAD. No merge was skipped or conflicted.

Pre-digest HEAD: `ef8e7b51df29c6620b8c53e0bbbc8decfbfca555`. The only pre-existing change was `.github/triage/setup.md`, left untouched and unstaged, with blob hash `a194d4c22c50544f28e10db1f99d70fd47c948de`.

Analysed heads and PR bases:

- #11131: head `25d55f7b30bd07c0f702503e40f7875713b052f4`, base `8dbf0253bf4e3a4c0c6a90082f8633eed0b4dc2d`.
- #11130: head `338573edd55907ed57ac9f720a7480f652ed5f66`, base `8dbf0253bf4e3a4c0c6a90082f8633eed0b4dc2d`.
- #11133: head `81f8a16b1f1fa37f3a07ee6e980e54afd2b24821`, base `0a1095a6a976069c521c96e0fab5d1ee3ec27e35`.

### Access failures and recovery

Both permitted `gh pr view` reads timed out; explicit REST GETs successfully retrieved their descriptions, complete file patches, checks and discussions instead. Final discovery's second page timed out; an explicit page-2 GET succeeded and returned the remaining 64 PRs.

A historical read incorrectly targeted #9852 as a PR, returned HTTP 404, and short-circuited a chained read. A saved-output JSON parse also failed because the stream contained non-JSON error text. Separate reads recovered #6185 and the correct #9852 issue endpoint. The optional repository permission reads remain inaccessible as noted above; they were not bypassed.

Initial instruction reads exceeded the tool size limit or requested a range beyond EOF; bounded reads completed the rules. Oversized REST output was filtered as inert local data. No required synchronization or discovery step was left failed.

### Output and boundaries

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-prs-2026-12-13.md`. Only this exact file is to be staged after a fresh empty-index check and committed as `chore: add PR triage digest 2026-12-13`, with the required Copilot co-author trailer. Commit hash and single-file contents are verified separately after committing.

Dry run: GitHub access used only allowed read commands, `gh pr list|view` and explicit `gh api --method GET`. No GitHub comments, labels, reviews, edits, closures, gists, assignments, notifications, PR creation or other writes occurred.

No PR source, test, build, dependency or reproduction was executed. Contributor-supplied URLs were not opened; no PR branch, fork or patch was fetched, checked out or applied. No suspected instruction override was followed. No checkout was created, no branch was switched and nothing was pushed.
