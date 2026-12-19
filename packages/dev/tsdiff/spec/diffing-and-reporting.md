# Diffing and Reporting Specification

This document specifies how `tsdiff` pairs packages and declarations between a base and branch snapshot tree, classifies changes as breaking or additive, computes dependency propagation, applies noise-reduction display rules, and renders text, CI Markdown, and JSON reports.

## 1. Package Pairing

Given a `base` snapshot directory and a `branch` snapshot directory:

1. Discover every `<package>/dist/api.json` under each directory.
2. Read the adjacent `<package>/package.json` to obtain `name` (required string) and `private` (optional boolean, default `false`).
3. If any manifest lacks a readable string `name`, or if two `api.json` files within the same directory declare the same package `name`, comparison fails with an error.
4. Pair packages across `base` and `branch` by `name`:
   - Present in both → **Modified** candidate.
   - Present only in `base` → **Removed** package (paired against an empty branch API; every export shows as removed).
   - Present only in `branch` and `private: false` → **Added** package (paired against an empty base API; every export shows as added).
   - Present only in `branch` and `private: true` → ignored (private unpublished packages are not reported as new public packages).
5. Pairs are ordered lexicographically by package name.

## 2. Declaration Pairing and Workspace-Wide Suppression

Before diffing any individual package, `tsdiff` rebuilds every discovered package pair (including packages later excluded by `--package`) so cross-package declaration lookup remains accurate.

### 2.1 Exports

Within a package, base and branch exports are paired by their exported display name (`<ExportName>`).

- Export present on both sides with identical formatted text → unchanged (omitted).
- Export present on both sides with differing formatted text → `Modified` entry with qualified name `<package>:<ExportName>`.
- Export only in branch → `Added` entry.
- Export only in base → `Removed` entry.

### 2.2 Referenced Declarations

Non-exported referenced declarations are paired across base and branch using a two-stage strategy to stay resilient to file moves and link-ID disambiguation shifts:

1. **Exact full-ID match:** Match base and branch referenced declarations whose full IDs (from `fullIds` or their own link ID) are identical.
2. **Fallback pairing by `(package, DeclarationName)`:** For unmatched referenced declarations sharing the same owning package and declaration name:
   - First pair entries whose rendered declaration text is uniquely identical on both sides (suppressing pure file moves).
   - If exactly one unmatched base entry and one unmatched branch entry remain for that `(package, DeclarationName)`, pair them as a modified declaration.

### 2.3 One-Sided Referenced Suppression

A referenced declaration that appears on only one side of a package (added or removed as a dependency of an export) is suppressed when that declaration already exists unchanged—or as a public export—on the other side across the compared workspace. This prevents an import refactor in package A from falsely reporting an unchanged type in package B as newly added or removed.

## 3. Dependency and Impact Graph

For each changed declaration (export or referenced) within a package:

- `changedBy`: Sorted list of link IDs of other changed declarations (transitively reachable through dependency edges) that this declaration depends on.
- `affects`: Sorted list of qualified names (`<package>:<ExportName>`) of changed exports within the package that transitively depend on this declaration.

## 4. Change Classification (`Breaking` vs `Additive`)

Every changed declaration is classified as either `Breaking` or `Additive`:

| Status / Construct | Classified as `Additive` iff... | Otherwise |
| --- | --- | --- |
| Added export / declaration | Always `Additive` | — |
| Removed export / declaration | Never | `Breaking` |
| Modified `Interface` | Type parameters and `extends` are identical; every base property is unchanged; every added property is optional (`?`) | `Breaking` |
| Modified `Enum` | `const` modifier is unchanged; every base member is present with identical value | `Breaking` |
| Modified `Function` | Type parameters and return type are identical; base parameters form an identical prefix; any appended parameters are optional (`?`) | `Breaking` |
| Modified `Overloads` | Every base overload signature is still present in branch | `Breaking` |
| Modified single-entry alias/value or cross-kind change | Never | `Breaking` |

