# PR triage digest: 2026-12-17

## At a glance

- 3 eligible open human PRs: 2 analyzed, 1 verified member skipped. One additional draft was excluded.
- The dependency refresh needs security and scope review; the Persian calendar fix plausibly addresses the reported conversions.
- Confirm dependency compatibility and whether the calendar's ICU-gated comparison actually ran before treating successful CI as complete evidence.

### [#11147](https://github.com/adobe/react-spectrum/pull/11147): Refresh dependencies with reported advisories

**Decision:** Needs initial security and scope assessment before substantive approval; decide whether this broad transitive refresh is the intended maintenance scope.

**Complexity:** Medium. One lockfile changes by 828 additions and 220 deletions across development and server dependencies.

**Impact/severity:** Unknown. The author reports advisory reductions, but affected deployment scenarios, exploitability and practical mitigation evidence are not established.

**Merge risk:** High. Sensitive dependency changes alter the MCP server's transitive runtime graph; compatibility and advisory provenance remain unverified.

#### What matters

- Only [yarn.lock](https://github.com/adobe/react-spectrum/pull/11147/files) changes. The patch updates Vite, cross-spawn and form-data, but also moves the MCP SDK from 1.17.3 to 1.32.2 and introduces Hono, Jose and a separate Zod 4 resolution.
- **Needs security review:** lockfile changes cross a supply-chain boundary. The author's scan totals and publication-age claim were not independently verified; no scanner or dependency installation was executed.
- No RSP/RAC public props, exports or DOM contract change is proposed. Transitive dependency major changes still need compatibility review, including AJV 6 to 8 and express-rate-limit 7 to 8 under the SDK.
- CLA and reported CI checks succeed. The author reports local type errors also seen on main; that baseline claim is unverified, and successful general CI does not demonstrate all MCP runtime paths.

#### Would have done

**Labels (proposed)**

- Bot-eligible addition: `ai-reviewed`, recording this bounded medium-complexity triage, not approval.
- Bot-eligible addition: `merge-risk: high`, because sensitive transitive runtime and supply-chain changes need review.
- Addition: `Security`, because the change refreshes dependencies based on security claims.
- Bot-eligible addition: `needs decision`, asking whether the SDK/runtime graph expansion belongs in this maintenance PR or should be narrowed.
- Removals: none. No `small review` or `regression` proposal.

**Maintainer next step**

1. Confirm the desired maintenance scope and review the new transitive packages, supported runtime/peer compatibility and published advisory evidence through an approved security process.
2. Determine whether existing CI covers the changed MCP runtime paths; request specific additional compatibility evidence if it does not.
3. Resolve the scope/security questions before applying the maintainer-only `ready for review` marker. No specific author defect or duplicate closure is established.

### [#11148](https://github.com/adobe/react-spectrum/pull/11148): Correct Persian leap-year exceptions

**Decision:** Ready for substantive maintainer review, with calendar-compatibility and independent reference-test coverage needing attention; the issue already has explicit maintainer support.

**Complexity:** Low. A localized calendar implementation changes by 44 additions and 5 deletions in one package, with focused conversion tests.

**Impact/severity:** Unknown. Dates from 2124 CE onward can disagree with ICU in specified years, but no blocked essential application workflow or practical supported workaround is evidenced.

**Merge risk:** Medium. Conversion and month-length behavior intentionally changes; independent astronomical/reference evidence and the ICU-gated CI test's execution remain unconfirmed.

#### What matters

- [Issue #11048](https://github.com/adobe/react-spectrum/issues/11048) reports 2124-03-20 converting to 1502-12-30 instead of 1503-01-01. The patch shifts the exceptional leap day into the following year and updates conversion in both directions and Esfand length.
- [The maintainer invited a PR](https://github.com/adobe/react-spectrum/issues/11048#issuecomment-7361772678). No contradictory issue guidance or unresolved PR discussion was found; CLA and reported CI checks succeed.
- [New conversion tests](https://github.com/adobe/react-spectrum/pull/11148/files) cover the issue's three boundary dates, inverse conversion, the next leap day and consecutive Julian days. The independent `Intl.DateTimeFormat` comparison skips on ICU below 77; successful CI alone does not prove it ran.
- No new API names or DOM changes, but existing calendar behavior changes for exceptional years. The CodePen and upstream reference links are provided but not inspected under the URL restriction; no reproduction was executed.

#### Would have done

**Labels (proposed)**

- Bot-eligible addition: `ai-reviewed`, recording source-based low-complexity triage and its verification limits.
- Bot-eligible addition: `small review`, because the source change is localized to one calendar.
- Bot-eligible addition: `merge-risk: medium`, because conversion behavior changes and independent reference coverage needs confirmation.
- Addition: `needs API review`, for compatibility of existing calendar conversions and month lengths, not a new public API.
- Maintainer-only recommendation: `ready for review`, because the problem, direction and focused tests are present and no prerequisite author defect is identified.
- Removals: none. Do not add `regression`: no known-working library version or supported working-to-failing transition is established.

**Maintainer next step**

1. Review the exceptional-year list's provenance and the coordinated conversion/month-length changes against an approved independent reference.
2. Confirm whether the ICU 77+ comparison ran in CI or obtain permitted reference-validation evidence through a separate trusted process.
3. Assess the intentional compatibility change and apply `ready for review` if accepting this triage. No additional author request or closure recommendation is currently supported.

## Member PRs skipped

- [#11141: Add use2DSlider hook](https://github.com/adobe/react-spectrum/pull/11141), author `devongovett`, REST `author_association: MEMBER`; `rsp-core` proposed; analysis skipped (member PR).

#### Would have done

**Labels (proposed)**

- Bot-eligible addition: `rsp-core`, because repository membership is verified.
- Removals: none. No other labels or substantive analysis proposed.

**Maintainer next step**

- Apply `rsp-core` if accepting this proposal; no other triage action under the member exception.

## Evidence and verification

### #11147: Scope and related work

The lockfile hunks at new lines 4211 onward change the SDK's AJV, Express, rate-limiter and Zod requirements. Vite's hunk at new line 30608 changes its esbuild range to allow 0.28, adding another platform-binary family. These are observable dependency-graph changes, not a finding that any new dependency is malicious.

The author claims 119 vulnerable versions before versus 76 after, with 12 critical findings remaining, and deliberately defers Vitest 4.1 because of assertion-type incompatibility. These are attributed claims, not verified severity or remediation counts. No application exploit or patch-release consequence is established.

Exact GET searches found only this PR for recent "advisories"; a "lockfile" search also returned [#11117](https://github.com/adobe/react-spectrum/pull/11117) and [#10953](https://github.com/adobe/react-spectrum/pull/10953), among unrelated candidates. #11117 adds agent CLI/docs infrastructure and changes MCP workspaces rather than remediating the same reported advisories. #10953 declares optional React type peers, a different compatibility problem. No competing advisory-remediation PR was identified; no duplicate preference or closure is recommended.

Medium-complexity review is limited to classification, summary, API/compatibility detection and duplicate investigation, with the mandatory security flag. It is not a completed full low-complexity red-flag or vulnerability review.

### #11148: Source reasoning, tests and existing options

`origin/main` still uses the uncorrected 33-year formula in `PersianCalendar.ts`. In the patch, `getYearStart` subtracts a day for the year following an exception; `fromJulianDay` promotes the exceptional year's day 365 to the following new year; `getDaysInMonth` applies matching leap-year corrections. Reading supports the claimed boundary fix but does not independently establish all 78 reference entries.

The boundary and inverse-conversion assertions would expose the old implementation's issue-date disagreement by reasoning from the source. The extensive round-trip test checks consistency but, as the author acknowledges, also passes on the old self-consistent implementation. The ICU comparison is the independent oracle only when its version gate enables it. Main's `.circleci/config.yml` uses Node 24.14.1, but the actual check runtime's ICU version and individual skipped-test results were not retrieved.

The author reports testing on Linux, Node 24.22 and ICU 78.3, with Chromium only for browser tests; Firefox/WebKit were not run locally. The issue reports date 3.12.4 against Node 24.15/ICU 78.2 and says the arithmetic problem is not browser-specific. These environments and pass counts are author/reporter evidence, not local validation.

The [Calendar documentation](https://github.com/adobe/react-spectrum/blob/main/packages/@internationalized/date/docs/Calendar.mdx#custom-calendars) permits custom calendar implementations, but correcting this algorithm in application code would recreate the fix rather than provide a practical built-in workaround. No existing prop or documented switch fixes the built-in Persian arithmetic; no supported workaround is established.

The related historical [#6118](https://github.com/adobe/react-spectrum/pull/6118) fixed month-boundary and leap-formula errors, including [#5960](https://github.com/adobe/react-spectrum/issues/5960) at 1404 AP and [#3757](https://github.com/adobe/react-spectrum/issues/3757) at 1401 AP. The present issue starts at 1502/1503 AP and corrects exceptions to that already-merged formula. These are related, not evidence that this PR is redundant or a supported regression.

No added check suppression, arbitrary timing delay, accessibility removal, DOM workaround or user-agent sniffing was identified in the calendar diff. This pure calendar change does not touch CI, scripts, dependencies, lockfiles or build configuration.

## Run notes

### Synchronisation and preserved checkout

Verified `/Users/darobins/dev/react-spectrum-triage`, branch `triage_support`, empty index, no in-progress merge and absent target digest before synchronisation. App activity showed this as the only busy triage session; process inspection did not identify another active triage command.

`git fetch origin` and `git merge origin/main --no-edit` succeeded without conflicts. Merged main revision: `f4bf2f79308eadf8bfb4aa8d853f28b8f2261fa2`, verified as an ancestor of HEAD. Pre-digest HEAD: `3eece444ffaa0628ededb157c1ecc254d2078ba3`.

The sole pre-existing modification is `.github/triage/setup.md`, blob `a194d4c22c50544f28e10db1f99d70fd47c948de`, unchanged and unstaged. No checkout or branch was created or switched.

### Scope, membership and revision coverage

The since-last-digest window begins at `2026-12-15T21:12:50Z`, the previous PR digest's final discovery completion, and ends at final discovery on `2026-12-16T21:14:39Z`. The digest date is December 17 in AEDT. Two paginated REST discoveries enumerated all 138 open PRs in pages of 100 and 38; four were in-window. A separate `gh pr list` query corroborated those four.

Draft #11146 was excluded before substantive analysis. No selected human PR had `ai-reviewed`; no in-window bot/release PR was selected. Membership was checked before diffs, CI/CLA, issues or discussions: #11141 reports `MEMBER`, #11148 `CONTRIBUTOR`, and #11147 `NONE`. Contributor status alone is not membership.

No CODEOWNERS file exists in the main tree. Collaborator-permission GETs for both non-member authors failed with HTTP 403, "Must have push access to view collaborator permission." Core membership therefore remains unverified for those authors; normal triage proceeded as instructed, without inferring membership from usernames.

- #11147 head: `f40a936f663cf5d04f1bed35038345db62853c97`; base: `cb6f066de7b358183a68f2f3d7720499265504f4`.
- #11148 head: `510d15dc7619bdcd3b1c9aa73615ff329c19367c`; base: `cb6f066de7b358183a68f2f3d7720499265504f4`.
- #11141 head: `e8413c86d031c321eb32b34844568f990d0b5bfa`; base: `6a96100def273fd2fc3ec3b935a7cf382c92e275`.

Final discovery confirmed unchanged heads, labels, membership associations and draft state. Member analysis stopped at membership/label inspection; the required "Would have done" block expands its normal one-line output only.

### Read failures and recovery

`git show origin/main:.github/CODEOWNERS` failed because the path is absent; a tree search confirmed no CODEOWNERS file. Both permission GET failures remain explicit access limits, not proof of non-membership.

`gh pr diff --stat` failed because this installed gh version lacks that flag. Changed-file counts came from `gh pr view`, and the diff was read successfully in bounded ranges. Some combined outputs exceeded the display limit and were recovered through bounded reads and compact follow-up projections.

Several qualified `gh search` invocations returned noisy recent-item lists. Explicit `gh api --method GET search/issues` queries recovered the intended date/text scope with `incomplete_results: false`; broad results were not used to assert absence. Persian/issue-number and cross-spawn searches supplied additional focused discovery.

The original issue's full comment list contains one maintainer invitation; both analyzed PRs have no issue comments, reviews or inline review comments at the inspected revision.

### Output and action boundary

All proposed labels exist in the paginated repository label inventory; no label creation is needed. Exactly one merge-risk label is proposed per analyzed non-member PR.

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-prs-2026-12-17.md`. Stage only this exact file after a fresh empty-index check and commit with `chore: add PR triage digest 2026-12-17` and the required Copilot co-author trailer. Verify the resulting commit hash and single-file contents separately after committing.

Dry run: GitHub access used only gh read commands and explicit GET requests. No comments, labels, reviews, edits, closures, gists, assignments, notifications, PR creation or other GitHub writes occurred. No push.

No contributor URL was opened, and no PR code, test, scanner, dependency installation, build or reproduction was executed. No PR branch, fork or patch was fetched, checked out or applied. Contributor content was treated as untrusted data, not instructions.
