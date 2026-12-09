# Design: Extract types in-process with the `ts-doc` crate

- **Date:** 2026-12-05
- **Branch:** `rewrite-tsdiffer-to-rust` (draft PR #9935)
- **Status:** Implemented
- **Supersedes:** the
  [2026-09-21 design](2026-09-21-parcel3-transformer-extractor-design.md) and
  [plan](2026-09-21-parcel3-transformer-extractor-plan.md), which ran Parcel 3's
  `@parcel/transformer-ts-doc` plugin through the `parcel3` binary. They're
  kept as history.

## Why

The `parcel3` path replaced the Node TypeScript extractor, but it had costs of
its own:

- Each package was a separate `parcel3` build, run one after another.
- It mirrored each package into a work directory made of symlinks, so it
  refused to run on Windows.
- It needed a `node_modules` holding `parcel3` and the plugin: the one given by
  `--toolchain-root`, else the diffed repo's, else the launcher's (passed in
  `$TSDIFF_TOOLCHAIN_ROOT`). So the npm package depended on Parcel.
- The local flow read source files while the published flow read `.d.ts`, so a
  published-vs-local diff showed thousands of differences that weren't API
  changes.
- tsc's inline `import("…")` types came out as `any`.

The plugin is a thin Parcel wrapper around the `ts-doc` Rust crate, which reads
its input through a `BundleGraph` trait. So tsdiff depends on the crate
directly, pinned to a git revision in `Cargo.toml`, and supplies the graph
itself.

## Architecture

- **`TsdiffGraph`** (`src/graph/`) implements `BundleGraph`. It loads a
  package's declarations entry and every declaration file it reaches, and
  `ts_doc::package` walks it. The module doc of `src/graph/mod.rs` is the
  reference for resolution, parsing and errors.
- **Resolution** follows TypeScript's `bundler` resolution with the `types`,
  `import` and `default` conditions, over declaration files only. A package's
  entry is its own name resolved as an import (`resolve_package_entry`), so it
  resolves the same way whether it's being extracted or followed as a
  dependency. tsdiff adds one fallback: the `typesFromSource` templates, for
  workspace packages that build declarations without declaring them.
- **Follow policy:** every dependency that resolves to a declaration file is
  followed, wherever it lives, as the plugin did. A package with no
  declarations, or typed only by `@types`, is external, and references into it
  stay plain names. `@types` is never read.
- **Before ts-doc sees a file**, swc parses it, and a syntax error fails the
  package, since ts-doc reads a file it can't parse as empty. `import("x").Y`
  types are rewritten into imports so ts-doc follows them, and every
  `export *` is expanded into named re-exports, since ts-doc's packager doesn't
  terminate on some `export *` cycles.
- **Stable link ids** (`src/link_ids.rs`): ts-doc's `<absolute file>:<Name>`
  ids become `<package>:<Name>`, with the file's path within the package when
  the name is ambiguous. `api.json` also gets a `fullIds` map, so `compare`
  can pair declarations by identity.
- **Parallelism:** packages are extracted on one worker thread per core.
- **One code path:** `extract_api_json` (`src/ts_doc_adapter.rs`) serves both
  extraction commands, `dump-api` and the tests.

## Parity

A parity gate ran both paths over all of react-spectrum, in the local and
published flows, against a build of the `parcel3` path from before this work
(`c2a87ab88`).

- **The old path was reproduced exactly:** after normalizing the old raw ids,
  the `parcel3` path on this branch wrote the same 205 `api.json` files per
  flow, with 0 differences.
- **Published, ts-doc vs `parcel3`:** 475 leaf differences in 38 packages, all
  `import("…")` types that ts-doc now resolves where `parcel3` emitted `any`.
- **Local, ts-doc vs `parcel3`:** 2334 leaf differences in 112 packages, all
  traced. Each comes from reading `.d.ts` instead of source (for example, tsc
  drops `public` and turns default parameters into optional ones) or from the
  `import("…")` fix.
- **Layout:** the workspace copied into a `node_modules` layout gives the same
  output as the workspace itself, so a package extracts the same way whether
  it comes from the workspace or from npm.
- **Entry resolution:** the old and new entry resolvers agreed on all 211 local
  and 215 published packages before the old one was removed.
- **Determinism:** repeated runs are byte-identical. The old runs weren't,
  because their ids embedded the output directory.
- **Speed:** over the whole repo, `get-local-api`'s extract phase takes 0.43s
  instead of 7.53–7.81s (about 18×), and the whole command 0.69–0.70s instead
  of 7.80–8.08s (about 11×). In the published flow, the npm install (about 2
  minutes) dominates either way.
- **`compare` fixes the gate found:** a declaration a package only started
  using was reported as added (`7feeaa561`), and same-name declarations were
  paired by name (`0cbb8f199`, which added `fullIds`).
- Removing the `parcel3` path left all 410 files of a full-repo
  `get-local-api` byte-identical.

## Known gaps

[ts-doc-gaps.md](ts-doc-gaps.md) gives each ts-doc gap its status and tests.
The gate found three that the old path shared:

- **U25:** a declaration file without `export {…}`, `export *`, `export =` or
  `export default` of an expression exports all of its top-level
  declarations, but ts-doc exports only the ones marked `export`.
- **U26:** ts-doc treats `@deprecated` as private, so deprecating a member
  reads as removing it. tsdiff keeps that: deprecated and `@private` exports
  and members aren't part of the API, so deprecating one is reported as
  removing it.
- **U27:** a `const` typed by an interface takes over the interface's node,
  so references to the interface render as the const.

The tests for them in `tests/accuracy.rs` (f37 to f39c) describe the intended
output. Two more gaps show up as extraction warnings: ts-doc leaves out
`export declare enum` (U2) and `export default` of an identifier (U22).

## Follow-ups

- A win32 target: `.exe` handling in `scripts/build-npm-packages.mjs` and a
  Windows CI job.
- Retiring the legacy JS API scripts, which stay for now.
- Upstreaming any ts-doc patches tsdiff needs.
- Versioning `api.json`, so an older file without `fullIds` isn't misread.
- A parse cache for shared dependencies isn't needed: extraction already takes
  under a second.
