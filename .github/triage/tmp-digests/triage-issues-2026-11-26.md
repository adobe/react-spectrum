# Issue triage digest: 2026-11-26

## At a glance

- 1 eligible issue analysed; 0 verified team authors skipped.
- Auto-height S2 TableView can leave wrapped bottom rows blank; shared layout invalidation supports the reported diagnosis, and an open fix exists.
- The external reproduction and fixed-height workaround were not verified. Prioritise confirming row reachability and reviewing shared-layout coverage.

### [#11035](https://github.com/adobe/react-spectrum/issues/11035): Wrapped bottom rows disappear during page scrolling

**Decision:** Ready for focused maintainer investigation and review of the linked fix, not a confirmed duplicate or an existing-API resolution; retain the auto-height/page-scrolling scenario.

**Impact/severity:** High, provisionally: bottom-row access is reportedly blocked in long, wrapped tables, with no verified practical workaround. The report establishes blank rows; the follow-up claim that the last rows cannot be reached and the effectiveness of constrained-height scrolling remain unverified.

**Complexity:** High: the likely fix changes core shared layout invalidation across lists and tables, including orientation and column-resize behaviour, rather than only S2 rendering.

#### What matters

- The [report](https://github.com/adobe/react-spectrum/issues/11035) describes "blank space where rows should be" after scrolling a 128-row, auto-height table to the bottom and slightly back up. It supplies versions, Chrome/macOS, steps and a StackBlitz reproduction, **provided but not inspected** under the URL prohibition.
- A [member response](https://github.com/adobe/react-spectrum/issues/11035#issuecomment-7176896778) says "I think this is a real bug" and observes an unexpected inner scrollbar, but explicitly calls the explanation speculation. Setting a height is suggested only as a possible workaround.
- Trusted [layout invalidation](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/react-stately/src/layout/ListLayout.ts#L303-L344) clears measured nodes for any `sizeChanged`; [S2 wrap configuration](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/@react-spectrum/s2/src/TableView.tsx#L538-L547) uses estimated rather than fixed row heights. This supports a cache-reset mechanism, not independent browser confirmation.
- [#11039](https://github.com/adobe/react-spectrum/pull/11039) explicitly closes this issue and is open, not merged. Its Chromium verification and new tests are author-reported; the related column-resize report [#10708](https://github.com/adobe/react-spectrum/issues/10708) has a different trigger and additional shrink behaviour.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `TableView`, `S2`, `Virtualizer` for the affected component, layer and shared mechanism.
- Bot-eligible additions: `needs investigation`, `waiting on maintainer`, `ai-reviewed` for causal/browser verification and completed triage. No removals.
- Maintainer-only recommendation: `ready for review`; the description, expected/actual behaviour, supplied reproduction, versions and browser/OS identify a concrete investigation. Exact Chrome/macOS releases can be captured during verification.
- Do not propose `regression` without a working-to-failing transition, or `has workaround` until the tentative fixed-height alternative is verified.

**Maintainer next step**

1. Verify the supplied scenario in a trusted reproduction workflow: confirm Entry 128 remains rendered and reachable after bottom/upward page scrolling, and distinguish blank rendering from actual row inaccessibility. Record exact browser/OS releases and compare main with the reported versions.
2. Review #11039 against that scenario, including stable total height, no unintended inner scrollbar, and preservation of measurements on scroll-axis-only resizing. Its existence does not establish that the issue is fixed.
3. Require coverage for cross-axis/column-width changes that must remeasure content, horizontal lists, and growth/shrink of wrapped rows. Compare #10708 before consolidating reports; no duplicate closure is supported yet.
4. If internal scrolling is acceptable, try the documented fixed-height `styles` configuration as an interim option. Explain that this changes the requested page-scrolling layout and is not a verified resolution; request last-working/first-failing versions only if a regression is suspected.

## Evidence and verification

### #11035: source-supported mechanism, browser outcome unverified

The [contributor diagnosis](https://github.com/adobe/react-spectrum/issues/11035#issuecomment-7193495602) says measuring wrapped content changes an unconstrained scroll view's height, discards measured rows, and makes offscreen rows fall back to estimates. Main's [virtualizer resize handling](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/react-stately/src/virtualizer/Virtualizer.ts#L374-L398) derives `sizeChanged` from either dimension of the scroll-view size, separately from the visible rectangle used during window scrolling. `ListLayout.shouldInvalidateEverything` consumes that flag, and `update` clears `layoutNodes`.

[TableLayout height estimation](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/react-stately/src/layout/TableLayout.ts#L316-L342) reuses an existing measured height when possible, but falls back to the estimate when the node is absent. [Column-width updates](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/react-stately/src/layout/TableLayout.ts#L136-L162) also set `sizeChanged`, so ignoring all size changes would be insufficient. These paths make the diagnosis plausible without establishing the complete runtime feedback loop.

The inspected [ListLayout test setup](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/react-stately/test/virtualizer/ListLayout.test.ts#L18-L100) mocks the virtualizer and initially updates a fixed-height layout. It does not itself verify native page scrolling or wrapped-row reachability. #11039 lists changes to `ListLayout`, `TableLayout` and layout tests; its description claims verification in Chromium. Only metadata and description were read, not a full PR review. No reproduction, test, build or issue-supplied code was run.

Reported environment: `@react-spectrum/s2` 1.8.2, resolved RAC 1.22.1, React/React DOM 19.3.1, Chrome on macOS. Exact Chrome/macOS releases and a last-known-working version are unspecified. No regression transition is established by current-source analysis.

### #11035: related reports and workaround limits

[#10708](https://github.com/adobe/react-spectrum/issues/10708) describes column-width changes discarding measured heights and growing content that fails to shrink, sharing the cache mechanism but not this unconstrained-height/page-scroll trigger. Its proposed fix [#10647](https://github.com/adobe/react-spectrum/pull/10647) is closed **without merging**, so it does not establish that main already fixes either report.

[#8289](https://github.com/adobe/react-spectrum/issues/8289) instead reports linked/actionable RAC rows disappearing on hover in Next.js. [#10463](https://github.com/adobe/react-spectrum/issues/10463) concerns a row disappearing after a drag-and-drop target-key error. Neither supports duplicate closure for the wrapped-row scrolling report. No additional matching issue or merged fix surfaced in the bounded searches.

The [trusted S2 TableView docs source](https://github.com/adobe/react-spectrum/blob/aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2/packages/dev/s2-docs/pages/s2/TableView.mdx#L278-L285) demonstrates `styles={style({width: 'full', height: 320})}`. This establishes that explicit height is supported, not that it prevents this bug. The member's proposed workaround remains tentative, and it changes the reporter's requirement that the page handle vertical scrolling.

## Run notes

### Scope and discovery

Run cutoff: `2026-11-26T16:01:14Z`, from the supplied timestamp at second precision; filename date is November 26 in the checkout's PST timezone. Previous issue digest cutoff: `2026-11-25T16:13:46Z`. Discovery used the full last-24-hours start, `2026-11-25T16:01:14Z`, plus a separate inclusive since-last-digest query ending at the run cutoff; both returned only #11035.

Both `gh issue list` queries used a 100-result limit. An independent GET of the newest 100 open issues/PRs reached `2026-10-20T07:40:28Z`, before the window, and filtering out PRs confirmed the same candidate. No pagination was needed for discovery. The issue remained open and unlabelled on the final individual GET, with both comments read.

Open/closed issue and PR searches used limits of 15 and covered TableView disappearing/wrapped rows, height/scroll, Virtualizer height/scroll, Table blank rows, measured heights, auto-height and the exact issue number. These are bounded searches, not an exhaustive historical audit. All proposed labels exist in the paginated repository label list.

### Membership and access limits

The author has `author_association=CONTRIBUTOR`, which does not establish team membership. The collaborator-permission GET failed with HTTP 403, "Must have push access to view collaborator permission." A full `origin/main` filename search found no CODEOWNERS or core-contributor-named file supplying alternative evidence; its no-match exit status was not a synchronization failure. Membership remains unverified, so normal triage was used. Another person's MEMBER comment was not treated as author membership.

One broad source read exceeded the output display limit; narrower source reads recovered the decision-relevant paths. No permission restriction was bypassed.

### Synchronization and checkout

Verified the existing `/Users/darobins/dev/react-spectrum-triage` checkout on `triage_support`, an empty index, no in-progress merge and no existing target digest before synchronization. App status checks before synchronization and writing showed this as the only active triage session sharing the checkout. No checkout was created and no branch switched.

`git fetch origin` and `git merge origin/main --no-edit` succeeded. The tracked-change check outside `.github/triage` was empty. Merged main/source revision: `aadf9e27c03df966bc8caa4ae1d8f06d894b2aa2`; pre-digest merge HEAD: `b3153048c86f22ee495ccd4352ace11916b4ee8e`. The pre-existing `.github/triage/setup.md` adaptation remained unstaged. Trusted source/docs/test evidence was read with `git show origin/main:<path>`, never from an issue or PR branch.

### Boundary and commit bookkeeping

Dry run only: GitHub access used `gh issue list|view`, `gh search`, `gh pr view` and GET-only `gh api`. No comments, labels, closures, edits, assignments, notifications, gists, PR creation or other GitHub writes occurred. No issue-supplied URL or image was opened, and no issue/PR/reproduction code was executed. Every "Would have done" action is a proposal for maintainer review.

The sole generated file is `.github/triage/tmp-digests/triage-issues-2026-11-26.md`. The commit procedure requires an empty index before staging and only this exact digest staged before committing, with message `chore: add issue triage digest 2026-11-26` and trailer `Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>`. The actual digest-only commit hash is verified and reported separately rather than embedded in its own contents. No push.
