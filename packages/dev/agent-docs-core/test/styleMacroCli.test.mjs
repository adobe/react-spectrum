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

import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../../..');

const SNAPSHOT_SOURCE = process.env.RSP_AGENT_DOCS_TEST_SNAPSHOT_SOURCE;
assert.ok(SNAPSHOT_SOURCE, 'Run yarn test:agent-docs to build binaries and test snapshots first.');

const S2_BIN = path.join(REPO_ROOT, 'packages/dev/cli/s2/dist/cli/s2/src/index.js');
const RA_BIN = path.join(REPO_ROOT, 'packages/dev/cli/react-aria/dist/cli/react-aria/src/index.js');
const S2_MCP_ENTRY = path.join(REPO_ROOT, 'packages/dev/mcp/s2/dist/mcp/s2/src/index.js');

function makeCliRunner(t, brand = 's2') {
  const bin = brand === 's2' ? S2_BIN : RA_BIN;
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-macro-cli-'));
  t.after(() => fs.rmSync(cache, {recursive: true, force: true}));
  return {
    run(...args) {
      return execFileSync(
        process.execPath,
        [bin, ...(args.includes('--version') ? [] : ['--version', 'latest']), ...args],
        {
          cwd: REPO_ROOT,
          env: {
            ...process.env,
            RSP_AGENT_DOCS_SNAPSHOT_SOURCE: SNAPSHOT_SOURCE,
            RSP_AGENT_DOCS_CACHE_DIR: cache
          },
          encoding: 'utf8'
        }
      );
    },
    spawn(...args) {
      return spawnSync(
        process.execPath,
        [bin, ...(args.includes('--version') ? [] : ['--version', 'latest']), ...args],
        {
          cwd: REPO_ROOT,
          env: {
            ...process.env,
            RSP_AGENT_DOCS_SNAPSHOT_SOURCE: SNAPSHOT_SOURCE,
            RSP_AGENT_DOCS_CACHE_DIR: cache
          },
          encoding: 'utf8'
        }
      );
    }
  };
}

test('s2AssetExtractor extracts decoder tables and visual token metadata', async () => {
  const {extractS2Assets} = await import(
    pathToFileURL(path.join(REPO_ROOT, 'packages/dev/s2-docs/scripts/lib/s2AssetExtractor.mjs'))
      .href
  );
  const assets = await extractS2Assets(REPO_ROOT, '1.9.0');
  assert.ok(assets?.styleMacro?.decoder, 'decoder should be extracted');
  assert.ok(assets?.styleMacro?.visualTokens, 'visualTokens should be extracted');

  const {decoder, visualTokens} = assets.styleMacro;
  assert.ok(Object.keys(decoder.properties).length > 50);
  assert.ok(Object.keys(decoder.conditions).length > 10);
  assert.ok(decoder.customProperties && Object.values(decoder.customProperties).includes('--fs'));
  assert.ok(
    decoder.hashedConditions &&
      Object.values(decoder.hashedConditions).includes(':lang(ja, ko, zh)')
  );
  assert.ok(Object.keys(decoder.cssValueToTokens).length > 10);
  assert.ok(Object.keys(decoder.baseColorCssValueToTokens || {}).length > 50);

  assert.ok(visualTokens.baseColors.length > 50);
  assert.ok((visualTokens.semanticColors.backgroundColor || []).length > 10);
  assert.ok(visualTokens.typography.some(t => t.token === 'heading-lg'));
  assert.ok(visualTokens.borderRadius.some(r => r.token === 'lg' && r.px === 10));
  assert.ok(visualTokens.padding.some(p => p.token === '16' && p.px === 16));
  assert.ok(visualTokens.shadows.length > 0);
});

