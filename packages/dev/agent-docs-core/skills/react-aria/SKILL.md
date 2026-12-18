---
name: "react-aria"
description: "Build accessible UI components and interactions with React Aria Components (react-aria-components), React Aria hooks, React Stately, and @internationalized/* using version-matched documentation and APIs."
license: "Apache-2.0"
compatibility: "Requires Node.js >= 22.12.0 for @react-aria/cli or @react-aria/mcp."
metadata:
  author: "Adobe"
  website: "https://react-aria.adobe.com"
---

# React Aria — Version-Matched Documentation Workflow

Use the `@react-aria/cli` CLI (or the equivalent `@react-aria/mcp` MCP tools when shell execution is unavailable) to retrieve authoritative documentation, imports, composition examples, and TypeScript API signatures matched to the **exact package versions resolved in the target workspace**.

Do **not** rely on memorized import paths, prop names, labeling conventions, or styling rules from training data — those evolve across package versions. Always retrieve and follow the target version's guidance and component entries first.

## 1. Documentation Workflow

Run commands with `npx -y @react-aria/cli@latest` (or the workspace package manager equivalent: `yarn dlx @react-aria/cli@latest` / `pnpm dlx @react-aria/cli@latest`; if installed globally, you can invoke `react-aria` directly).

`search`, `read`, and `api` **automatically resolve** the workspace's installed or lockfile package versions. Run commands from the app directory, or pass `--cwd <app-dir>` only when invoking from outside it (such as a monorepo root).

### Step A (optional) — Discover when component or pattern choice is uncertain
```sh
npx -y @react-aria/cli@latest search "<user intent or UI pattern>"
```
For setup and styling fundamentals:
```sh
npx -y @react-aria/cli@latest read rac:getting-started rac:styling --sections guide,usage --max-tokens 6000
```

### Task-specific guides (read when relevant)
- **Styling unstyled components:** read `rac:styling` for state attributes, render props, and CSS patterns.
- **Writing component tests:** read `rac:guide/test-utils-guidance`.

### Step B — Batch-read implementation guidance + target components in one budgeted call
```sh
npx -y @react-aria/cli@latest read rac:getting-started rac:ComboBox rac:Modal --sections guide,usage --max-tokens 6000
```
Complete component pages are large, so set `--max-tokens` and narrow `--sections` (`usage`, `api`, `accessibility`, `styling`, `testing`, `guide`) to what the task needs. For very large pages, list the outline first with `--list-sections` and fetch individual headings or section IDs with `--section <heading|id>`:
```sh
npx -y @react-aria/cli@latest read rac:ComboBox --list-sections
```
When an entry is cut short, the output ends with a `Continue with …` command carrying a `--cursor`; run it only if the part you need was omitted. Use `api` (below) rather than a full read to check individual props, and pass `--include-deprecated` when maintaining or migrating older usages.

### Focused prop/event inspection & diagnostic resolution
```sh
npx -y @react-aria/cli@latest api rac:ComboBox --prop allowsCustomValue,onInputChange
npx -y @react-aria/cli@latest api rac:ListBox --export ListBoxItem --render-props
npx -y @react-aria/cli@latest api rac:Modal --export ModalOverlay
npx -y @react-aria/cli@latest resolve
```

## 2. Implementation Rules

1. **Prefer returned versioned guidance over memorized patterns:** Treat the `imports`, composition hierarchy, accessible naming guidance, styling rules, and TypeScript signatures returned by the CLI `read` / `api` commands as authoritative for this workspace.
2. **Keep library namespaces explicit:** Never mix imports or prop conventions across `s2:` (`@react-spectrum/s2`), `rac:` (`react-aria-components`), `react-aria:` hooks, `react-stately:`, and `internationalized:` unless the versioned documentation explicitly shows that composition.
3. **Respect version diagnostics:** If version resolution reports a lockfile/installed mismatch or an unavailable historical patch, surface that warning rather than silently substituting `latest` APIs.

## 3. Fallbacks

1. **MCP server (`@react-aria/mcp`):**
   - When shell execution is unavailable, call `search_docs`, `get_component_api`, and batched `read_docs` (passing `cwd` when working across multiple workspace roots, or reusing the `resolution` object from `resolve_versions`). Pass `sections`, `listSections`, `sectionHeadings`, `includeDeprecated`, and `maxTokens` to `read_docs`, and continue a truncated entry with its returned `cursor`.
2. **Offline or snapshot fetch failure:**
   - If the CLI is unavailable offline or snapshot retrieval fails, inspect the installed package's `.d.ts` files in `node_modules` rather than guessing APIs.
