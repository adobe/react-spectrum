/*
 * Copyright 2026 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {BrandId} from './types.js';

export type SkillSurface = 'cli' | 'mcp';

export interface EvergreenSkillMetadata {
  name: string;
  description: string;
  license: string;
  compatibility: string;
  author: string;
  website: string;
  resourceUri: string;
}

export const EVERGREEN_SKILL_METADATA: Record<BrandId, EvergreenSkillMetadata> = {
  s2: {
    name: 'react-spectrum-s2',
    description:
      'Build interfaces with Adobe React Spectrum S2 (@react-spectrum/s2) using version-matched component APIs, usage examples, design tokens, and workflow icons.',
    license: 'Apache-2.0',
    compatibility: 'Requires Node.js >= 22.12.0 for @react-spectrum/cli or @react-spectrum/mcp.',
    author: 'Adobe',
    website: 'https://react-spectrum.adobe.com',
    resourceUri: 'skills://react-spectrum-s2/SKILL.md'
  },
  rac: {
    name: 'react-aria',
    description:
      'Build accessible UI components and interactions with React Aria Components (react-aria-components), React Aria hooks, React Stately, and @internationalized/* using version-matched documentation and APIs.',
    license: 'Apache-2.0',
    compatibility: 'Requires Node.js >= 22.12.0 for @react-aria/cli or @react-aria/mcp.',
    author: 'Adobe',
    website: 'https://react-aria.adobe.com',
    resourceUri: 'skills://react-aria/SKILL.md'
  }
};

/**
 * Generates an evergreen, strictly version-neutral Agent Skill (`SKILL.md`).
 *
 * By design, all version-sensitive rules (import specifiers, labeling patterns,
 * composition structure, styling constraints, prop defaults, and deprecated APIs)
 * live inside the versioned documentation catalog rather than this file.
 *
 * Pass `surface: 'mcp'` for MCP-only plugin bundles and MCP `skills://` resources
 * so agents lead with MCP tool calls instead of shell commands.
 */
