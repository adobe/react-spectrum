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
const corePromise = import(
  pathToFileURL(path.join(REPO_ROOT, 'packages/dev/cli/s2/dist/agent-docs-core/src/index.js')).href
);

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
  assert.ok(
    decoder.cssValueToTokens['-webkit-tap-highlight-color']?.['rgba(0,0,0,0)']?.includes('true'),
    'disableTapHighlight should map rgba(0,0,0,0) -> true'
  );
  assert.ok(
    Object.values(decoder.values.backgroundColor || {}).some(v =>
      decoder.cssValueToTokens.backgroundColor?.[v]?.includes('layer-1')
    ),
    'Unindexed theme tokens such as layer-1 should be hashed into decoder.values'
  );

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

  // 7. Unknown --property exits with INVALID_ARGS (2) instead of silently ignoring it
  const badProp = spawn('tokens', '--match', '16px', '--property', 'bogusProp', '--json');
  assert.equal(badProp.status, 2);

  // 8. Malformed dot-only numeric inputs exit with INVALID_ARGS (2) instead of producing NaN
  for (const malformed of ['.', 'rgb(., ., .)', './700']) {
    const res = spawn('tokens', '--match', malformed, '--json');
    assert.equal(res.status, 2, `Expected status 2 for malformed --match '${malformed}'`);
  }

  // 9. Negative numeric --match value parses without needing `--match=...` syntax
  const neg = JSON.parse(run('tokens', '--match', '-16px', '--property', 'margin', '--json'));
  assert.equal(neg.matchKind, 'spacing');
  assert.ok(neg.semanticMatches.length > 0);
});

