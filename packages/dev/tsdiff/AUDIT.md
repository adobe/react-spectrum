# tsdiff audit

An audit of tsdiff, then called `rsp-api-checker`, for bugs, accuracy and
speed, from April 2026. Extraction has since moved from a TypeScript-compiler
script to Parcel 3's `transformer-ts-doc`, and then in-process to the `ts-doc`
crate (see [the design](docs/2026-12-05-in-process-ts-doc.md)), so the items
were re-triaged in December 2026: 11 are fixed or superseded, 4 no longer
apply, and 2 are open.

## Open

### A2. Cache the published install

**Why:** `get-published-api` installs every published package from npm, which
takes about 2 minutes for react-spectrum, then extracts them in under a
second. When nothing new was published, the install is wasted.

**Partly done:** the hidden `--install-dir` (`034ba3eea`, `7a0016b40`) keeps an
install and reuses it when a run would write the same `package.json`. That
manifest names the dist-tag, not versions, so a tag that moved to a new
publish isn't detected.

**Action:**

- Key a cache on the versions the registry query already resolves, plus the
  pinned peers' versions, under the user's cache directory (respecting
  `XDG_CACHE_HOME`).
- On a hit, reuse the cached install. Otherwise install, then fill the cache.
- Add a `--no-cache` flag to force a fresh install.

### D2. The stale-build check ignores dependencies

**Why:** `get-local-api` fails when a package's sources (`sourceGlobs`) are
newer than its built declarations entry, but it only checks the packages it
extracts. Extraction also reads the built declarations of the workspace
packages they depend on, so a stale build of a private or excluded workspace
package skews the output unnoticed.

**Action:** at least name the limitation in the stale-build error. A full fix
would run the check on every workspace package an extraction reads.

## Fixed

- **A1. Discover packages from the workspaces.** Fixed in `77331d491`, which
  asked `yarn workspaces list`. Since `8603eb506`, the workspace globs come
  from `package.json#workspaces`, `pnpm-workspace.yaml` or `tsdiff.json`, and
  yarn is still asked for the locations when the repo uses it. There's no
  depth limit, and only `node_modules` and `.git` are skipped
  (`src/workspaces.rs`).
- **A4. Sort exports and properties before diffing.** Fixed in `77331d491`,
  and `e89c273aa` sorts every `extends` list. Parameters and type parameters
  keep their declaration order. Tests: `test_reordered_exports_produce_no_diff`
  and `test_reordered_properties_produce_no_diff` in `src/differ.rs`.
- **B1. Silent `latest` fallback for React's version.** Fixed in `77331d491`: a
  pinned peer whose local version can't be read fails the run, and the pinned
  version is printed (`local_installed_version` in
  `src/commands/get_published.rs`).
- **B2. Conditional exports.** Fixed in `10c173cc4`, the way TypeScript does
  it rather than as proposed: the `types`, `import` and `default` conditions
  are tried in key order, falling through when a target doesn't resolve. Test:
  `exports_conditions_match_in_key_order_and_fall_through` in
  `src/graph/resolve.rs`.
- **B3. Symlinked workspace packages.** Fixed in `10c173cc4`: dependencies
  resolve from a file's real path, as with `preserveSymlinks: false`, and
  since `729b2014b` each declaration's id names the nearest `package.json`
  above its file. Test: `symlinked_packages_resolve_to_their_real_paths` in
  `src/graph/resolve.rs`.
- **B4. Partial npm install failures.** Fixed in `77331d491`: a failed install
  lists the packages npm couldn't resolve (`extract_unresolved_packages` in
  `src/workspace.rs`).
- **B5. `workspace:*` and `*` versions.** Fixed in `77331d491`: a pinned peer
  with such a version resolves through npm's `latest` dist-tag, with a
  warning (`is_wildcard_version`). Workspace packages install by name at the
  requested tag, so their own version fields never reach npm.
- **C1. Per-phase timing.** Fixed in `77331d491`: `get-published-api`,
  `get-local-api` and `compare` take `--timing`.
- **C3. Parallel writes.** Superseded by `034ba3eea`: packages extract in
  parallel, one worker thread per core.
- **C4. Fail when most exports are `any`.** Fixed in `3028e412f`: a run fails
  when more than half of the top-level exports are `any` (`Report::finish` in
  `src/extract.rs`).
- **D3. Success with no packages.** Fixed in `77331d491`, and carried into the
  Rust extraction in `3028e412f`: a run that discovers no packages fails.

## No longer apply

- **A3. Cache the local api.json.** In-process extraction of the whole repo
  takes about 0.4 seconds.
- **C2, C5 and D1.** They were about the TypeScript extractor's own discovery
  and writing (`ts-extractor/extract-api.ts`), which `3028e412f` removed.

## Proposed order

1. **D2:** name the limitation in the stale-build error, which is a small
   change, then decide whether the full check is worth it.
2. **A2:** if the install's 2 minutes start to matter, for example in CI.