export function getEvergreenSkillMarkdown(brand: BrandId, surface: SkillSurface = 'cli'): string {
  const meta = EVERGREEN_SKILL_METADATA[brand];
  const isS2 = brand === 's2';
  const cliBin = isS2 ? 'spectrum' : 'react-aria';
  const cliPkg = isS2 ? '@react-spectrum/cli' : '@react-aria/cli';
  const mcpPkg = isS2 ? '@react-spectrum/mcp' : '@react-aria/mcp';
  const defaultPrefix = isS2 ? 's2' : 'rac';
  const guidanceEntry = isS2 ? 's2:guide/implementation-guidance' : 'rac:getting-started';
  const overlayEntry = isS2 ? 's2:Dialog' : 'rac:Modal';

  const frontmatter = `---
name: "${meta.name}"
description: "${meta.description}"
license: "${meta.license}"
compatibility: "${meta.compatibility}"
metadata:
  author: "${meta.author}"
  website: "${meta.website}"
---`;

  const taskGuidesSection = isS2
    ? `### Task-specific guides (read when relevant)
- **Figma design, frame, or URL (or Figma MCP is active):** read \`s2:guide/figma-to-s2\` before generating code, and reverse-match extracted colors/radii/spacing to S2 tokens.
- **Custom component not available in S2:** read \`s2:guide/creating-custom-components\` (this is when to pair \`rac:\` primitives with the S2 \`style\` macro).
- **Writing component tests:** read \`s2:guide/test-utils-guidance\`.`
    : `### Task-specific guides (read when relevant)
- **Styling unstyled components:** read \`rac:styling\` for state attributes, render props, and CSS patterns.
- **Writing component tests:** read \`rac:guide/test-utils-guidance\`.`;

  const rulesSection = `## 2. Implementation Rules

1. **Prefer returned versioned guidance over memorized patterns:** Treat the \`imports\`, composition hierarchy, accessible naming guidance, styling rules, and TypeScript signatures returned by ${surface === 'mcp' ? '`read_docs` / `get_component_api`' : 'the CLI `read` / `api` commands'} as authoritative for this workspace.
2. **Keep library namespaces explicit:** Never mix imports or prop conventions across \`s2:\` (\`@react-spectrum/s2\`), \`rac:\` (\`react-aria-components\`), \`react-aria:\` hooks, \`react-stately:\`, and \`internationalized:\` unless the versioned documentation explicitly shows that composition${isS2 ? ' (for example, `s2:guide/creating-custom-components`)' : ''}.
3. **Respect version diagnostics:** If version resolution reports a lockfile/installed mismatch or an unavailable historical patch, surface that warning rather than silently substituting \`latest\` APIs.`;

  if (surface === 'mcp') {
    return (
      `${frontmatter}

# ${isS2 ? 'React Spectrum S2' : 'React Aria'} — Version-Matched Documentation Workflow (MCP)

Use the \`${mcpPkg}\` MCP tools to retrieve authoritative documentation, imports, composition examples, and TypeScript API signatures matched to the **exact package versions resolved in the target workspace**.

Do **not** rely on memorized import paths, prop names, labeling conventions, or styling rules from training data — those evolve across package versions. Always retrieve and follow the target version's guidance and component entries first.

## 1. Documentation Workflow

All tools **automatically resolve** the workspace's installed or lockfile package versions via MCP workspace roots. Pass \`cwd\` only when targeting a subdirectory outside the active workspace root, or call \`resolve_versions\` once and pass its \`resolution\` object to subsequent calls.

### Step A (optional) — Discover when component or pattern choice is uncertain
- Call \`search_docs\` with \`{ query: "<user intent or UI pattern>" }\`.
${isS2 ? '- Or read the versioned decision tree directly: `read_docs({ ids: ["s2:guide/component-decision-tree"] })`.' : '- For setup and styling fundamentals, read `rac:getting-started` and `rac:styling`.'}

${taskGuidesSection}

### Step B — Batch-read implementation guidance + target components in one budgeted call
- Call \`read_docs\` with \`{ ids: ["${guidanceEntry}", "${defaultPrefix}:ComboBox", "${overlayEntry}"], sections: ["guide", "usage"], maxTokens: 6000 }\`.
- Complete component pages are large, so set \`maxTokens\` and narrow \`sections\` (\`usage\`, \`api\`, \`accessibility\`, \`styling\`, \`testing\`, \`guide\`) to what the task needs. For very large pages, pass \`listSections: true\` first and fetch specific sections with \`sectionHeadings\`.
- When an entry is cut short, continue only if needed by passing its returned \`cursor\`. Use \`get_component_api\` (with \`props\` / \`events\` / \`exportName\`) rather than a full read to check individual props, and pass \`includeDeprecated: true\` when maintaining or migrating older usages.
${
  isS2
    ? `
### Step C (when styling or picking icons) — Look up or reverse-match Spectrum 2 tokens and icons
- \`search_s2_tokens\`: search by \`query\` or \`property\`, or reverse-match design values with \`match\` (e.g. \`"#3B63FB"\`, \`"10px"\`) or paired \`matchLight\` + \`matchDark\` colors.
- \`search_s2_icons\`: search workflow icons (\`kind: "icons"\`) or illustrations (\`kind: "illustrations"\`, optional \`style\`).

### Step D — Verify style macro usage before declaring done
- Call \`check_s2_styles\` with \`{ changed: true }\` (or explicit \`paths\`) after edits to catch missing \`with {type: 'macro'}\` import attributes, unknown properties, invalid tokens/conditions, non-static macro arguments, concatenated styles, inline-style conflicts, and arbitrary values that have exact design tokens.
`
    : ''
}
${rulesSection}

## 3. Fallbacks

1. **CLI (\`${cliPkg}\`):** If shell execution is available, \`npx -y ${cliPkg}@latest\` (or \`yarn dlx\` / \`pnpm dlx\`, or \`${cliBin}\` if globally installed) provides the same version-matched queries plus \`list\`, \`diff\`, and \`versions\`.
2. **Offline or snapshot fetch failure:** If MCP tools are unavailable offline or snapshot retrieval fails, inspect the installed package's \`.d.ts\` files in \`node_modules\` rather than guessing APIs.
`.trimEnd() + '\n'
    );
  }

  const cliCmd = `npx -y ${cliPkg}@latest`;

  return (
    `${frontmatter}

# ${isS2 ? 'React Spectrum S2' : 'React Aria'} — Version-Matched Documentation Workflow

Use the \`${cliPkg}\` CLI (or the equivalent \`${mcpPkg}\` MCP tools when shell execution is unavailable) to retrieve authoritative documentation, imports, composition examples, and TypeScript API signatures matched to the **exact package versions resolved in the target workspace**.

Do **not** rely on memorized import paths, prop names, labeling conventions, or styling rules from training data — those evolve across package versions. Always retrieve and follow the target version's guidance and component entries first.

## 1. Documentation Workflow

Run commands with \`${cliCmd}\` (or the workspace package manager equivalent: \`yarn dlx ${cliPkg}@latest\` / \`pnpm dlx ${cliPkg}@latest\`; if installed globally, you can invoke \`${cliBin}\` directly).

${isS2 ? '`search`, `read`, `api`, `tokens`, `icons`, and `check`' : '`search`, `read`, and `api`'} **automatically resolve** the workspace's installed or lockfile package versions. Run commands from the app directory, or pass \`--cwd <app-dir>\` only when invoking from outside it (such as a monorepo root).

### Step A (optional) — Discover when component or pattern choice is uncertain
\`\`\`sh
${cliCmd} search "<user intent or UI pattern>"
\`\`\`
${
  isS2
    ? `Or read the versioned decision tree directly:
\`\`\`sh
${cliCmd} read s2:guide/component-decision-tree
\`\`\``
    : `For setup and styling fundamentals:
\`\`\`sh
${cliCmd} read rac:getting-started rac:styling --sections guide,usage --max-tokens 6000
\`\`\``
}

${taskGuidesSection}

### Step B — Batch-read implementation guidance + target components in one budgeted call
\`\`\`sh
${cliCmd} read ${guidanceEntry} ${defaultPrefix}:ComboBox ${overlayEntry} --sections guide,usage --max-tokens 6000
\`\`\`
Complete component pages are large, so set \`--max-tokens\` and narrow \`--sections\` (\`usage\`, \`api\`, \`accessibility\`, \`styling\`, \`testing\`, \`guide\`) to what the task needs. For very large pages, list the outline first with \`--list-sections\` and fetch individual headings or section IDs with \`--section <heading|id>\`:
\`\`\`sh
${cliCmd} read ${defaultPrefix}:ComboBox --list-sections
\`\`\`
When an entry is cut short, the output ends with a \`Continue with …\` command carrying a \`--cursor\`; run it only if the part you need was omitted. Use \`api\` (below) rather than a full read to check individual props, and pass \`--include-deprecated\` when maintaining or migrating older usages.
${
  isS2
    ? `
### Step C (when styling or picking icons) — Look up or reverse-match Spectrum 2 tokens and icons
\`\`\`sh
${cliCmd} tokens padding
${cliCmd} tokens --match "#3B63FB" --property backgroundColor --mode light
${cliCmd} tokens --match-light "#FFFFFF" --match-dark "#222222" --property backgroundColor
${cliCmd} tokens --match "10px" --property borderRadius
${cliCmd} icons "search"
${cliCmd} icons "folder" --illustrations --style linear
\`\`\`

### Step D — Verify style macro usage before declaring done
\`\`\`sh
${cliCmd} check --changed
${cliCmd} check <path>
\`\`\`
Run \`${cliCmd} check --changed\` (or \`${cliCmd} check <path>\` in non-git workspaces) after edits to catch missing \`with {type: 'macro'}\` import attributes, unknown properties, invalid tokens/conditions, non-static macro arguments, concatenated style strings, inline-style conflicts, and arbitrary values that have exact design tokens before running a full build.
`
    : ''
}
### Focused prop/event inspection & diagnostic resolution
\`\`\`sh
${cliCmd} api ${defaultPrefix}:ComboBox --prop allowsCustomValue,onInputChange
${
  isS2
    ? `${cliCmd} api ${defaultPrefix}:Dialog --export AlertDialog`
    : `${cliCmd} api rac:ListBox --export ListBoxItem --render-props
${cliCmd} api rac:Modal --export ModalOverlay`
}
${cliCmd} resolve
\`\`\`

${rulesSection}

## 3. Fallbacks

1. **MCP server (\`${mcpPkg}\`):**
   - When shell execution is unavailable, call \`search_docs\`, \`get_component_api\`, and batched \`read_docs\` (passing \`cwd\` when working across multiple workspace roots, or reusing the \`resolution\` object from \`resolve_versions\`). Pass \`sections\`, \`listSections\`, \`sectionHeadings\`, \`includeDeprecated\`, and \`maxTokens\` to \`read_docs\`, and continue a truncated entry with its returned \`cursor\`.${isS2 ? ' Use `search_s2_tokens` (including `match` / `matchLight` + `matchDark`), `search_s2_icons`, and `check_s2_styles` for tokens, icons, and style macro verification.' : ''}
2. **Offline or snapshot fetch failure:**
   - If the CLI is unavailable offline or snapshot retrieval fails, inspect the installed package's \`.d.ts\` files in \`node_modules\` rather than guessing APIs.
`.trimEnd() + '\n'
  );
}
