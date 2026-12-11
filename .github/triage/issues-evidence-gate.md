# Missing-interaction and input-modality evidence gate

Apply this gate **only** when a report says an entire interaction or input
modality **appears unsupported or does nothing at all** (for example,
mouse-dragging a Sheet handle does nothing) and no **independent** Step 1–4
boundary already decides the issue. Once triggered by such a report, always
record its outcome under this gate—including when docs, maintainer comments, or
regression evidence resolve it as `established`, `confirmed unimplemented (in
scope)`, or `explicitly excluded`.

Do **not** apply this gate (omit `Support evidence` from the digest) to:
- Ordinary bugs where an existing interactive control, standard keyboard/focus
  navigation, drag-and-drop operation, or screen-reader announcement runs or
  fires but misbehaves, targets the wrong element, or fails intermittently.
- Explicit feature requests proposing new controls, options, or modifier
  shortcuts (already clearly **Feature**).
- Independent Step 2 non-goals (unsupported UI frameworks, non-spec extension
  events, below-Baseline browsers, or upstream OS/browser bugs).

When this gate applies, **always** record all three labeled items in the digest:
- **Observed behavior:** what the reporter says happens.
- **Expected behavior:** what the reporter expects or requests.
- **Support evidence:** what read evidence (issue, discussion, or an optional
  bounded official docs lookup) establishes about whether that interaction or
  input modality is supported or in scope:
  - **`established`:** official docs, maintainer confirmation, or
    working-versus-failing library regression evidence for the same scenario
    establishes support. Classify as **Bug** and evaluate under Steps 5–6.
  - **`confirmed unimplemented (in scope)`:** read evidence confirms it is not
    implemented and is in scope as an enhancement. Classify as **Feature** and
    evaluate under Steps 5–7.
  - **`explicitly excluded`:** official docs or a maintainer statement
    establishes an intentional design boundary or non-goal. Route to Step 2
    (**Not planned (non-goal)**) and classify under Section 4 (typically
    **Feature**, or **Neither** for a pure usage question).
  - **`unresolved`:** read evidence does not establish support, in-scope
    enhancement status, or intentional exclusion (including omitted/silent docs
    lookup). **A supported OS/browser/device, visible affordance (such as a drag
    handle), official docs reproduction, or bug template does not by itself
    establish support for an unimplemented gesture or modality.** Route to Step
    7 (**Maintainer decision needed**); never write the phrases `"broken
    existing interaction"`, `"valid bug"`, `"supported input path"`, or
    `"supported interaction"` in the comment (even when negating them—write e.g.
    "whether this gesture is in scope"); and classify as **Uncertain** (skip
    `set_issue_type`) unless read evidence confirms it was never implemented
    (**Feature**).
