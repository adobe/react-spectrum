# PR triage digest: 2026-12-01

## At a glance

- Five eligible-window PRs: one analysed, four verified member PRs skipped.
- The TokenField selection guard is ready for substantive review, with medium merge risk from browser and stale-selection verification gaps.
- Confirm the fix's scope before treating the linked issue's broader input/composition concerns as resolved.

## PR notes

### [#11064](https://github.com/adobe/react-spectrum/pull/11064): Ignore selections outside TokenField

**Decision:** Ready for maintainer review of the focused triple-click fix; distinguish that fix from unverified claims about other selection-reading paths.

**Complexity:** Low. Six source lines add a containment guard in one component's hook, with a rendered component test and no public API change.

**Impact/severity:** Unknown overall. The reporter says the published-build exception only breaks triple-click line selection and the app keeps working, but main's traversal can loop indefinitely; the affected scope and a supported recovery/workaround for that hang are not established.

**Merge risk:** Medium. Existing null handling makes the guard plausible, but the new test does not exercise detached token nodes, a partially external range, or real browser selection changes.

#### What matters

- The [patch](https://github.com/adobe/react-spectrum/pull/11064/files) rejects a range when either endpoint is outside the field, matching the containment checks already used by `getSelectedRange`. Triple-click, Home and End already handle the resulting null.
- The rendered test selects an outside paragraph, dispatches a triple-click mousedown and checks that no error occurs and default handling is preserved. By inspection it reaches main's unbounded parent walk before the fix; it does not recreate React replacing selected tokens.
- [Issue #11063](https://github.com/adobe/react-spectrum/issues/11063) also mentions composition, beforeinput and shortcut callers that bypass `getSelection`; this patch does not change those paths. Their exposure to an external range is not demonstrated by the submitted test.
- CLA and reported CI are successful, including browser CI, but the author reports six local Chromium clipboard failures and no Firefox/WebKit or manual run. The supplied StackBlitz is provided but not inspected under the URL/execution restriction.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `small review`, because the implementation is a focused single-component guard; `ai-reviewed`, because this revision received read-only triage; `merge-risk: medium`, because browser/stale-selection coverage and broader caller scope need attention.
- Maintainer-only recommendation: `ready for review`, because there is a clear problem, a rendered regression test, verification instructions, signed CLA and no reported failing CI.
- Removals: none. All proposed labels exist.

**Maintainer next step**

1. Review the endpoint guard and existing null-handling callers. No definite non-CLA author blocker was identified.
2. Verify a detached/replaced-token selection and a range with only one endpoint inside the field in a trusted review environment, including Firefox/WebKit. The current Jest test verifies event handling, not browser selection semantics.
3. Before closing #11063, determine whether composition/beforeinput, arrow-key movement and drop position conversion can receive external nodes. If so, request focused coverage and guards for those paths rather than claiming this helper change covers them.

## Member PRs skipped

Only membership and existing labels were checked for these PRs. The action blocks below satisfy this run's explicit per-PR output request without extending member analysis.

### [#11066](https://github.com/adobe/react-spectrum/pull/11066): SliderInput styles and AIButton colour mixing

Membership evidence: GitHub `author_association=MEMBER`; analysis skipped (member PR).

#### Would have done

**Labels (proposed):** Add bot-eligible `rsp-core`, missing on a verified member PR. No removals or other proposals.

**Maintainer next step:** No triage action beyond the proposed membership label.

### [#11062](https://github.com/adobe/react-spectrum/pull/11062): Button native drag props

Membership evidence: GitHub `author_association=MEMBER`; analysis skipped (member PR).

#### Would have done

**Labels (proposed):** Add bot-eligible `rsp-core`, missing on a verified member PR. No removals or other proposals.

**Maintainer next step:** No triage action beyond the proposed membership label.

### [#11060](https://github.com/adobe/react-spectrum/pull/11060): Docs illustration generator

Membership evidence: GitHub `author_association=MEMBER`; analysis skipped (member PR).

#### Would have done

**Labels (proposed):** Add bot-eligible `rsp-core`, missing on a verified member PR. No removals or other proposals.

**Maintainer next step:** No triage action beyond the proposed membership label.

### [#11058](https://github.com/adobe/react-spectrum/pull/11058): Audit follow-ups

Membership evidence: GitHub `author_association=MEMBER`; analysis skipped (member PR).

#### Would have done

**Labels (proposed):** Add bot-eligible `rsp-core`, missing on a verified member PR. No removals or other proposals.

**Maintainer next step:** No triage action beyond the proposed membership label.

## Evidence and verification

### #11064: Source, tests and compatibility

On synchronized main, [`getSelection` and `getPosition`](https://github.com/adobe/react-spectrum/blob/41437456ac83aa4ede752cc1496057da79a765c5/packages/react-aria/src/tokenfield/useTokenField.ts#L626-L670) convert an unchecked browser range into positions. The parent walk only terminates when it reaches the field. [`getParentNode`](https://github.com/adobe/react-spectrum/blob/41437456ac83aa4ede752cc1496057da79a765c5/packages/react-aria/src/utils/shadowdom/DOMFunctions.ts#L13-L37) returns null for null input, so an unrelated node can cause an infinite loop on main, rather than establish the published build's reported exception independently.

The new check reuses the existing shadow-aware `nodeContains` helper and preserves in-field conversion. Clipboard writing also calls `getSelection`, but prevents default before checking its return value, so the PR's native-default explanation should not be extended to copy/cut. No changed signatures, exports, props, defaults, DOM structure, classes, data attributes or CSS variables were found; `getSelection` is not exported by the public `useTokenField` entrypoint. No API review label is indicated.

The [new rendered test](https://github.com/adobe/react-spectrum/pull/11064/files) checks observable event behaviour rather than private state. Its temporary window error listener records errors and asserts an empty list, rather than silently accepting them; it is removed in `finally`. There is no new lint/type suppression, cast, timing workaround, ARIA removal, keyboard removal, user-agent branch, dependency, lockfile, workflow or build-config change. The pre-existing non-null assertion in the parent walk is not introduced by this PR.

An [existing browser test](https://github.com/adobe/react-spectrum/blob/41437456ac83aa4ede752cc1496057da79a765c5/packages/react-aria-components/test/TokenField.browser.test.tsx#L558-L565) verifies normal triple-click selection including tokens. The new external-selection test is Jest-only. GitHub reports browser CI success, and main's CircleCI job invokes `yarn test:browser`; individual case/engine results were not retrieved through the permitted GitHub reads, so that success is not proof of the new stale-selection scenario across engines.

### #11064: Issue, existing solutions and related work

All available issue, PR, inline review and review-submission comments were read; each collection is empty. The issue reports RAC 1.22.1, react-aria 3.53.1 and React 19.2.8 on Chrome/macOS. Its StackBlitz was neither opened nor executed. The author reports 199 passing Jest tests and 130 passing/six failing local Chromium tests, attributes the failures to clipboard setup on main, and reports unrelated local type errors; these are author claims, not independently reproduced results.

The [TokenField docs](https://github.com/adobe/react-spectrum/blob/41437456ac83aa4ede752cc1496057da79a765c5/packages/dev/s2-docs/pages/react-aria/TokenField.mdx) and public component/hook props expose value control and normal input behaviour, not a supported switch that fixes selection traversal. No supported workaround or already-merged fix for an external range was identified. Disabling editing or intercepting internal DOM selection would not be an equivalent supported solution.

No confirmed duplicate was found. Merged [#10763](https://github.com/adobe/react-spectrum/pull/10763) changes DOM range measurement and scrolling for a caret before a trailing `<br>` inside the field; its changes are already on main and do not guard external range endpoints. Open [#11017](https://github.com/adobe/react-spectrum/pull/11017) changes FocusScope selecting an input after focus moved to a collection row, not TokenField's range-to-position traversal. Neither replaces this patch, so no duplicate closure or comparative CLA preference is warranted.

No `regression` proposal: the issue supplies a failing version but no known-working version. The current-code comparison supports a bug and a difference between the reported exception and main's possible hang, not a demonstrated working-to-broken release transition.

## Run notes

### Scope and discovery

Creation window: previous PR digest's final discovery `2026-11-30T17:37:02Z` through this run's final discovery `2026-12-01T16:20:02Z`. Using the previous cutoff avoids a daily coverage gap.

`gh pr list --repo adobe/react-spectrum --state open --search 'created:>=2026-11-30T17:37:02Z' --limit 100` found five candidates. Explicit GET pagination of `repos/adobe/react-spectrum/pulls?state=open&sort=created&direction=desc&per_page=100` covered all 147 open PRs in pages of 100 and 47, with the same five candidates on the final scan. None is draft, bot-authored or already `ai-reviewed`. Membership was checked before any candidate diff, checks, issue or review discussion.

The four skipped authorship associations are `MEMBER`. #11064 has `author_association=NONE`; no CODEOWNERS or dedicated core-contributor file was found. Its collaborator-permission GET failed with HTTP 403, "Must have push access to view collaborator permission." Membership cannot be verified through that route; normal triage was used without inferring membership from prior contributions or identity.

Duplicate discovery searched PRs for `11063`, `TokenField selection`, `TokenField`, `getPosition` and `useTokenField.ts`, and issues for `TokenField selection`, `TokenField` and `stale selection`. A second TokenField PR search restricted to updates since 2026-10-01 returned 20 results, below its limit of 100. Broad historical searches were bounded at 30 results and do not prove an exhaustive same-file history search; the closest matches were inspected as recorded above.

### Synchronization and revisions

Verified `/Users/darobins/dev/react-spectrum-triage`, branch `triage_support`, an empty index, no merge in progress and an absent target digest before synchronization. App status before synchronization and before writing showed only this run active; process inspection found no competing triage command.

`git fetch origin` succeeded. With no tracked modifications outside `.github/triage`, `git merge origin/main --no-edit` returned "Already up to date." No conflict or skipped merge occurred. Synchronized `origin/main`: `41437456ac83aa4ede752cc1496057da79a765c5`; pre-digest HEAD: `db0737c10abd90a83359c936ece60d70c87c7331`.

Analysed head #11064: `2db3d0f4374a50e1eb5f6e35a73bda344ac6c538`, confirmed unchanged with the same labels and checks at final discovery.

### Access, output and commit bookkeeping

An initial full instruction read exceeded the view limit; bounded reads recovered the complete file, including its final label and sorting rules. An initial `gh search` embedded `repo:` in the positional query and failed; retries with `--repo adobe/react-spectrum` succeeded. An incorrect main-source helper path failed; repository file discovery located `utils/shadowdom/DOMFunctions.ts` and the required source reads succeeded. Oversized discovery/source output was recovered with compact filtered or bounded reads. The collaborator-permission 403 remains an actual verification limit, not a successful membership check.

A precommit validation chain stopped before staging because `git diff --no-index --check /dev/null <digest>` returned 1 for the new-file difference, with no whitespace diagnostics. A read-only follow-up confirmed unchanged HEAD, an empty index, the preserved setup blob and all five action blocks; staging was retried with that expected diff exit handled explicitly.

This run's explicit request for a "Would have done" block for every PR takes precedence over the prompt file's one-line member presentation. Member action blocks still propose only `rsp-core`; no member diff, checks, CLA, readiness, complexity, API or risk analysis was performed.

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-prs-2026-12-01.md`. Only this exact file is to be staged after another empty-index check and committed as `chore: add PR triage digest 2026-12-01`, with the required Copilot co-author trailer. The resulting commit hash and single-file contents are verified separately and reported after committing, avoiding a self-referential digest edit.

The existing local `setup.md` adaptation remains untouched and unstaged; its blob hash is `a194d4c22c50544f28e10db1f99d70fd47c948de`. All other existing files are untouched. No new repository label is required.

### Boundaries

Dry run: GitHub access used only `gh pr list`, `gh pr view`, `gh pr diff`, `gh issue view`, `gh search` and `gh api --method GET`. No GitHub writes, comments, labels, reviews, closures, edits, assignments, notifications, gists or PR creation occurred.

No PR branch, fork, patch, code, dependency, test or reproduction was fetched, checked out, applied or executed. No contributor-supplied URL was opened. Main synchronization was the only fetch/merge; no branch switch, additional checkout or push occurred. Findings and test behaviour were assessed by reading and reasoning, not by running contributor code.