test('spectrum style inspect evaluates inline expressions, --props, --overrides, and file:line', t => {
  const {run, spawn} = makeCliRunner(t, 's2');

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

  // 2. Conditional style with --props + --overrides actually replaces overridden properties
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
  const mergedDecoded = JSON.parse(run('style', 'decode', conditional.mergedClassName, '--json'));
  assert.equal(
    mergedDecoded.diagnostics.length,
    0,
    `Overridden padding should not leave duplicate classes: ${JSON.stringify(mergedDecoded.diagnostics)}`
  );
  assert.ok(
    mergedDecoded.decoded
      .filter(d => d.property?.startsWith('padding'))
      .every(d => d.cssValue === '0.5rem' || d.cssValue === '8px'),
    'All merged padding classes should reflect the override value (8px / 0.5rem)'
  );

  // 3. file:line inspection with top-level static const binding, aliased import, and CSS isolation
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-inspect-file-'));
  t.after(() => fs.rmSync(tmpDir, {recursive: true, force: true}));
  const sampleFile = path.join(tmpDir, 'Card.tsx');
  fs.writeFileSync(
    sampleFile,
    [
      "import {style as s, centerPadding} from '@react-spectrum/s2/style' with {type: 'macro'};",
      'const CARD_PAD = 16;',
      "const UNRELATED = s({backgroundColor: 'negative'});",
      'export const cardClass = s({',
      '  padding: CARD_PAD,',
      "  backgroundColor: 'layer-2',",
      '  paddingTop: centerPadding()',
      '});'
    ].join('\n')
  );
  const fromFile = JSON.parse(run('style', 'inspect', `${sampleFile}:5`, '--json'));
  assert.equal(fromFile.source.kind, 'file');
  assert.equal(fromFile.source.line, 4);
  assert.ok(fromFile.className.includes('Qf'), 'paddingBottom: 16 should emit Qf');
  assert.ok(
    !fromFile.css.includes('rgb(215, 50, 32)'),
    'CSS from unrelated top-level style() calls should not leak into inspected CSS'
  );

  // 4. allowedOverrides 2nd arg and animation shorthand expansion
  const withAllowed = JSON.parse(
    run('style', 'inspect', "style({ padding: 16, animation: 'spin' }, ['padding'])", '--json')
  );
  assert.ok(withAllowed.expandedShorthands.animation);
  assert.ok(withAllowed.className.length > 0);

  // 5. Error handling: missing file:line -> NOT_FOUND (3); malformed syntax, non-object --props,
  //    or invalid --overrides -> INVALID_ARGS (2)
  assert.equal(spawn('style', 'inspect', 'nonexistent/Missing.tsx:10', '--json').status, 3);
  assert.equal(spawn('style', 'inspect', '{ padding: 16', '--json').status, 2);
  assert.equal(spawn('style', 'inspect', '{ padding: 16 }', '--props', 'null', '--json').status, 2);
  assert.equal(spawn('style', 'inspect', '{ padding: 16 }', '--props', '[]', '--json').status, 2);
  assert.equal(
    spawn(
      'style',
      'inspect',
      '{ padding: 16 }',
      '--overrides',
      "{ padding: 'not-a-token' }",
      '--json'
    ).status,
    2
  );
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

  // 2. Leading-hyphen class names (`-css-x9k2`, `-macro-static-abc`), version postfix (`-1_9_0`),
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

  // 3. Typed custom property (`iconStyle`), `self()` intermediary, arbitrary hashed value,
  //    `layer-1` theme token, and cross-version legacy numeric postfixes
  const iconInspected = JSON.parse(
    run('style', 'inspect', "iconStyle({color: 'positive'})", '--json')
  );
  const iconDecoded = JSON.parse(run('style', 'decode', iconInspected.className, '--json'));
  const iconPrimary = iconDecoded.decoded.find(d => d.customProperty === '--iconPrimary');
  assert.ok(iconPrimary, 'Should decode --iconPrimary from iconStyle');
  assert.deepEqual(iconPrimary.conditions, []);
  assert.ok(
    iconPrimary.tokens.includes('positive'),
    `Expected positive token for --iconPrimary, got: ${JSON.stringify(iconPrimary)}`
  );

  const selfInspected = JSON.parse(
    run(
      'style',
      'inspect',
      "{ marginStart: 16, paddingStart: 'calc(self(marginStart) * 2)' }",
      '--json'
    )
  );
  const selfDecoded = JSON.parse(run('style', 'decode', selfInspected.className, '--json'));
  const selfVar = selfDecoded.decoded.find(d => d.customProperty === '--I');
  assert.ok(selfVar, `Expected self() intermediary --I in ${JSON.stringify(selfDecoded.decoded)}`);
  assert.equal(selfVar.property, 'marginInlineStart');
  assert.equal(selfVar.cssValue, '1rem');
  assert.ok(selfVar.tokens.includes('16'));
  assert.deepEqual(selfVar.conditions, []);

  const customPropInspected = JSON.parse(
    run(
      'style',
      'inspect',
      "{ '--myColor': { type: 'backgroundColor', value: { default: 'layer-2', sm: 'accent' } } }",
      '--json'
    )
  );
  const customPropDecoded = JSON.parse(
    run('style', 'decode', customPropInspected.className, '--json')
  );
  const customPropConditional = customPropDecoded.decoded.find(
    d => d.customProperty && d.conditions.includes('@media (min-width: 40rem)')
  );
  assert.ok(
    customPropConditional,
    `Expected conditional arbitrary custom property entry in ${JSON.stringify(customPropDecoded.decoded)}`
  );
  assert.equal(customPropConditional.property, 'backgroundColor');
  assert.ok(customPropConditional.tokens.includes('accent'));

  const arbitraryAndLayer1 = JSON.parse(
    run('style', 'inspect', "{ paddingTop: '[13px]', backgroundColor: 'layer-1' }", '--json')
  );
  const arbDecoded = JSON.parse(run('style', 'decode', arbitraryAndLayer1.className, '--json'));
  const padTop = arbDecoded.decoded.find(d => d.property === 'paddingTop');
  assert.ok(padTop);
  assert.deepEqual(
    padTop.conditions,
    [],
    `Hashed arbitrary value should not hallucinate conditions: ${JSON.stringify(padTop)}`
  );
  assert.equal(padTop.layer, '_.a');
  const layer1 = arbDecoded.decoded.find(d => d.property === 'backgroundColor');
  assert.ok(layer1);
  assert.ok(layer1.tokens.includes('layer-1'));
  assert.deepEqual(layer1.conditions, []);

  // Cross-version legacy numeric postfixes (e.g. `18` from S2 1.8.0 decoded against 1.9.0)
  const crossVer = JSON.parse(run('style', 'decode', 'g018', 'ga18', '--json'));
  const g018 = crossVer.decoded.find(d => d.className === 'g018');
  const ga18 = crossVer.decoded.find(d => d.className === 'ga18');
  assert.equal(g018.property, 'backgroundColor');
  assert.ok(g018.cssValue !== null, 'g018 should strip postfix 18 and decode value 0');
  assert.equal(ga18.property, 'backgroundColor');
  assert.deepEqual(ga18.conditions, [], 'ga18 should strip postfix 18 instead of 8');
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

  // 5. --changed in a temporary git repository inspects only changed/untracked files within --cwd
  //    (handles renames, spaces, subdirectory scoping, and clean relative paths on macOS /var symlinks)
  const gitRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-check-git-'));
  t.after(() => fs.rmSync(gitRepo, {recursive: true, force: true}));
  execFileSync('git', ['init', '-q'], {cwd: gitRepo});
  execFileSync('git', ['config', 'user.email', 'test@example.com'], {cwd: gitRepo});
  execFileSync('git', ['config', 'user.name', 'Test'], {cwd: gitRepo});
  fs.mkdirSync(path.join(gitRepo, 'pkg-a'), {recursive: true});
  fs.mkdirSync(path.join(gitRepo, 'pkg-b'), {recursive: true});
  fs.writeFileSync(
    path.join(gitRepo, 'CommittedBad.tsx'),
    "import {style} from '@react-spectrum/s2/style';\nexport const x = style({padding: 8});\n"
  );
  execFileSync('git', ['add', '.'], {cwd: gitRepo});
  execFileSync('git', ['commit', '-q', '-m', 'init'], {cwd: gitRepo});
  // Add an untracked bad file in pkg-a and a clean file with spaces in pkg-b
  fs.writeFileSync(
    path.join(gitRepo, 'pkg-a', 'BadA.tsx'),
    "import {style} from '@react-spectrum/s2/style';\nexport const a = style({padding: 8});\n"
  );
  fs.writeFileSync(
    path.join(gitRepo, 'pkg-b', 'Clean File.tsx'),
    "import {style} from '@react-spectrum/s2/style' with {type: 'macro'};\nexport const y = style({padding: 8});\n"
  );
  // Running --changed from pkg-b should only inspect pkg-b (not pkg-a/BadA.tsx)
  const changedSubdir = spawn('check', '--changed', '--cwd', path.join(gitRepo, 'pkg-b'), '--json');
  assert.equal(changedSubdir.status, 0, changedSubdir.stderr);
  const changedSubdirJson = JSON.parse(changedSubdir.stdout);
  assert.equal(changedSubdirJson.filesChecked, 1);
  assert.equal(changedSubdirJson.errorCount, 0);

  // Running --changed from repo root with explicit path `pkg-a` inspects only pkg-a with clean relative path
  const changedFiltered = spawn('check', '--changed', 'pkg-a', '--cwd', gitRepo, '--json');
  assert.equal(changedFiltered.status, 6);
  const changedFilteredJson = JSON.parse(changedFiltered.stdout);
  assert.equal(changedFilteredJson.filesChecked, 1);
  assert.equal(changedFilteredJson.diagnostics[0].file, path.join('pkg-a', 'BadA.tsx'));

  // 6. Macro-imported object member access/calls, lexical shadowing, no duplicate S2 spread diagnostic,
  //    and parse-error warning surfacing
  const edgeCasesFile = path.join(tmpDir, 'EdgeCases.tsx');
  fs.writeFileSync(
    edgeCasesFile,
    [
      "import {style} from '@react-spectrum/s2/style' with {type: 'macro'};",
      "import {tokens, helpers} from './designTokens' with {type: 'macro'};",
      'export function A() {',
      '  const s = style({padding: tokens.cardPadding, ...helpers.card()});',
      '  return <div className={s} />;',
      '}',
      'export function B(s: string) {',
      '  return <div className={`${s} extra`} style={{color: "red"}} />;',
      '}',
      'export function C() {',
      '  const s = "my-custom-class";',
      '  return <div className={`${s} extra`} style={{color: "red"}} />;',
      '}'
    ].join('\n')
  );
  const edgeRes = JSON.parse(run('check', edgeCasesFile, '--json'));
  assert.equal(
    edgeRes.diagnostics.length,
    0,
    `Unexpected diagnostics on valid edge cases: ${JSON.stringify(edgeRes.diagnostics)}`
  );

  // Unattributed spread of `@react-spectrum/s2/style` helper should only emit missing-import-attribute
  const s2SpreadFile = path.join(tmpDir, 'S2Spread.tsx');
  fs.writeFileSync(
    s2SpreadFile,
    [
      "import {style, focusRing} from '@react-spectrum/s2/style';",
      'export const x = style({...focusRing()});'
    ].join('\n')
  );
  const s2SpreadProc = spawn('check', s2SpreadFile, '--json');
  assert.equal(s2SpreadProc.status, 6);
  const s2SpreadRes = JSON.parse(s2SpreadProc.stdout);
  assert.deepEqual(
    s2SpreadRes.diagnostics.map(d => d.rule),
    ['macro/missing-import-attribute']
  );

  // Syntax error in a file mentioning `@react-spectrum/s2/style` emits a PARSE_ERROR warning
  const brokenSyntaxFile = path.join(tmpDir, 'BrokenSyntax.tsx');
  fs.writeFileSync(
    brokenSyntaxFile,
    "import {style} from '@react-spectrum/s2/style' with {type: 'macro'};\nexport const x = style({ padding: 16\n"
  );
  const brokenRes = JSON.parse(run('check', brokenSyntaxFile, '--json'));
  assert.ok(
    brokenRes.warnings.some(w => w.code === 'PARSE_ERROR'),
    `Expected PARSE_ERROR warning, got: ${JSON.stringify(brokenRes.warnings)}`
  );

  // 7. react-aria CLI rejects S2-only style and check commands
  const raCli = makeCliRunner(t, 'react-aria');
  assert.equal(raCli.spawn('style', 'decode', 's').status, 2);
  assert.equal(raCli.spawn('check', cleanFile).status, 2);
});