test('spectrum tokens --match supports color, light+dark pair, radii, spacing, and typography', t => {
  const {run, spawn} = makeCliRunner(t, 's2');

  // 1. Single color match (semantic-first + palette scale)
  const blue = JSON.parse(
    run(
      'tokens',
      '--match',
      '#3B63FB',
      '--property',
      'backgroundColor',
      '--mode',
      'light',
      '--json'
    )
  );
  assert.equal(blue.apiVersion, 1);
  assert.equal(blue.matchKind, 'color');
  assert.ok(blue.semanticMatches.some(m => m.token === 'accent' && m.exact && m.deltaE === 0));
  assert.ok(blue.paletteMatches.some(m => m.token === 'blue-900' && m.exact && m.deltaE === 0));

  // 2. Light + dark pair disambiguates `layer-2` / `elevated` (#FFF / #222) from `base` (#FFF / #111)
  const pair = JSON.parse(
    run(
      'tokens',
      '--match-light',
      '#FFFFFF',
      '--match-dark',
      '#222222',
      '--property',
      'backgroundColor',
      '--json'
    )
  );
  assert.equal(pair.matchKind, 'color-pair');
  const exactTokens = pair.semanticMatches.filter(m => m.exact).map(m => m.token);
  assert.ok(exactTokens.includes('layer-2') || exactTokens.includes('elevated'));
  assert.ok(!exactTokens.includes('base'), 'base has dark #111111, not #222222');

  // 3. Border radius exact match
  const radius = JSON.parse(
    run('tokens', '--match', '10px', '--property', 'borderRadius', '--json')
  );
  assert.equal(radius.matchKind, 'borderRadius');
  assert.equal(radius.semanticMatches[0].token, 'lg');
  assert.equal(radius.semanticMatches[0].exact, true);

  // 4. Off-grid spacing snaps to nearest token with helpful tip
  const spacing = JSON.parse(run('tokens', '--match', '13px', '--property', 'padding', '--json'));
  assert.equal(spacing.semanticMatches[0].token, '12');
  assert.equal(spacing.semanticMatches[0].deltaPx, 1);
  assert.match(spacing.markdown, /Nearest Spectrum token/);

  // 5. Font size/weight match
  const font = JSON.parse(run('tokens', '--match', '14px/700', '--property', 'font', '--json'));
  assert.equal(font.matchKind, 'font');
  assert.equal(font.semanticMatches[0].token, 'title-sm');
  assert.equal(font.semanticMatches[0].exact, true);

  // 6. Invalid flag combination (--match combined with --match-light) exits with INVALID_ARGS (2)
  const bad = spawn('tokens', '--match', '#3B63FB', '--match-light', '#FFFFFF', '--json');
  assert.equal(bad.status, 2);
});

test('spectrum style inspect evaluates inline expressions, --props, --overrides, and file:line', t => {
  const {run} = makeCliRunner(t, 's2');

  // 1. Inline shorthand expansion + @layer separation
  const inline = JSON.parse(
    run(
      'style',
      'inspect',
      "{ font: 'heading-lg', padding: 16, backgroundColor: 'layer-2', borderRadius: 'lg' }",
      '--json'
    )
  );
  assert.equal(inline.apiVersion, 1);
  assert.equal(inline.source.kind, 'inline');
  assert.ok(inline.expandedShorthands.font);
  assert.ok(inline.expandedShorthands.padding);
  assert.ok(inline.className.length > 0);
  assert.ok(inline.layers.length > 0);
  assert.ok(
    inline.layers.every(l => !l.layer.includes(';')),
    'Layer names should not include @layer prelude semicolons'
  );

  // 2. Conditional style with --props + --overrides
  const conditional = JSON.parse(
    run(
      'style',
      'inspect',
      "{ padding: 16, backgroundColor: { default: 'layer-1', isSelected: 'accent' } }",
      '--props',
      '{"isSelected": true}',
      '--overrides',
      '{ padding: 8 }',
      '--json'
    )
  );
  assert.deepEqual(conditional.propsApplied, {isSelected: true});
  assert.ok(conditional.mergedClassName);
  assert.notEqual(conditional.mergedClassName, conditional.className);

  // 3. file:line inspection with top-level static const binding
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-inspect-file-'));
  t.after(() => fs.rmSync(tmpDir, {recursive: true, force: true}));
  const sampleFile = path.join(tmpDir, 'Card.tsx');
  fs.writeFileSync(
    sampleFile,
    [
      "import {style} from '@react-spectrum/s2/style' with {type: 'macro'};",
      'const CARD_PAD = 16;',
      'export const cardClass = style({',
      '  padding: CARD_PAD,',
      "  backgroundColor: 'layer-2'",
      '});'
    ].join('\n')
  );
  const fromFile = JSON.parse(run('style', 'inspect', `${sampleFile}:4`, '--json'));
  assert.equal(fromFile.source.kind, 'file');
  assert.equal(fromFile.source.line, 3);
  assert.ok(fromFile.className.includes('Tf'));
});

