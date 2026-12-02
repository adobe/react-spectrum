# Issue triage digest: 2026-12-02

## At a glance

- 1 new open issue found and analysed; no label exclusions or verified team-author skips.
- #11072 has source-supported evidence of an incorrect Popover height cap in a scrolled, positioned portal container.
- Recommend maintainer review, not duplicate closure. Browser reproduction, task-blocking impact and regression status remain unverified.

### [#11072](https://github.com/adobe/react-spectrum/issues/11072): Scrolled portal container collapses Popover height

**Decision:** Ready for maintainer investigation: review the coordinate conversion in the shared height calculation and verify the supplied scenario before accepting a fix. The external reproduction is provided but not inspected under this run's security rules.

**Impact/severity:** Unknown. The report shows a calendar collapsing into a sliver in a host-page integration, but does not establish whether date selection becomes impossible or whether a practical supported recovery exists.

**Complexity:** Low provisionally: the evidence points to a localized arithmetic correction in one shared helper, without an API change. Viewport, custom-boundary and zoom cases still need coverage.

#### What matters

- The [report](https://github.com/adobe/react-spectrum/issues/11072) says the Popover's "position is correct; only `max-height` is wrong", reporting 167px instead of 745px after scrolling 578px. A further-scrolled DatePicker reportedly receives a zero height cap.
- [Main's height calculation](https://github.com/adobe/react-spectrum/blob/0621b6dddc9b9151ebbd809b3eb09b73cf26fb7c/packages/react-aria/src/overlays/calculatePosition.ts#L332-L375) transforms both top-bound candidates but only one bottom-bound candidate. Its viewport-bottom expression, `(visualViewport?.offsetTop ?? 0) + (visualViewport?.height ?? 0)`, lacks the container offset.
- The [closest related issue, #10639](https://github.com/adobe/react-spectrum/issues/10639), reports custom-boundary flipping and boundary overflow, rather than correct placement with a shrinking cap in a separate portal container. The reports share coordinate-space concerns, but a common fix is not established.
- Detailed steps, expected/actual measurements, package versions, Chrome/macOS and external repro links are supplied. The claimed introduction in [#9343](https://github.com/adobe/react-spectrum/pull/9343) is not supported: the same asymmetric expression exists in that merge's parent.

#### Would have done

**Labels (proposed)**

- Bot-eligible additions: `Popover`, `Overlay Positioning`, `RAC` for the affected component and shared hook path; `ai-reviewed` for completed automated triage.
- Maintainer-only recommendation: add `ready for review`, since the written steps and environment details are sufficient to start investigation without another author request.
- Removals: none. Do not propose `regression` without a working/failing transition, or `has workaround` for the reporter's internal package patch.

**Maintainer next step**

1. Reproduce the written positioned-container scenario in a safely reviewed browser setup. Compare equal on-screen trigger positions before and after page scrolling, including the reported collapse to zero.
2. Review consistent conversion of both viewport bounds into container coordinates. Cover positioned containers above/below the viewport origin, default portals, custom boundaries, upward/downward placement, missing `visualViewport`, and mobile keyboard/pinch zoom before accepting the small correction.
3. Coordinate overlapping height-bound work with [#10892](https://github.com/adobe/react-spectrum/pull/10892), without treating it as a fix for this report. Establish whether the collapsed calendar blocks pointer or keyboard date selection and whether a supported portal configuration works in the host integration before assigning severity.
4. If regression classification is needed, obtain a last-working version and compare it with the first failing version in the same layout. Do not close this as a duplicate based on the related reports alone.

## Evidence and verification

### #11072: source supports a coordinate mismatch, not an executed fix

In [the current container conversion](https://github.com/adobe/react-spectrum/blob/0621b6dddc9b9151ebbd809b3eb09b73cf26fb7c/packages/react-aria/src/overlays/calculatePosition.ts#L664-L727), a non-viewport containing block uses container-relative trigger coordinates. For a body/HTML boundary, `containerOffsetWithBoundary.top` comes from the negated container rectangle offset. The descendant check determines whether this offset reaches the height-bound calculation.

In `getMaxHeight`, the downward-growth branch subtracts `overlayTop` from the restrictive bottom bound. Leaving the viewport candidate untransformed can therefore reduce the available height when the container moves above the visible viewport through page scrolling. This supports the reported arithmetic mechanism by source inspection; it does not independently confirm browser geometry or validate the reporter's patch.

The [explicit max-height handling](https://github.com/adobe/react-spectrum/blob/0621b6dddc9b9151ebbd809b3eb09b73cf26fb7c/packages/react-aria/src/overlays/calculatePosition.ts#L530-L548) only lowers the computed cap when a smaller positive value is supplied. Increasing that prop is not an established remedy for an already-zero computed cap.

The [PortalProvider documentation](https://github.com/adobe/react-spectrum/blob/0621b6dddc9b9151ebbd809b3eb09b73cf26fb7c/packages/dev/s2-docs/pages/react-aria/PortalProvider.mdx) cautions that "Some portal locations may not work with styling, accessibility" and recommends root-level portals outside overflow/stacking contexts. The reporter already describes an integration-specific root container and positioned HTML; changing that arrangement is not a verified supported workaround. No style override, internal patch or timing workaround is recommended.

### #11072: related reports and regression evidence

[#10639](https://github.com/adobe/react-spectrum/issues/10639) says "the overlay no longer flips" and its height runs beyond a custom boundary. Its [positioned-body comment](https://github.com/adobe/react-spectrum/issues/10639#issuecomment-6295402047) also reports incorrect placement after flipping. Those differ materially from #11072's separate absolute container with correct placement.

[#6333](https://github.com/adobe/react-spectrum/issues/6333) concerns cross-axis displacement in a non-viewport boundary/container. [#4474](https://github.com/adobe/react-spectrum/issues/4474) asks to override viewport-constrained sizing. Neither establishes a duplicate of this shrinking-cap report.

The permitted files GET for [#10892](https://github.com/adobe/react-spectrum/pull/10892/files) shows a different correction: replacing the viewport origin measurement for upward Popovers above the iOS keyboard. Its bottom candidate still lacks the container transformation. The PR is related overlapping work, not an established resolution.

The merged [#9343](https://github.com/adobe/react-spectrum/pull/9343) is commit `0efd2d49f0b597b35c2ea46a7c5189c70da682d7`. Reading its parent's `packages/@react-aria/overlays/src/calculatePosition.ts:301-310` shows the same asymmetric top/bottom expressions already present. No last-known-working version is supplied, so neither the attributed introducing change nor a regression transition is verified.

### #11072: reproduction and coverage limits

Reported environment: `react-aria` 3.52.1, RAC 1.21.1, React 19 in the supplied repro, Chrome desktop and Chromium via Playwright on macOS. The reporter also attributes the same code to 3.53.1 and main. Only main and the historical source comparison above were independently inspected; other browser engines and pinch zoom are not established.

The GitHub and StackBlitz repro URLs in the report are **provided but not inspected**. No issue-supplied URL was opened and no repro code was executed. There are no issue comments.

The [existing calculation tests](https://github.com/adobe/react-spectrum/blob/0621b6dddc9b9151ebbd809b3eb09b73cf26fb7c/packages/react-aria/test/overlays/calculatePosition.test.ts#L156-L180) include positioned-provider geometry; the [placement matrix](https://github.com/adobe/react-spectrum/blob/0621b6dddc9b9151ebbd809b3eb09b73cf26fb7c/packages/react-aria/test/overlays/calculatePosition.test.ts#L366-L406) uses a fixed visual viewport. The inspected cases do not establish coverage of this body-boundary/positioned-portal/page-scroll combination. Source and tests were read only; no tests, builds or scripts were run.

## Run notes

### Scope and discovery

Cutoff: `2026-12-02T16:17:48Z`, the supplied run timestamp at second precision. The previous issue digest records `2026-12-01T16:13:23Z`; discovery covered creations since that cutoff through this run's cutoff. A separate last-24-hours query began at `2026-12-01T16:17:48Z`.

Both `gh issue list --state open` queries, each limited to 100, returned only #11072. A GET of recently updated open repository issues, with pull requests excluded, returned seven issues and independently confirmed the sole new creation. Older updated issues were not added to scope. There was no result truncation or label-based exclusion.

Open and closed issue/PR searches covered Popover max-height, portal scrolling, maxHeight, getMaxHeight, non-viewport containers, and references to #11072. The closest matches were read and compared above. A pre-write GET confirmed #11072 remained open and unlabeled, with zero comments and unchanged `updated_at: 2026-12-02T14:55:05Z`. No issue was skipped because of human handling or a linked PR.

### Membership and labels

Author `escobar5` has `author_association: NONE`. The collaborator-permission GET returned HTTP 403, "Must have push access to view collaborator permission." A tracked-path search on main under `.github`, `docs` and root `CODEOWNERS` found no codeowner or maintainer/core-contributor list. Membership is unverified, not disproved; normal triage followed. No verified team-author skip was established.

All proposed labels exist in the paginated repository label inventory. No new label is proposed.

### Synchronization and operational failures

Verified `/Users/darobins/dev/react-spectrum-triage`, branch `triage_support`, an empty index, no merge/index lock and no existing target digest. App status checks before synchronization and writing showed only this run active in the shared triage checkout. Process working-directory checks found no other triage runtime. No checkout was created and no branch was switched.

The initial `git fetch origin` stalled in SSH and was stopped before the chained merge or GitHub reads ran. A retry of `git fetch origin` with non-interactive SSH and connection/keepalive timeouts succeeded. With no tracked changes outside `.github/triage`, `git merge origin/main --no-edit` succeeded without conflicts.

Merged main/source revision: `0621b6dddc9b9151ebbd809b3eb09b73cf26fb7c`, verified as an ancestor of pre-digest HEAD `b6afd08736be92fa18c8cedc5224a68ea27ceaf8`. All current-source findings use that main revision, not issue-supplied code.

Other read limitations: attempts to compare the triage instruction files with `origin/main` failed because these branch-specific files do not exist on main; the local instruction files remained unchanged. An initial historical-patch text filter found no matching hunk; reading the trusted main-history parent supplied the relevant comparison. Some broad command output exceeded the display limit; narrower reads recovered the candidate list and material source evidence. No required investigation step remains blocked beyond the membership and external-reproduction restrictions stated above.

Dry run: all GitHub access used allowed `gh issue list|view`, `gh pr view`, `gh search` and explicitly GET-only `gh api`. No comments, labels, closures, edits, assignments, gists, PRs or other GitHub writes. No issue-supplied code, linked branch, reproduction, tests or scripts were fetched into or executed in the checkout.

### Commit bookkeeping

The sole generated file is `.github/triage/tmp-digests/triage-issues-2026-12-02.md`. The local `.github/triage/setup.md` adaptation remains unstaged. The commit procedure rechecks the empty index, stages only that exact digest, verifies the staged path, and commits with message `chore: add issue triage digest 2026-12-02` and trailer `Co-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>`. The actual hash and digest-only commit contents are verified after committing and reported separately. No push.