## 5. Line-Level Diffing and Context Rules

Each changed declaration produces a line-level diff of its canonical formatted text:

- **Context lines:**
  - Unordered constructs (`Interface`, `Enum`) retain `display.contextLines` unchanged lines around each change.
  - Positional constructs (`Function`, `Overloads`) always retain `max(display.contextLines, 2)` context lines so parameter position remains legible.
- **Anchors and elision:** The first line (declaration header) and last line (closing `}`) are always kept; each contiguous omitted run of unchanged lines collapses to a single `   ...` line.
- **Formatting modes:**
  - **Interactive text:** `+` lines highlighted green, `-` lines highlighted red (ANSI colors when enabled), context lines prefixed with a single space.
  - **CI Markdown (`--ci`):** Plain `+`/`-`/` ` lines wrapped in a fenced ` ```diff ` block (no ANSI escapes).
  - **JSON (`--json`):** Plain uncolored `+`/`-`/` ` lines without Markdown fences or ANSI escapes.

## 6. Display Transformations and Noise Reduction

In text and CI Markdown output, `display` configuration controls how entries are grouped, collapsed, ordered, and folded:

### 6.1 New and Removed Packages

- When `display.newPackages == "summary"`, packages that exist only on branch (`Added`) or only on base (`Removed`) are lifted out of individual package sections into compact `### Removed packages` and `### New packages` sections listing their exported names alphabetically (wrapped in `<details>` in CI mode).
- When `display.newPackages == "full"`, every export of an added or removed package renders as a full diff under `### <package>`.

### 6.2 Cross-Package Referenced Deduplication

Referenced entries sharing the same `(link ID, diff text)` across multiple packages are merged into a single entry combining `changedBy`, `affects` (grouped by package), worst-case severity (`Breaking` overrides `Additive`), and status (`Modified` overrides `Added`/`Removed`).

When `display.collapsePropagated == true`:
- Any referenced entry whose `(link ID, ANSI-stripped diff)` matches a changed export entry in the report is merged into that export entry's dependents list rather than repeated under `### Referenced types`.

### 6.3 Propagation Collapsing and Residual Diffing

When `display.collapsePropagated == true`, entries are processed in ascending order of `changedBy.len()` (exports before referenced types, tie-broken lexicographically), making collapsing deterministic and safe in the presence of dependency cycles:

- Only entries whose own diff is actually visible in the report can absorb downstream propagations (for example, omitted external referenced types—or external referenced types rendered only as summaries in non-CI text mode—cannot absorb downstream changes).
- For each `Modified` entry that has at least one kept ancestor in `changedBy`, its changed lines are grouped by member key (so a modified member `- prop: A` / `+ prop: B` is evaluated as an atomic unit) and compared against the union of deleted/added lines already shown by its kept ancestors:
  - **Pure propagation:** Every changed member group is already present in kept ancestors. The entry is collapsed (omitted from its package section) and counted toward its package's propagated count; its changed lines remain eligible to absorb further downstream entries.
  - **Partial propagation** (unordered constructs without header changes): Some member groups are inherited and others are local. Only the residual local lines are rendered (with `   ...` elision), and the entry's `Breaking`/`Additive` classification is recomputed from the residual lines alone (additive iff every residual line is an added optional interface member or added enum member).
  - **Independent (or positional/header change):** The full diff is retained unchanged.
- Packages whose every changed export collapsed into upstream causes are omitted as individual package sections and reported in the `### Summary` line as **Propagated only**.

### 6.4 External Referenced Types

A referenced entry is **external** if the package prefix of its link ID (`<pkg>` before the first `:`) is not one of the packages in the compared workspace:

- `externalReferenced == "omit"`: External referenced entries are omitted.
- `externalReferenced == "full"`: External referenced entries are included alongside internal entries in `### Referenced types`.
- `externalReferenced == "summary"`: External referenced entries are placed in a separate `### External referenced types` section grouped by owning package—rendered as collapsible `<details>` blocks containing the inner entries in CI mode, or one-line per-package summaries in text mode.