test('spectrum style decode decodes atomic classes, postfixes, --css lookup, leading-hyphen args, and collisions', t => {
  const {run} = makeCliRunner(t, 's2');

  // 1. Round-trip inspect -> decode with zero false collision warnings
  const inspected = JSON.parse(
    run(
      'style',
      'inspect',
      "{ font: 'heading-lg', padding: 16, backgroundColor: 'layer-2', borderRadius: 'lg' }",
      '--json'
    )
  );
  const decoded = JSON.parse(run('style', 'decode', inspected.className, '--json'));
  assert.equal(decoded.apiVersion, 1);
  assert.equal(
    decoded.diagnostics.length,
    0,
    `Unexpected diagnostics: ${JSON.stringify(decoded.diagnostics)}`
  );
  assert.ok(
    decoded.decoded.some(d => d.property === '--fs' && d.tokens.includes('heading-lg')),
    'Should decode custom property --fs -> heading-lg'
  );
  assert.ok(
    decoded.decoded.some(d => d.property === 'backgroundColor' && d.tokens.includes('layer-2')),
    'Should decode backgroundColor -> layer-2'
  );
  assert.ok(
    decoded.decoded.some(
      d => d.property === 'fontWeight' && d.conditions.includes(':lang(ja, ko, zh)')
    ),
    'Should decode hashed :lang(ja, ko, zh) condition'
  );

  // 2. Leading-hyphen class names (`-css-x9k2`, `-macro-static-abc`), PR #11104 postfix (`-1_9_0`),
  //    --css resolution, and duplicate-property layer collision detection
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-decode-css-'));
  t.after(() => fs.rmSync(tmpDir, {recursive: true, force: true}));
  const cssFile = path.join(tmpDir, 'bundle.css');
  fs.writeFileSync(
    cssFile,
    ['@layer _.a {', '  .-css-x9k2 { clip-path: inset(0 round 8px); }', '}'].join('\n')
  );

  // Pass `-css-x9k2` as a direct leading-hyphen positional arg (without needing `--`)
  const withCss = JSON.parse(
    run(
      'style',
      'decode',
      '-css-x9k2',
      'g7-1_9_0',
      'g9-1_9_0',
      '-macro-static-abc',
      '--css',
      cssFile,
      '--json'
    )
  );
  const cssMacroEntry = withCss.decoded.find(d => d.className === '-css-x9k2');
  assert.equal(cssMacroEntry.kind, 'css-macro');
  assert.equal(cssMacroEntry.resolvedFromCss, true);
  assert.equal(cssMacroEntry.property, 'clipPath');
  assert.equal(cssMacroEntry.cssValue, 'clip-path: inset(0 round 8px)');

  const g7 = withCss.decoded.find(d => d.className === 'g7-1_9_0');
  assert.equal(g7.kind, 'atomic');
  assert.equal(g7.property, 'backgroundColor');
  assert.equal(g7.cssValue, 'light-dark(rgb(93, 180, 31), rgb(78, 154, 23))');
  assert.ok(g7.tokens.length > 0);

  const macroMeta = withCss.decoded.find(d => d.className === '-macro-static-abc');
  assert.equal(macroMeta.kind, 'dev-metadata');

  assert.ok(
    withCss.diagnostics.some(
      w => w.code === 'DUPLICATE_PROPERTY' && w.property === 'backgroundColor'
    ),
    'Should flag g7-1_9_0 and g9-1_9_0 colliding on backgroundColor in layer _.a'
  );
});

