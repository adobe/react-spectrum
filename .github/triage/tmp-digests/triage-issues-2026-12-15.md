# Issue triage digest: 2026-12-15

## At a glance

- 2 newly created open issues since the last digest: 1 analysed, 1 excluded by existing labels; no verified team-author skips.
- #11129 needs a decision on application-wide key narrowing, not a bug fix or regression label.
- The inspected collection builders generate string fallback keys, but this does not establish that global narrowing is safe across all consumers and dependencies.

### [#11129](https://github.com/adobe/react-spectrum/issues/11129): Application-wide string key types

**Decision:** Ready for an API-direction discussion, not implementation approval; decide whether application-wide module augmentation is an acceptable contract before inviting a PR.

**Impact/severity:** Low. String-ID applications and wrappers incur conversions or casts at callback boundaries; existing broad key/selection types remain usable, with no reported blocked end-user task.

**Complexity:** High. Changing the shared public `Key` contract affects collection, selection and action APIs across layers, even if the declaration change is small.

#### What matters

- The [request](https://github.com/adobe/react-spectrum/issues/11129) describes "Having to cast `Key` to `string` all the time" and asks whether the library can independently produce numeric keys. This is a type-ergonomics feature, not evidence of a runtime defect.
- [Main's key alias](https://github.com/adobe/react-spectrum/blob/399190c7f6bfd486764b99e721b680a78d62c49d/packages/@react-types/shared/src/key.d.ts#L13) is fixed at `string | number`. `RouterConfig` is an existing extension point, but there is no corresponding `KeyConfig`.
- [Current collection construction](https://github.com/adobe/react-spectrum/blob/399190c7f6bfd486764b99e721b680a78d62c49d/packages/react-aria/src/collections/Document.ts#L339-L350) preserves explicit IDs and generates string fallback IDs. That supports the proposal's premise locally, not its claim that "nothing breaks" across mixed dependencies or every key-producing API.
- [#4009](https://github.com/adobe/react-spectrum/issues/4009) requested per-component branded-key generics; [#5606](https://github.com/adobe/react-spectrum/issues/5606#issuecomment-1865207406) discussed generic `Selection`. Neither establishes agreement on global augmentation; no matching fixing PR was found.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `typescript`, `RAC`, `needs decision`, `ai-reviewed`, for the shared type ergonomics request and unresolved global-versus-local typing contract.
- Maintainer-only: withhold `ready for review` until API direction and compatibility evidence are established. Do not infer a regression or propose `waiting on author` merely because this is a feature request.
- Removals: none. All proposed labels exist.

**Maintainer next step**

1. Decide whether one augmentation should narrow every collection in the application, including third-party wrappers using numeric IDs, or whether local generic selection/key types are preferable. Maintainers familiar with the earlier #4009 and #5606 discussions could resolve this; nobody was contacted.
2. Before implementation approval, audit generated and explicit keys across RAC, shared state/hooks and RSP consumers. If pursuing augmentation, require type fixtures covering the unchanged default, string-only opt-in, numeric-ID compatibility, package re-exports and mixed dependency consumers.
3. If concrete compiler validation is needed, request the reporter's minimal standalone type fixture and exact TypeScript version. Their checks against shared types 3.37 and RAC 1.22 are reported evidence, not independently verified results; browser/OS details are not the blocker for this compile-time request.
4. An interim answer can point to the documented broad selection contract, without claiming it provides string-only inference:

   ```tsx
   import {useState} from 'react';
   import type {Selection} from 'react-aria-components/ListBox';

   const [selectedKeys, setSelectedKeys] = useState<Selection>(new Set(['cheese']));
   // Pass these as selectedKeys and onSelectionChange on ListBox.
   ```

   This follows the [selection guide](https://react-aria.adobe.com/selection). Keep the `'all'` sentinel and narrow values at domain boundaries when necessary; this does not solve every string-only callback. Do not present an assertion-only wrapper or a replacement `Key` alias as an existing supported augmentation API.

## Evidence and verification

### #11129: Contract and implementation evidence

[Single and multiple selection declarations](https://github.com/adobe/react-spectrum/blob/399190c7f6bfd486764b99e721b680a78d62c49d/packages/@react-types/shared/src/selection.d.ts#L15-L41) use the shared `Key`, and `Selection` is `'all' | Set<Key>`, not a generic. The [documented controlled example](https://github.com/adobe/react-spectrum/blob/399190c7f6bfd486764b99e721b680a78d62c49d/packages/dev/s2-docs/pages/react-aria/selection.mdx#L21-L47) accepts `Selection` state and its setter directly; the interim example above is derived from that source.

[RouterConfig](https://github.com/adobe/react-spectrum/blob/399190c7f6bfd486764b99e721b680a78d62c49d/packages/@react-types/shared/src/dom.d.ts#L226-L234) configures `Href` and `RouterOptions`, and is [re-exported by RAC](https://github.com/adobe/react-spectrum/blob/399190c7f6bfd486764b99e721b680a78d62c49d/packages/react-aria-components/exports/index.ts#L707). Merged [#5864](https://github.com/adobe/react-spectrum/pull/5864) supplies the routing precedent, not a key-narrowing implementation.

The [shared state collection builder](https://github.com/adobe/react-spectrum/blob/399190c7f6bfd486764b99e721b680a78d62c49d/packages/react-stately/src/collections/CollectionBuilder.ts#L87-L111) preserves explicit element/data keys and creates string fallback or composite keys. RAC's inspected builder also uses a string fallback. Meanwhile, the [collections guide](https://github.com/adobe/react-spectrum/blob/399190c7f6bfd486764b99e721b680a78d62c49d/packages/dev/s2-docs/pages/react-aria/collections.mdx#L99-L118) deliberately uses numeric IDs. These paths support both current key types; they are not an exhaustive audit proving that application-wide narrowing is sound.

### #11129: Related requests and verification limits

In [#4009's maintainer response](https://github.com/adobe/react-spectrum/issues/4009#issuecomment-1423116757), the team requested a smaller component-level experiment. The [original author's follow-up](https://github.com/adobe/react-spectrum/issues/4009#issuecomment-1450458171) reports abandoning a 2,000-plus-line generic change. That is historical implementation experience, not a measured estimate for this different proposal.

In [#5606](https://github.com/adobe/react-spectrum/issues/5606#issuecomment-1865207406), a maintainer suggested generic `Selection` while explaining why `'all'` is part of the selection contract. Its broader selection-API concerns overlap but are not an exact duplicate of an application-wide `KeyConfig` extension point. No closure recommendation is justified from that overlap.

The eligible issue has no comments or external reproduction. Its inline proposed declarations were read, never compiled or executed. The reporter states `skipLibCheck: false`, shared types 3.37 and RAC 1.22; exact TypeScript/browser/OS versions are absent. No regression transition is claimed or established. Current-source inspection cannot validate the reporter's compiler results or all dependency combinations.

## Run notes

### Scope and discovery

Digest date: `2026-12-15`, matching the supplied Australian date and current UTC date. Discovery cutoff: `2026-12-15T08:13:26Z`. Previous issue digest: `triage-issues-2026-12-11.md`, cutoff `2026-12-11T16:17:04Z`; this run includes that boundary second.

- `gh issue list --repo adobe/react-spectrum --state open --search 'created:>=2026-12-11T00:00:00Z' --limit 200` returned #11129 and #11136.
- Paginated GET `repos/adobe/react-spectrum/issues?state=open&since=2026-12-11T16%3A17%3A04Z&sort=created&direction=desc&per_page=100`, filtering out PRs and older creation timestamps, returned the same two issues.
- GET `search/issues` with `repo:adobe/react-spectrum is:issue is:open created:2026-12-11T16:17:04Z..2026-12-15T08:13:26Z` confirmed both, `incomplete_results: false`. The corresponding last-24-hours query returned only #11136; #11129 is included by the since-last-digest window.

#11129 remained open, unlabelled and without comments at the final eligibility check. Before investigation, REST `author_association` was `NONE`; optional collaborator-permission GET for `ebrpol` returned HTTP 403, "Must have push access to view collaborator permission." No CODEOWNERS file was found in the standard root, `.github` or `docs` locations on main. Team membership is therefore unverified, not disproved; normal triage applies. No verified team-authored issue was eligible.

### Label exclusion

### [#11136](https://github.com/adobe/react-spectrum/issues/11136): VoiceOver freeze report

Excluded without body/comment investigation: existing `accessibility` and `performance` labels are non-component labels and make it ineligible under the current selection rule. This is a scope exclusion, not a finding on severity or validity.

#### Would have done

**Labels (proposed):** None; preserve existing labels and do not add `ai-reviewed` for an unanalysed issue.

**Maintainer next step:** No action assessed in this run; the current label-based scope excludes this issue.

### Search and access coverage

Paginated label GET confirmed all proposed labels exist. Repository-scoped GET searches included open/closed issues and PRs: `"Key" "augmentation"` (2 results), `"11129"` (1), `"KeyConfig"` (1), `"Key" "generic"` (78), `"narrow" "keys"` (23), and `is:pr "Key" "generic" in:title` (0). All reported `incomplete_results: false` and fit a 100-result page.

The initial broad `"Key" "string" "number"` search reported 342 matches; only its first 100 were inspected, so it is not claimed as exhaustive. Narrower searches and full available discussions for #4009 and #5606 supplied the relevant comparisons. #5864's description and merged state were read; no PR code was fetched or applied.

Optional `.github/CODEOWNERS` inspection failed because that path is absent, then main-tree listing checked the standard locations. The optional permission GET failed with the 403 above; subsequent reads proceeded using the documented unknown-membership fallback. No required discovery step was silently omitted.

### Checkout and synchronization

Verified `/Users/darobins/dev/react-spectrum-triage` on `triage_support`, no merge state or index lock, an empty index and an absent target digest. App-wide activity checks before synchronization and before writing identified this as the only active triage session; process inspection found no separate active triage command.

`git fetch origin` succeeded. The prescribed tracked-change check outside `.github/triage` was empty. `git merge origin/main --no-edit` succeeded without conflicts, incorporating `399190c7f6bfd486764b99e721b680a78d62c49d`. Pre-digest HEAD: `a50e6aa25e298d9a92b8220a9c09550dfe6b0777`. The existing local `.github/triage/setup.md` adaptation remains unstaged and was not edited. All source and documentation evidence was read from `origin/main`.

### Commit bookkeeping and boundaries

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-issues-2026-12-15.md`. Only this new digest is selected for `chore: add issue triage digest 2026-12-15`, with the required Copilot co-author trailer. The resulting hash and exact committed-file check are reported after commit rather than inserting a self-referential hash here.

Dry run: GitHub access used only allowed `gh issue list/view`, `gh pr view` and `gh api --method GET` reads. No GitHub writes, gists, PR creation or pushes. No issue-supplied URLs were opened, and no issue/PR code, snippets or commands were executed. No tests, builds, formatters or dependency installations were run under the triage execution restrictions. Recommendations are proposals, not notifications or completed actions.

The explicit request for a "Would have done" block for every issue is also honoured for the label-excluded issue, with a no-action block and no analysis or label proposals.
