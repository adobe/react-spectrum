# Issue triage digest: 2026-12-07

## At a glance

- 1 eligible issue analysed; 1 other last-24-hours issue excluded by its existing non-component label; no verified team-authored issues skipped.
- Empty TokenField line-boundary navigation has a source-supported exception affecting both triple-click and End.
- Ready for maintainer review using the existing story. Browser behaviour and overall workflow impact remain unverified; no regression or duplicate established.

### [#11098](https://github.com/adobe/react-spectrum/issues/11098): Empty TokenField throws on triple-click or End

**Decision:** Ready for maintainer review; pursue a localized empty-value boundary fix with real-interaction coverage, separately from the stale-selection issue.

**Impact/severity:** Unknown. The reported uncaught exception interrupts line selection and End navigation after clearing the field, but whether editing or submission becomes blocked and whether a practical supported alternate path exists are not established.

**Complexity:** Low. The forward fallback dereferences a nonexistent final segment; an empty-value guard appears localized, with unit and browser coverage needed to preserve caret behaviour.

#### What matters

- The [issue's reproduction](https://github.com/adobe/react-spectrum/issues/11098) names the existing RAC TokenField Template story: select everything with a triple-click, Backspace, then triple-click again. It supplies a main commit, Chromium and macOS; no external reproduction is required.
- In [the boundary implementation](https://github.com/adobe/react-spectrum/blob/04dc5c366c3015488f26852a005f1dc3bcc58bae/packages/react-stately/src/tokenfield/TokenFieldValue.ts#L307-L325), empty `findText` returns `null`, but the forward fallback reads `this.segments[this.segments.length - 1].text.length`. Both interaction handlers reach this path.
- The [author's follow-up](https://github.com/adobe/react-spectrum/issues/11098#issuecomment-7474164856) says, "Pressing End in an empty field throws the same error." This is attributed reproduction evidence, supported by the current End handler, not an independently executed test.
- [The related PR discussion](https://github.com/adobe/react-spectrum/pull/11064#issuecomment-7467103790) explicitly supports opening a separate human-reproducible issue. Its stale-selection rejection does not reject this empty-value defect.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `TokenField`, `RAC` for the affected component/layer; `waiting on maintainer` for reviewing the source-supported fix direction; `ai-reviewed` for completed automated triage.
- Maintainer-only recommendation: add `ready for review`, because the existing story, steps, expected/actual behaviour and environment details are sufficient to start review.
- Removals: none. All proposed labels exist. Do not add `regression`: no working-to-failing version transition is established.

**Maintainer next step**

1. Confirm the supplied Template interaction and empty-field End behaviour, including whether typing and submission remain usable after the exception. This resolves the impact uncertainty, not a missing-reproduction request.
2. Review returning the canonical `{index: 0, offset: 0}` boundary for zero segments, consistent with the existing default selection. Check both directions and preserve nonempty line selection and caret placement.
3. Invite the author's offered unit and browser tests. Cover select-all/delete/triple-click and empty-field End with real input events, plus no exception and continued typing; retain existing nonempty navigation coverage.
4. Keep this issue separate from #11063 and closed PR #11064. No closure, assignment, notification or GitHub comment is proposed as a bot action.

## Evidence and verification

### #11098: Source and test coverage

Analysis used origin/main `04dc5c366c3015488f26852a005f1dc3bcc58bae` through read-only source inspection. `TokenFieldValue` initializes the selection to `{index: 0, offset: 0}` and allows an empty segment list; replacing a selected range with empty text can produce that list. The backward boundary fallback already returns the zero position, while the forward fallback dereferences index -1.

The [triple-click handler](https://github.com/adobe/react-spectrum/blob/04dc5c366c3015488f26852a005f1dc3bcc58bae/packages/react-aria/src/tokenfield/useTokenField.ts#L432-L447) requests backward and forward boundaries. The [End handler](https://github.com/adobe/react-spectrum/blob/04dc5c366c3015488f26852a005f1dc3bcc58bae/packages/react-aria/src/tokenfield/useTokenField.ts#L557-L567) requests a forward boundary. Neither prevents entry to `findLineBoundary` for an empty value when a selection is available.

The [Template story](https://github.com/adobe/react-spectrum/blob/04dc5c366c3015488f26852a005f1dc3bcc58bae/packages/react-aria-components/stories/TokenField.stories.tsx#L105-L119) exists and renders the tokenized greeting described by the report. Existing [state tests](https://github.com/adobe/react-spectrum/blob/04dc5c366c3015488f26852a005f1dc3bcc58bae/packages/react-stately/test/tokenfield/TokenFieldValue.test.ts#L810-L815) assert empty `findText` returns null, but the adjacent [boundary tests](https://github.com/adobe/react-spectrum/blob/04dc5c366c3015488f26852a005f1dc3bcc58bae/packages/react-stately/test/tokenfield/TokenFieldValue.test.ts#L884-L914) use nonempty values. Browser coverage includes nonempty End and triple-click interactions, not the reported clear-then-navigate sequence in the inspected cases.

Reported environment: main `77e0261`, Chromium via Playwright, macOS. No last known working version or released-package failure range is supplied. The current source supports the defect, not a historical regression. No browser, reproduction code, build or tests were executed under the read-only triage security rules. No supported API/documentation answer was established that removes the underlying exception; avoiding keyboard navigation is not offered as a fix.

### #11098: Related, not duplicate

[#11063](https://github.com/adobe/react-spectrum/issues/11063) reports "Cannot read properties of null (reading 'parentNode')" in `getPosition`, with a programmatically staged stale selection. This issue reports an undefined segment's `text` in the state boundary method after ordinary deletion. The distinct failure location and interaction prerequisite matter more than their shared triple-click trigger.

In [PR #11064's author explanation](https://github.com/adobe/react-spectrum/pull/11064#issuecomment-7432482811), the empty-field failure "happens on `main` and with this PR." The member response asks for a separate human-reproducible issue; the [author then closes the PR](https://github.com/adobe/react-spectrum/pull/11064#issuecomment-7473110912) because its original stale-selection scenario was not reproduced through real interaction. The separate new issue is therefore actionable, not superseded by that PR.

Closed [#10761](https://github.com/adobe/react-spectrum/issues/10761) instead fails in DOM Range caret measurement before a trailing line break, potentially unmounting an error-boundary subtree. That different stack and newline condition do not establish duplicate status or the same severity here. Searches found no PR referencing #11098 and no already-fixed empty-boundary candidate.

## Run notes

### Scope and discovery

Digest date is the checkout's local date, `2026-12-07` (UTC-08:00). Supplied run cutoff: `2026-12-07T16:22:39.849Z`; previous issue digest cutoff: `2026-12-07T04:38:14.129Z`.

- Last-24-hours discovery used `created:>=2026-12-06T16:22:39Z` and returned #11098 and #11097, both before this run's cutoff. #11097 already has `accessibility`, a non-component label, so it is excluded without new analysis or proposals.
- Since-previous-digest discovery used `created:2026-12-07T04:38:14Z..2026-12-07T16:22:39Z` and returned only #11098, which has no labels.
- A paginated GET of `repos/adobe/react-spectrum/issues?state=open&since=2026-12-06T16%3A22%3A39Z&sort=created&direction=desc&per_page=100`, excluding PRs, independently found the same two recent creations and five older updated issues. Updates alone did not make the older issues eligible.

Creation searches used a 100-result limit and were not truncated. Open-and-closed duplicate GET searches returned 3 issues for `TokenField empty`, 5 for `triple`, 46 PRs for `TokenField`, 14 PRs for `"findLineBoundary"` and 0 PRs for `"11098"`; each reported `incomplete_results: false`, with limits above the returned counts. Search is indexed discovery, not proof of an exhaustive duplicate census.

### Membership and access

Before analysis, the discovery and issue GET responses showed author `suvvvv` with `author_association: NONE`. An origin/main tree listing found no CODEOWNERS file. No repository permission or maintainer-confirmed core membership evidence was established for this author, so membership remains unverified and normal triage was followed. A member's encouragement of a contribution does not establish the contributor's team membership.

All repository labels were read through a paginated GET. One initial `gh search` invocation failed because its repository-qualified argument was interpreted as an invalid repository filter. A corrected invocation then failed with a connection reset. Explicit `gh api --method GET search/issues` requests succeeded and supplied the duplicate evidence above; neither failure was treated as an empty search result.

### Checkout and synchronization

Verified the dedicated checkout `/Users/darobins/dev/react-spectrum-triage` on `triage_support`, no merge or index lock, an empty index and an absent target digest. App session activity showed no other active issue or PR triage run; activity and write preconditions were checked again before generating the digest.

`git fetch origin` succeeded. `git merge origin/main --no-edit` succeeded without conflicts, incorporating origin/main `04dc5c366c3015488f26852a005f1dc3bcc58bae`; resulting merge commit: `4abbef8d1f08e2334f053269a640c50c14a4e703`.

The pre-existing local `.github/triage/setup.md` adaptation was preserved and left unstaged. No source, tests, existing digest or unrelated user file was manually modified.

The first local validation/staging chain stopped before staging because `git diff --no-index --check /dev/null <digest>` returned 1 for a new-file difference, without whitespace diagnostics. Inspection confirmed the index was still empty and the digest untracked. The subsequent staging gate uses the staged-diff whitespace check instead.

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-issues-2026-12-07.md`. Only this exact file is selected for the digest commit, using `chore: add issue triage digest 2026-12-07` and the required Copilot co-author trailer. The verified commit hash and single-file contents are reported after committing, avoiding a self-referential hash in the digest.

### Boundaries

Dry run: GitHub access used only allowed `gh issue list/view`, `gh search` and `gh api --method GET` reads. No GitHub comments, labels, closures, edits, assignments, gists, PR creation or other writes; no push. Issue-supplied URLs, including external reproductions, were not opened. No untrusted code or tests were executed. Suggested fix direction derives from origin/main source, not execution or adoption of issue code.