test('spectrum check detects all 8 static macro rules, respects filters/exit codes, and supports --changed', t => {
  const {run, spawn} = makeCliRunner(t, 's2');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-check-'));
  t.after(() => fs.rmSync(tmpDir, {recursive: true, force: true}));

  const badFile = path.join(tmpDir, 'Bad.tsx');
  fs.writeFileSync(
    badFile,
    [
      "import {style} from '@react-spectrum/s2/style';",
      "import {sharedBox} from './shared';",
      'export function Bad({pad}: {pad: number}) {',
      '  const nonStatic = style({padding: pad, ...sharedBox});',
      '  const joined = `${style({display: "flex"})} ${style({padding: 8})}`;',
      '  const tokens = style({',
      "    font: 'body',",
      "    color: 'body',",
      "    padding: '[16px]',",
      "    borderRadius: '[8px]'",
      '  });',
      '  return (',
      '    <div',
      '      className={style({display: "flex"})}',
      "      style={{color: 'red'}}",
      "      UNSAFE_className='legacy'",
      '    >',
      '      {nonStatic}{joined}{tokens}',
      '    </div>',
      '  );',
      '}'
    ].join('\n')
  );

  const cleanFile = path.join(tmpDir, 'Clean.tsx');
  fs.writeFileSync(
    cleanFile,
    [
      "import {style} from '@react-spectrum/s2/style' with {type: 'macro'};",
      "import type {StyleString} from '@react-spectrum/s2/style';",
      "import {mergeStyles} from '@react-spectrum/s2';",
      "import {sharedBox} from './shared' with {type: 'macro'};",
      'const base: StyleString = style({padding: 16, ...sharedBox});',
      'export function Clean({accent}: {accent: string}) {',
      '  return (',
      '    <div',
      "      className={mergeStyles(base, style({display: 'flex', font: 'heading-lg'}))}",
      "      style={{'--custom-accent': accent} as React.CSSProperties}",
      '    />',
      '  );',
      '}'
    ].join('\n')
  );

  // 1. Clean file exits 0 with 0 diagnostics
  const cleanRes = JSON.parse(run('check', cleanFile, '--json'));
  assert.equal(cleanRes.apiVersion, 1);
  assert.equal(cleanRes.errorCount, 0);
  assert.equal(cleanRes.warningCount, 0);

  // 2. Bad file exits with CHECK_FAILED (6) and reports all 8 rules
  const badProc = spawn('check', badFile, '--json');
  assert.equal(badProc.status, 6, `Expected exit code 6, got ${badProc.status}: ${badProc.stderr}`);
  const badRes = JSON.parse(badProc.stdout);
  const rules = new Set(badRes.diagnostics.map(d => d.rule));
  for (const expectedRule of [
    'macro/missing-import-attribute',
    'macro/non-static-arg',
    'macro/concatenated-styles',
    'macro/inline-style-conflict',
    'macro/unattributed-helper',
    'macro/arbitrary-value-has-token',
    'macro/redundant-color-with-font',
    'macro/unsafe-style'
  ]) {
    assert.ok(
      rules.has(expectedRule),
      `Expected rule ${expectedRule}, got: ${[...rules].join(', ')}`
    );
  }

  // 3. --severity error suppresses warnings; warning-only rule exits 0
  const errOnly = spawn('check', badFile, '--severity', 'error', '--json');
  assert.equal(errOnly.status, 6);
  const errOnlyRes = JSON.parse(errOnly.stdout);
  assert.equal(errOnlyRes.warningCount, 0);
  assert.ok(errOnlyRes.errorCount >= 5);

  const warnOnlyRule = spawn('check', badFile, '--rule', 'macro/unsafe-style', '--json');
  assert.equal(warnOnlyRule.status, 0);
  const warnRes = JSON.parse(warnOnlyRule.stdout);
  assert.equal(warnRes.errorCount, 0);
  assert.equal(warnRes.warningCount, 1);

  // 4. --rule filter returns only matching diagnostics
  const oneRule = spawn('check', badFile, '--rule', 'macro/missing-import-attribute', '--json');
  assert.equal(oneRule.status, 6);
  const oneRuleRes = JSON.parse(oneRule.stdout);
  assert.ok(oneRuleRes.diagnostics.length === 1);
  assert.equal(oneRuleRes.diagnostics[0].rule, 'macro/missing-import-attribute');

  // 5. --changed in a temporary git repository inspects only changed/untracked files
  const gitRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-check-git-'));
  t.after(() => fs.rmSync(gitRepo, {recursive: true, force: true}));
  execFileSync('git', ['init', '-q'], {cwd: gitRepo});
  execFileSync('git', ['config', 'user.email', 'test@example.com'], {cwd: gitRepo});
  execFileSync('git', ['config', 'user.name', 'Test'], {cwd: gitRepo});
  fs.writeFileSync(
    path.join(gitRepo, 'CommittedBad.tsx'),
    "import {style} from '@react-spectrum/s2/style';\nexport const x = style({padding: 8});\n"
  );
  execFileSync('git', ['add', '.'], {cwd: gitRepo});
  execFileSync('git', ['commit', '-q', '-m', 'init'], {cwd: gitRepo});
  // Add an untracked clean file; CommittedBad.tsx is unchanged so --changed must skip it
  fs.writeFileSync(
    path.join(gitRepo, 'NewClean.tsx'),
    "import {style} from '@react-spectrum/s2/style' with {type: 'macro'};\nexport const y = style({padding: 8});\n"
  );
  // Copy symlink to repo node_modules so parser resolves from gitRepo
  fs.symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(gitRepo, 'node_modules'));
  const changedClean = spawn('check', '--changed', '--cwd', gitRepo, '--json');
  assert.equal(changedClean.status, 0, changedClean.stderr);
  const changedCleanJson = JSON.parse(changedClean.stdout);
  assert.equal(changedCleanJson.filesChecked, 1);
  assert.equal(changedCleanJson.errorCount, 0);

  // 6. react-aria CLI rejects S2-only style and check commands
  const raCli = makeCliRunner(t, 'react-aria');
  assert.equal(raCli.spawn('style', 'decode', 's').status, 2);
  assert.equal(raCli.spawn('check', cleanFile).status, 2);
});

