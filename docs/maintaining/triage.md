# Understanding triage decisions

**This guide is not policy.** The [workflow](../../.github/workflows/issue-triage.md#manual-issue-triage),
[issue policy](../../.github/triage/issues.md),
[support evidence gate](../../.github/triage/issues-evidence-gate.md), and
[output guide](../../.github/triage/issues-output.md) are authoritative.
This guide is for maintainers, not part of the bot's instructions.

## What triage does

Triage aims to reduce back-and-forth. **Ready for maintainer review** means enough
information for a useful review, not correctness, approval, acceptance, or a team
commitment. Issues get separate readiness, handling, and type decisions.
([Issue decisions](../../.github/triage/issues.md#3-decide-readiness-and-recommended-handling-in-strict-order))

This MVP handles one selected issue in `adobe/react-spectrum` per manual run.
A maintainer selects **Actions → Manual issue triage → Run workflow** and enters
an issue number. A deterministic pre-check validates the repository and issue
number and rejects pull requests before the agent starts. Automatic triggers and
PR triage are outside this MVP.
([Workflow](../../.github/workflows/issue-triage.md))

The bot has read limits. It does not run tests, inspect external demos, or
investigate issue root causes. Author claims are not verified findings.
([Workflow scope](../../.github/workflows/issue-triage.md#scope-and-access),
[read limits](../../.github/workflows/issue-triage.md#investigation-budget))

A manual run is not a preview: it can post one triage comment, set or clear the
issue type, and add `waiting on author` when author information is needed. It
also requests a short digest as a seven-day workflow artifact. There is no
separate human approval step before publication. The bot cannot close issues,
assign people, remove labels, or edit older comments; clearing `waiting on
author` remains manual.
([Allowed outputs](../../.github/workflows/issue-triage.md#completion))

## Issue flow

The key question is: *Would the team maintain a clean, well-tested PR for this
request?* Check these steps in order. **Ready** below means **Ready for
maintainer review**.
([Issue rules](../../.github/triage/issues.md#3-decide-readiness-and-recommended-handling-in-strict-order))

| Step | Decision |
| --- | --- |
| 1 | Possible security vulnerability: **Ready / Maintainer decision needed**. Recommend private reporting. Stop, even if otherwise out of scope. |
| 2 | Clear non-goal, unsupported UI setup, or upstream bug with no safe general fix: **Ready / Not planned (non-goal)**. Stop; do not invite a PR. |
| 3 | Read evidence establishes resolved or duplicate: **Ready / Maintainer decision needed**. Stop for human confirmation; no duplicate search. |
| 4 | Required detail missing: **Needs author information / Maintainer decision needed**. If unread material could contain it: **Assessment incomplete / Maintainer decision needed**. Stop either way. |
| Extra check | An entire interaction appears unsupported or does nothing: check support before Steps 5–7. Explicit exclusion goes to Step 2; unclear support goes to Step 7. |
| 5 | Active-package problem with high real-world impact/priority, no practical workaround evident, and no upstream cause indicated: **Ready / Team investment candidate**. Stop. Documented upcoming platform changes are exempt from the upstream-cause rule. |
| 6 | Other valid, maintainable work within scope: **Ready / Contribution-dependent**. Stop. Examples include lower-priority fixes, bugs with workarounds, and V3 bug fixes. |
| 7 | New API/access to internals with a concrete use case, artificial test with unclear real-world impact, or unclear policy/evidence: **Ready / Maintainer decision needed**. |

Steps 1–3 stop before reproduction/use-case requests. New public API and unclear
support or real-world reach of artificial tests cannot go to Steps 5–6.
A workaround must preserve behavior using supported app code, not a library
patch or disabled core behavior.
([Handling rules](../../.github/triage/issues.md#steps-57-prioritize-ready-in-scope-issues))

**Missing information differs from incomplete inspection.** Running-code,
interaction, development-warning, browser, and build/macro bugs need a sandbox
link or an official docs/Storybook example with steps. Pasted code, ZIPs,
clone-only repositories, and prose alone do not qualify. A sandbox link counts
unless reported broken; the bot need not inspect it. Features/API requests need
use-case context, not a reproduction. Static packaging/type bugs and docs/usage
questions need only relevant details. Upcoming platforms need an upstream
reference and minimal impact example/test. Clarify unclear expected behavior
first. Optional fields and omitted routine investigation do not block readiness.
([Readiness exceptions](../../.github/triage/issues.md#step-4-readiness-gate-only-when-steps-13-did-not-apply))

**Expected does not mean supported.** In the extra check, established support
means **Bug**; confirmed missing but in-scope support means **Feature**; explicit
exclusion means **Not planned**. A handle, supported browser, or silent docs
settles none of this. Unclear support needs a maintainer decision, with no type
change unless confirmed unimplemented (**Feature**). Ordinary misbehavior and
explicit feature proposals skip this check.
([Support evidence check](../../.github/triage/issues-evidence-gate.md))

Issue type is separate: **Bug** or **Feature** sets the type; **Neither** clears
it; uncertainty leaves it unchanged. A bug can still be out of scope.
([Classification](../../.github/triage/issues.md#4-classify-independently))