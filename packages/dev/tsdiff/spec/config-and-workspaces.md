# Configuration and Workspace Discovery Specification

This document specifies how `tsdiff` loads optional configuration files, resolves defaults, discovers workspace packages, filters exclusions, and resolves pinned peer versions.

## 1. Configuration File Discovery

Configuration is optional. When resolving configuration for a repository root:

1. If `--config <path>` is provided, `tsdiff` reads that exact file. If it does not exist or cannot be parsed, the command fails.
2. Otherwise, `tsdiff` checks the repository root for `tsdiff.json` first, then `.tsdiff.json`.
3. If neither file exists, default configuration values are used.

When comparing two git revisions, callers should pass the same configuration to both extractions so changes to workspace or exclusion configuration do not appear as added or removed packages.

## 2. Configuration Schema

Configuration files are JSON objects using `camelCase` keys. All fields are optional. Unknown top-level or nested keys are rejected as configuration errors so typos do not silently take default behavior.

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `workspaces` | `string[] \| null` | `null` | Workspace package globs relative to the repository root. Entries prefixed with `!` act as exclusion patterns. |
| `exclude` | `string[]` | `[]` | Workspace-relative glob patterns of package directories to omit from discovery. |
| `pinnedPeers` | `string[]` | `[]` | Package names to install alongside published packages during `get-published-api`, pinned to the versions installed in the local workspace. |
| `allowFailures` | `boolean` | `false` | Continue past per-package extraction failures and report them instead of failing immediately. |
| `display` | `DisplayConfig` | see below | Report formatting and noise-reduction options for `compare`. |

### `DisplayConfig`

| Field | Type | Default | Allowed Values | Description |
| --- | --- | --- | --- | --- |
| `collapsePropagated` | `boolean` | `true` | `true`, `false` | Deduplicate referenced entries matching an exported entry, collapse pure downstream propagations, and show only residual changes for partial propagations. |
| `newPackages` | `string` | `"summary"` | `"summary"`, `"full"` | Display newly added and removed packages as compact export lists (`"summary"`) or full per-export diffs (`"full"`). |
| `externalReferenced` | `string` | `"summary"` | `"summary"`, `"full"`, `"omit"` | Display changed referenced types owned by packages outside the compared workspace as grouped summaries (`"summary"`), full entries in `Referenced types` (`"full"`), or omitted entirely (`"omit"`). |
| `contextLines` | `integer` | `0` | `>= 0` | Unchanged context lines surrounding changes in unordered constructs (interfaces and enums). Positional constructs (functions and overloads) always retain at least `2` context lines. |
| `maxLinesPerEntry` | `integer` | `30` | `>= 0` | Fold CI Markdown diff blocks exceeding this line count into a collapsible `<details>` block. `0` disables folding. |
| `summary` | `boolean` | `true` | `true`, `false` | Prepend a `### Summary` section, order breaking packages and entries first, and append change badges (`(breaking)`, `(added)`, `(removed)`). |

A **raw** display preset exists for unfiltered inspection and testing: `collapsePropagated: false`, `newPackages: "full"`, `externalReferenced: "full"`, `contextLines: 2`, `maxLinesPerEntry: 0`, `summary: false`.

### CLI Precedence

- `--allow-failures` combines with `allowFailures` via logical OR: passing the flag enables failure tolerance even when config is `false`, while omitting the flag preserves `allowFailures: true` from config.

## 3. Workspace Discovery

Workspace discovery enumerates packages under a repository root.

### Discovery Order

1. **Yarn workspaces (primary when Yarn is present):**
   If `yarn.lock` or `.yarnrc.yml` exists at the repository root, `tsdiff` invokes `yarn workspaces list --json` in the repository root and parses each newline-delimited JSON object's `location` field, skipping the root entry `.`.
2. **Glob fallback:**
   If neither Yarn marker exists, or if the Yarn command fails or yields no workspace locations, `tsdiff` expands workspace glob patterns determined in priority order:
   1. `workspaces` from `tsdiff.json` (if configured).
   2. `workspaces` from the root `package.json`, accepting either a string array (`["packages/*"]`) or an object with a `packages` array (`{"packages": ["packages/*"]}`).
   3. `packages:` list entries from `pnpm-workspace.yaml` at the repository root.
   4. `["packages/*", "packages/*/*"]` if a `packages/` directory exists at the repository root.
   5. `["."]` (single-package repository).

### Pattern Semantics and Filtering

- **Negation:** Any pattern in `workspaces` starting with `!` is stripped of `!` and added to the exclusion list rather than treated as an inclusion glob.
- **Directory exclusions:** An exclusion pattern ending in `/**` matches both descendants and the directory prefix itself (for example, `packages/dev/**` excludes `packages/dev` as well as `packages/dev/tsdiff`).
- **Invalid globs:** An invalid exclusion glob emits a warning on stderr and is ignored rather than aborting discovery.
- **Ignored trees:** Glob expansion ignores `node_modules` and `.git` directories.
- **Manifest validation:** Each candidate workspace directory must contain a readable `package.json` with a string `name` field to be discovered.
- **Private packages:** Packages with `"private": true` in `package.json` are excluded by default. Commands that support `--include-private` (such as `inspect`) include them when requested.
- **Deduplication and ordering:** Discovered packages are deduplicated and sorted lexicographically by package `name`.

## 4. Pinned Peer Version Resolution

During `get-published-api`, each package name listed in `pinnedPeers` is resolved against the local workspace so published packages are extracted against compatible ambient/peer types (such as `react` or `@types/react`):

1. Locate the package's installed version from `node_modules/<pkg>/package.json` under the repository root (walking up if necessary) or fall back to declared dependency/devDependency ranges in the root `package.json` if resolvable to a concrete version.
2. If the resolved version is missing, empty, `"*"`, `"latest"`, or uses a workspace protocol (such as `workspace:*`), `tsdiff` emits a warning on stderr and installs the peer at `"latest"`.
3. Otherwise, the exact resolved version is pinned in the isolated published-package install manifest.
