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
import {
  createCliRunner,
  createWorkspaceApp,
  getCliBin,
  getSnapshotSource,
  loadCore,
  makeTempDir,
  REPO_ROOT,
  runCliInProcess,
  writeFile,
  writeSyntheticSlice
} from './helpers.mjs';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {test} from 'node:test';

const SNAPSHOT_SOURCE = getSnapshotSource();

test('CLI finds documented exports by name and offers choices for ambiguous exports', t => {
  const run = createCliRunner(t, 'react-aria');
  const option = JSON.parse(run('api', 'useOption', '--json'));
  assert.equal(option.resolvedId, 'react-aria:ListBox/useListBox');
  assert.deepEqual(
    option.exports.map(item => item.name),
    ['useOption']
  );
  assert.ok(option.exports[0].callSignatures.length > 0);
  assert.match(option.markdown, /useOption\(/);
  assert.deepEqual(option.imports, ["import {useOption} from 'react-aria';"]);

  const ariaOption = JSON.parse(run('api', 'react-aria:useOption', '--json'));
  assert.equal(ariaOption.resolvedId, option.resolvedId);
  assert.deepEqual(ariaOption.exports, option.exports);

  const explicitExportOption = JSON.parse(
    run('api', 'react-aria:ListBox/useListBox', '--export', 'useOption', '--json')
  );
  assert.deepEqual(explicitExportOption.imports, ["import {useOption} from 'react-aria';"]);
  assert.throws(
    () => run('api', 'MenuItem', '--json'),
    err => {
      assert.equal(err.status, 3);
      const {error} = JSON.parse(err.stdout);
      assert.match(error.message, /MenuItem.*more than one/);
      assert.ok(error.suggestions.includes('rac:Menu'));
      assert.ok(error.suggestions.includes('s2:Menu'));
      return true;
    }
  );
  const s2Item = JSON.parse(run('api', 's2:ComboBoxItem', '--json'));
  assert.equal(s2Item.resolvedId, 's2:ComboBox');
  assert.deepEqual(
    s2Item.exports.map(item => item.name),
    ['ComboBoxItem']
  );
});

test('CLI routes Stately utility pages to versioned Stately search, read, and API results', t => {
  const run = createCliRunner(t, 'react-aria');
  const {version} = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'packages/react-stately/package.json'), 'utf8')
  );
  for (const name of ['useListData', 'useTreeData', 'useAsyncList']) {
    const id = `react-stately:${name}`;
    const search = JSON.parse(run('search', name, '--library', 'react-stately', '--json'));
    assert.equal(search.results[0].id, id);
    assert.equal(search.results[0].provenance.packageVersion, version);
    const read = JSON.parse(run('read', id, '--json')).results[0];
    assert.ok(read.ok);
    assert.equal(read.entry.packageName, 'react-stately');
    assert.equal(read.provenance.packageVersion, version);
    const api = JSON.parse(run('api', id, '--export', name, '--json'));
    assert.equal(api.provenance.packageVersion, version);
    assert.ok(api.exports[0].callSignatures.length > 0);
  }

  const exact = JSON.parse(run('search', 'useListData', '--json'));
  assert.equal(exact.results[0].id, 'react-stately:useListData');
  const mixed = JSON.parse(
    run('api', 'react-aria:ListBox/useListBox', '--export', 'useListBox', '--json')
  );
  assert.equal(mixed.provenance.packageName, 'react-aria');

  const related = JSON.parse(run('search', 'useList', '--library', 'react-stately', '--json'));
  assert.ok(related.results.length > 0);
  assert.ok(related.warnings.some(w => w.code === 'WARN_NO_EXACT_HOOK_MATCH'));
  const undocumented = JSON.parse(run('search', 'react-stately:useNoSuchHook', '--json'));
  assert.deepEqual(undocumented.results, []);
  assert.deepEqual(undocumented.warnings, []);
});

test('CLI resolves Stately from a matching React Aria snapshot and explains absent coverage', t => {
  const run = createCliRunner(t, 'react-aria');
  const cwd = makeTempDir(t, 'rsp-test-stately-');
  const search = version =>
    JSON.parse(
      run('search', 'react-stately:useListData', '--cwd', cwd, '--version', version, '--json')
    );
  const available = search('react-aria@latest');
  assert.equal(available.libraryFilter, 'react-stately');
  assert.equal(available.results[0].id, 'react-stately:useListData');

  const missing = search('@internationalized/date@latest');
  assert.deepEqual(missing.results, []);
  assert.ok(
    missing.warnings.some(
      w => w.code === 'WARN_LIBRARY_UNAVAILABLE' && w.packageName === 'react-stately'
    )
  );
  for (const command of ['read', 'api']) {
    assert.throws(
      () =>
        run(
          command,
          'react-stately:useListData',
          '--cwd',
          cwd,
          '--version',
          '@internationalized/date@latest',
          '--json'
        ),
      err => {
        assert.equal(err.status, 3);
        const response = JSON.parse(err.stdout);
        assert.equal((response.error ?? response.results[0].error).code, 'ERR_SNAPSHOT_NOT_FOUND');
        return true;
      }
    );
  }
});

test('CLI suggests nearby IDs and ranks results that cover the query intent', t => {
  const run = createCliRunner(t);
  assert.throws(
    () => run('read', 's2:Buton', 's2:Mneu', '--json'),
    err => {
      assert.equal(err.status, 3);
      const {results} = JSON.parse(err.stdout);
      assert.deepEqual(
        results.map(miss => miss.error.suggestions[0]),
        ['s2:Button', 's2:Menu']
      );
      for (const miss of results) {
        assert.ok(miss.error.suggestions.every(id => id.startsWith('s2:')));
      }
      return true;
    }
  );
  const dropdown = JSON.parse(run('search', 'searchable dropdown', '--json'));
  assert.equal(dropdown.results[0].id, 's2:ComboBox');
  assert.ok(dropdown.results.some(hit => hit.id === 'rac:Select'));
  const currency = JSON.parse(run('search', 'format currency', '--json'));
  assert.equal(currency.results[0].id, 'internationalized:number/NumberFormatter');
  assert.ok(currency.results.some(hit => hit.id === 'internationalized:date/DateFormatter'));

  // S2 search ranks s2:ComboBox ahead of react-stately hooks and /testing guides
  const asyncSearch = JSON.parse(run('search', 'ComboBox async loading', '--limit', '5', '--json'));
  assert.equal(asyncSearch.results[0]?.id, 's2:ComboBox');

  const pickerSearch = JSON.parse(
    run('search', 'searchable picker dialog', '--limit', '10', '--json')
  );
  const comboRank = pickerSearch.results.findIndex(r => r.id === 's2:ComboBox');
  const testingRank = pickerSearch.results.findIndex(r => r.id.endsWith('/testing'));
  assert.ok(
    comboRank >= 0 && comboRank < 5,
    `Expected s2:ComboBox in top 5, got rank ${comboRank}`
  );
  assert.ok(testingRank === -1 || testingRank > comboRank);
});

