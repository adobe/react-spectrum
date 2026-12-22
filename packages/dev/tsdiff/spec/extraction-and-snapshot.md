# Extraction and Snapshot Specification

This document specifies the extraction pipeline output layout, the `api.json` snapshot format, stable link identity, React component normalization, extractor compatibility stamps, and extraction health / export coverage checks.

## 1. Output Layout and Directory Safety

Extraction commands (`get-local-api`, `get-published-api`) write one snapshot tree rooted at `--output`:

```text
<output>/
  <package-name>/
    package.json          # {"name": "<package-name>", "private": <bool>}
    dist/
      api.json            # Extracted API snapshot
```

Scoped package names (such as `@scope/pkg`) create nested `<output>/@scope/pkg/...` directories.

### Output Replacement and Safety Invariants

- Each extraction run replaces the entire `--output` directory cleanly so stale packages from prior runs cannot linger.
- Before removing any existing `--output` directory, `tsdiff` verifies that `--output` is neither a protected directory nor an ancestor of one. Protected directories include `$HOME`, the current working directory, the repository root, and (for `get-published-api`) the install directory. Matching is verified by filesystem identity (canonical paths and device/inode identity where supported), refusing deletion with an error if violated.

### Package Inclusion and Failure Semantics

- Packages with no root declarations (neither `exports` nor legacy type fields yield a declaration entry) are skipped without error.
- Packages whose manifest declares a types entry that is missing on disk fail extraction for that package.
- For `get-local-api`, if no discovered package has a built declaration entry on disk, the command fails with an error (guarding against running against an unbuilt repository).
- Per-package extraction errors abort the run unless `--allow-failures` (or `allowFailures: true` in config) is enabled, in which case failures are summarized on stderr and successful packages are still written.

## 2. Snapshot Schema (`api.json`)

An `api.json` file is a JSON object with four top-level fields:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `exports` | `Record<string, TypeNode>` | yes | Public exports of the package keyed by exported name. |
| `links` | `Record<string, TypeNode>` | yes | Linked declarations referenced by `exports` or other `links`, keyed by stable link ID. |
| `fullIds` | `Record<string, string>` | no | Maps shortened link IDs (`<pkg>:<Name>`) to their full path-qualified IDs (`<pkg>:<rel-path>:<Name>`) for cross-snapshot pairing. |
| `meta` | `Meta` | no | Extractor version stamp, health metrics, and dropped export audit (omitted in `dump-api` and legacy snapshots). |

### Supported `TypeNode` Kinds

Every node carries a `"type"` discriminator tag. The supported node kinds are:

- **Primitives and literals:** `any`, `null`, `undefined`, `void`, `unknown`, `never`, `this`, `symbol`, `boolean`, `string`, `number` (with optional literal `value`).
- **Composite types:** `union`, `intersection`, `array`, `tuple`, `object`, `application`, `typeParameter`, `conditional`, `indexedAccess`, `typeOperator`, `mapped`, `template`.
- **References:** `identifier`, `link`, `reference`.
- **Declarations and members:** `interface`, `component`, `function`, `alias`, `enum`, `property`, `method`, `parameter`.

Additional node conventions:

- Mapped type modifiers (`readonly`, `optional`) accept `true` / `"+"` (add modifier), `"-"` (remove modifier), or `false` / `null` / absent (unchanged).
- Property and method nodes may carry `"static": true`, `"readonly": true`, `"abstract": true`, `"optional": true`, `"access"`, `"default"`, and (for index signatures) `"indexType"`.
- Enum nodes carry `"const": boolean` and ordered `members` (`name`, optional `value`, optional `description`, optional `access`).

### Forward-Compatible Fallback (`Unsupported`)

If an `api.json` file contains an object whose `"type"` tag is missing or not in the supported set of kinds, deserialization preserves it as an `Unsupported` node (recording the unknown tag and raw JSON) rather than failing the entire snapshot. A malformed node with a *known* `"type"` tag still fails deserialization.

## 3. Stable Link Identity

Link IDs in `api.json` must be independent of absolute checkout paths so snapshots extracted from different machines, worktrees, or temporary npm installs compare without spurious renames.

### Stabilization Rules

1. **Owning package lookup:** For each declaration's source file path, walk upward to find the nearest `package.json` containing a non-empty string `name` field (ignoring nameless stub manifests such as `{"type": "module"}`).
2. **Relative path normalization:** Compute the file's path relative to that package directory using forward slashes and stripping one known TypeScript/declaration extension (`.d.ts`, `.d.mts`, `.d.cts`, `.tsx`, `.ts`, `.mts`, `.cts`).
3. **Full ID:** `<package-name>:<rel-path-without-ext>:<DeclarationName>`.
4. **Short ID and collision disambiguation:**
   - If only one declaration in the snapshot shares `(package-name, DeclarationName)`, its link ID is shortened to `<package-name>:<DeclarationName>`, and `fullIds` records `<short-id> -> <full-id>`.
   - If multiple declarations share `(package-name, DeclarationName)` across different files in the same package, every colliding declaration keeps its full ID `<package-name>:<rel-path-without-ext>:<DeclarationName>`.
