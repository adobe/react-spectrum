# tsdiff Specification

This specification defines the observable behavior, contracts, schemas, invariants, and known limitations of `tsdiff`, a TypeScript public API extractor and differ for workspaces of publish-ready packages.

## 1. Purpose and Scope

`tsdiff` compares the public TypeScript type surface of two snapshots of a package workspace—such as published npm packages against a local branch, or two git revisions—and produces human-readable, CI Markdown, or JSON API change reports.

### System Boundaries

- **Input boundary:** `tsdiff` operates strictly on publish-ready package layouts containing built TypeScript declaration files (`.d.ts`, `.d.mts`, `.d.cts`) and `package.json` manifests.
- **No build orchestration:** `tsdiff` does not compile TypeScript source (`.ts`/`.tsx`), run workspace build scripts, or install target repository dependencies during local extraction.
- **Published baseline acquisition:** Only the `get-published-api` command contacts the npm registry and installs published tarballs into an isolated workspace directory to produce a baseline snapshot.
- **Symmetric extraction:** Local branches, historical git checkouts, and installed published packages all pass through the same declaration resolution, extraction, snapshot, and diffing pipeline.

## 2. Architecture and Pipeline

`tsdiff` is organized into six functional subsystems that form a linear pipeline from workspace inputs to diff reports:

```text
  Workspace / Published Tarballs
                │
                ▼
  ┌──────────────────────────────────┐
  │ 1. Config & Workspace Discovery  │  Load tsdiff.json; enumerate packages
  └──────────────────────────────────┘
                │
                ▼
  ┌──────────────────────────────────┐
  │ 2. Declaration Resolution & TS   │  Resolve .d.ts graph; interpret TS types
  └──────────────────────────────────┘
                │
                ▼
  ┌──────────────────────────────────┐
  │ 3. Extraction & Snapshot         │  Normalize, assign stable IDs, audit
  │                                  │  health/coverage, write api.json trees
  └──────────────────────────────────┘
                │  (base tree + branch tree)
                ▼
  ┌──────────────────────────────────┐
  │ 4. Rebuilding & Rendering        │  Filter visibility, inline component props,
  │                                  │  render canonical declaration text
  └──────────────────────────────────┘
                │
                ▼
  ┌──────────────────────────────────┐
  │ 5. Diffing & Reporting           │  Pair declarations, classify changes,
  │                                  │  collapse propagation, format output
  └──────────────────────────────────┘

  Orchestrated by: 6. CLI & Commands
```

## 3. Cross-Cutting Invariants

1. **Determinism:** Given identical declaration files, manifests, and configuration, extraction, canonical rendering, and diff reporting produce identical output regardless of filesystem traversal order, parallel execution scheduling, or source member ordering (except where order is semantically meaningful, such as function parameters, overloads, type parameters, tuples, and intersections).
2. **Checkout independence:** Snapshot identifiers are scoped to package names and package-relative paths rather than absolute filesystem locations so snapshots extracted from different directories, worktrees, or npm installs compare cleanly.
3. **Stream separation:** Primary command outputs (reports, JSON, dumped APIs) are written to stdout; progress notes, warnings, verbose diagnostics, and timing breakdowns are written to stderr so machine-readable stdout is never corrupted.
4. **Fail-loud defaults:** Syntax errors in declarations, missing declared type entries, duplicate package names, extractor mismatches across compared snapshots, excessive `any` degradation, and unsafe output directory targets fail by default unless explicitly overridden by opt-in flags.
5. **Extractor compatibility:** Snapshots record an extractor stamp (`schema` and extractor revision) so `compare` rejects comparisons between incompatible extractor versions rather than reporting extractor drift as API changes.

## 4. Module Specifications

Each subsystem is specified in its own document:

| Module | Specification | Scope |
| --- | --- | --- |
| Configuration & Workspaces | [config-and-workspaces.md](config-and-workspaces.md) | Config schema, discovery, defaults, workspace enumeration, exclusion globs, `pinnedPeers` |
| Declaration Resolution & TS Semantics | [declaration-resolution.md](declaration-resolution.md) | Package entry/subpath resolution, external boundaries, supported TypeScript declaration constructs, known limitations |
| Extraction & Snapshot | [extraction-and-snapshot.md](extraction-and-snapshot.md) | Snapshot layout, `api.json` schema, link identity, component normalization, stamps, extraction health, export coverage |
| Rebuilding & Rendering | [rendering.md](rendering.md) | Visibility filtering, referenced type collection, prop inlining, canonical type and declaration formatting |
| Diffing & Reporting | [diffing-and-reporting.md](diffing-and-reporting.md) | Package and declaration pairing, impact graph, breaking/additive classification, propagation collapsing, text/CI/JSON formats |
| CLI & Commands | [cli-and-commands.md](cli-and-commands.md) | Subcommands, flags, exit/error contracts, published package acquisition, diagnostic commands |