test('CLI surfaces complete summaries, companion imports, and playground initialProps', t => {
  const s2 = createCliRunner(t, 's2');
  const ra = createCliRunner(t, 'react-aria');

  const actionMenu = JSON.parse(s2('read', 's2:ActionMenu', '--json')).results[0].entry;
  assert.equal(
    actionMenu.summary,
    'Combines an ActionButton with a Menu for simple "more actions" use cases.'
  );
  const combo = JSON.parse(s2('read', 's2:ComboBox', '--json')).results[0].entry;
  const comboImports = combo.imports.filter(line => line.includes('@react-spectrum/s2/ComboBox'));
  assert.equal(comboImports.length, 1);
  assert.equal([...comboImports[0].matchAll(/\bComboBoxItem\b/g)].length, 1);
  assert.match(comboImports[0], /ComboBoxSection/);
  assert.ok(
    !combo.imports.some(line => line.includes('@react-spectrum/s2/Avatar')),
    'Should not leak unrelated example imports like Avatar into ComboBox imports'
  );
  const racButton = JSON.parse(s2('read', 'rac:Button', '--json')).results[0].entry;
  assert.ok(
    !racButton.imports.some(line => line.includes(' as ')),
    'Should strip local example aliases like `Button as RACButton`'
  );

  // Hook pages import state hooks from react-stately, not react-aria
  const useComboBoxImports = JSON.parse(
    ra('read', 'react-aria:ComboBox/useComboBox', '--sections', 'usage', '--json')
  ).results[0].entry.imports;
  assert.ok(
    useComboBoxImports.some(line => /\buseComboBox\b/.test(line) && /from 'react-aria'/.test(line)),
    useComboBoxImports.join('\n')
  );
  assert.ok(
    useComboBoxImports.some(
      line => /\buseComboBoxState\b/.test(line) && /from 'react-stately'/.test(line)
    ),
    useComboBoxImports.join('\n')
  );
  assert.ok(
    !useComboBoxImports.some(
      line => /\buseComboBoxState\b/.test(line) && /from 'react-aria'/.test(line)
    )
  );

  // Companion imports and primitive RAC api lookups
  const s2DialogImports = JSON.parse(
    s2('read', 's2:Dialog', '--sections', 'usage', '--json')
  ).results[0].entry.imports.join('\n');
  for (const sym of ['ButtonGroup', 'Heading', 'Header', 'Content', 'Footer', 'CustomDialog']) {
    assert.ok(s2DialogImports.includes(sym), `s2:Dialog imports missing ${sym}`);
  }
  const racComboImports = JSON.parse(
    ra('read', 'rac:ComboBox', '--sections', 'usage', '--json')
  ).results[0].entry.imports.join('\n');
  for (const sym of ['Label', 'Group', 'Input', 'Button', 'Popover', 'ListBox']) {
    assert.ok(racComboImports.includes(sym), `rac:ComboBox imports missing ${sym}`);
  }
  for (const prim of ['rac:Input', 'Label', 'Heading']) {
    assert.equal(JSON.parse(ra('api', prim, '--json')).exports.length, 1);
  }

  // Playground examples keep their initialProps, clean snippets, and overview examples
  const alertDialogMd = s2('read', 's2:Dialog', '--section', 'alert-dialog');
  assert.match(alertDialogMd, /title="Publish Document"/);
  assert.match(alertDialogMd, /primaryActionLabel="Publish"/);
  assert.match(alertDialogMd, /Would you like to publish this document now/);
  assert.doesNotMatch(alertDialogMd, /\{props\.children\}|PROPS/);
  const s2ComboMd = s2('read', 's2:ComboBox', '--sections', 'usage', '--max-tokens', '1500');
  assert.match(s2ComboMd, /<ComboBox label="Ice cream flavor" placeholder="Select a flavor">/);

  for (const id of ['s2:Avatar', 's2:Badge', 's2:Button']) {
    const md = s2('read', id, '--sections', 'usage', '--max-tokens', '1500');
    assert.match(md, /```tsx/, `${id} must include a JSX overview example`);
  }
  const racGettingStarted = ra(
    'read',
    'rac:getting-started',
    '--sections',
    'guide',
    '--max-tokens',
    '4000'
  );
  assert.match(racGettingStarted, /npm install react-aria-components/);
  assert.doesNotMatch(racGettingStarted, /and which can help/);
});

test('CLI reads full docs, lists/selects sections (including nested subsections), and rewrites links', t => {
  const s2 = createCliRunner(t, 's2');
  const ra = createCliRunner(t, 'react-aria');
  const read = (...args) => s2('read', 's2:ComboBox', ...args);

  const markdown = read();
  assert.equal(markdown, read('--sections', 'all'));
  const filtered = read('--sections', 'usage,api');
  assert.ok(Buffer.byteLength(filtered) <= Buffer.byteLength(markdown));
  assert.equal([...filtered.matchAll(/^## API$/gm)].length, 1);
  assert.match(markdown, /<ComboBoxSection/);
  assert.match(markdown, /onLoadMore=\{list\.loadMore\}/);
  assert.match(markdown, /### `ComboBoxItem/);
  assert.doesNotMatch(markdown, /\]\(collections\?component=ComboBox\)/);
  assert.match(markdown, /\]\(s2:collections\)/);

  const {
    results: [usage]
  } = JSON.parse(read('--sections', 'usage', '--json'));
  assert.ok(usage.ok);
  for (const heading of ['Asynchronous loading', 'Selection', 'Forms']) {
    const section = usage.entry.sections.find(s => s.heading === heading);
    assert.ok(section, `Expected the ComboBox usage section ${heading}`);
    assert.ok(markdown.includes(section.markdown), `Expected the full content for ${heading}`);
  }

  // --list-sections and --section selection + pagination
  const outline = read('--list-sections');
  assert.match(outline, /Asynchronous loading \(`asynchronous-loading`, usage\)/);
  assert.doesNotMatch(outline, /Star Wars Character Lookup|## Imports/);
  const {
    results: [index]
  } = JSON.parse(read('--list-sections', '--json'));
  assert.equal(index.entry, undefined);
  assert.equal(index.markdown, undefined);
  assert.ok(index.sectionIndex.some(s => s.id === 'api:ComboBoxItem'));
  const section = index.sectionIndex.find(s => s.heading === 'Asynchronous loading');
  assert.deepEqual(section, {
    id: 'asynchronous-loading',
    heading: 'Asynchronous loading',
    category: 'usage',
    level: 3
  });

  const sectionMd = read('--section', 'asynchronous loading');
  assert.match(sectionMd, /^### Asynchronous loading$/m);
  assert.match(sectionMd, /Star Wars Character Lookup/);
  assert.doesNotMatch(sectionMd, /^## (Forms|Imports|API)$/m);
  const {
    results: [byId]
  } = JSON.parse(read('--section', section.id, '--json'));
  assert.deepEqual(byId.includedSections, [section.id]);
  assert.deepEqual(
    byId.entry.sections.map(s => s.heading),
    ['Asynchronous loading']
  );
  assert.deepEqual(byId.entry.exports, []);

  const {
    results: [multiple]
  } = JSON.parse(read('--section', 'api:ComboBoxItem', '--section', 'Forms', '--json'));
  assert.deepEqual(multiple.includedSections, ['forms', 'api:ComboBoxItem']);
  assert.deepEqual(
    multiple.entry.exports.map(exp => exp.name),
    ['ComboBoxItem']
  );
  const {
    results: [apiIndex]
  } = JSON.parse(read('--sections', 'api', '--list-sections', '--json'));
  assert.ok(apiIndex.sectionIndex.length > 0);
  assert.ok(apiIndex.sectionIndex.every(s => s.category === 'api'));

  const selectionArgs = [
    '--section',
    'Asynchronous loading',
    '--section',
    'Forms',
    '--max-tokens',
    '470'
  ];
  const first = read(...selectionArgs);
  assert.ok(Buffer.byteLength(first) <= 470 * 4);
  assert.match(first, /Star Wars Character Lookup/);
  assert.doesNotMatch(first, /^## Forms$/m);
  assert.match(first, /--section 'Asynchronous loading' --section Forms/);
  const cursor = first.match(/--cursor ([\w.]+)/)?.[1];
  assert.ok(cursor);
  const next = read(...selectionArgs, '--cursor', cursor);
  assert.ok(Buffer.byteLength(next) <= 470 * 4);
  assert.match(next, /^## Forms$/m);
  assert.doesNotMatch(next, /Star Wars Character Lookup|--cursor/);

  assert.throws(
    () => read('--section', 'Asynchronous loadig', '--json'),
    err => {
      assert.equal(err.status, 3);
      const {
        results: [miss]
      } = JSON.parse(err.stdout);
      assert.equal(miss.error.code, 'ERR_SECTION_NOT_FOUND');
      assert.equal(miss.error.suggestions[0], 'asynchronous-loading');
      return true;
    }
  );

  // Guide/styling sections, summary dedupe, nested subsections, deduplicated Dialog sections
  const guideMd = s2('read', 's2:guide/implementation-guidance');
  const firstSentence = 'Use subpath imports matching the documentation';
  assert.equal([...guideMd.matchAll(new RegExp(firstSentence, 'g'))].length, 1);

  const guidanceDialogMd = s2(
    'read',
    's2:guide/implementation-guidance',
    '--section',
    'shared-state-in-dialog'
  );
  assert.match(guidanceDialogMd, /Shared state in `Dialog`/);
  assert.match(guidanceDialogMd, /above `<Dialog>`/);

  const s2Styling = JSON.parse(
    s2('read', 's2:styling', '--sections', 'guide,usage', '--max-tokens', '4000', '--json')
  ).results[0];
  assert.ok(
    s2Styling.entry.sections.length > 2,
    's2:styling --sections guide,usage must return body'
  );
  assert.doesNotMatch(s2Styling.markdown || '', /\\\[below\\\]/);

  const racStylingList = ra('read', 'rac:styling', '--list-sections');
  assert.match(racStylingList, /Render props \(`render-props`, styling\)/);
  assert.match(racStylingList, /CSS variables \(`css-variables`, styling\)/);

  const racStyling = JSON.parse(
    ra('read', 'rac:styling', '--sections', 'styling', '--max-tokens', '6000', '--json')
  ).results[0];
  assert.ok(racStyling.entry.sections.some(s => s.id === 'render-props'));
  assert.ok(racStyling.entry.sections.some(s => s.id === 'css-variables'));
  assert.equal(
    racStyling.entry.imports.length,
    0,
    'rac:styling must not scrape unrelated example imports'
  );

  const emptySections = JSON.parse(s2('read', 's2:Button', '--sections', 'testing', '--json'));
  assert.ok(emptySections.warnings.some(w => w.code === 'WARN_SECTIONS_EMPTY'));

  const macroUtils = JSON.parse(
    s2('read', 's2:style-macro', '--section', 'utilities', '--max-tokens', '4000', '--json')
  ).results[0];
  assert.ok(macroUtils.includedSections.includes('utilities'));
  assert.ok(macroUtils.includedSections.includes('iconstyle'));
  assert.ok(macroUtils.includedSections.includes('api:mergeStyles'));

  const comboValue = JSON.parse(
    ra('read', 'rac:ComboBox', '--section', 'value', '--max-tokens', '4000', '--json')
  ).results[0];
  assert.ok(comboValue.includedSections.includes('value'));
  assert.ok(comboValue.includedSections.includes('input-value'));
  assert.ok(comboValue.includedSections.includes('fully-controlled'));

  const dialogSections = s2('read', 's2:Dialog', '--list-sections');
  assert.doesNotMatch(dialogSections, /\(`dialog`,/);
  assert.match(dialogSections, /Dialog \(`api:Dialog`, api\)/);

  const truncatedDialog = s2('read', 's2:Dialog', '--max-tokens', '300');
  assert.match(truncatedDialog, /Continue with `[^`]+--cursor \S+[^`]*`\./);
  assert.doesNotMatch(truncatedDialog, /Continue with `[^`]+ `\./);
});

test('CLI budgets rendered Markdown and resumes filtered reads without repeating content', t => {
  const run = createCliRunner(t);
  const args = ['read', 's2:ComboBox', '--sections', 'usage,api'];
  const first = run(...args, '--max-tokens', '3000');
  assert.ok(Buffer.byteLength(first) <= 3000 * 4);
  assert.match(first, /Star Wars Character Lookup/);
  const cursor = first.match(/--cursor ([\w.]+)/)?.[1];
  assert.ok(cursor);
  const rest = run(...args, '--cursor', cursor);
  assert.match(rest, /### `ComboBoxItem/);
  assert.doesNotMatch(rest, /Star Wars Character Lookup|^## Imports$/m);

  const full = JSON.parse(run(...args, '--json'));
  assert.ok(full.results[0].entry);
  assert.equal(full.results[0].markdown, undefined);
  assert.equal(full.resolution, undefined);
  const boundedArgs = [...args, '--json', '--json-content', 'markdown', '--include-resolution'];
  const boundedRaw = run(...boundedArgs, '--max-tokens', '4000');
  assert.ok(Buffer.byteLength(boundedRaw) <= 4000 * 4);
  const bounded = JSON.parse(boundedRaw);
  const page = bounded.results[0];
  assert.ok(bounded.resolution.packages['@react-spectrum/s2']);
  assert.ok(page.markdown);
  assert.equal(page.entry, undefined);

  const seen = new Set();
  let current = page;
  for (let i = 0; i < 25; i++) {
    for (const id of current.includedSections) {
      assert.ok(!seen.has(id), `Repeated section ${id}`);
      seen.add(id);
    }
    if (!current.nextCursor) {
      break;
    }
    const raw = run(...boundedArgs, '--max-tokens', '4000', '--cursor', current.nextCursor);
    assert.ok(Buffer.byteLength(raw) <= 4000 * 4);
    current = JSON.parse(raw).results[0];
  }
  assert.equal(current.truncated, false);
  assert.deepEqual([...seen], full.results[0].includedSections);
  assert.throws(
    () => run('read', 's2:ComboBox', '--cursor', cursor, '--json'),
    err => err.status === 2 && /does not match/.test(JSON.parse(err.stdout).error.message)
  );
});

test('CLI reports missing auxiliary slices only when relevant to the query', t => {
  const run = createCliRunner(t);
  const cwd = makeTempDir(t, 'rsp-test-cli-warnings-');
  createWorkspaceApp(cwd, {'react-stately': '1.0.0'}, {name: 'app'});

  const opts = ['--cwd', cwd, '--version', '@react-spectrum/s2@latest', '--json'];
  for (const args of [
    ['read', 's2:Button'],
    ['search', 'Button'],
    ['search', 'Button', '--library', 's2'],
    ['tokens', '--property', 'gap'],
    ['icons', 'Edit']
  ]) {
    const payload = JSON.parse(run(...args, ...opts));
    assert.ok(!payload.warnings.some(w => w.code === 'WARN_AUX_PACKAGE_SLICE_UNAVAILABLE'));
  }
  const resolve = JSON.parse(run('resolve', ...opts));
  assert.ok(
    resolve.warnings.some(
      w => w.packageName === 'react-stately' && w.code === 'WARN_AUX_PACKAGE_SLICE_UNAVAILABLE'
    )
  );
  const search = JSON.parse(run('search', 'collection', '--library', 'react-stately', ...opts));
  assert.ok(
    search.warnings.some(
      w => w.packageName === 'react-stately' && w.code === 'WARN_AUX_PACKAGE_SLICE_UNAVAILABLE'
    )
  );
});

test('CLI preserves API signatures, render props, constraints, and instantiated generic types', t => {
  const s2 = createCliRunner(t, 's2');
  const ra = createCliRunner(t, 'react-aria');

  // Hook & class pages
  const hook = ra('api', 'react-aria:Button/useButton', '--export', 'useButton');
  assert.match(
    hook,
    /useButton\(props: AriaButtonOptions<['"]button['"]>, ref: RefObject<HTMLButtonElement \| null>\): ButtonAria/
  );
  assert.match(hook, /AriaButtonOptions<['"]a['"]>.*RefObject<HTMLAnchorElement \| null>/);
  const date = ra('read', 'internationalized:date/CalendarDate');
  assert.match(date, /`CalendarDate` \(class\)/);
  assert.match(date, /new CalendarDate\(2022, 2, 3\)/);
  assert.match(date, /date\.add\(\{weeks: 1\}\)/);
  const dateApi = JSON.parse(ra('api', 'internationalized:date/CalendarDate', '--json'));
  const calendarDateExport = dateApi.exports.find(e => e.name === 'CalendarDate');
  assert.ok(calendarDateExport);
  assert.ok(
    calendarDateExport.callSignatures.some(s => s.signature.startsWith('new CalendarDate('))
  );
  assert.ok(calendarDateExport.props.some(p => p.name === 'year'));
  assert.ok(calendarDateExport.props.some(p => p.name === 'add'));

  // Button a11y constraints (S2 & RAC) do NOT ask for <Label>, while rac:ComboBox still does
  const s2BtnApi = JSON.parse(s2('api', 's2:Button', '--json'));
  const racBtnApi = JSON.parse(s2('api', 'rac:Button', '--json'));
  const racComboApi = JSON.parse(ra('api', 'rac:ComboBox', '--export', 'ComboBox', '--json'));
  assert.ok(
    !s2BtnApi.exports[0].constraints.some(c => c.description.includes('<Label>')),
    `s2:Button should not require <Label>: ${JSON.stringify(s2BtnApi.exports[0].constraints)}`
  );
  assert.ok(
    !racBtnApi.exports[0].constraints.some(c => c.description.includes('<Label>')),
    `rac:Button should not require <Label>: ${JSON.stringify(racBtnApi.exports[0].constraints)}`
  );
  assert.ok(
    racComboApi.exports[0].constraints.some(c => c.description.includes('<Label>')),
    'rac:ComboBox should still document <Label> constraint'
  );
  assert.ok(
    !racComboApi.exports[0].constraints.some(c => c.props.includes('selectedKey')),
    'Deprecated selectedKey must be omitted from Constraints by default'
  );

  const overlayArrowApi = JSON.parse(
    ra('api', 'rac:Popover', '--export', 'OverlayArrow', '--json')
  );
  assert.ok(
    !overlayArrowApi.exports[0].constraints.some(c => c.description.includes('accessible name'))
  );

  // ListBoxItem & ModalOverlay render props, filtered React DOM events, and instantiated generics
  const listBoxItemRp = JSON.parse(
    ra('api', 'rac:ListBox', '--export', 'ListBoxItem', '--render-props', '--json')
  );
  assert.ok(listBoxItemRp.exports[0].renderProps.some(rp => rp.name === 'isSelected'));
  const modalOverlayRp = JSON.parse(
    ra('api', 'rac:Modal', '--export', 'ModalOverlay', '--render-props', '--json')
  );
  assert.ok(modalOverlayRp.exports[0].renderProps.some(rp => rp.name === 'isEntering'));

  const modalOverlayApi = JSON.parse(ra('api', 'rac:Modal', '--export', 'ModalOverlay', '--json'));
  assert.ok(modalOverlayApi.exports[0].events.length < 15);
  assert.ok(modalOverlayApi.exports[0].events.some(e => e.name === 'onOpenChange'));

  const propType = (api, name) =>
    [...api.exports[0].props, ...api.exports[0].events].find(p => p.name === name)?.type;
  assert.equal(propType(modalOverlayApi, 'children'), 'ChildrenOrFunction<ModalRenderProps>');
  assert.notEqual(propType(racComboApi, 'value'), 'T');
  assert.doesNotMatch(propType(racComboApi, 'onChange'), /\(value: C\)/);
  assert.equal(propType(racComboApi, 'style'), 'StyleOrFunction<ComboBoxRenderProps>');

  // mergeStyles rest param & useAsyncList return/callback types
  const mergeStylesMd = s2('read', 's2:style-macro', '--section', 'api:mergeStyles');
  assert.match(mergeStylesMd, /mergeStyles\(\.\.\.styles:/);
  assert.doesNotMatch(mergeStylesMd, /#### Props|\bsplice\b|\bconcat\b/);

  const asyncListApi = JSON.parse(ra('api', 'react-stately:useAsyncList', '--json'));
  const asyncListExport = asyncListApi.exports[0];
  assert.ok(asyncListExport.returnTypeMembers?.some(m => m.name === 'items'));
  assert.ok(asyncListExport.returnTypeMembers?.some(m => m.name === 'loadMore'));
  assert.ok(asyncListExport.callbackOptions?.some(opt => opt.name === 'AsyncListLoadOptions'));
  assert.match(asyncListApi.markdown, /### Return Value/);
  assert.match(asyncListApi.markdown, /### Callback Option: `AsyncListLoadOptions`/);

  // api --prop formatting & requested distinction
  const avatarSize = s2('api', 's2:Avatar', '--prop', 'size');
  assert.doesNotMatch(avatarSize, /\| `size` \| `\|/);
  const menuTrigger = s2('api', 's2:ComboBox', '--prop', 'menuTrigger');
  assert.match(menuTrigger, /'input' \\\| 'focus' \\\| 'manual'/);
  const racComboItems = ra('api', 'rac:ComboBox', '--prop', 'items');
  assert.match(racComboItems, /\*\(requested\)\*/);
  assert.match(racComboItems, /related export/);
});

test('CLI tokens cover spacing scales, multi-word matching, limits, ranking, and value filtering', t => {
  const run = createCliRunner(t);
  const tokens = (...args) => JSON.parse(run('tokens', '--json', ...args));
  const baseSpacing = [
    '0',
    '2',
    '4',
    '8',
    '12',
    '16',
    '20',
    '24',
    '28',
    '32',
    '36',
    '40',
    '44',
    '48',
    '56',
    '64',
    '80',
    '96'
  ];
  for (const property of ['padding', 'gap', 'scrollPadding']) {
    const {properties, markdown} = tokens('--property', property);
    const entry = properties.find(p => p.property === property);
    assert.deepEqual(
      entry.matchedValues.filter(value => /^\d+$/.test(value)),
      baseSpacing,
      property
    );
    assert.equal(entry.totalValueCount, entry.matchedValues.length);
    assert.ok(markdown.includes('`96`'));
    if (property === 'scrollPadding') {
      assert.equal(properties.length, 1);
      const {properties: allScrollPadding} = tokens('scrollPadding');
      assert.equal(allScrollPadding.length, 7);
      for (const item of allScrollPadding) {
        assert.deepEqual(item.matchedValues, baseSpacing, item.property);
      }
    } else {
      assert.ok(entry.matchedValues.includes('edge-to-text'));
    }
  }
  const {
    properties: [pad]
  } = tokens('24', '--property', 'paddingTop');
  assert.deepEqual(pad.matchedValues, ['24']);
  const {
    properties: [margin]
  } = tokens('--property', 'marginTop', '--', '-24');
  assert.deepEqual(margin.matchedValues, ['-24']);

  // Limit, ranking, multi-word queries, and omitting internal group names
  const limitedTokens = tokens('padding', '--limit', '5');
  assert.equal(limitedTokens.properties.length, 5);
  assert.ok(limitedTokens.totalMatchedProperties > 5);
  assert.equal(tokens('--property', 'padding').properties[0]?.property, 'padding');

  const blue = tokens('blue background');
  const background = blue.properties.find(p => p.property === 'backgroundColor');
  assert.ok(background);
  assert.ok(background.matchedValues.length > 0);
  assert.ok(background.matchedValues.every(value => value.includes('blue')));

  const blueSubtle = tokens('blue subtle', '--property', 'backgroundColor');
  assert.equal(blueSubtle.properties.length, 1);
  assert.deepEqual(blueSubtle.properties[0].matchedValues, ['blue-subtle']);
  assert.equal(blueSubtle.properties[0].matchingValueCount, 1);
  assert.ok(blueSubtle.properties[0].totalValueCount > 1);
  assert.doesNotMatch(blueSubtle.markdown, /\(\+\d+ more\)/);

  const allBgProp = tokens('--property', 'backgroundColor').properties.find(
    p => p.property === 'backgroundColor'
  );
  assert.ok(allBgProp);
  assert.equal(allBgProp.matchingValueCount, allBgProp.totalValueCount);
  assert.ok(allBgProp.matchingValueCount > allBgProp.matchedValues.length);
  assert.match(run('tokens', '--property', 'backgroundColor'), /--limit <N>/);

  const borderTokens = tokens('borderColor');
  assert.equal(borderTokens.properties[0].property, 'borderColor');
  assert.ok(!borderTokens.properties[0].matchedValues.includes('baseColors'));
  assert.ok(borderTokens.properties[0].valueNotes?.some(n => n.includes('gray-25')));

  const colorEntry = tokens('color').properties.find(p => p.property === 'color');
  assert.ok(colorEntry.matchedValues.includes('neutral'));
  assert.ok(colorEntry.matchedValues.includes('heading'));
  assert.ok(!colorEntry.matchedValues.includes('baseColors'));
  assert.deepEqual(
    tokens('--property', 'color').properties.map(p => p.property),
    ['color']
  );

  const missing = tokens('zzzz-no-such-token');
  assert.deepEqual(missing.properties, []);
  assert.match(
    missing.markdown,
    /No style macro properties or values matched query `zzzz-no-such-token`/
  );
});

test('CLI icons resolve aliases, rank exact names first, and report unmatched terms', t => {
  const run = createCliRunner(t);
  const icons = (...args) => JSON.parse(run('icons', '--json', ...args));

  const pencil = icons('pencil');
  assert.ok(pencil.matches.includes('Edit'));
  assert.equal(pencil.importExample, "import Edit from '@react-spectrum/s2/icons/Edit';");
  assert.ok(pencil.markdown.includes(pencil.importExample));

  for (const args of [[], ['--illustrations']]) {
    const missing = icons('zzzz-no-such-asset', ...args);
    assert.deepEqual(missing.matches, []);
    assert.equal(missing.importExample, '');
    assert.match(missing.markdown, /No matching names found/);
    assert.doesNotMatch(missing.markdown, /import |```/);
  }

  const edit = icons('edit');
  assert.equal(edit.matches[0], 'Edit');
  assert.ok(edit.matches.includes('CalendarEdit'));
  assert.equal(edit.importExample, "import Edit from '@react-spectrum/s2/icons/Edit';");
  assert.deepEqual(edit.unmatchedTerms, []);

  const mixed = icons('pencil', 'zzzz-no-such-asset');
  assert.ok(mixed.matches.includes('Edit'));
  assert.deepEqual(mixed.unmatchedTerms, ['zzzz-no-such-asset']);
  assert.match(mixed.markdown, /No matches for: `zzzz-no-such-asset`/);
});

test('CLI api warns about unique unmatched props, omits empty exports, and supports library prefixes', t => {
  const run = createCliRunner(t);
  const args = ['api', 's2:ComboBox', '--prop', 'selectedKeyz,selectedKeyz,onInputChange'];
  const markdown = run(...args);
  assert.match(markdown, /\[WARN_PROP_NOT_FOUND\].*'selectedKeyz' \(did you mean `selectedKey`/);
  assert.match(markdown, /`onInputChange`/);

  const json = JSON.parse(run(...args, '--json'));
  const notFoundWarnings = json.warnings.filter(item => item.code === 'WARN_PROP_NOT_FOUND');
  assert.equal(notFoundWarnings.length, 1, 'Duplicate unmatched filters should warn once');
  assert.equal(notFoundWarnings[0].details.filter, 'selectedKeyz');
  assert.equal(notFoundWarnings[0].details.suggestions[0], 'selectedKey');
  assert.ok(
    json.exports.every(
      exp => exp.props.length > 0 || exp.events.length > 0 || exp.renderProps.length > 0
    ),
    'Filtered api output must omit exports with zero matching members'
  );
  assert.ok(
    !JSON.parse(run('api', 's2:ComboBox', '--prop', 'onInputChange', '--json')).warnings.length
  );

  // Prefix search supports s2:, rac:, aria:, i18n: uniformly
  const racPrefix = JSON.parse(run('search', 'rac:Button', '--limit', '3', '--json'));
  assert.ok(racPrefix.results.length > 0);
  assert.ok(racPrefix.results.every(hit => hit.library === 'rac'));
  const ariaPrefix = JSON.parse(run('search', 'aria:useButton', '--limit', '3', '--json'));
  assert.ok(ariaPrefix.results.length > 0);
  assert.ok(ariaPrefix.results.every(hit => hit.library === 'react-aria'));
});

test('CLI search follow-up commands state shared flags once and preserve workspace options', t => {
  const run = createCliRunner(t);
  const markdown = run('search', 'combobox', '--limit', '3');
  assert.equal(markdown.match(/--version latest/g).length, 1);
  assert.match(markdown, /Append to every `Next` command below: `--version latest`/);
  assert.doesNotMatch(markdown, /--cwd/);
  assert.match(markdown, /Next: `spectrum read s2:ComboBox`/);

  const single = run('search', 'combobox', '--limit', '1');
  assert.doesNotMatch(single, /Append to every/);
  assert.doesNotMatch(single, /--cwd/);
  assert.match(single, /Next: `spectrum read s2:ComboBox --version latest`/);

  const bin = getCliBin('s2');
  const tmpDir = fs.realpathSync(makeTempDir(t, 'rsp-test-cli-follow-up-'));
  const workspaceName = "team's app";
  writeFile(tmpDir, `${workspaceName}/package.json`, {name: 'test-app'});
  const runWorkspace = (...args) =>
    execFileSync(
      process.execPath,
      [
        bin,
        ...args,
        '--cwd',
        workspaceName,
        '--version',
        'latest',
        '--cache-dir',
        'cache',
        '--snapshot-source',
        SNAPSHOT_SOURCE,
        '--offline',
        '--json'
      ],
      {cwd: tmpDir, encoding: 'utf8'}
    );

  const {results} = JSON.parse(runWorkspace('search', 'Select', '--library', 'rac'));
  const select = results.find(hit => hit.id === 'rac:Select');
  assert.ok(select);
  const aliasResults = JSON.parse(
    runWorkspace('search', 'Select', '--library', 'aria-components')
  ).results;
  assert.ok(aliasResults.some(hit => hit.id === 'rac:Select'));
  const workspaceFlags = `--cwd '${path.join(tmpDir, "team'\\''s app")}' --version latest`;
  const cacheFlags = `--cache-dir ${path.join(tmpDir, 'cache')} --snapshot-source ${SNAPSHOT_SOURCE} --offline`;
  assert.deepEqual(select.followUpCommands, [
    `spectrum read rac:Select ${workspaceFlags} ${cacheFlags}`,
    `spectrum api rac:Select ${workspaceFlags} ${cacheFlags}`
  ]);

  const {
    results: [item]
  } = JSON.parse(
    runWorkspace('read', 's2:ComboBox', '--snapshot', 'test-current', '--max-tokens', '3000')
  );
  assert.ok(item.nextCursor);
  assert.equal(
    item.continueCommand,
    `spectrum read s2:ComboBox --cursor ${item.nextCursor} --max-tokens 3000 --json ${workspaceFlags} --snapshot test-current ${cacheFlags}`
  );
});

test('CLI handles partial-batch resilience, maxTokens bounds, exit codes, and flag validation', t => {
  const s2 = createCliRunner(t, 's2');
  const ra = createCliRunner(t, 'react-aria', {cacheDir: s2.cacheDir});

  // 1. Partial-batch read: 2 valid + 1 missing => exit 0 with WARN_PARTIAL_BATCH_MISS; all-missing => exit 3
  const partialJson = JSON.parse(
    s2('read', 's2:Button', 's2:DoesNotExistComponent', 'rac:Button', '--json')
  );
  assert.ok(partialJson.warnings.some(w => w.code === 'WARN_PARTIAL_BATCH_MISS'));
  assert.equal(partialJson.results.length, 3);
  assert.equal(partialJson.results[0].ok, true);
  assert.equal(partialJson.results[0].entry.id, 's2:Button');
  assert.equal(partialJson.results[1].ok, false);
  assert.equal(partialJson.results[1].error.code, 'ERR_ENTRY_NOT_FOUND');
  assert.equal(partialJson.results[2].ok, true);
  assert.equal(partialJson.results[2].entry.id, 'rac:Button');

  assert.equal(s2.spawn('read', 's2:DoesNotExistComponent', '--json').status, 3);

  // Unexpected failures are internal errors (exit 1), not invalid arguments
  const fileAsCacheDir = path.join(s2.cacheDir, 'not-a-dir');
  fs.writeFileSync(fileAsCacheDir, '');
  const internalRes = s2.spawn('read', 's2:Button', '--cache-dir', fileAsCacheDir, '--json');
  assert.equal(internalRes.status, 1);
  assert.equal(JSON.parse(internalRes.stdout).error.code, 'ERR_INTERNAL');

  // Path-traversal IDs are rejected per-entry without reading outside the slice
  const traversalJson = JSON.parse(
    s2('read', 's2:../../../../../../package', 'rac:..\\..\\index', 's2:Button', '--json')
  );
  assert.equal(traversalJson.results[0].ok, false);
  assert.equal(traversalJson.results[0].error.code, 'ERR_INVALID_ID');
  assert.equal(traversalJson.results[1].ok, false);
  assert.equal(traversalJson.results[1].error.code, 'ERR_INVALID_ID');
  assert.equal(traversalJson.results[2].ok, true);

  // 2. Bounded maxTokens budget emits continuation instructions instead of crashing
  const boundedRaw = s2('read', 's2:ComboBox', 's2:TableView', '--max-tokens', '6000', '--json');
  const boundedJson = JSON.parse(boundedRaw);
  assert.ok(Math.ceil(Buffer.byteLength(boundedRaw) / 4) <= 6000);
  assert.ok(
    boundedJson.results.some(r => r.truncated && r.continueCommand?.includes('--cursor')),
    'Expected truncated result with an actionable cursor'
  );
  for (const result of boundedJson.results) {
    assert.ok(result.includedSections.every(section => !result.omittedSections.includes(section)));
    for (const exp of result.entry.exports) {
      assert.ok(result.includedSections.includes(`api:${exp.name}`));
    }
  }
  const singleBoundedRaw = s2('read', 's2:ComboBox', '--max-tokens', '4000', '--json');
  assert.ok(Math.ceil(Buffer.byteLength(singleBoundedRaw) / 4) <= 4000);
  assert.equal(JSON.parse(singleBoundedRaw).results[0].truncated, true);

  // 3. Malformed flags, invalid per-subcommand flags/positionals, unknown flags, and S2-only commands on react-aria
  for (const [runner, args] of [
    [s2, ['read', 's2:Button', '--max-tokens', 'abc']],
    [s2, ['read', 's2:Button', '--max-tokens', '1']],
    [s2, ['search', 'button', '--limit', '0']],
    [s2, ['search', 'button', '--events-only']],
    [s2, ['read', 's2:Button', '--property', 'gap']],
    [s2, ['resolve', 'extra-arg']],
    [s2, ['prefetch', 'extra-arg']],
    [ra, ['tokens', 'padding']],
    [ra, ['icons', 'Edit']],
    [ra, ['tokens', '--help']],
    [ra, ['icons', '--help']],
    [ra, ['help', 'tokens']]
  ]) {
    const res = runner.spawn(...args, '--json');
    assert.equal(res.status, 2, `Expected exit 2 for ${args.join(' ')}`);
    assert.equal(JSON.parse(res.stdout).error.code, 'ERR_INVALID_ARGS');
  }

  const unknownFlagRes = s2.spawn('read', 's2:Button', '--secton', 'api', '--offline');
  assert.equal(unknownFlagRes.status, 2);
  assert.doesNotMatch(unknownFlagRes.stderr, /'-- "--/);
  assert.match(unknownFlagRes.stderr, /Unknown option '--secton'/);
  assert.match(unknownFlagRes.stderr, /--section/);

  // 4. S2 tokens + icons + RAC api member combinations + repeatable --version flags
  const tokensJson = JSON.parse(s2('tokens', '--property', 'backgroundColor', '--json'));
  assert.ok(tokensJson.properties.some(p => p.property === 'backgroundColor'));

  const iconsJson = JSON.parse(s2('icons', 'Edit', '--json'));
  assert.ok((iconsJson.icons || iconsJson.matches || []).length > 0);

  const racApiJson = JSON.parse(
    ra('api', 'rac:ComboBox', '--prop', 'allowsCustomValue,onInputChange', '--json')
  );
  const comboExport = racApiJson.exports.find(e => e.name === 'ComboBox');
  assert.ok(comboExport);
  assert.ok(comboExport.props.some(prop => prop.name === 'allowsCustomValue'));
  assert.ok(comboExport.events.some(event => event.name === 'onInputChange'));

  const combinedApiJson = JSON.parse(
    ra('api', 'rac:ComboBox', '--export', 'ComboBox', '--events-only', '--render-props', '--json')
  );
  assert.equal(combinedApiJson.exports[0].props.length, 0);
  assert.ok(combinedApiJson.exports[0].events.length > 0);
  assert.ok(combinedApiJson.exports[0].renderProps.length > 0);

  const repeatableVerJson = JSON.parse(
    s2(
      'resolve',
      '--version',
      '@react-spectrum/s2@latest',
      '--version',
      'react-aria-components@latest',
      '--json'
    )
  );
  assert.ok(repeatableVerJson.resolution.packages['@react-spectrum/s2']);
  assert.ok(repeatableVerJson.resolution.packages['react-aria-components']);

  const missingPropArgs = [
    'api',
    'rac:ComboBox',
    '--export',
    'ComboBox',
    '--prop',
    'onInptChange',
    '--events-only'
  ];
  for (const json of [false, true]) {
    const res = ra.spawn(...missingPropArgs, ...(json ? ['--json'] : []));
    assert.equal(res.status, 3);
    if (json) {
      const {error} = JSON.parse(res.stdout);
      assert.equal(error.code, 'ERR_PROP_NOT_FOUND');
      assert.match(error.message, /onInptChange.*not found/);
      assert.equal(error.suggestions[0], 'onInputChange');
    } else {
      assert.match(res.stderr, /onInptChange.*not found/);
      assert.match(res.stderr, /suggested: onInputChange/);
      assert.equal(res.stdout, '');
    }
  }
});

test('CLI supports bare --version / -V, rejects --version on manifest, and reads package version by walking up directories', async () => {
  const {readPackageVersion} = await loadCore();

  for (const flag of ['--version', '-V', '-v', '--cli-version']) {
    const res = await runCliInProcess('s2', [flag], {version: '9.8.7'});
    assert.equal(res.code, 0, `Expected exit 0 for bare ${flag}`);
    assert.equal(res.stdout.trim(), '9.8.7');
  }

  const upperVJson = await runCliInProcess('s2', ['-V', '--json'], {version: '9.8.7'});
  assert.equal(upperVJson.code, 0);
  assert.equal(upperVJson.stdout.trim(), '9.8.7');

  for (const badArgs of [
    ['manifest', '--version', '1.2.0'],
    ['manifest', '--cli-version'],
    ['manifest', '-V']
  ]) {
    const res = await runCliInProcess('s2', badArgs, {version: '9.8.7'});
    assert.equal(res.code, 2, `Expected exit 2 for ${badArgs.join(' ')}`);
    assert.match(res.stderr, /not valid for 'spectrum manifest'/i);
  }

  const manifestRes = await runCliInProcess('s2', ['manifest', '--json'], {version: '9.8.7'});
  assert.equal(manifestRes.code, 0);
  const manifestObj = JSON.parse(manifestRes.stdout);
  assert.equal(manifestObj.cliName, 'spectrum');
  assert.equal(manifestObj.packageVersion, '9.8.7');

  const s2EntryUrl = new URL('../../cli/s2/dist/cli/s2/src/index.js', import.meta.url).href;
  const s2Pkg = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'packages/dev/cli/s2/package.json'), 'utf8')
  );
  assert.equal(readPackageVersion(s2EntryUrl), s2Pkg.version);
});

test('CLI supports illustration --style filters and cache path/status/clear commands', async t => {
  const tmp = makeTempDir(t, 'rsp-test-cli-features-');
  const snapRoot = path.join(tmp, 'snapshots');
  const cacheDir = path.join(tmp, 'cache');
  const appDir = createWorkspaceApp(
    path.join(tmp, 'app'),
    {'@react-spectrum/s2': '1.8.2'},
    {name: 'feature-app'}
  );

  const stable = await writeSyntheticSlice(snapRoot, {
    snapshotId: 'snap-stable-182',
    packageName: '@react-spectrum/s2',
    packageVersion: '1.8.2',
    library: 's2',
    entries: ['Badge'],
    writeManifest: true,
    extraFiles: [
      {
        path: 's2-assets.json',
        content: {
          icons: ['Folder', 'Search'],
          iconAliases: {},
          illustrations: [
            {id: 'linear/Folder', subpath: '@react-spectrum/s2/illustrations/linear/Folder'},
            {
              id: 'gradient/generic1/Folder',
              subpath: '@react-spectrum/s2/illustrations/gradient/generic1/Folder'
            },
            {
              id: 'gradient/generic2/Folder',
              subpath: '@react-spectrum/s2/illustrations/gradient/generic2/Folder'
            }
          ]
        }
      }
    ]
  });
  writeFile(snapRoot, 'index.json', {
    schemaVersion: 1,
    minReaderSchemaVersion: 1,
    updatedAt: '2026-04-21T00:00:00.000Z',
    latest: {'@react-spectrum/s2': '1.8.2'},
    packages: {'@react-spectrum/s2': {'1.8.2': stable.pointer}},
    snapshots: {'snap-stable-182': stable.summary}
  });

  const run = args => runCliInProcess('s2', args, {version: '1.0.0'});
  const common = ['--cwd', appDir, '--snapshot-source', snapRoot, '--cache-dir', cacheDir];

  // 1. CLI `icons --illustrations --style` filtering + rejecting `--style` without `--illustrations`
  const linearRes = await run([
    'icons',
    'Folder',
    '--illustrations',
    '--style',
    'linear',
    ...common,
    '--json'
  ]);
  assert.equal(linearRes.code, 0, linearRes.stderr);
  const linearJson = JSON.parse(linearRes.stdout);
  assert.equal(linearJson.styleFilter, 'linear');
  assert.deepEqual(linearJson.matches, ['linear/Folder']);

  const gradRes = await run([
    'icons',
    'Folder',
    '--illustrations',
    '--style',
    'gradient',
    ...common,
    '--json'
  ]);
  assert.equal(gradRes.code, 0, gradRes.stderr);
  assert.deepEqual(JSON.parse(gradRes.stdout).matches, [
    'gradient/generic1/Folder',
    'gradient/generic2/Folder'
  ]);

  const grad2Res = await run([
    'icons',
    'Folder',
    '--illustrations',
    '--style',
    'gradient2',
    ...common,
    '--json'
  ]);
  assert.equal(grad2Res.code, 0, grad2Res.stderr);
  assert.deepEqual(JSON.parse(grad2Res.stdout).matches, ['gradient/generic2/Folder']);

  const invalidStyleRes = await run(['icons', 'Folder', '--style', 'linear', ...common]);
  assert.equal(invalidStyleRes.code, 2);
  assert.match(invalidStyleRes.stderr, /only be used when searching illustrations/i);

  // 2. CLI `cache path`, `cache status`, and `cache clear`
  const pathRes = await run(['cache', 'path', '--cache-dir', cacheDir]);
  assert.equal(pathRes.code, 0);
  assert.equal(pathRes.stdout.trim(), cacheDir);

  const statusPopulated = await run(['cache', 'status', '--cache-dir', cacheDir, '--json']);
  assert.equal(statusPopulated.code, 0);
  const statusObj = JSON.parse(statusPopulated.stdout);
  assert.equal(statusObj.exists, true);
  assert.equal(statusObj.sliceCount, 1);
  assert.ok(statusObj.totalBytes > 0);

  const clearRes = await run(['cache', 'clear', '--cache-dir', cacheDir, '--json']);
  assert.equal(clearRes.code, 0);
  const clearObj = JSON.parse(clearRes.stdout);
  assert.equal(clearObj.cleared, true);
  assert.ok(clearObj.removedBytes > 0);

  const statusAfterClear = await run(['cache', 'status', '--cache-dir', cacheDir, '--json']);
  assert.equal(JSON.parse(statusAfterClear.stdout).exists, false);
  assert.equal(JSON.parse(statusAfterClear.stdout).sliceCount, 0);

  const badCacheAction = await run(['cache', 'prune', '--cache-dir', cacheDir]);
  assert.equal(badCacheAction.code, 2);
  assert.match(badCacheAction.stderr, /Unknown cache action 'prune'/);
});

test('CLI SDK entrypoints export only the curated public API without internal helpers', async () => {
  const s2Sdk = await import(
    pathToFileURL(path.join(REPO_ROOT, 'packages/dev/cli/s2/dist/cli/s2/src/sdk.js')).href
  );
  const racSdk = await import(
    pathToFileURL(
      path.join(REPO_ROOT, 'packages/dev/cli/react-aria/dist/cli/react-aria/src/sdk.js')
    ).href
  );

  for (const sdk of [s2Sdk, racSdk]) {
    for (const expected of [
      'resolveWorkspace',
      'searchDocs',
      'listDocs',
      'listVersions',
      'readDocs',
      'queryApi',
      'queryApis',
      'diffDocs',
      'prefetchDocs',
      'getCapabilityManifest'
    ]) {
      assert.equal(typeof sdk[expected], 'function', `Expected SDK export ${expected}`);
    }
    for (const internal of [
      'runAgentDocsCli',
      'unpackTarGzBufferToDir',
      'parseLockfilesInWorkspace',
      'readPackageVersion'
    ]) {
      assert.equal(sdk[internal], undefined, `Internal helper ${internal} leaked from SDK`);
    }
  }

  assert.equal(typeof s2Sdk.queryTokens, 'function');
  assert.equal(typeof s2Sdk.queryIcons, 'function');
  assert.equal(racSdk.queryTokens, undefined);
  assert.equal(racSdk.queryIcons, undefined);
});
