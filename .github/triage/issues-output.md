# Issue triage output guide

Use this guide **after** locking in readiness, recommended handling, issue type,
`waiting on author`, and optional evidence-gate status under
`.github/triage/issues.md`.

## 5. Write the triage comment

Write a short, self-contained maintainer handoff in plain English (~80–140
words). Put each section in its own paragraph separated by a blank line—never
collapse the comment into one paragraph (omit optional paragraphs that do not
apply):

```markdown
AI-generated triage for maintainer review; not a maintainer decision.

**<Readiness>** (<likely area>). **Recommended handling:** <recommendation>.

<1–3 sentences: concise policy reason and decisive attributed evidence.>

**Possible duplicate:** <optional — only if pre-fetched candidate open issues include a clearly close match not already addressed as a duplicate or linked in the thread; cite 1–2 closest matches as `#NUMBER` and frame as unconfirmed for maintainer review.>

**Unresolved decision:** <optional — only if readiness is not Needs author information and the issue itself leaves a decision-changing question open.>

**Next action:** <one specific maintainer decision, action, or focused author request.>
```

### Summary and attribution rules
- Start every comment with the AI attribution shown above, even when a generated
  footer is also present. Frame recommended handling as an automated
  recommendation for maintainer review—never a maintainer decision, team
  commitment, closure, or contribution promise. "Likely area" is enough; do not
  assert ownership or add routing disclaimers.
- Give a handling-specific policy reason and only the attributed evidence needed
  to confirm or override the recommendation—do not re-narrate the bug mechanism.
  For **Team investment candidate**, connect active-package scope to concrete
  user impact rather than merely restating the error.
- Keep decision-changing context inside the 1–3 sentences: preserve impact
  bounds and caveats (affected date ranges, locales, environments,
  preconditions, or unchanged end-to-end timing); do not assume an uncommon
  locale or setup affects few users; never summarize a production issue as
  test- or Playwright-only; preserve reported Adobe/partner-team or
  design-driver context (even when readiness is **Needs author information**);
  and when space permits (keeping the 1–3 sentence limit first), note key
  related issue/PR links as attributed claims.
- Attribute proposed causes and fixes to the reporter, write "no practical
  workaround is evident in the report" rather than claiming none exists, and
  when support evidence is `unresolved`, never write `"broken existing
  interaction"`, `"valid bug"`, `"supported input path"`, or `"supported
  interaction"`.
- If the report suggests severe accessibility or data-loss impact, flag it for
  prompt maintainer review without spending extra reads to verify severity.
- Include `**Possible duplicate:**` only when
  `/tmp/gh-aw/agent/candidate-duplicates.json` includes at least one open issue
  that clearly describes the same bug or request (not merely the same component)
  and is not already cited in the issue body or discussion. Cite 1–2 of the
  closest matches by `#NUMBER` only (never copy candidate titles, URLs, or text
  verbatim into the comment or digest), frame each as an unconfirmed search
  match for maintainer review, and never claim it is a confirmed duplicate or
  let it override readiness or recommended handling. Omit the line completely
  when Step 3 already handled duplication from the thread, when no candidate is
  a close match, or when the lookup was unavailable.

### `Unresolved decision:` and `Next action:`
- When readiness is **Needs author information**, omit `Unresolved decision:`
  (put downstream design questions in the digest instead) and address the author
  directly in `Next action:` ("Please share..." / "Please provide..."):
  - Acknowledge what the author already shared or explained (inline code, ZIP,
    GitHub repo, why they could not create a StackBlitz, or a template request).
  - Tailor the request to their setup rather than listing every repro format
    (e.g., ask to move pasted files or a ZIP into StackBlitz/CodeSandbox/CodePen
    rather than asking for a docs/Storybook repro for a custom app; for local
    Playwright/CLI harnesses, ask for a minimal online sandbox showing the core
    behavior rather than porting the harness; do not ask for a docs example they
    already could not find—offer a starter template or standalone sandbox).
  - Frame a missing reproduction as strongly encouraged so a maintainer can run
    it directly and help the issue get attention faster—not as "review is
    blocked". Never say a maintainer may waive the request, cite "the policy",
    or note that inline code "has not been inspected". State the request once in
    `Next action:` rather than repeating it in the summary.
- On ready issues, prioritize the reporter's actual question. If the reporter
  asks for approach agreement or offers a PR (and handling is not **Not
  planned**), preserve that offer as a maintainer decision naming the constraint
  to preserve (e.g., "Decide whether to invite the reporter's offered PR...")
  without promising acceptance. Do not invite a PR on **Not planned** or when
  the reporter did not offer one. Never invent unmentioned browsers/scenarios,
  filler test plans, or implementation plans; omit `Next action:` when readiness
  and recommended handling alone are sufficient.

### Pre-publish consistency and hygiene
- Verify consistency: if readiness is not **Needs author information** and Step
  2 does not apply, any `unresolved` evidence gate or open scope question
  ("should this behavior/path be supported at all?") requires **Maintainer
  decision needed** (keep `Unresolved decision:` and `Next action:` distinct, or
  omit `Next action:` if redundant).
- Do not repeat issue-type or label metadata, announce label actions or
  inactivity, narrate policy rules, append routine inspection bookkeeping, or
  mention/link to the digest, artifacts, or Actions run. Leave the generated
  footer unchanged.

## 6. Write the digest

Follow the workflow's report path and 350-word limit with three sections:
- **Decision:** readiness, `waiting on author` status (already present, planned
  for request, or not needed—planned does not mean applied), recommended
  handling, policy reason, next action (if any), unresolved decision or material
  caveat (if any), classification rationale (including skipped update for
  uncertainty), and any coverage/access gaps (whether they forced **Assessment
  incomplete** or left the recommendation unchanged).
  Record `ai-triaged` and `maintainer review needed` as already present or
  planned for request; neither means maintainer approval or successful execution.
- **Evidence / blocking gaps:** minimal issue/comment citations, attributed
  claims, and the blocking gap if present. Whenever `issues-evidence-gate.md`
  applied (`support_evidence` is set to any of the four outcomes), you **must**
  include all three literal labels verbatim:
  - `Observed behavior: ...`
  - `Expected behavior: ...`
  - `Support evidence: <established | confirmed unimplemented (in scope) | explicitly excluded | unresolved> — <citation or exact gap>`
  Omit empty categories.
- **Run notes:** selected issue link, discussion pages read and omitted
  coverage, candidate-duplicate lookup status (and any `#NUMBER`s surfaced or
  why none were close matches), source/docs lookup status, and repro inspection
  status. For a lookup, include the question, source SHA, inspected coverage,
  and any ref difference.