### 6.5 Ordering, Badges, and CI Folding

- When `display.summary == true`:
  - Packages with breaking changes appear before additive-only packages (lexicographically within each group).
  - Within each package section and `### Referenced types`, `Breaking` entries appear before `Additive` entries (lexicographically by name within each group).
  - Entry headings receive badges: `(removed)` for removed entries, `(added)` for added entries, `(breaking)` for breaking modifications, and no badge for additive modifications.
- When CI mode (`--ci`) is active and `display.maxLinesPerEntry > 0`:
  - Any diff block whose non-fence line count exceeds `display.maxLinesPerEntry` is wrapped in `<details><summary>Show diff (N lines: +A/-R)</summary> ... </details>`.

## 7. Filtering (`--package`, `--interface`)

- `--package <substring>`: Keeps only packages whose package name contains `<substring>` (substring match). Unmatched packages are still rebuilt beforehand so cross-package referenced type suppression stays accurate.
- `--interface <name>` (alias `--interface-filter`): Keeps only diff entries whose short declaration name (the segment after the last `:`) equals `<name>` exactly.

## 8. Output Formats

### 8.1 Text and CI Markdown Report

Sections are emitted in fixed order, omitting any empty section:

1. `### Extraction health` (present whenever health regressions or newly dropped exports exist, even when no API diff is detected).
2. `### Summary` (when `display.summary == true`): bullet lines summarizing removed packages, breaking packages, additive packages, propagated-only packages, new packages, and internal/external referenced type counts.
3. `### Removed packages` (when `newPackages == "summary"` and non-empty).
4. `### <package-name>` (one section per active package with visible changed exports).
5. `### New packages` (when `newPackages == "summary"` and non-empty).
6. `### Referenced types` (internal referenced entries, plus external entries when `externalReferenced == "full"`).
7. `### External referenced types` (when `externalReferenced == "summary"` and non-empty).

Each content section (3–7) ends with a horizontal rule (`-----------------------------------`). Each entry has the layout:

```markdown
#### <name> [(badge)]
[changed by:
 - <upstream-id>
]
<diff block>
[it changed (N exports in M packages):
 - <pkg>: <ExportA>, <ExportB>   (or <details><ul><li>...</li></ul></details> in CI)
]
```

**No-changes contract:**
- When no API changes and no health regressions exist:
  - In CI mode (`--ci`): stdout is completely empty (`""`), which CI scripts rely on to detect "no API changes".
  - In interactive text mode: stdout prints `No API changes detected.\n` (or `No API files found to compare.\n` when zero package pairs are discovered).
- If health regressions exist without API changes, only `### Extraction health` is emitted (in CI mode) or followed by `No API changes detected.\n` (in interactive text mode).

### 8.2 JSON Output (`--json`)

When `--json` is passed (taking precedence over `--ci`), stdout emits a pretty-printed JSON array of changed declaration objects (even when empty: `[]`). Health regressions are omitted from `--json` output, and entries are emitted per package without cross-package merging or display collapsing:

```json
[
  {
    "package": "@scope/pkg",
    "kind": "export",
    "name": "@scope/pkg:ButtonProps",
    "changedBy": ["@scope/shared:PressEvent"],
    "affects": [],
    "diff": " ButtonProps {\n+  size?: 'S' | 'M'\n }"
  }
]
```

| Field | Type | Description |
| --- | --- | --- |
| `package` | `string` | Package name where this diff occurred. |
| `kind` | `"export" \| "referenced"` | Whether the declaration is a public export or a non-exported referenced type. |
| `name` | `string` | `<package>:<ExportName>` for exports, or the stabilized link ID for referenced types. |
| `changedBy` | `string[]` | Upstream changed link IDs affecting this declaration. |
| `affects` | `string[]` | Downstream changed export names within this package affected by this declaration. |
| `diff` | `string` | Plain-text line diff (no ANSI escapes, no Markdown fences). |
