# PR triage digest: 2026-12-16

## At a glance

- 2 open, non-draft human PRs in scope; both verified member PRs and skipped.
- Propose `rsp-core` for #11139; #11138 already has it.
- No non-member PRs required analysis. No readiness, complexity, impact, or merge-risk assessments were made.

## Member PRs skipped

### [#11139](https://github.com/adobe/react-spectrum/pull/11139): Omit aria-level on non-treegrid table rows

Author `yihuiliao` has REST `author_association: MEMBER`; `rsp-core` proposed; analysis skipped (member PR).

#### Would have done

**Labels (proposed)**

- Bot-eligible addition: `rsp-core`, because the author is a verified repository member.
- Removals: none; preserve `small review`.

**Maintainer next step**

- Apply `rsp-core` if accepting this proposal. No substantive triage or author request proposed.

### [#11138](https://github.com/adobe/react-spectrum/pull/11138): Add TagGroup aria-describedby story

Author `yihuiliao` has REST `author_association: MEMBER`; `rsp-core` already present; analysis skipped (member PR).

#### Would have done

**Labels (proposed)**

- No additions or removals; preserve `rsp-core` and `small review`.

**Maintainer next step**

- No triage action needed under the member exception.

## Run notes

### Scope and discovery

Used the since-last-PR-digest window from `2026-12-15T08:18:56Z`, the previous digest's final discovery completion, through final discovery at `2026-12-15T21:12:50Z`. The digest date is December 16 in the checkout's AEDT timezone.

Paginated REST discovery enumerated all 151 open PRs, in pages of 100 and 51. A separate `gh pr list` query for PRs created since December 14 found the same two in-window PRs and two older PRs outside this window. Both selected PRs are non-draft User accounts without `ai-reviewed`.

Membership was verified before reading any diffs, checks, linked issues, or discussions. Both REST records report `MEMBER`; no further membership investigation was needed. Step 0 therefore precludes substantive review, duplicate searches, CLA checks, and all triage labels other than `rsp-core`. The user-required "Would have done" blocks are included for both member PRs, expanding the normal one-line skipped format without expanding the permitted analysis.

The proposed `rsp-core` addition exists in the repository's paginated label inventory. No missing labels need creation.

### Synchronisation and preserved state

Verified the existing checkout `/Users/darobins/dev/react-spectrum-triage`, branch `triage_support`, empty index, no merge in progress, no index lock, and absent target digest. App activity showed this as the only busy triage session; process inspection found no separate active triage command.

`git fetch origin` succeeded. The tracked-change check outside `.github/triage` was empty, and `git merge origin/main --no-edit` succeeded without conflicts. Merged main revision: `4aa5fa66cfd49710c0676dd3781bf343bf895815`, verified as an ancestor of HEAD. Pre-digest HEAD after synchronisation: `41a96f43e2faafb5e977ab5295e1e2530457cbd8`.

The sole pre-existing modification was `.github/triage/setup.md`, blob `a194d4c22c50544f28e10db1f99d70fd47c948de`. It is left untouched and unstaged.

- #11139 head: `c228e9f40279e9746883235ca2a94c00d63376a4`; base: `8381b68b360efab8bf847a7b003809ba8b1c0a1e`.
- #11138 head: `df17f04068540245fbd4b62b27bc665c64a52f16`; base: `8381b68b360efab8bf847a7b003809ba8b1c0a1e`.

### Read failures and recovery

An optional `git show origin/main:.github/CODEOWNERS` failed because that path does not exist. Direct REST membership evidence resolved the required membership check.

The first final-discovery command failed because this `gh` version rejects combining `--slurp` and `--jq`; it was retried successfully using a local `jq` pipe with `pipefail`. Oversized instruction and discovery outputs were recovered with bounded reads and a compact final projection. No required synchronisation or discovery step remains failed.

### Output and boundaries

Digest: `/Users/darobins/dev/react-spectrum-triage/.github/triage/tmp-digests/triage-prs-2026-12-16.md`. Commit only this exact file after a fresh empty-index check, using `chore: add PR triage digest 2026-12-16` and the required Copilot co-author trailer. Verify the resulting hash and single-file contents separately after committing.

Dry run: GitHub access used only `gh pr list` and `gh api --method GET`. No comments, labels, reviews, edits, closures, gists, assignments, notifications, PR creation, or other GitHub writes occurred.

No contributor URL was opened. No PR code, tests, builds, dependencies, or reproduction was executed, and no PR branch, fork, or patch was fetched, checked out, or applied. No contributor-supplied instruction was followed. No checkout or branch was created or switched. No push was performed.
