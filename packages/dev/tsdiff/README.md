# tsdiff

TypeScript API extraction and diffing for Yarn workspaces of publish-ready packages.

Point `--repo-root` at a Yarn workspace whose packages already contain their
publishable `.d.ts` files (matching what ships to npm), and tsdiff discovers the
packages, extracts each package's public type surface via the embedded `ts-doc`
crate (Parcel's `@parcel/transformer-ts-doc` Rust extractor), and diffs two
snapshots.

tsdiff never installs dependencies, runs builds, or reads `.ts`/`.tsx` source
files. Local branches, older git commits, and published npm packages all go
through the exact same extraction path.

## Install & build

```sh
npm install --save-dev tsdiff
npx tsdiff inspect --repo-root /path/to/staged-workspace
```

The `tsdiff` npm package is a zero-dependency Node launcher that runs the
matching per-platform `optionalDependency` binary (`tsdiff-darwin-arm64`,
`tsdiff-linux-x64`, `tsdiff-linux-x64-musl`, …; no Windows binary yet).

To build from source (requires Rust 1.86+):

```sh
cargo build --release
```

The binary is written to `target/release/tsdiff`, which the npm launcher also
uses as a fallback. Extraction requires no Node, TypeScript, or Parcel runtime;
`npm` is only needed for `get-published-api`.

## Input contract

tsdiff expects a **Yarn workspace of publish-ready packages**:

| Requirement | Details |
| --- | --- |
| Workspace discovery | `yarn workspaces list --json` when `yarn.lock` or `.yarnrc.yml` is present; otherwise `package.json#workspaces`, then `pnpm-workspace.yaml` (`packages:`), then `packages/*` + `packages/*/*`, then `.` |
| Declarations entry | Resolved like an import of the package itself: `exports["."]`, or without `exports`, `typings` / `types` / `main`, then `index.d.ts` |
| Dependencies | Workspace packages and external dependencies reachable via `node_modules/` (standard Node upward resolution) |

How a repository builds and stages that workspace is up to the repository.
Comparing a local branch, an older commit, or npm installs works identically as
long as each side is staged into this layout.

### Optional config (`tsdiff.json`)

Place an optional `tsdiff.json` (or `.tsdiff.json`) at the workspace root, or
pass `--config <path>`. Every key is optional:

```jsonc
{
  // Workspace globs relative to the root (`!`-prefixed entries exclude).
  "workspaces": ["packages/*", "packages/@*/*"],
  // Workspace locations to omit from extraction.
  "exclude": ["packages/dev/**"],
  // Extra packages installed alongside tarballs in `get-published-api`,
  // pinned to the versions in the local `node_modules`.
  "pinnedPeers": ["react", "react-dom", "@types/react", "@types/react-dom"],
  // Report packages that fail to extract and continue (also `--allow-failures`).
  "allowFailures": false,
  // Report formatting and noise-reduction settings for `compare`.
  "display": {
    // Deduplicate referenced types already reported as exports, collapse pure
    // propagation chains, and show only residual changes on partial propagations.
    "collapsePropagated": true,
    // How to display newly added or removed packages: "summary" | "full".
    "newPackages": "summary",
    // How to display referenced types owned by packages outside the compared
    // workspace: "summary" | "full" | "omit".
    "externalReferenced": "summary",
    // Unchanged context lines around changes in unordered members (interfaces
    // and enums). Functions and overloads always keep at least 2 context lines.
    "contextLines": 0,
    // Fold individual CI diff blocks longer than this many lines in `<details>`
    // (`0` disables folding).
    "maxLinesPerEntry": 30,
    // Prepend a top-level `### Summary` and order breaking changes first.
    "summary": true
  }
}
```

## Commands

`inspect`, `get-published-api`, `get-local-api`, and `env-report` default to
`--repo-root .`. `get-published-api` and `get-local-api` replace `--output` on
every run (refusing to delete `$HOME`, the repo root, cwd, or their ancestors).

### `inspect`

Read-only check of workspace discovery, config, `ts-doc` rev, and whether each
package's declared `.d.ts` entry exists on disk:

```sh
tsdiff inspect --repo-root /path/to/staged-workspace
```

### `get-local-api`

Extract every public package in a publish-ready Yarn workspace (default output:
`dist/branch-api`):

```sh
tsdiff get-local-api --repo-root /path/to/staged-workspace --output dist/branch-api
```

Packages with no root types entry (e.g., CSS-only or subpath-only packages) are
skipped. Packages whose manifest declares a types entry that is missing on disk
fail the run unless `--allow-failures` is set.

### `get-published-api`

Query the npm registry for each public package in the workspace, install the
published tarballs at `--tag` (`latest` by default) into a temp directory, and
extract them into `dist/base-api` (default `--concurrency 20`):

```sh
tsdiff get-published-api --repo-root /path/to/staged-workspace --output dist/base-api
```

### `compare`

Diff two extracted API trees (default: `dist/base-api` vs `dist/branch-api`):

```sh
tsdiff compare
```

| Flag | Description |
| --- | --- |
| `--repo-root <dir>` | Workspace root probed for `tsdiff.json` (default: `.`) |
| `--config <path>` | Explicit `tsdiff.json` path for `display` settings |
| `--base-api-dir <dir>` | Base API directory (default: `dist/base-api`) |
| `--branch-api-dir <dir>` | Branch API directory (default: `dist/branch-api`) |
| `--package <name>` | Filter to packages matching substring |
| `--interface <name>` | Filter to an export/interface name |
| `--ci` | GitHub-flavored markdown with collapsible sections; empty stdout when unchanged |
| `--json` | JSON array of changed declarations (see below) |
| `--verbose` / `-v` | Debug output on stderr |
| `--timing` | Phase timings on stderr (also on extraction commands) |
| `--allow-extractor-mismatch` | Compare trees written by different extractor stamps with a warning |

With `--json`, each changed declaration is an object:

```json
{
  "package": "@demo/button",
  "kind": "referenced",
  "name": "@demo/shared:PressEvent",
  "changedBy": [],
  "affects": ["@demo/button:ButtonProps"],
  "diff": " PressEvent {\n   pointerType: PointerType\n+  shiftKey: boolean\n }"
}
```

`kind` is `export` or `referenced` (used by an export, not exported by the
package itself). `diff` is always plain text.

### `dump-api` & `env-report`

- `tsdiff dump-api <entry.d.ts> [--repo-root <dir>]` — print the `api.json`
  (without `meta`) for one entry, with graph warnings on stderr.
- `tsdiff env-report [--repo-root <dir>] [--output <file>]` — dump tool
  versions, git state, per-package types-entry status, and workspace dep
  resolution as JSON for debugging CI vs local discrepancies.

### Repo targets (yarn / make)

From the repo root, the full flow is wrapped by `scripts/tsdiff.sh` (and the
matching `make`/`yarn` targets), so you don't need to chain staging, baseline
builds, and `compare` by hand:

```sh
yarn tsdiff               # or: make tsdiff — build branch + merge-base + compare
yarn tsdiff:skip-build    # or: make tsdiff-skip-build — reuse branch build + merge-base + compare
yarn tsdiff:published     # or: make tsdiff-published — branch + published npm baseline + compare
yarn tsdiff:branch        # or: make tsdiff-branch — stage the branch and extract dist/branch-api
yarn tsdiff:base          # or: make tsdiff-base — build the merge-base ref and extract dist/base-api
yarn tsdiff:compare       # or: make tsdiff-compare — diff dist/base-api vs dist/branch-api
```

Useful flags (passed directly to `yarn tsdiff*` or `./scripts/tsdiff.sh`, or via `ARGS="..."` with `make`):

- `--skip-build` — skip `make build` for the branch side (reuse the existing build)
- `--skip-base` — skip rebuilding `dist/base-api` when running `all` (reuse the existing baseline)
- `--published` — use published npm packages for the baseline instead of building a git ref
- `--keep` — keep the baseline worktree/staged workspace for debugging
- `--ref <ref>` — baseline ref (default: `git merge-base HEAD origin/main`, also `BASE_REF` env var)
- `--package <pkg>`, `--interface <name>`, `--ci`, `--json`, `-v` — forwarded to `tsdiff compare`

Examples:
- `yarn tsdiff:skip-build` (after `yarn build` / `make build`)
- `yarn tsdiff:skip-build --skip-base` (re-extract branch and re-compare against an existing `dist/base-api`)
- `yarn tsdiff:published --skip-build` (compare existing build against published npm)
- `yarn tsdiff:compare --package button`

### Typical workflows

```sh
# Published vs staged local branch
tsdiff get-published-api --repo-root "$STAGED"
tsdiff get-local-api --repo-root "$STAGED"
tsdiff compare