test('MCP S2 server supports search_s2_tokens match, decode_s2_styles, inspect_s2_style, and check_s2_styles', async t => {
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

    // 4. check_s2_styles
    const checkDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-mcp-check-'));
    t.after(() => fs.rmSync(checkDir, {recursive: true, force: true}));
    const badStyleFile = path.join(checkDir, 'Bad.tsx');
    fs.writeFileSync(
      badStyleFile,
      [
        "import {style} from '@react-spectrum/s2/style' with {type: 'macro'};",
        'export const cls = style({paddingLeft: 16});'
      ].join('\n')
    );
    const checkRes = await client.callTool({
      name: 'check_s2_styles',
      arguments: {paths: [badStyleFile], format: 'json'}
    });
    assert.ok(!checkRes.isError, checkRes.content?.[0]?.text);
    const checkJson = JSON.parse(checkRes.content[0].text);
    assert.equal(checkJson.filesChecked, 1);
    assert.ok(
      checkJson.diagnostics.some(
        d => d.rule === 'macro/unknown-property' && d.suggestion?.includes('paddingStart')
      ),
      `Expected macro/unknown-property for paddingLeft, got: ${JSON.stringify(checkJson.diagnostics)}`
    );
  } finally {
    await client.close();
  }
});

test('style inspect strips dev metadata, warns on silent drops, compacts :lang() rules, and formats errors cleanly', async () => {
  const {inspectStyle} = await corePromise;

  // 1. No dev-only `-macro-static-*` / `loc: undefined:undefined:undefined` noise
  const basic = await inspectStyle({
    cwd: REPO_ROOT,
    target: "{ padding: 16, backgroundColor: 'layer-2' }"
  });
  assert.doesNotMatch(basic.css, /-macro-static-|loc":\s*"undefined/);
  assert.doesNotMatch(basic.className, /-macro-static-/);
  assert.equal(basic.warnings.length, 0);

  // 2. Silent drop detection for unknown properties and invalid bare conditions
  const dropped = await inspectStyle({
    cwd: REPO_ROOT,
    target: "{ paddingLeft: 16, backgroundColor: { default: 'gray-100', hovered: 'gray-200' } }"
  });
  assert.ok(
    dropped.warnings.some(
      w =>
        w.code === 'WARN_SILENT_DROP' &&
        w.message.includes('paddingLeft') &&
        w.message.includes('paddingStart')
    ),
    `Expected WARN_SILENT_DROP for paddingLeft, got: ${JSON.stringify(dropped.warnings)}`
  );
  assert.ok(
    dropped.warnings.some(
      w =>
        w.code === 'WARN_SILENT_DROP' &&
        w.message.includes('hovered') &&
        w.message.includes('isHovered')
    ),
    `Expected WARN_SILENT_DROP for hovered, got: ${JSON.stringify(dropped.warnings)}`
  );
  assert.match(dropped.markdown, /WARN_SILENT_DROP/);

  // 3. Compact `:lang()` font-family output by default, expanded with `full: true`
  const fontCompact = await inspectStyle({
    cwd: REPO_ROOT,
    target: "{ font: 'heading-lg' }"
  });
  assert.match(fontCompact.markdown, /:lang\(\.\.\.\) locale font-family rules omitted/);
  assert.ok(fontCompact.css.includes(':lang('), 'JSON css must stay complete');

  const fontFull = await inspectStyle({
    cwd: REPO_ROOT,
    target: "{ font: 'heading-lg' }",
    full: true
  });
  assert.doesNotMatch(fontFull.markdown, /locale font-family rules omitted/);
  assert.ok(fontFull.markdown.includes(':lang('));

  // 4. Errors do not double the `Error:` prefix
  await assert.rejects(
    () =>
      inspectStyle({
        cwd: REPO_ROOT,
        target: '{ padding: nonStaticVar }'
      }),
    err => {
      assert.doesNotMatch(err.message, /failed:\s*Error:/);
      return true;
    }
  );
});

