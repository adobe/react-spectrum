---
name: "react-aria"
description: "Build accessible UI components and interactions with React Aria Components (react-aria-components), React Aria hooks, React Stately, and @internationalized/* using version-matched documentation and APIs."
license: "Apache-2.0"
compatibility: "Requires Node.js >= 22.12.0 for @react-aria/cli or @react-aria/mcp."
metadata:
  author: "Adobe"
  website: "https://react-aria.adobe.com"
---

# React Aria — Version-Matched Documentation Workflow (MCP)

Use the `@react-aria/mcp` MCP tools to retrieve authoritative documentation, imports, composition examples, and TypeScript API signatures matched to the **exact package versions resolved in the target workspace**.

Do **not** rely on memorized import paths, prop names, labeling conventions, or styling rules from training data — those evolve across package versions. Always retrieve and follow the target version's guidance and component entries first.

## 1. Documentation Workflow

All tools **automatically resolve** the workspace's installed or lockfile package versions via MCP workspace roots. Pass `cwd` only when targeting a subdirectory outside the active workspace root, or call `resolve_versions` once and pass its `resolution` object to subsequent calls.

### Step A (optional) — Discover when component or pattern choice is uncertain
- Call `search_docs` with `{ query: "<user intent or UI pattern>" }`.
- For setup and styling fundamentals, read `rac:getting-started` and `rac:styling`.

### Task-specific guides (read when relevant)
- **Styling unstyled components:** read `rac:styling` for state attributes, render props, and CSS patterns.
- **Writing component tests:** read `rac:guide/test-utils-guidance`.

### Step B — Batch-read implementation guidance + target components in one budgeted call
- Call `read_docs` with `{ ids: ["rac:getting-started", "rac:ComboBox", "rac:Modal"], sections: ["guide", "usage"], maxTokens: 6000 }`.
- Complete component pages are large, so set `maxTokens` and narrow `sections` (`usage`, `api`, `accessibility`, `styling`, `testing`, `guide`) to what the task needs. For very large pages, pass `listSections: true` first and fetch specific sections with `sectionHeadings`.
- When an entry is cut short, continue only if needed by passing its returned `cursor`. Use `get_component_api` (with `props` / `events` / `exportName`) rather than a full read to check individual props, and pass `includeDeprecated: true` when maintaining or migrating older usages.

## 2. Implementation Rules

1. **Prefer returned versioned guidance over memorized patterns:** Treat the `imports`, composition hierarchy, accessible naming guidance, styling rules, and TypeScript signatures returned by `read_docs` / `get_component_api` as authoritative for this workspace.
2. **Keep library namespaces explicit:** Never mix imports or prop conventions across `s2:` (`@react-spectrum/s2`), `rac:` (`react-aria-components`), `react-aria:` hooks, `react-stately:`, and `internationalized:` unless the versioned documentation explicitly shows that composition.
3. **Respect version diagnostics:** If version resolution reports a lockfile/installed mismatch or an unavailable historical patch, surface that warning rather than silently substituting `latest` APIs.

## 3. Fallbacks

1. **CLI (`@react-aria/cli`):** If shell execution is available, `npx -y @react-aria/cli@latest` (or `yarn dlx` / `pnpm dlx`, or `react-aria` if globally installed) provides the same version-matched queries plus `list`, `diff`, and `versions`.
2. **Offline or snapshot fetch failure:** If MCP tools are unavailable offline or snapshot retrieval fails, inspect the installed package's `.d.ts` files in `node_modules` rather than guessing APIs.
