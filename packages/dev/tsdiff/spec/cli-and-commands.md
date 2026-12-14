# CLI and Commands Specification

This document specifies the `tsdiff` command-line interface, subcommands, flags, stream and exit contracts, and published package acquisition behavior.

## 1. General CLI Conventions

- **Streams:** Primary outputs (reports, JSON, dumped snapshots) write to stdout. Warnings, notes, progress indicators, `--verbose` logs, and `--timing` breakdowns write to stderr.
- **Exit codes:** Exit code `0` on success; non-zero exit code with an error message on stderr on failure.
- **Default `--repo-root`:** Commands accepting `--repo-root` default to `.`.

## 2. Subcommands

### 2.1 `inspect`

Read-only diagnostic check of workspace discovery, effective configuration, extractor revision, and per-package declaration entry availability.

| Flag | Default | Description |
| --- | --- | --- |
| `--repo-root <dir>` | `.` | Workspace root to inspect. |
| `--config <path>` | auto | Explicit configuration file path. |
| `--include-private` | `false` | Include packages marked `"private": true`. |
| `--json` | `false` | Emit inspection results as JSON. |

**Behavior:**
- Does not extract snapshots or modify any files.
- Reports the resolved repository root, active configuration path (if any), extractor revision, and each discovered package's name, location, privacy flag, and resolved declaration entry status (found path, missing declared entry, or no root declarations).

### 2.2 `get-local-api`

Extracts public API snapshots for all publishable packages in a local publish-ready workspace.