test('check deduplicates + chains, allows static local consts, emits s2:styling docsId, and validates catalog tokens', async () => {
  const {runMacroCheck} = await corePromise;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-check-fixes-'));
  try {
    const file = path.join(tmpDir, 'Fixture.tsx');
    fs.writeFileSync(
      file,
      `
import {style, iconStyle} from '@react-spectrum/s2/style' with {type: 'macro'};

const size = 16;
const horizontalStack = {display: 'flex', gap: 8};
let mutableSize = 16;

// Valid: local static consts, spreads, opacity colors, variant maps, negative spacing, iconStyle
const valid = style({
  ...horizontalStack,
  padding: size,
  margin: -8,
  backgroundColor: {
    default: 'blue-900/50',
    variant: {
      accent: 'blue-900',
      neutral: 'gray-200'
    }
  },
  '--custom-bg': {type: 'backgroundColor', value: 'gray-100'}
});
const validIcon = iconStyle({size: 'M', color: 'accent'});

// Invalid: chained concatenation should report once, mutable let fails non-static-arg,
// and catalog rules catch unknown property, invalid token values, and bare condition keys.
const a = style({padding: 8});
const b = style({margin: 8});
const joined = a + ' ' + b;

function Bad({prop}: {prop: number}) {
  const fromLet = style({padding: mutableSize});
  const fromParam = style({padding: prop});
  const badCatalog = style({
    paddingLeft: 16,
    backgroundColor: {default: 'blue-999', hovered: 'gray-200'},
    justifyContent: 'flex-start',
    padding: '16px'
  });
  return [valid, validIcon, joined, fromLet, fromParam, badCatalog];
}
export default Bad;
`
    );

    const res = await runMacroCheck({
      paths: [file],
      cwd: REPO_ROOT,
      snapshotSource: SNAPSHOT_SOURCE,
      cacheDir: path.join(tmpDir, 'cache'),
      versionOverride: 'latest'
    });

    // All diagnostics use valid CLI docsId `s2:styling`
    assert.ok(res.diagnostics.length > 0);
    assert.ok(
      res.diagnostics.every(d => d.docsId === 's2:styling'),
      `Expected s2:styling docsId, got: ${JSON.stringify(res.diagnostics.map(d => d.docsId))}`
    );

    // Chained `a + ' ' + b` reports `macro/concatenated-styles` once
    const concatDiags = res.diagnostics.filter(d => d.rule === 'macro/concatenated-styles');
    assert.equal(concatDiags.length, 1);

    // Static local consts (`size`, `horizontalStack`) are accepted; `mutableSize` and `prop` are flagged
    const nonStaticDiags = res.diagnostics.filter(d => d.rule === 'macro/non-static-arg');
    assert.equal(nonStaticDiags.length, 2, JSON.stringify(nonStaticDiags));
    assert.ok(nonStaticDiags.some(d => d.message.includes('mutableSize')));
    assert.ok(nonStaticDiags.some(d => d.message.includes('prop')));

    // Catalog rules catch paddingLeft, blue-999, flex-start, '16px', and hovered
    const unknownProps = res.diagnostics.filter(d => d.rule === 'macro/unknown-property');
    assert.equal(unknownProps.length, 1);
    assert.match(unknownProps[0].message, /paddingLeft/);
    assert.match(unknownProps[0].suggestion || '', /paddingStart/);

    const invalidConds = res.diagnostics.filter(d => d.rule === 'macro/invalid-condition');
    assert.equal(invalidConds.length, 1);
    assert.match(invalidConds[0].message, /hovered/);
    assert.match(invalidConds[0].suggestion || '', /isHovered/);

    const invalidVals = res.diagnostics.filter(d => d.rule === 'macro/invalid-value');
    assert.equal(invalidVals.length, 3, JSON.stringify(invalidVals));
    assert.ok(invalidVals.some(d => d.message.includes('blue-999')));
    assert.ok(
      invalidVals.some(d => d.message.includes('flex-start') && /start/.test(d.suggestion || ''))
    );
    assert.ok(invalidVals.some(d => d.message.includes('16px') && /16/.test(d.suggestion || '')));
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});

test('style inspect exposes structured dropped entries, collapses single-rule :lang layers, and check flags template-literal inline style conflicts', async () => {
  const {inspectStyle, runMacroCheck} = await corePromise;

  // 1. Structured `dropped` field on silent drops
  const droppedRes = await inspectStyle({
    cwd: REPO_ROOT,
    target: "{ paddingLeft: 16, font: 'heading', hovered: { color: 'accent' } }"
  });
  assert.ok(Array.isArray(droppedRes.dropped));
  assert.ok(
    droppedRes.dropped.some(
      item =>
        item.kind === 'property' &&
        item.property === 'paddingLeft' &&
        item.suggestion === 'paddingStart'
    )
  );
  assert.ok(
    droppedRes.dropped.some(item => item.kind === 'condition' && item.property === 'hovered')
  );

  // 2. Single-rule `:lang(...)` layers (@layer _.e.._.i) collapse alongside multi-rule layers when !full
  const fontCompact = await inspectStyle({
    cwd: REPO_ROOT,
    target: "{ font: 'heading-lg', padding: 16 }"
  });
  assert.match(fontCompact.markdown, /:lang\(\.\.\.\) locale font-family rules omitted/);
  assert.doesNotMatch(fontCompact.markdown, /### `@layer _\.[b-i]`/);

  // 3. `macro/inline-style-conflict` still fires when `style()` is interpolated inside a template-literal className
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-check-tpl-conflict-'));
  try {
    const file = path.join(tmpDir, 'TemplateConflict.tsx');
    fs.writeFileSync(
      file,
      `
import {style} from '@react-spectrum/s2/style' with {type: 'macro'};
export function App() {
  return <div className={\`\${style({padding: 16})} extra\`} style={{margin: 8}} />;
}
`
    );
    const checkRes = await runMacroCheck({cwd: REPO_ROOT, paths: [file]});
    assert.ok(checkRes.diagnostics.some(d => d.rule === 'macro/concatenated-styles'));
    assert.ok(checkRes.diagnostics.some(d => d.rule === 'macro/inline-style-conflict'));
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});