test('MCP S2 server supports search_s2_tokens match, decode_s2_styles, and inspect_s2_style', async t => {
  const {Client} = await import('@modelcontextprotocol/sdk/client/index.js');
  const {StdioClientTransport} = await import('@modelcontextprotocol/sdk/client/stdio.js');

  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-mcp-macro-'));
  t.after(() => fs.rmSync(tmpCache, {recursive: true, force: true}));

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [S2_MCP_ENTRY, '--version', 'latest', '--cwd', REPO_ROOT],
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      RSP_AGENT_DOCS_SNAPSHOT_SOURCE: SNAPSHOT_SOURCE,
      RSP_AGENT_DOCS_CACHE_DIR: tmpCache
    }
  });
  const client = new Client({name: 'mcp-macro-test-client', version: '1.0.0'}, {});

  try {
    await client.connect(transport);

    // 1. search_s2_tokens with visual color match
    const matchRes = await client.callTool({
      name: 'search_s2_tokens',
      arguments: {match: '#3B63FB', property: 'backgroundColor', mode: 'light'}
    });
    assert.ok(!matchRes.isError, matchRes.content?.[0]?.text);
    assert.match(matchRes.content[0].text, /accent/);

    // 2. inspect_s2_style
    const inspectRes = await client.callTool({
      name: 'inspect_s2_style',
      arguments: {target: "{ padding: 16, backgroundColor: 'layer-2' }"}
    });
    assert.ok(!inspectRes.isError, inspectRes.content?.[0]?.text);
    assert.match(inspectRes.content[0].text, /Evaluated className/);
    assert.match(inspectRes.content[0].text, /@layer _\.a/);

    // 3. decode_s2_styles
    const decodeRes = await client.callTool({
      name: 'decode_s2_styles',
      arguments: {classNames: 'g719 g919'}
    });
    assert.ok(!decodeRes.isError, decodeRes.content?.[0]?.text);
    assert.match(decodeRes.content[0].text, /backgroundColor/);
    assert.match(decodeRes.content[0].text, /Duplicate property/);
  } finally {
    await client.close();
  }
});
