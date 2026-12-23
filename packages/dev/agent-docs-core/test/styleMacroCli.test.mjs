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
import {createCliRunner, getSnapshotSource, loadCore, REPO_ROOT} from './helpers.mjs';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {test} from 'node:test';

const SNAPSHOT_SOURCE = getSnapshotSource();
const corePromise = loadCore();

function makeCliRunner(t, brand = 's2') {
  const run = createCliRunner(t, brand);
  return {run, spawn: run.spawn};
}

test('s2AssetExtractor extracts visual token metadata', async () => {
  const {extractS2Assets} = await import(
    pathToFileURL(path.join(REPO_ROOT, 'packages/dev/s2-docs/scripts/lib/s2AssetExtractor.mjs'))
      .href
  );
  const assets = await extractS2Assets(REPO_ROOT, '1.9.0');
  assert.ok(assets?.styleMacro?.visualTokens, 'visualTokens should be extracted');

  const {visualTokens} = assets.styleMacro;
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

  // 4. --rule filter returns only matching diagnostics (including visual-token color matching)
  const oneRule = spawn('check', badFile, '--rule', 'macro/missing-import-attribute', '--json');
  assert.equal(oneRule.status, 6);
  const oneRuleRes = JSON.parse(oneRule.stdout);
  assert.ok(oneRuleRes.diagnostics.length === 1);
  assert.equal(oneRuleRes.diagnostics[0].rule, 'macro/missing-import-attribute');

  const colorTokenFile = path.join(tmpDir, 'ColorToken.tsx');
  fs.writeFileSync(
    colorTokenFile,
    [
      "import {style} from '@react-spectrum/s2/style' with {type: 'macro'};",
      "export const s = style({backgroundColor: '[#fff]'});"
    ].join('\n')
  );
  const colorRule = spawn(
    'check',
    colorTokenFile,
    '--rule',
    'macro/arbitrary-value-has-token',
    '--json'
  );
  assert.equal(colorRule.status, 0, colorRule.stderr);
  const colorRuleRes = JSON.parse(colorRule.stdout);
  assert.equal(colorRuleRes.diagnostics.length, 1);
  assert.equal(colorRuleRes.diagnostics[0].rule, 'macro/arbitrary-value-has-token');
  assert.match(colorRuleRes.diagnostics[0].message, /'base'/);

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

  // 7. react-aria CLI rejects S2-only check command
  const raCli = makeCliRunner(t, 'react-aria');
  assert.equal(raCli.spawn('check', cleanFile).status, 2);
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

test('check flags template-literal inline style conflicts and only flags concatenating multiple style() outputs', async () => {
  const {runMacroCheck} = await corePromise;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-check-tpl-conflict-'));
  try {
    const file = path.join(tmpDir, 'TemplateConflict.tsx');
    fs.writeFileSync(
      file,
      `
import {style} from '@react-spectrum/s2/style' with {type: 'macro'};
export function App({className}: {className?: string}) {
  const ok1 = className + ' ' + style({padding: 16});
  const ok2 = \`\${className} \${style({padding: 16})}\`;
  const ok3 = clsx(className, style({padding: 16}));
  const ok4 = [className, style({padding: 16})].join(' ');
  const bad1 = \`\${style({padding: 16})} \${style({margin: 8})}\`;
  const bad2 = style({padding: 16}) + ' ' + style({margin: 8});
  const bad3 = clsx(style({padding: 16}), style({margin: 8}));
  const bad4 = [style({padding: 16}), style({margin: 8})].join(' ');
  return (
    <div className={\`\${style({padding: 16})} extra\`} style={{margin: 8}}>
      {ok1}{ok2}{ok3}{ok4}{bad1}{bad2}{bad3}{bad4}
    </div>
  );
}
`
    );
    const checkRes = await runMacroCheck({cwd: REPO_ROOT, paths: [file]});
    const concatDiags = checkRes.diagnostics.filter(d => d.rule === 'macro/concatenated-styles');
    assert.equal(concatDiags.length, 4, JSON.stringify(concatDiags));
    assert.ok(checkRes.diagnostics.some(d => d.rule === 'macro/inline-style-conflict'));
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});

test('check accepts valid spectrum-theme.ts values and produces zero catalog errors across S2 src and stories', async () => {
  const {extractS2Assets} = await import(
    pathToFileURL(path.join(REPO_ROOT, 'packages/dev/s2-docs/scripts/lib/s2AssetExtractor.mjs'))
      .href
  );
  const {checkSourceFile} = await import(
    pathToFileURL(path.join(REPO_ROOT, 'packages/dev/agent-docs-core/dist/check/rules.js')).href
  );
  const {buildStyleCatalogIndex} = await import(
    pathToFileURL(path.join(REPO_ROOT, 'packages/dev/agent-docs-core/dist/check/catalog.js')).href
  );
  const {parseSync} = await import('oxc-parser');
  const {default: glob} = await import('fast-glob');

  const s2Assets = await extractS2Assets(REPO_ROOT, '1.0.0');
  const styleCatalog = buildStyleCatalogIndex(s2Assets);
  assert.ok(styleCatalog);

  const runCatalogCheck = (filePath, src) => {
    const parsed = parseSync(filePath, src);
    const lineStarts = [0];
    for (let i = 0; i < src.length; i++) {
      if (src.charCodeAt(i) === 10) {
        lineStarts.push(i + 1);
      }
    }
    return checkSourceFile(
      parsed.program,
      lineStarts,
      src,
      filePath,
      s2Assets,
      styleCatalog
    ).filter(
      d =>
        d.rule === 'macro/unknown-property' ||
        d.rule === 'macro/invalid-value' ||
        d.rule === 'macro/invalid-condition' ||
        d.rule === 'macro/concatenated-styles'
    );
  };

  // 1. Explicitly verify the previously rejected valid S2 styles pass
  const validSnippet = `
import {style} from '@react-spectrum/s2/style' with {type: 'macro'};
export const s = style({
  color: {default: 'inherit', forcedColors: 'Highlight'},
  gridColumnStart: 1,
  containerType: 'inline-size',
  scrollbarWidth: 'none',
  backgroundColor: 'transparent-overlay-100'
});
`;
  assert.deepEqual(runCatalogCheck('valid.tsx', validSnippet), []);

  // 2. Regression test across S2's own src and stories
  const s2Files = glob.sync(
    [
      'packages/@react-spectrum/s2/src/**/*.{ts,tsx}',
      'packages/@react-spectrum/s2/stories/**/*.{ts,tsx}'
    ],
    {cwd: REPO_ROOT, absolute: true}
  );
  assert.ok(s2Files.length > 100);
  const unexpected = [];
  for (const f of s2Files) {
    let src = fs.readFileSync(f, 'utf8');
    src = src.replace(
      /from\s+['"]\.\.?\/style(?:\/spectrum-theme)?['"]/g,
      "from '@react-spectrum/s2/style'"
    );
    for (const d of runCatalogCheck(f, src)) {
      unexpected.push(`${path.relative(REPO_ROOT, f)}:${d.line} ${d.rule}: ${d.message}`);
    }
  }
  assert.deepEqual(unexpected, []);
});

test('check warns and fails non-zero when style catalog cannot be loaded', async () => {
  const {runMacroCheck} = await import(
    pathToFileURL(path.join(REPO_ROOT, 'packages/dev/agent-docs-core/dist/check/index.js')).href
  );
  const {runAgentDocsCli} = await import(
    pathToFileURL(path.join(REPO_ROOT, 'packages/dev/agent-docs-core/dist/cliRunner.js')).href
  );
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 's2-check-nocatalog-'));
  try {
    const file = path.join(tmpDir, 'Bad.tsx');
    fs.writeFileSync(
      file,
      `
import {style} from '@react-spectrum/s2/style' with {type: 'macro'};
export const s = style({bogus: 1, color: 'nope'});
`
    );
    const emptyCache = path.join(tmpDir, 'empty-cache');
    const res = await runMacroCheck({
      cwd: tmpDir,
      paths: [file],
      offline: true,
      cacheDir: emptyCache,
      snapshotSource: 'http://127.0.0.1:1/unreachable'
    });
    assert.equal(res.ok, false);
    assert.ok(
      res.warnings.some(w => w.code === 'WARN_CATALOG_UNAVAILABLE'),
      `Expected WARN_CATALOG_UNAVAILABLE, got: ${JSON.stringify(res.warnings)}`
    );
    assert.doesNotMatch(res.markdown, /No S2 style macro issues found/);

    let stdout = '';
    const exitCode = await runAgentDocsCli(
      's2',
      '1.0.0',
      [
        'check',
        file,
        '--cwd',
        tmpDir,
        '--offline',
        '--cache-dir',
        emptyCache,
        '--snapshot-source',
        'http://127.0.0.1:1/unreachable',
        '--json'
      ],
      {stdout: chunk => (stdout += chunk), stderr: () => {}}
    );
    assert.notEqual(exitCode, 0);
    const parsed = JSON.parse(stdout);
    assert.equal(parsed.ok, false);
    assert.ok(parsed.warnings.some(w => w.code === 'WARN_CATALOG_UNAVAILABLE'));

    // When there are no files with S2 styles to check (e.g. --changed with no changed files),
    // skip catalog loading and exit 0 even offline.
    const emptyDir = path.join(tmpDir, 'empty-src');
    fs.mkdirSync(emptyDir, {recursive: true});
    const plainFile = path.join(emptyDir, 'plain.ts');
    fs.writeFileSync(plainFile, 'export const x = 1;\n');
    const emptyRes = await runMacroCheck({
      cwd: emptyDir,
      paths: [emptyDir],
      offline: true,
      cacheDir: emptyCache,
      snapshotSource: 'http://127.0.0.1:1/unreachable'
    });
    assert.equal(emptyRes.ok, true);
    assert.equal(emptyRes.warnings.filter(w => w.code === 'WARN_CATALOG_UNAVAILABLE').length, 0);
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});

test('extractS2Assets loads spectrum-theme.ts from a tag checkout without node_modules and fails on theme errors', async () => {
  const {extractS2Assets} = await import(
    pathToFileURL(path.join(REPO_ROOT, 'packages/dev/s2-docs/scripts/lib/s2AssetExtractor.mjs'))
      .href
  );
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 's2-tag-checkout-'));
  try {
    // Copy packages/@react-spectrum/s2/style + package.json (no node_modules in tmpDir)
    // to simulate a release tag checkout.
    const tagStyleDir = path.join(tmpDir, 'packages/@react-spectrum/s2/style');
    fs.cpSync(path.join(REPO_ROOT, 'packages/@react-spectrum/s2/style'), tagStyleDir, {
      recursive: true
    });
    fs.copyFileSync(
      path.join(REPO_ROOT, 'packages/@react-spectrum/s2/package.json'),
      path.join(tmpDir, 'packages/@react-spectrum/s2/package.json')
    );
    const assets = await extractS2Assets(tmpDir, '1.9.0');
    assert.ok(assets, 'Expected S2 assets to be extracted from tag checkout');
    const allProps = new Set(
      Object.values(assets.styleMacro.categories).flatMap(cat => Object.keys(cat))
    );
    assert.ok(allProps.has('containerType'), 'Expected containerType from spectrum-theme.ts');
    assert.ok(allProps.has('scrollbarWidth'), 'Expected scrollbarWidth from spectrum-theme.ts');
    assert.ok(allProps.has('gridColumnStart'), 'Expected gridColumnStart from spectrum-theme.ts');
    assert.ok(
      assets.styleMacro.visualTokens && assets.styleMacro.visualTokens.baseColors.length > 0,
      'Expected visualTokens to be extracted from tag checkout'
    );

    // A broken spectrum-theme.ts must stop generation instead of silently falling back
    fs.writeFileSync(
      path.join(tagStyleDir, 'spectrum-theme.ts'),
      'throw new Error("boom in theme");\n'
    );
    await assert.rejects(() => extractS2Assets(tmpDir, '1.9.0'), /Failed to evaluate S2 theme/);
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});