5. Every `link` node and `links` map key is rewritten consistently using the stabilized IDs.

## 4. Component Normalization

Exported React components are normalized into `component` nodes (with `props`, optional `ref`, `typeParameters`, `description`, and `access`) when they match either of two shapes:

1. **`ForwardRefExoticComponent` shape:**
   An exported value whose type is a type application of `ForwardRefExoticComponent` with exactly one type argument `T`:
   - If `T` is a top-level intersection containing `RefAttributes<R>`, `R` becomes the component's `ref` type and the remaining intersection members become `props` (or `unknown` if `RefAttributes<R>` was the only member).
   - Otherwise, `T` becomes `props` with no `ref`.
   - Export access metadata (such as `@deprecated`) is preserved.
2. **Function component shape:**
   An exported function declaration (or link to one) that:
   - Has a name whose first character—after stripping a leading `UNSTABLE_` or `unstable_` prefix—is an uppercase ASCII letter.
   - Takes at most one parameter (the parameter's type becomes `props`; zero parameters yields no props).
   - Has a return type that is `ReactElement`, `ReactNode`, `ReactPortal`, or `JSX.Element` (optionally unioned with `null` and/or `undefined`), `any`, or omitted.

Functions not matching these criteria remain ordinary `function` nodes.

## 5. Extractor Stamps (`meta`)

Each snapshot produced by `get-local-api` or `get-published-api` records a `meta` object:

```json
{
  "schema": 2,
  "tsDoc": "<extractor-revision>",
  "health": {
    "exports": 12,
    "anyExports": 0,
    "unsupported": {},
    "syntaxMarkers": 0
  },
  "droppedExports": []
}
```

- `schema`: Integer schema/format version incremented whenever extraction semantics or snapshot structure changes for the same input.
- `tsDoc`: Revision identifier of the declaration extractor.
- `health`: Extraction health counts for this snapshot (`syntaxMarkers` may be omitted when `0`).
- `droppedExports`: List of `{ "name": "<export>", "reason": "<reason>" }` entries for exports present in declarations but missing or opaque in the snapshot.

### Compatibility Verification in `compare`

When comparing two snapshot trees, `compare` inspects the stamps of every `api.json` actually read on each side:

- **Match:** All read files across both trees carry the exact same `(schema, tsDoc)` stamp. Comparison proceeds silently.
- **Unstamped:** Neither tree contains extractor stamps (for example, legacy snapshots). Comparison proceeds with a stderr note warning that extractor differences cannot be ruled out.
- **Mismatch:** Trees carry differing stamps, or one tree is stamped while the other is unstamped, or a single tree mixes stamps. `compare` fails with an error listing each side's stamps unless `--allow-extractor-mismatch` is passed, in which case it emits a warning on stderr and continues.

## 6. Extraction Health and Export Coverage

### Health Metrics

For each extracted package snapshot, `tsdiff` computes:

- `exports`: Total number of top-level entries in `exports`.
- `anyExports`: Number of top-level exports whose type degraded directly to `any`.
- `unsupported`: Map of unknown node kind → occurrence count across the snapshot.
- `syntaxMarkers`: Count of undecoded internal syntax markers remaining anywhere in the snapshot.

**Failure threshold:** If `exports > 0` and `anyExports / exports > max_any_ratio` (default `0.5`, configurable via `--max-any-ratio`), extraction fails for that package (honoring `--allow-failures`).

### Export Coverage Audit

Independently of the primary extractor, `tsdiff` inspects each package's declaration files to enumerate the export names declared by TypeScript and compares them against the snapshot's `exports`. Any export that is missing from `exports`, or present only as an opaque/incomplete fallback caused by an unsupported construct, is recorded in `meta.droppedExports` with a reason code:

- `enum`
- `namespace`
- `exportStarAs`
- `namespaceImport`
- `exportEquals`
- `exportDefaultName`
- `implicitExport`
- `other`

By default, dropped exports emit warnings on stderr during extraction. Passing `--deny-dropped-exports` turns any dropped export into an extraction failure.

### Health Regressions in `compare`

When `compare` runs in text or CI Markdown mode (not `--json`), it compares base and branch health for each non-filtered package and reports regressions in a leading `### Extraction health` section whenever the branch worsens on any of:

- Increased `anyExports` count.
- Increased count for any `unsupported` node kind.
- Increased `syntaxMarkers` count.
- Newly dropped export names present in branch `meta.droppedExports` that were not dropped in base (where both sides carry coverage data, or a newly added package has dropped exports).

Health regressions appear at the very top of the report—even when no API diff is detected—so CI comment truncation preserves them.
