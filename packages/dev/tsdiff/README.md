# tsdiff

TypeScript API comparison tool for JS/TS monorepos. Point `--repo-root` at any
TypeScript workspace and it discovers that repo's packages and package manager
on its own, extracts every package's public type surface, and diffs two
snapshots of it. Types are extracted from each package's `.d.ts` files by the
`ts-doc` crate, the Rust extractor behind Parcel's `@parcel/transformer-ts-doc`
plugin, which is compiled into the binary.

tsdiff never installs or builds the repo it reads. It extracts either from the
published npm packages or from a checkout whose declarations were built ahead of
time, so build first and then point tsdiff at the result.

It was built for [react-spectrum](https://github.com/adobe/react-spectrum) —
where it replaces the Node.js scripts (`buildPublishedAPI.js`,
`buildBranchAPI.js`, `compareAPIs.js`) — and still lives in that monorepo, but
it has no dependency on it.

## Install

```sh
npm install --save-dev tsdiff
npx tsdiff inspect --repo-root .
```

The npm package is a small Node launcher with no dependencies. The Rust binary,
extractor included, ships as a per-platform `optionalDependency`
(`tsdiff-darwin-arm64`, `tsdiff-linux-x64`, `tsdiff-linux-x64-musl`, …) and the
launcher runs the one that matches the host. tsdiff needs no Parcel or
TypeScript install.

There is no Windows binary yet (see [Releasing](#releasing)).

## Architecture

```
┌─────────────────────┐     ┌───────────────────────┐
│  get-published-api  │     │    get-local-api      │
│                     │     │                       │
│  npm registry HTTP  │     │  reads local build    │
│  → npm install      │     │  .d.ts files          │
│  → ts-doc           │     │  → ts-doc             │
│  → dist/base-api/   │     │  → dist/branch-api/   │
└────────┬────────────┘     └───────────┬───────────┘
         │                              │
         └──────────┐    ┌──────────────┘
                    ▼    ▼
              ┌─────────────────┐
              │     compare     │
              │                 │
              │  reads api.json │
              │  rebuilds types │
              │  diffs output   │
              └─────────────────┘
```

**Key difference from the old scripts:** type extraction reads the built `.d.ts` files in-process with the `ts-doc` crate instead of requiring a full Parcel build of the source. This makes the published-API path dramatically faster since the `.d.ts` files already exist in the npm package.

## Prerequisites

- **Built declarations**, for `get-local-api`. tsdiff never builds the repo; it
  reads the `.d.ts` files a build left behind.
- **npm**, only for `get-published-api`, which installs the published tarballs.
- **Rust 1.86+**, only to build the CLI from source. That's the crate's
  `rust-version` and the version CI builds it with.
- **Node 18+**, only to run the npm launcher.

Extraction itself starts no Node, TypeScript or Parcel process.

## Build from source

```sh
cargo build --release
```

The binary is at `target/release/tsdiff`, and CI runs it from there. The npm
launcher falls back to this build when no platform package is installed.

## Pointing it at a repo

The tool derives everything it needs from the target repo, so the zero-config
path usually just works:

| What | Where it comes from |
| --- | --- |
| Workspace packages | `package.json#workspaces`, then `pnpm-workspace.yaml`, then `packages/*` + `packages/*/*`, then the repo root itself |
| Package manager | the lockfile (`yarn.lock`, `pnpm-lock.yaml`, `bun.lock[b]`, `package-lock.json`), then `package.json#packageManager`, then npm |
| Build hint in "build first" errors | the detected package manager (`yarn build`, `npm run build`, `pnpm build`, `bun run build`); tsdiff never runs it |
| Declarations entry | the package's own name, resolved the way an import of it is (see [Type extraction](#type-extraction)): `exports["."]`, or without `exports`, `typings` / `types` / `main`, then `index.d.ts`, then `dist/types/{stem}.d.ts`, `dist/{stem}.d.ts`, `{stem}.d.ts` derived from `source` |

Start with `inspect`, which is read-only and answers "did it find my packages,
and are they built?" before you commit to a long extraction:

```sh
tsdiff inspect --repo-root ../some-other-repo
```

Override any of it with a `tsdiff.json` at the target repo's root. Every key is
optional:

```jsonc
{
  // Workspace globs, relative to the repo root. `!`-prefixed entries exclude.
  "workspaces": ["packages/*", "packages/@*/*"],
  // Locations to leave out of the API surface (matches the dir and its subtree).
  "exclude": ["packages/dev/**"],
  // "yarn" | "npm" | "pnpm" | "bun" — normally detected from the lockfile.
  "packageManager": "yarn",
  // Where the build puts declarations, for packages that don't declare `types`.
  "typesFromSource": ["dist/types/{stem}.d.ts"],
  // Sources whose mtimes decide whether a local build is stale.
  "sourceGlobs": ["src/**/*.ts", "src/**/*.tsx"],
  // Extra packages installed alongside the published tarballs in
  // `get-published-api`, at the versions in the local node_modules. A package
  // that imports one fails to extract unless that peer, or its `@types`
  // package, is installed, or if the peer's `exports` lacks the imported
  // subpath. Beyond that, a peer's version can change the output only if the
  // peer ships its own declarations. `react` and `react-dom` ship none, and
  // `@types` packages are never read.
  "pinnedPeers": ["react", "react-dom", "@types/react", "@types/react-dom"],
  // Report packages that fail to extract and carry on, instead of aborting.
  // Off by default: in a repo whose packages all work, a failure is a real
  // regression and should stop the run. Turn it on for a repo where some
  // package reliably defeats the extractor, so the rest still diff.
  // Also available per-run as `--allow-failures`.
  "allowFailures": false
}
```

react-spectrum ships exactly such a file at the repo root, so every command
below behaves as it always has.

## Usage

`inspect`, `get-published-api` and `get-local-api` default to `--repo-root .`,
so run them from the repo you want to diff (or pass `--repo-root` explicitly).

`get-published-api` and `get-local-api` replace their `--output` dir on every
run. They refuse to delete a dir that is, or contains, the repo root, the
current directory or `$HOME`.

`get-published-api`, `get-local-api` and `compare` take `--timing`, which
prints how long each phase took when the command finishes. `compare` prints it
on stderr, so it stays out of the report.

`get-published-api` and `get-local-api` end with a `health:` line on stderr,
and fail if more than `--max-any-ratio` of the exports, 0.5 by default, were
extracted as a bare `any`, or, with `--deny-dropped-exports`, if an export of
the declarations is missing from `api.json` (see
[Extraction health](#extraction-health)).

### 1. Extract the published (baseline) API

```sh
tsdiff get-published-api --repo-root .
```

This looks up the repo's public packages on the npm registry, installs their
published versions at the `--tag` dist-tag (`latest` by default) into a
temporary directory, and extracts their `.d.ts` files. `--concurrency` caps the
parallel registry requests (20 by default). Output goes to `dist/base-api/` by
default.

### 2. Extract the local (branch) API

First, build the project so `.d.ts` files are generated:

```sh
yarn build
```

Then extract:

```sh
tsdiff get-local-api --repo-root .
```

Output goes to `dist/branch-api/` by default. tsdiff doesn't run the build
itself. If a package's declared types entry is missing, or one of its sources is
newer than that entry, extraction stops and asks you to rebuild. Pass
`--allow-failures` to report those packages and carry on.

### 3. Compare

```sh
tsdiff compare
```

Options:

| Flag | Description |
|------|-------------|
| `--base-api-dir <dir>` | Base API directory (default: `dist/base-api`) |
| `--branch-api-dir <dir>` | Branch API directory (default: `dist/branch-api`) |
| `--package <name>` | Filter to a specific package (substring match) |
| `--interface <name>` | Filter to a specific interface/export name |
| `--ci` | Output GitHub-flavored markdown with collapsible sections, or nothing if no API changed |
| `--json` | Output JSON instead (see below) |
| `--verbose` | Extra debug output, on stderr |
| `--timing` | Print how long each phase took, on stderr |
| `--allow-extractor-mismatch` | Compare trees that different extractors wrote, with a warning (see [Extractor stamps](#extractor-stamps)) |

With `--json`, the output is a list with an entry for each changed declaration
of each package:

```json
{
  "package": "@react-aria/button",
  "kind": "referenced",
  "name": "@react-types/shared:PressEvent",
  "changedBy": [],
  "affects": ["@react-aria/button:AriaButtonProps"],
  "diff": " PressEvent {\n   pointerType: PointerType\n+  shiftKey: boolean\n }"
}
```

`kind` is `export`, or `referenced` for a declaration the package uses but
doesn't export. `name` is `<package>:<Export>` for an export, and the link id
otherwise, with the declaring file's path if either side has several
declarations with that package and name (see
[Type extraction](#type-extraction)). `changedBy` lists the changed
declarations it uses, and `affects` the package's exports that use it. `diff` is
plain text, even with `--ci`. Unlike the text report, a declaration that changed
in several packages has an entry in each.

A referenced declaration matches the one on the other side with the same
package, file and name, or, if there's none, the same package and name, as when
it moved to another file. Neither report lists one that only one side of a
package uses if a compared package has it unchanged on the other side: the
package just started or stopped using it, which its exports' diffs show. If it
changed, it's diffed against its version on the other side.

### All-in-one (published vs local)

```sh
tsdiff get-published-api --repo-root .
tsdiff get-local-api --repo-root .
tsdiff compare
```

### All-in-one (main branch vs local)

To compare against another branch, tag or commit, build that ref in its own
checkout and point `--repo-root` at it, with `--config tsdiff.json` so both
sides are extracted with the same config (otherwise config differences show up
as added or removed packages). In react-spectrum, `scripts/build-ref-api.sh`
does that: it checks the ref out in a temporary git worktree, installs and
builds it there, and runs `get-local-api` on it with
`packages/dev/tsdiff/target/release/tsdiff` (or `$TSDIFF`), passing on any
arguments after `--`.

```sh
# On your branch, after `yarn build`:
tsdiff get-local-api --repo-root . --output dist/branch-api
scripts/build-ref-api.sh main dist/base-api -- --config tsdiff.json
tsdiff compare
```

### Extracting one entry

`dump-api` prints the `api.json` that `get-local-api` writes for one
declarations entry, without its `meta` (see
[Extractor stamps](#extractor-stamps)), with the declaration graph's warnings
on stderr. Use it to see what tsdiff extracts from a package, or to write a
test fixture.

```sh
tsdiff dump-api packages/react-aria-components/dist/types/exports/index.d.ts --repo-root . > rac-api.json
```

The entry is a path, relative to the current directory. `--repo-root` applies
that repo's `tsdiff.json` and names files in warnings relative to it.

## Output format

The report has a `### <package>` section for each package whose exports
changed, then a `### Referenced types` section. Each entry shows a declaration
in a TypeScript-like syntax with `+`/`-` markers (red and green in a terminal).
Unchanged lines more than two lines from a change collapse to `...`, but the
first and last lines always show. If nothing changed, `compare` prints
`No API changes detected.`, or nothing with `--ci`, because CI posts any output
as a PR comment. If extraction lost more of a package on the branch than on
the base, an `### Extraction health` section comes first, even when no API
changed (see [Extraction health](#extraction-health)).

Say a branch adds `shiftKey` to `PressEvent`, which `@demo/shared` exports and
`@demo/button` and `@demo/menu` use, and `autoFocus` to `PressHandlers`, which
`@demo/button` doesn't export but its `ButtonProps` extends:

```
### @demo/button

#### @demo/button:ButtonProps
changed by:
 - @demo/button:PressHandlers
 - @demo/shared:PressEvent

 ButtonProps {
+  autoFocus?: boolean
   isDisabled?: boolean
   onPress?: (e: PressEvent) => void
 }
it changed (1 export in 1 package):
 - @demo/button: useButton

-----------------------------------


### @demo/shared

#### @demo/shared:PressEvent
 PressEvent {
   pointerType: string
+  shiftKey: boolean
 }
-----------------------------------


### Referenced types

#### @demo/button:PressHandlers
changed by:
 - @demo/shared:PressEvent

 PressHandlers {
+  autoFocus?: boolean
   onPress?: (e: PressEvent) => void
 }
it changed (2 exports in 1 package):
 - @demo/button: ButtonProps, useButton


#### @demo/shared:PressEvent
 PressEvent {
   pointerType: string
+  shiftKey: boolean
 }
it changed (3 exports in 2 packages):
 - @demo/button: ButtonProps, useButton
 - @demo/menu: MenuItemProps

-----------------------------------
```

- An export has an entry when its own text changed, named
  `<package>:<Export>`. An interface shows the members of the interfaces it
  extends, so `PressHandlers`' new prop shows up in `ButtonProps` too.
- `### Referenced types` has the changed declarations that packages use but
  don't export, named by id (see [Type extraction](#type-extraction)). A
  declaration that changed the same way in several packages has one entry for
  all of them. A type that one package exports and others use, like
  `PressEvent`, also has an entry in its own package's section.
- `changed by:` lists the changed declarations the entry uses or extends,
  directly or indirectly.
- `it changed (N exports in M packages):` lists, by package, the exports that
  use the declaration, directly or indirectly. In a package's section they're
  that package's exports; in `### Referenced types`, they're from every
  package the entry covers. An export that only changed through other
  declarations, like `useButton(props: ButtonProps)`, is listed there instead
  of having its own entry.

Deprecated and private declarations aren't part of the API. tsdiff leaves out
every export, and every member of an interface, class or object type, whose
JSDoc has `@deprecated`, `@private`, `@protected` or `@access private` (or
`protected`), and every `private` or `protected` class member. JSDoc on one
name of an `export {…}` applies to that export alone, and to the exports that
re-export it. So deprecating an export or a member reports it as removed,
un-deprecating it reports it as added, and a change to something already
deprecated isn't reported. An interface also loses the members it inherits
from a deprecated base. A deprecated type that an export still uses stays as
a referenced type: a change to a deprecated alias is listed under
`### Referenced types`, while a deprecated interface's own members are all
left out, so it shows as `Name {}`.

The tags are read as ts-doc reads them, which isn't always as TypeScript does
(U26 in [docs/ts-doc-gaps.md](docs/ts-doc-gaps.md)):

- A tag counts only at the start of a JSDoc line, even inside a code fence,
  and a later `@public` cancels it.
- A deprecated class member declared `public` stays.
- The JSDoc of a const initialized by an enum member is dropped, so
  deprecating that const isn't reported (U36).

An overloaded function has a block per signature, in order, and an
overloaded method a line per signature. A deprecated or private signature is
left out like any other deprecated item. Overloads of an
`export default function`, of a member with a computed or numeric key, or
split across merged declarations keep only their last signature (U14 in
[docs/ts-doc-gaps.md](docs/ts-doc-gaps.md)).

An index signature shows its parameter and key type, as
`[key: string]: Value`. A change to its key type is reported, and so is
renaming its parameter, which TypeScript ignores.

An enum shows its members sorted by name, each with its value, as
`enum E { A = 0 }`. A type that names a member reads as `E.A`, so a change to
the enum isn't reported on that type. A computed value shows as its source
text, and a member without a value shows none (U2 in
[docs/ts-doc-gaps.md](docs/ts-doc-gaps.md)).

With `--ci`, each diff is fenced as a `diff` code block and the
`it changed` list is a collapsible `<details>` element, for posting as a PR
comment.

External types (React, DOM, etc.) are **not** flattened into the API surface.
Instead they appear in `extends` clauses, without their type arguments:

```
 FieldButtonProps extends HTMLAttributes {
+  isActive?: boolean
   isQuiet?: boolean
 }
```

## Type extraction

tsdiff extracts types with the `ts-doc` crate, the Rust extractor behind
Parcel's `@parcel/transformer-ts-doc` plugin. It's compiled into the binary at
the revision `Cargo.toml` pins, which `inspect` prints.

For each package, tsdiff finds its declarations entry, loads it and every
declaration file it reaches into a graph, and has ts-doc walk that graph into
the `{ exports, links }` JSON it writes as the package's `api.json`. Packages
are extracted in parallel. Only `.d.ts` files are read, never `.ts` sources, so
a published tarball and a local build go through the same path, and no Node or
TypeScript runs.

Imports resolve as TypeScript's `bundler` resolution does, with the `types`,
`import` and `default` conditions, and every import that resolves to a
declaration file is followed, inside the package or out of it. A package with
no declarations, or typed only by `@types`, is external: references into it
stay plain names, like `HTMLAttributes` in [Output format](#output-format).
Declarations in `declare global` and `declare module '…'` blocks aren't
compared, since they add nothing to the package's exports, so neither is a
member such a block adds to an interface declared elsewhere. Each file is
parsed with swc first, and a syntax error fails the package.
`import("x").Y` types are rewritten into imports so ts-doc follows them, and
each `export *` is expanded into the names it re-exports. The module doc of
`src/graph/mod.rs` has the details, including where resolution deviates from
TypeScript's.

ts-doc identifies each declaration as `<absolute file>:<Name>`, so the same
type would get a different id in every checkout or install directory. Before
writing `api.json`, tsdiff rewrites those ids to `<package>:<Name>`, using the
nearest `package.json` with a `name`. When one `api.json` has two same-named
declarations from one package, both get the file's path within the package,
without a leading `dist/types/` or the extension:
`react-stately:src/calendar/types:DateValue`. Since one declaration can then
have a different id in each `api.json`, and `<package>:<Name>` a different
declaration, `api.json` also has a `fullIds` object that maps each shortened id
to its form with the path. See `src/link_ids.rs`.

ts-doc copies the members of an interface's bases into it without naming the
bases. So before ts-doc parses a file, tsdiff gives each interface that
extends others a member that names its bases, and then moves what it names to
a `bases` field of the export or link entry: the ids of the interface's bases
and of the declarations in their type arguments, directly or through other
bases and `Omit`. The report counts them as the entry's dependencies, so it
lists a changed base under `changed by:`.

ts-doc also loses some syntax. It leaves out enums, a property's `readonly`
and `static`, the `?` of a method or a mapped type, and the name of `Omit`
and `Pick` in a type; reads type predicates, optional and rest tuple
elements, `bigint` and `infer` as `any`; and reads each use of a generic's
type parameter as the parameter's constraint. So before ts-doc parses a
file, tsdiff wraps that syntax in *markers*, generic types the file doesn't
use, which ts-doc keeps, and then decodes them in ts-doc's output, so the
report shows the syntax as declared, as in `x is string` or
`D<T extends string = 'a'>`. Markers also keep ts-doc from overflowing its
stack on a type parameter that its own constraint uses, as in
`T extends Array<T>`. A class property with a literal initializer and no
type, which ts-doc reads as `any`, gets the literal as its type:
`static readonly type = "item"` shows as `static readonly type: 'item'`.
One initialized by an enum member gets the member: `static readonly x = E.A`
shows as `static readonly x: E.A`. An auto-accessor, which ts-doc leaves out,
shows as the property it declares: `static accessor x: string` shows as
`static x: string`.

tsdiff also rewrites the exports that ts-doc drops or misnames.
`export default x` and `export = x` of an identifier become
`export { x as default }` and `export { x as "export=" }`, TypeScript's name
for that export. `export * as ns` becomes an exported namespace import,
which, like any namespace import of a declaration file, becomes an object
type of the file's exports. In a file without export statements, each
declaration is marked `export`, since TypeScript exports it anyway. A type
alias that's exported both under its own name and renamed is exported under
its own name again, at the end of its file, since ts-doc names a declaration
after its last export. One that's exported only under several other names is
exported again under the first of them in code-point order, so the name it
takes doesn't depend on the order of its exports.

What ts-doc doesn't extract yet, and the limits of each workaround, are listed
in [docs/ts-doc-gaps.md](docs/ts-doc-gaps.md), and the design is in
[docs/2026-12-05-in-process-ts-doc.md](docs/2026-12-05-in-process-ts-doc.md).

## Extractor stamps

Every `api.json` that `get-local-api` and `get-published-api` write ends with a
`meta` member, whose stamp, `schema` and `tsDoc`, records which extractor wrote
it. The rest reports on the package (see
[Extraction health](#extraction-health)), and isn't part of the stamp.

```json
"meta": {
  "schema": 1,
  "tsDoc": "c43d66804a32068fc9e28ca88c576cdd684ae220",
  "health": { "exports": 12, "anyExports": 0, "unsupported": {} },
  "droppedExports": []
}
```

`tsDoc` is the ts-doc revision. `schema` is `SCHEMA` in `src/meta.rs`, which is
bumped by hand whenever extraction can write different `api.json` text for the
same declarations: a new, renamed or re-encoded field, or an adapter or fixup
change that alters nodes. A ts-doc bump doesn't need one, since `tsDoc` changes
with it. Keep the names and types of `schema` and `tsDoc`, so that every tsdiff
can read every stamp.

Different extractors can write different files where the API didn't change, so
`compare` reads the stamp of every `api.json` it loads, in both trees:

- If every file has the same stamp, it compares them.
- If no file has one, as in trees written before stamps, it compares them with
  a note on stderr.
- Otherwise it fails, naming each tree's stamps, with an example package for
  each stamp of a tree that has several. `--allow-extractor-mismatch` compares
  them anyway, with a warning on stderr.

A package in one tree only is compared with an empty API, which has no stamp.
In CI, the same tsdiff binary extracts both trees, so their stamps match.

## Extraction health

Extraction can lose part of a package's API without failing:

- An export can be extracted as a bare `any`. Some are declared that way, but
  many suggest a build that didn't resolve every import or emit every
  declaration file.
- A node can have a kind tsdiff doesn't model. tsdiff reads it as unsupported
  and renders it as `/* unsupported: <kind> */`, so it degrades only that
  type. A node without a `type` has kind `""`.
- An export can be missing from `api.json`, or be there only as a name,
  since ts-doc drops some forms of export and tsdiff restores only some (see
  [docs/ts-doc-gaps.md](docs/ts-doc-gaps.md)). tsdiff parses the
  declarations again, independently of the graph ts-doc reads, computes the
  names TypeScript exports from the entry, and lists each one missing from
  `exports`, with the form of its declaration: `enum`, `namespace`,
  `exportStarAs` (`export * as ns`), `namespaceImport` (an exported
  `import * as ns`), `exportEquals` (`export =`, under the name `export=`),
  `exportDefaultName` (`export default` of a name), `implicitExport` (a
  declaration in a file without export statements, which TypeScript exports
  anyway) or `other`. It also lists an enum, a namespace declaration or a
  namespace import that `exports` has only as a name, and an enum merged with
  a namespace declaration, as `namespace`, since its node lacks the
  namespace's members.

`get-local-api` and `get-published-api` count the first two in each package
and write the counts to `meta.health` (see
[Extractor stamps](#extractor-stamps)): `exports` and `anyExports` count
top-level exports, and `unsupported` counts unsupported nodes by kind,
anywhere in `exports` and `links`. They write the missing exports to
`meta.droppedExports`, sorted by name. On stderr, `warn` lines name each
package with any of these losses, and a `health:` line ends the run with the
totals. The run fails if more than `--max-any-ratio` of all the exports, a
ratio from 0 to 1 that defaults to 0.5, are a bare `any`. With
`--deny-dropped-exports`, missing exports are `error` lines, and fail the run
after every `api.json` is written.

`compare` counts the first two in both trees, so trees without `meta` work
too, and reads the missing exports from `meta.droppedExports`. If a compared
package lost more on the branch than on the base, a loss that can hide API
changes, the text and `--ci` reports start with a section that lists what grew
in each such package:

```
### Extraction health

tsdiff extracted less of these packages' API on the branch than on the base, so this report may miss changes in them.

#### @demo/button
- exports extracted as `any`: 0 → 1
- unsupported `someFutureNode` nodes: 0 → 2
- exports newly missing from api.json: `Icons` (namespace)
-----------------------------------
```

It comes first, so that CI's truncation of a long PR comment keeps it, and it
appears even when no API changed. A package in one tree only counts as losing
nothing in the other. Missing exports are compared by name, and only where
both files list them. `--package` applies to the section, and `--json` leaves
it out.

## Differences from the original scripts

| Aspect | Old (Node.js) | New (Rust) |
|--------|---------------|------------|
| Local/Published API extraction | Parcel build (downloaded source / temp dir) | `ts-doc` crate, in-process, on `.d.ts` |
| npm queries | `npm view` subprocesses (serial) | HTTP requests (parallel) |
| Type rendering | 3 copies of `processType()` | Single `render_type()` in Rust |
| Diff engine | JS `diff` library | Rust `similar` crate |
| Output modes | Terminal + partial CI markdown | Terminal, CI markdown, JSON |
| External types | Flattened (HTMLAttributes inlined) | Preserved as `extends` |

## Testing

```sh
cargo test                # skips #[ignore]d tests
cargo test -- --ignored   # runs only the #[ignore]d tests
```

Tests write the packages they need into temporary directories, so
`cargo test` needs neither `node_modules` nor a built repo. A test that can
only run against a built repo is marked `#[ignore = "needs yarn build"]`
instead of returning early when the build is missing. The other `#[ignore]`d
tests are known bugs (see `tests/accuracy.rs` below), so `--ignored` fails
until they're fixed.

API tests use the harness in `tests/common`. It writes `.d.ts` sources into a
temporary package, extracts it as `get-local-api` does, and runs the real
differ. Write each JSDoc comment in a test's sources on its own line, as
tsc does: ts-doc drops one that follows a `{`, `;` or `}` on its line (U40 in
[docs/ts-doc-gaps.md](docs/ts-doc-gaps.md)).

A regression test is one macro call in a `tests/*.rs` file that declares
`#[macro_use] mod common;`. Leave the snapshot empty: `cargo test` fails with
the actual report, and `cargo insta review` writes it in.

```rust
#[test]
fn optional_prop_becomes_required() {
    assert_api_diff!(
        base: "export interface A { a?: string }",
        branch: "export interface A { a: string }",
        @""
    );
}
```

`assert_api_diff!` also fails when nothing changed; without the snapshot, it
checks only that. `assert_no_api_diff!(base: "...", branch: "...")` asserts
that a change doesn't show up in the report. For multi-file packages, build
each side with `api(&[(path, source), ...])`, or `api_with` to map bare
specifiers to files, and compare them with `diff`. `api_json` returns the
extracted `api.json` text instead, for tests that run `compare` on files.

```sh
cargo install cargo-insta  # once
cargo insta review         # accept or reject snapshot changes from `cargo test`
```

`INSTA_UPDATE=always cargo test` writes changed snapshot files without review.
Inline snapshots (`@"..."`) are still saved as pending changes for
`cargo insta review` or `cargo insta accept`. `tests/render_snapshots.rs`
records how each node shape renders in one snapshot,
`tests/snapshots/render_snapshots__render.snap`.

Each `tests/fixtures/<case>.txtar` file holds a base and a branch repo, and
`tests/fixtures.rs` runs both through extraction and `compare`; its module doc
describes the format. To add a case, write the `.txtar`, run
`INSTA_UPDATE=always cargo test --test fixtures` (or `cargo test --test fixtures`
then `cargo insta review`), and review and commit the new
`tests/snapshots/fixtures__report@<case>.txtar.snap`.

`tests/accuracy.rs` holds changes the report must get right. Its `#[ignore]`d
tests are known bugs, and each reason names the fix; run them with
`cargo test --test accuracy -- --ignored`. `tests/known_gaps.rs` pins what
ts-doc loses today. When a ts-doc update makes one of those tests fail, move
the case to `accuracy.rs`.

## Releasing

`scripts/build-npm-packages.mjs` stages the publishable tree under `npm/`. It
owns the platform matrix: to add a Unix platform, add it to the `TARGETS` array
near the top of the file and to CI. A Windows target also needs the staging
code to handle `tsdiff.exe` and a Windows CI job; see the comment on
`TARGETS`.

```sh
node scripts/build-npm-packages.mjs             # cross-compile every target
node scripts/build-npm-packages.mjs --targets=darwin-arm64
node scripts/build-npm-packages.mjs --no-build  # stage prebuilt CI artifacts
```

It produces `npm/tsdiff-<platform>/` for each binary plus a generated
`npm/tsdiff/` wrapper. **Publish the platform packages first, then the
wrapper** — the wrapper lists them as `optionalDependencies`, and a 404 on an
optional dependency is a hard install failure in both Yarn 1 and Yarn 4, not a
warning.

For the same reason the committed `package.json` deliberately carries **no**
`optionalDependencies` and is marked `private`; the publishable manifest is
generated. Otherwise every `yarn install` in this monorepo would fail against
platform packages that don't exist yet.