# Two git refs (build & stage each ref into its own publish-ready Yarn workspace)
tsdiff get-local-api --repo-root "$BASE_STAGED" --output dist/base-api --config tsdiff.json
tsdiff get-local-api --repo-root "$BRANCH_STAGED" --output dist/branch-api --config tsdiff.json
tsdiff compare
```

Pass the same `--config` on both sides when comparing two refs so config changes
don't appear as added or removed packages.

## Output format

The text report contains:

- `### Extraction health` (optional, first): shown whenever the branch lost more
  of a package's API than the base, even if no API diff was detected.
- `### Summary` (optional, enabled by default): counts of removed/new packages,
  breaking vs. additive package changes, propagated-only packages, and
  referenced types.
- `### Removed packages` / `### New packages`: compact export lists by default
  (configurable via `display.newPackages`).
- `### <package>`: breaking packages first, with one `#### <package>:<Export>`
  entry per changed export, optional `(breaking)`/`(added)`/`(removed)` badges,
  `+`/`-` diffs, `changed by:` upstream causes, and `it changed` downstream
  exports. Pure propagations collapse into their upstream root cause; partial
  propagations show only their residual lines; oversized CI diffs fold into
  `<details>`.
- `### Referenced types` / `### External referenced types`: changed non-exported
  declarations deduplicated across packages, with external dependencies grouped
  by owning package by default (configurable via `display.externalReferenced`).

