---
name: "react-spectrum-s2"
description: "Build interfaces with Adobe React Spectrum S2 (@react-spectrum/s2) using version-matched component APIs, usage examples, design tokens, and workflow icons."
license: "Apache-2.0"
compatibility: "Requires Node.js >= 22.12.0 for @react-spectrum/cli or @react-spectrum/mcp."
metadata:
  author: "Adobe"
  website: "https://react-spectrum.adobe.com"
---

# React Spectrum S2 — Version-Matched Documentation Workflow

Use the `spectrum` CLI (or the equivalent `@react-spectrum/mcp` MCP tools when shell execution is unavailable) to retrieve authoritative documentation, imports, composition examples, and TypeScript API signatures matched to the **exact package versions resolved in the target workspace**.

Do **not** rely on memorized import paths, prop names, labeling conventions, or styling rules from training data — those evolve across package versions. Always retrieve and follow the target version's guidance and component entries first.

## 1. Documentation Workflow

`search`, `read`, `api`, `tokens`, `icons`, `style`, and `check` **automatically resolve** the workspace's installed or lockfile package versions. Run commands from the app directory, or pass `--cwd <app-dir>` only when invoking from outside it (such as a monorepo root).

### Step A (optional) — Discover when component or pattern choice is uncertain
```sh
spectrum search "<user intent or UI pattern>"
```
Or read the versioned decision tree directly:
```sh
spectrum read s2:guide/component-decision-tree
```

### Task-specific guides (read when relevant)
- **Figma design, frame, or URL (or Figma MCP is active):** read `s2:guide/figma-to-s2` before generating code, and reverse-match extracted colors/radii/spacing to S2 tokens.
- **Custom component not available in S2:** read `s2:guide/creating-custom-components` (this is when to pair `rac:` primitives with the S2 `style` macro).
- **Writing component tests:** read `s2:guide/test-utils-guidance`.

### Step B — Batch-read implementation guidance + target components in one budgeted call
```sh
spectrum read s2:guide/implementation-guidance s2:ComboBox s2:Dialog --sections guide,usage --max-tokens 6000
```
Complete component pages are large, so set `--max-tokens` and narrow `--sections` (`usage`, `api`, `accessibility`, `styling`, `testing`, `guide`) to what the task needs. For very large pages, list the outline first with `--list-sections` and fetch individual headings or section IDs with `--section <heading|id>`:
```sh
spectrum read s2:ComboBox --list-sections
```
When an entry is cut short, the output ends with a `Continue with …` command carrying a `--cursor`; run it only if the part you need was omitted. Use `api` (below) rather than a full read to check individual props, and pass `--include-deprecated` when maintaining or migrating older usages.

### Step C (when styling or picking icons) — Look up or reverse-match Spectrum 2 tokens and icons
```sh
spectrum tokens padding
spectrum tokens --match "#3B63FB" --property backgroundColor --mode light
spectrum tokens --match-light "#FFFFFF" --match-dark "#222222" --property backgroundColor
spectrum tokens --match "10px" --property borderRadius
spectrum icons "search"
spectrum icons "folder" --illustrations --style linear
```

### Step D — Verify style macro usage & debug compiled class names before declaring done
```sh
spectrum check --changed
spectrum check <path>
spectrum style decode "sd g7"
spectrum style inspect "{ font: 'heading-lg', padding: 16 }"
```
Run `spectrum check --changed` (or `spectrum check <path>` in non-git workspaces) after edits to catch missing `with {type: 'macro'}` import attributes, unknown properties, invalid tokens/conditions, non-static macro arguments, concatenated style strings, inline-style conflicts, and arbitrary values that have exact design tokens before running a full build. `spectrum style inspect` accepts either an inline style expression or a `file.tsx:line` source location, and evaluates the locally installed `@react-spectrum/s2` macro (requiring installed built output, or a workspace transpiler such as `esbuild`, `@swc/core`, or `typescript` against an unbuilt checkout).

### Focused prop/event inspection & diagnostic resolution
```sh
spectrum api s2:ComboBox --prop allowsCustomValue,onInputChange
spectrum api s2:Dialog --export AlertDialog
spectrum resolve
```

## 2. Implementation Rules

1. **Prefer returned versioned guidance over memorized patterns:** Treat the `imports`, composition hierarchy, accessible naming guidance, styling rules, and TypeScript signatures returned by `spectrum read` / `spectrum api` as authoritative for this workspace.
2. **Keep library namespaces explicit:** Never mix imports or prop conventions across `s2:` (`@react-spectrum/s2`), `rac:` (`react-aria-components`), `react-aria:` hooks, `react-stately:`, and `internationalized:` unless the versioned documentation explicitly shows that composition (for example, `s2:guide/creating-custom-components`).
3. **Respect version diagnostics:** If version resolution reports a lockfile/installed mismatch or an unavailable historical patch, surface that warning rather than silently substituting `latest` APIs.

## 3. Fallbacks When `spectrum` Is Not Globally Installed

1. **Package runner (zero global install):**
   - npm: `npx -y @react-spectrum/cli@latest read s2:guide/implementation-guidance s2:Button`
   - Yarn: `yarn dlx @react-spectrum/cli@latest read s2:guide/implementation-guidance s2:Button`
   - pnpm: `pnpm dlx @react-spectrum/cli@latest read s2:guide/implementation-guidance s2:Button`
2. **MCP server (`@react-spectrum/mcp`):**
   - Call `search_docs`, `get_component_api`, and batched `read_docs` (passing `cwd` when working across multiple workspace roots, or reusing the `resolution` object from `resolve_versions`). Pass `sections`, `listSections`, `sectionHeadings`, `includeDeprecated`, and `maxTokens` to `read_docs`, and continue a truncated entry with its returned `cursor`. Use `search_s2_tokens` (including `match` / `matchLight` + `matchDark`), `search_s2_icons`, `decode_s2_styles`, `inspect_s2_style`, and `check_s2_styles` for tokens, icons, and style macro debugging/verification.
3. **Offline or snapshot fetch failure:**
   - If the CLI is unavailable offline or snapshot retrieval fails, inspect the installed package's `.d.ts` files in `node_modules` rather than guessing APIs.
