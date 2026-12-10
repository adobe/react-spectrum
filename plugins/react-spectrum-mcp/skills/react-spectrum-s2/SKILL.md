---
name: "react-spectrum-s2"
description: "Build interfaces with Adobe React Spectrum S2 (@react-spectrum/s2) using version-matched component APIs, usage examples, design tokens, and workflow icons."
license: "Apache-2.0"
compatibility: "Requires Node.js >= 22.12.0 for @react-spectrum/cli or @react-spectrum/mcp."
metadata:
  author: "Adobe"
  website: "https://react-spectrum.adobe.com"
---

# React Spectrum S2 — Version-Matched Documentation Workflow (MCP)

Use the `@react-spectrum/mcp` MCP tools to retrieve authoritative documentation, imports, composition examples, and TypeScript API signatures matched to the **exact package versions resolved in the target workspace**.

Do **not** rely on memorized import paths, prop names, labeling conventions, or styling rules from training data — those evolve across package versions. Always retrieve and follow the target version's guidance and component entries first.

## 1. Documentation Workflow

All tools **automatically resolve** the workspace's installed or lockfile package versions via MCP workspace roots. Pass `cwd` only when targeting a subdirectory outside the active workspace root, or call `resolve_versions` once and pass its `resolution` object to subsequent calls.

### Step A (optional) — Discover when component or pattern choice is uncertain
- Call `search_docs` with `{ query: "<user intent or UI pattern>" }`.
- Or read the versioned decision tree directly: `read_docs({ ids: ["s2:guide/component-decision-tree"] })`.

### Task-specific guides (read when relevant)
- **Figma design, frame, or URL (or Figma MCP is active):** read `s2:guide/figma-to-s2` before generating code, and reverse-match extracted colors/radii/spacing to S2 tokens.
- **Custom component not available in S2:** read `s2:guide/creating-custom-components` (this is when to pair `rac:` primitives with the S2 `style` macro).
- **Writing component tests:** read `s2:guide/test-utils-guidance`.

### Step B — Batch-read implementation guidance + target components in one budgeted call
- Call `read_docs` with `{ ids: ["s2:guide/implementation-guidance", "s2:ComboBox", "s2:Dialog"], sections: ["guide", "usage"], maxTokens: 6000 }`.
- Complete component pages are large, so set `maxTokens` and narrow `sections` (`usage`, `api`, `accessibility`, `styling`, `testing`, `guide`) to what the task needs. For very large pages, pass `listSections: true` first and fetch specific sections with `sectionHeadings`.
- When an entry is cut short, continue only if needed by passing its returned `cursor`. Use `get_component_api` (with `props` / `events` / `exportName`) rather than a full read to check individual props, and pass `includeDeprecated: true` when maintaining or migrating older usages.

### Step C (when styling or picking icons) — Look up or reverse-match Spectrum 2 tokens and icons
- `search_s2_tokens`: search by `query` or `property`, or reverse-match design values with `match` (e.g. `"#3B63FB"`, `"10px"`) or paired `matchLight` + `matchDark` colors.
- `search_s2_icons`: search workflow icons (`kind: "icons"`) or illustrations (`kind: "illustrations"`, optional `style`).

### Step D — Verify style macro usage & debug compiled class names before declaring done
- Call `check_s2_styles` with `{ changed: true }` (or explicit `paths`) after edits to catch missing `with {type: 'macro'}` import attributes, unknown properties, invalid tokens/conditions, non-static macro arguments, concatenated styles, inline-style conflicts, and arbitrary values that have exact design tokens.
- Use `decode_s2_styles` to inspect compiled atomic class names and `inspect_s2_style` (expression or `file.tsx:line`) to preview generated CSS and layer overrides.

## 2. Implementation Rules

1. **Prefer returned versioned guidance over memorized patterns:** Treat the `imports`, composition hierarchy, accessible naming guidance, styling rules, and TypeScript signatures returned by `read_docs` / `get_component_api` as authoritative for this workspace.
2. **Keep library namespaces explicit:** Never mix imports or prop conventions across `s2:` (`@react-spectrum/s2`), `rac:` (`react-aria-components`), `react-aria:` hooks, `react-stately:`, and `internationalized:` unless the versioned documentation explicitly shows that composition (for example, `s2:guide/creating-custom-components`).
3. **Respect version diagnostics:** If version resolution reports a lockfile/installed mismatch or an unavailable historical patch, surface that warning rather than silently substituting `latest` APIs.

## 3. Fallbacks

1. **CLI (`@react-spectrum/cli`):** If shell execution is available, the `spectrum` CLI provides the same version-matched queries plus `list`, `diff`, and `versions`.
2. **Offline or snapshot fetch failure:** If MCP tools are unavailable offline or snapshot retrieval fails, inspect the installed package's `.d.ts` files in `node_modules` rather than guessing APIs.