Notable rendering rules:

- **Deprecated & private items**: exports, members, and overload signatures with
  `@deprecated`, `@private`, `@protected`, `@access private`/`protected`, or
  `private`/`protected` modifiers are omitted (deprecating reports as removed;
  un-deprecating as added). Tags are parsed as `ts-doc` parses them (see U26 in
  [docs/ts-doc-gaps.md](docs/ts-doc-gaps.md)).
- **External types**: packages with no bundled `.d.ts` (or typed only via
  `@types/*`) stay plain names (e.g., `extends HTMLAttributes`).
- **Overloads, index signatures, enums**: overloaded functions/methods render
  one block/line per signature; index signatures render `[param: Key]: Value`;
  enums render sorted by member name and references render as `E.Member`.

## How extraction works

For each package, tsdiff resolves its `.d.ts` entry, builds the reachable `.d.ts`
module graph using TypeScript `bundler`-style resolution (`types`, `import`,
`default` conditions), and passes the graph to `ts-doc` in parallel.

Key internal invariants (see module docs for details):

- **Graph & rewrites (`src/graph/mod.rs`)**: parses every `.d.ts` with `swc`
  first (syntax errors fail the package), rewrites `import("x").Y`, expands
  `export *`, and wraps syntax `ts-doc` would drop or misread in temporary
  markers before decoding them back. See [docs/ts-doc-gaps.md](docs/ts-doc-gaps.md)
  for the full catalog of `ts-doc` gaps and workarounds.
- **Stable link IDs (`src/link_ids.rs`)**: rewrites `ts-doc`'s absolute-path
  IDs to `<package>:<Name>` using the nearest `package.json`. Collisions within
  a package disambiguate with the extensionless package-relative path
  (`<package>:<rel-path>:<Name>`), and `api.json` records `fullIds` so `compare`
  can match declarations across files and checkouts.

## Extractor stamps & health

Each `api.json` includes a `meta` object:

```json
"meta": {
  "schema": 2,
  "tsDoc": "c43d66804a32068fc9e28ca88c576cdd684ae220",
  "health": { "exports": 12, "anyExports": 0, "unsupported": {} },
  "droppedExports": []
}
```

- **Stamps (`src/meta.rs`)**: `schema` (bumped manually whenever extraction
  output changes for the same input) and `tsDoc` (pinned git rev). `compare`
  rejects mismatched stamps across base and branch unless
  `--allow-extractor-mismatch` is passed.
- **Health (`src/health.rs`, `src/export_coverage.rs`)**: tracks top-level
  exports extracted as bare `any`, unsupported node kinds, and exports present
  in TypeScript's declaration graph but dropped from `api.json`. Extraction
  prints a `health:` summary and fails if the `any` ratio exceeds
  `--max-any-ratio` (default `0.5`) or if `--deny-dropped-exports` is set and
  any export was dropped.

## Testing

```sh
cargo test                # runs all unit, integration, and fixture tests
cargo test -- --ignored   # runs known-bug tests pinned in tests/accuracy.rs
```

All tests are self-contained using temp directories (no `node_modules` or
pre-built workspace required).

- **Inline API diff tests (`tests/common`)**: use `assert_api_diff!` and
  `assert_no_api_diff!` with `insta` snapshots (`cargo insta review` or
  `INSTA_UPDATE=always cargo test`). Put JSDoc comments on their own line (U40).
- **End-to-end fixtures (`tests/fixtures/*.txtar`, `tests/fixtures.rs`)**:
  multi-package base/branch workspaces snapshotted through extraction + `compare`.
- **Gap tracking**: `tests/accuracy.rs` pins expected diff behavior (`#[ignore]`d
  entries track upstream fixes); `tests/known_gaps.rs` pins raw `ts-doc` gaps so
  upstream bumps surface newly fixed cases.

## Releasing

`scripts/build-npm-packages.mjs` cross-compiles and stages `npm/tsdiff-<platform>/`
and the `npm/tsdiff/` wrapper (platform matrix lives in `TARGETS` at the top of
that script):

```sh
node scripts/build-npm-packages.mjs             # build all targets
node scripts/build-npm-packages.mjs --targets=darwin-arm64
node scripts/build-npm-packages.mjs --no-build  # stage prebuilt CI artifacts
```

**Publish the platform packages before the wrapper.** The wrapper lists them in
`optionalDependencies`, and a missing package on npm is a hard install failure
in Yarn. The checked-in `package.json` stays `private: true` with no
`optionalDependencies` for the same reason.