| Flag | Default | Description |
| --- | --- | --- |
| `--repo-root <dir>` | `.` | Publish-ready workspace root. |
| `-o, --output <dir>` | `dist/branch-api` | Destination directory for extracted `api.json` trees (replaced on each run). |
| `--config <path>` | auto | Explicit configuration file path. |
| `--allow-failures` | `false` | Report per-package extraction failures on stderr and continue instead of failing (OR'd with config `allowFailures`). |
| `--max-any-ratio <float>` | `0.5` | Maximum allowed fraction of top-level exports extracted as bare `any` before failing a package. |
| `--deny-dropped-exports` | `false` | Fail extraction if any package has dropped exports reported by export coverage. |
| `--timing` | `false` | Print per-phase timing breakdown to stderr. |

**Behavior:**
- Discovers public workspace packages per [config-and-workspaces.md](config-and-workspaces.md).
- Validates `--output` safety before clearing and recreating it.
- Fails if no discovered package has a built declaration entry on disk.
- Extracts eligible packages in parallel, skipping packages with no root declarations, failing packages whose declared types entry is missing or whose declarations fail parsing/health/coverage checks (subject to `--allow-failures`).
- Prints an extraction health summary on stderr.

### 2.3 `get-published-api`

Acquires published npm packages corresponding to the local workspace's public packages, installs them into an isolated directory, and extracts their API snapshots through the same extraction pipeline as `get-local-api`.

| Flag | Default | Description |
| --- | --- | --- |
| `--repo-root <dir>` | `.` | Local workspace root used to discover package names and `pinnedPeers`. |
| `-o, --output <dir>` | `dist/base-api` | Destination directory for extracted `api.json` trees (replaced on each run). |
| `--config <path>` | auto | Explicit configuration file path. |
| `--concurrency <n>` | `20` | Maximum concurrent npm registry metadata queries. |
| `--tag <tag>` | `latest` | npm dist-tag to resolve for each package. |
| `--install-dir <dir>` | temp dir | Optional persistent directory for installing published tarballs (hidden/advanced flag). |
| `--allow-failures` | `false` | Report per-package extraction failures on stderr and continue (OR'd with config `allowFailures`). |
| `--max-any-ratio <float>` | `0.5` | Maximum allowed top-level `any` export ratio per package. |
| `--deny-dropped-exports` | `false` | Fail extraction if any package has dropped exports. |
| `--timing` | `false` | Print per-phase timing breakdown to stderr. |

#### Published Package Acquisition Contract

1. **Registry lookup:**
   - Queries the npm registry dist-tags endpoint for each discovered public package (bounded by `--concurrency`).
   - Transient failures (network errors, HTTP 429, HTTP 5xx, or invalid JSON responses) are retried up to 3 total attempts with exponential backoff.
   - HTTP 404 and other non-retryable 4xx responses treat the package as unpublished (dropped with a warning on stderr rather than aborting the entire run).
2. **Dist-tag selection rules:**
   - When `--tag nightly`: selects `dist-tags.nightly` if present, otherwise falls back to `dist-tags.latest`.
   - When `--tag latest`: selects `dist-tags.latest`, **skipping** any package whose `latest` version string contains `"nightly"` (treated as unpublished for `latest`).
   - For any other `--tag <name>`: selects `dist-tags.<name>` if present, otherwise treats as unpublished.
3. **Install manifest and `pinnedPeers`:**
   - Generates a deterministic `package.json` with `"name": "tsdiff-workspace"` and sorted `dependencies` containing the resolved workspace packages plus any `pinnedPeers` from configuration.
4. **Install directory lifecycle and safety:**
   - When `--install-dir` is omitted, creates a fresh temporary directory removed upon completion.
   - When `--install-dir <dir>` is supplied:
     - If `<dir>/package.json` matches the generated manifest byte-for-byte and `<dir>/node_modules/` already exists, reuses the existing install without re-running `npm install`.
     - If `<dir>` contains a previous `tsdiff-workspace` manifest (different dependencies), clears `node_modules/` and `package-lock.json` and performs a fresh install.
     - If `<dir>` is non-empty and was *not* created as a `tsdiff-workspace`, refuses to overwrite it and fails with an error.
5. **Installation command and error diagnostics:**
   - Runs `npm install --no-audit --no-fund --ignore-scripts` in the install directory.
   - If `npm install` fails, inspects stderr for unresolved package errors (such as HTTP 404 or `No matching version found for ...`) to surface actionable package hints alongside the failure.
6. **Extraction:**
   - Validates `--output` safety (including treating `--install-dir` as protected), then extracts every installed workspace package using the identical extraction pipeline, health checks, and coverage checks as `get-local-api`.

### 2.4 `compare`

Compares two extracted `api.json` trees and prints the diff report.

| Flag | Default | Description |
| --- | --- | --- |
| `--base-api-dir <dir>` | `dist/base-api` | Base snapshot directory. |
| `--branch-api-dir <dir>` | `dist/branch-api` | Branch snapshot directory. |
| `--repo-root <dir>` | `.` | Workspace root probed for optional `tsdiff.json` (`display` settings). |
| `--config <path>` | auto | Explicit configuration file path. |
| `--package <substring>` | none | Filter report to packages whose name contains `<substring>`. |
| `--interface <name>` | none | Filter report to declarations whose short name equals `<name>` (alias `--interface-filter`). |
| `--ci` | `false` | Format as GitHub-flavored Markdown with collapsible sections; emit empty stdout when unchanged. |
| `-v, --verbose` | `false` | Print diagnostic progress to stderr. |
| `--json` | `false` | Output changed declarations as a JSON array (overrides `--ci`). |
| `--timing` | `false` | Print per-phase timing breakdown (`discover`, `diff`, `format`, `total`) to stderr. |
| `--allow-extractor-mismatch` | `false` | Downgrade mismatched extractor stamps across base and branch from an error to a stderr warning. |

**Error conditions:**
- Fails if `--base-api-dir` or `--branch-api-dir` does not exist.
- Fails if any discovered snapshot manifest is missing a string `name` or if duplicate package names exist within a snapshot tree.
- Fails on extractor stamp mismatch unless `--allow-extractor-mismatch` is set.

### 2.5 `dump-api`

Extracts and prints the raw `api.json` snapshot (without `meta`) for a single declaration entry file to stdout, emitting any graph or resolution warnings to stderr.

| Argument / Flag | Default | Description |
| --- | --- | --- |
| `<entry>` | required | Path to a `.d.ts`/`.d.mts`/`.d.cts` entry file. |
| `--repo-root <dir>` | optional | Workspace root context for resolving package boundaries. |

### 2.6 `env-report`

Collects environment and workspace diagnostics as JSON for debugging discrepancies between local and CI environments.

| Flag | Default | Description |
| --- | --- | --- |
| `--repo-root <dir>` | `.` | Workspace root to diagnose. |
| `--config <path>` | auto | Explicit configuration file path. |
| `-o, --output <file>` | stdout | Write JSON diagnostic report to `<file>` instead of stdout. |

**Collected fields:**
- Tooling and runtime metadata (OS/arch, binary/extractor stamp, Node/npm/Yarn versions when available).
- Git state (branch, HEAD commit, working tree status when inside a git repository).
- Discovered configuration and per-package declaration entry resolution status and workspace dependency resolution summary.
