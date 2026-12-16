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
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../../..');

const SNAPSHOT_SOURCE = process.env.RSP_AGENT_DOCS_TEST_SNAPSHOT_SOURCE;
assert.ok(SNAPSHOT_SOURCE, 'Run yarn test:agent-docs to build binaries and test snapshots first.');

const pluginModPromise = import(
  pathToFileURL(path.join(REPO_ROOT, 'scripts/generateAgentPlugins.mjs')).href
);
const corePromise = import(
  pathToFileURL(path.join(REPO_ROOT, 'packages/dev/cli/s2/dist/agent-docs-core/src/index.js')).href
);

const CURRENT_RAC_VERSION = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, 'packages/react-aria-components/package.json'), 'utf8')
).version;

function currentCli(t, brand = 's2') {
  const bin = path.join(REPO_ROOT, `packages/dev/cli/${brand}/dist/cli/${brand}/src/index.js`);
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-cli-'));
  t.after(() => fs.rmSync(cache, {recursive: true, force: true}));
  return (...args) =>
    execFileSync(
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

test('CLI finds documented exports by name and offers choices for ambiguous exports', t => {
  const run = currentCli(t, 'react-aria');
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
  const run = currentCli(t, 'react-aria');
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
  const run = currentCli(t, 'react-aria');
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-stately-'));
  t.after(() => fs.rmSync(cwd, {recursive: true, force: true}));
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
  const run = currentCli(t);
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
});

test('CLI surfaces complete summaries and consolidates canonical component imports', t => {
  const run = currentCli(t);
  const actionMenu = JSON.parse(run('read', 's2:ActionMenu', '--json')).results[0].entry;
  assert.equal(
    actionMenu.summary,
    'Combines an ActionButton with a Menu for simple "more actions" use cases.'
  );
  const combo = JSON.parse(run('read', 's2:ComboBox', '--json')).results[0].entry;
  const comboImports = combo.imports.filter(line => line.includes('@react-spectrum/s2/ComboBox'));
  assert.equal(comboImports.length, 1);
  assert.equal([...comboImports[0].matchAll(/\bComboBoxItem\b/g)].length, 1);
  assert.match(comboImports[0], /ComboBoxSection/);
  assert.ok(
    !combo.imports.some(line => line.includes('@react-spectrum/s2/Avatar')),
    'Should not leak unrelated example imports like Avatar into ComboBox imports'
  );
  const racButton = JSON.parse(run('read', 'rac:Button', '--json')).results[0].entry;
  assert.ok(
    !racButton.imports.some(line => line.includes(' as ')),
    'Should strip local example aliases like `Button as RACButton`'
  );
});

test('CLI reads the full ComboBox documentation by default and with --sections all', t => {
  const run = currentCli(t);
  const read = (...args) => run('read', 's2:ComboBox', ...args);
  const markdown = read();
  assert.equal(markdown, read('--sections', 'all'));
  const filtered = read('--sections', 'usage,api');
  assert.ok(Buffer.byteLength(filtered) <= Buffer.byteLength(markdown));
  assert.equal([...filtered.matchAll(/^## API$/gm)].length, 1);
  assert.match(markdown, /<ComboBoxSection/);
  assert.match(markdown, /onLoadMore=\{list\.loadMore\}/);
  assert.match(markdown, /### `ComboBoxItem/);
  const {
    results: [usage]
  } = JSON.parse(read('--sections', 'usage', '--json'));
  assert.ok(usage.ok);
  for (const heading of ['Asynchronous loading', 'Selection', 'Forms']) {
    const section = usage.entry.sections.find(section => section.heading === heading);
    assert.ok(section, `Expected the ComboBox usage section ${heading}`);
    assert.ok(markdown.includes(section.markdown), `Expected the full content for ${heading}`);
  }
});

test('CLI lists ComboBox headings and reads just the selected sections by heading or ID', t => {
  const run = currentCli(t);
  const read = (...args) => run('read', 's2:ComboBox', ...args);
  const outline = read('--list-sections');
  assert.match(outline, /Asynchronous loading \(`asynchronous-loading`, usage\)/);
  assert.doesNotMatch(outline, /Star Wars Character Lookup|## Imports/);
  const {
    results: [index]
  } = JSON.parse(read('--list-sections', '--json'));
  assert.equal(index.entry, undefined);
  assert.equal(index.markdown, undefined);
  assert.ok(index.sectionIndex.some(section => section.id === 'api:ComboBoxItem'));
  const section = index.sectionIndex.find(section => section.heading === 'Asynchronous loading');
  assert.deepEqual(section, {
    id: 'asynchronous-loading',
    heading: 'Asynchronous loading',
    category: 'usage',
    level: 3
  });

  const markdown = read('--section', 'asynchronous loading');
  assert.match(markdown, /^### Asynchronous loading$/m);
  assert.match(markdown, /Star Wars Character Lookup/);
  assert.doesNotMatch(markdown, /^## (Forms|Imports|API)$/m);
  const {
    results: [byId]
  } = JSON.parse(read('--section', section.id, '--json'));
  assert.deepEqual(byId.includedSections, [section.id]);
  assert.deepEqual(
    byId.entry.sections.map(section => section.heading),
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
  assert.ok(apiIndex.sectionIndex.every(section => section.category === 'api'));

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
});

test('CLI budgets rendered Markdown and resumes filtered reads without repeating content', t => {
  const run = currentCli(t);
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
  const run = currentCli(t);
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-cli-warnings-'));
  t.after(() => fs.rmSync(cwd, {recursive: true, force: true}));
  const stalePackage = path.join(cwd, 'node_modules', 'react-stately');
  fs.mkdirSync(stalePackage, {recursive: true});
  fs.writeFileSync(
    path.join(cwd, 'package.json'),
    JSON.stringify({name: 'app', dependencies: {'react-stately': '1.0.0'}})
  );
  fs.writeFileSync(
    path.join(stalePackage, 'package.json'),
    '{"name":"react-stately","version":"1.0.0"}'
  );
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

test('CLI preserves API signatures and examples from real hook and class pages', t => {
  const run = currentCli(t, 'react-aria');
  const hook = run('api', 'react-aria:Button/useButton', '--export', 'useButton');
  assert.match(
    hook,
    /useButton\(props: AriaButtonOptions<['"]button['"]>, ref: RefObject<HTMLButtonElement \| null>\): ButtonAria/
  );
  assert.match(hook, /AriaButtonOptions<['"]a['"]>.*RefObject<HTMLAnchorElement \| null>/);
  const date = run('read', 'internationalized:date/CalendarDate');
  assert.match(date, /`CalendarDate` \(class\)/);
  assert.match(date, /new CalendarDate\(2022, 2, 3\)/);
  assert.match(date, /date\.add\(\{weeks: 1\}\)/);
  const dateApi = JSON.parse(run('api', 'internationalized:date/CalendarDate', '--json'));
  const calendarDateExport = dateApi.exports.find(e => e.name === 'CalendarDate');
  assert.ok(calendarDateExport);
  assert.ok(
    calendarDateExport.callSignatures.some(s => s.signature.startsWith('new CalendarDate('))
  );
  assert.ok(calendarDateExport.props.some(p => p.name === 'year'));
  assert.ok(calendarDateExport.props.some(p => p.name === 'add'));
});

test('CLI tokens show the documented numeric spacing scale for longhands and shorthands', t => {
  const run = currentCli(t);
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
});

test('CLI icons resolve pencil to Edit and show import examples only for matches', t => {
  const run = currentCli(t);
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
});

test('CLI icons rank exact names first and report each unmatched term', t => {
  const run = currentCli(t);
  const edit = JSON.parse(run('icons', '--json', 'edit'));
  assert.equal(edit.matches[0], 'Edit');
  assert.ok(edit.matches.includes('CalendarEdit'));
  assert.equal(edit.importExample, "import Edit from '@react-spectrum/s2/icons/Edit';");
  assert.deepEqual(edit.unmatchedTerms, []);

  const mixed = JSON.parse(run('icons', '--json', 'pencil', 'zzzz-no-such-asset'));
  assert.ok(mixed.matches.includes('Edit'));
  assert.deepEqual(mixed.unmatchedTerms, ['zzzz-no-such-asset']);
  assert.match(mixed.markdown, /No matches for: `zzzz-no-such-asset`/);
});

test('CLI tokens match multi-word queries accurately and say when nothing matches', t => {
  const run = currentCli(t);
  const blue = JSON.parse(run('tokens', '--json', 'blue background'));
  const background = blue.properties.find(p => p.property === 'backgroundColor');
  assert.ok(background);
  assert.ok(background.matchedValues.length > 0);
  assert.ok(background.matchedValues.every(value => value.includes('blue')));

  // Multi-word value queries intersect on individual values ("blue subtle" -> blue-subtle, not red-subtle or blue)
  const blueSubtle = JSON.parse(
    run('tokens', '--json', 'blue subtle', '--property', 'backgroundColor')
  );
  assert.equal(blueSubtle.properties.length, 1);
  assert.deepEqual(blueSubtle.properties[0].matchedValues, ['blue-subtle']);
  assert.equal(blueSubtle.properties[0].matchingValueCount, 1);
  assert.ok(blueSubtle.properties[0].totalValueCount > 1);
  assert.doesNotMatch(blueSubtle.markdown, /\(\+\d+ more\)/);

  const allBg = JSON.parse(run('tokens', '--json', '--property', 'backgroundColor'));
  const allBgProp = allBg.properties.find(p => p.property === 'backgroundColor');
  assert.ok(allBgProp);
  assert.equal(allBgProp.matchingValueCount, allBgProp.totalValueCount);
  assert.ok(allBgProp.matchingValueCount > allBgProp.matchedValues.length);

  const missing = JSON.parse(run('tokens', '--json', 'zzzz-no-such-token'));
  assert.deepEqual(missing.properties, []);
  assert.match(
    missing.markdown,
    /No style macro properties or values matched query `zzzz-no-such-token`/
  );
});

test('CLI api warns about each unique unmatched prop, omits empty exports, and prefers prop names over descriptions', t => {
  const run = currentCli(t);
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

test('CLI search states shared follow-up flags once in Markdown', t => {
  const run = currentCli(t);
  const markdown = run('search', 'combobox', '--limit', '3');
  assert.equal(markdown.match(/--version latest/g).length, 1);
  assert.match(markdown, /Append to every `Next` command below: `--version latest`/);
  assert.doesNotMatch(markdown, /--cwd/);
  assert.match(markdown, /Next: `spectrum read s2:ComboBox`/);

  const single = run('search', 'combobox', '--limit', '1');
  assert.doesNotMatch(single, /Append to every/);
  assert.doesNotMatch(single, /--cwd/);
  assert.match(single, /Next: `spectrum read s2:ComboBox --version latest`/);
});

test('CLI follow-up commands preserve version and workspace options', () => {
  const bin = path.join(REPO_ROOT, 'packages/dev/cli/s2/dist/cli/s2/src/index.js');
  const tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-cli-follow-up-')));
  try {
    const workspaceName = "team's app";
    const workspace = path.join(tmpDir, workspaceName);
    fs.mkdirSync(workspace);
    fs.writeFileSync(path.join(workspace, 'package.json'), '{"name":"test-app"}');
    const run = (...args) =>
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
    const {results} = JSON.parse(run('search', 'Select', '--library', 'rac'));
    const select = results.find(hit => hit.id === 'rac:Select');
    assert.ok(select);
    const aliasResults = JSON.parse(
      run('search', 'Select', '--library', 'aria-components')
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
      run('read', 's2:ComboBox', '--snapshot', 'test-current', '--max-tokens', '3000')
    );
    assert.ok(item.nextCursor);
    assert.equal(
      item.continueCommand,
      `spectrum read s2:ComboBox --cursor ${item.nextCursor} --max-tokens 3000 --json ${workspaceFlags} --snapshot test-current ${cacheFlags}`
    );
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});

test('CLI handles partial-batch resilience (exit code 0 with valid entries preserved), maxTokens continuation, tokens, and icons', () => {
  const s2CliBin = path.join(REPO_ROOT, 'packages/dev/cli/s2/dist/cli/s2/src/index.js');
  const racCliBin = path.join(
    REPO_ROOT,
    'packages/dev/cli/react-aria/dist/cli/react-aria/src/index.js'
  );
  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-cli-cache-'));

  try {
    const env = {
      ...process.env,
      RSP_AGENT_DOCS_SNAPSHOT_SOURCE: SNAPSHOT_SOURCE,
      RSP_AGENT_DOCS_CACHE_DIR: tmpCache
    };

    // 1. Partial-batch read: 2 valid targets + 1 nonexistent target => exit 0 with WARN_PARTIAL_BATCH_MISS & valid entries intact;
    //    all-missing batch => exit 3 (EXIT_CODES.NOT_FOUND)!
    const partialStdout = execFileSync(
      process.execPath,
      [
        s2CliBin,
        'read',
        's2:Button',
        's2:DoesNotExistComponent',
        'rac:Button',
        '--version',
        'latest',
        '--json'
      ],
      {cwd: REPO_ROOT, env, encoding: 'utf8'}
    );
    const partialJson = JSON.parse(partialStdout);
    assert.ok(partialJson.warnings.some(w => w.code === 'WARN_PARTIAL_BATCH_MISS'));
    assert.equal(partialJson.results.length, 3);
    assert.equal(partialJson.results[0].ok, true);
    assert.equal(partialJson.results[0].entry.id, 's2:Button');
    assert.equal(partialJson.results[1].ok, false);
    assert.equal(partialJson.results[1].error.code, 'ERR_ENTRY_NOT_FOUND');
    assert.equal(partialJson.results[2].ok, true);
    assert.equal(partialJson.results[2].entry.id, 'rac:Button');

    let allMissingExit = 0;
    try {
      execFileSync(
        process.execPath,
        [s2CliBin, 'read', 's2:DoesNotExistComponent', '--version', 'latest', '--json'],
        {cwd: REPO_ROOT, env, encoding: 'utf8'}
      );
    } catch (err) {
      allMissingExit = err.status;
    }
    assert.equal(allMissingExit, 3, 'Expected exit code 3 (NOT_FOUND) when entire batch fails');

    // Unexpected failures are internal errors (exit 1), not invalid arguments
    const fileAsCacheDir = path.join(tmpCache, 'not-a-dir');
    fs.writeFileSync(fileAsCacheDir, '');
    let internalErr;
    try {
      execFileSync(
        process.execPath,
        [
          s2CliBin,
          'read',
          's2:Button',
          '--version',
          'latest',
          '--cache-dir',
          fileAsCacheDir,
          '--json'
        ],
        {cwd: REPO_ROOT, env, encoding: 'utf8'}
      );
    } catch (err) {
      internalErr = err;
    }
    assert.equal(internalErr?.status, 1);
    assert.equal(JSON.parse(internalErr.stdout).error.code, 'ERR_INTERNAL');

    // Path-traversal IDs are rejected per-entry without reading outside the slice
    const traversalJson = JSON.parse(
      execFileSync(
        process.execPath,
        [
          s2CliBin,
          'read',
          's2:../../../../../../package',
          'rac:..\\..\\index',
          's2:Button',
          '--version',
          'latest',
          '--json'
        ],
        {cwd: REPO_ROOT, env, encoding: 'utf8'}
      )
    );
    assert.equal(traversalJson.results[0].ok, false);
    assert.equal(traversalJson.results[0].error.code, 'ERR_INVALID_ID');
    assert.equal(traversalJson.results[1].ok, false);
    assert.equal(traversalJson.results[1].error.code, 'ERR_INVALID_ID');
    assert.equal(traversalJson.results[2].ok, true);

    // 2. Bounded maxTokens budget emits continuation instructions instead of crashing
    const boundedRaw = execFileSync(
      process.execPath,
      [
        s2CliBin,
        'read',
        's2:ComboBox',
        's2:TableView',
        '--max-tokens',
        '6000',
        '--version',
        'latest',
        '--json'
      ],
      {cwd: REPO_ROOT, env, encoding: 'utf8'}
    );
    const boundedJson = JSON.parse(boundedRaw);
    assert.ok(Math.ceil(Buffer.byteLength(boundedRaw) / 4) <= 6000);
    assert.ok(
      boundedJson.results.some(r => r.truncated && r.continueCommand?.includes('--cursor')),
      'Expected truncated result with an actionable cursor'
    );
    for (const result of boundedJson.results) {
      assert.ok(
        result.includedSections.every(section => !result.omittedSections.includes(section))
      );
      for (const exp of result.entry.exports) {
        assert.ok(result.includedSections.includes(`api:${exp.name}`));
      }
    }
    const singleBoundedRaw = execFileSync(
      process.execPath,
      [s2CliBin, 'read', 's2:ComboBox', '--max-tokens', '4000', '--version', 'latest', '--json'],
      {cwd: REPO_ROOT, env, encoding: 'utf8'}
    );
    assert.ok(Math.ceil(Buffer.byteLength(singleBoundedRaw) / 4) <= 4000);
    assert.equal(JSON.parse(singleBoundedRaw).results[0].truncated, true);

    // Malformed numeric flags, invalid per-subcommand flags/positionals, and S2-only commands in the react-aria CLI are invalid arguments
    for (const [bin, args] of [
      [s2CliBin, ['read', 's2:Button', '--max-tokens', 'abc']],
      [s2CliBin, ['read', 's2:Button', '--max-tokens', '1']],
      [s2CliBin, ['search', 'button', '--limit', '0']],
      [s2CliBin, ['search', 'button', '--events-only']],
      [s2CliBin, ['read', 's2:Button', '--property', 'gap']],
      [s2CliBin, ['resolve', 'extra-arg']],
      [s2CliBin, ['prefetch', 'extra-arg']],
      [racCliBin, ['tokens', 'padding']],
      [racCliBin, ['icons', 'Edit']],
      [racCliBin, ['tokens', '--help']],
      [racCliBin, ['icons', '--help']],
      [racCliBin, ['help', 'tokens']]
    ]) {
      let invalidErr;
      try {
        execFileSync(process.execPath, [bin, ...args, '--version', 'latest', '--json'], {
          cwd: REPO_ROOT,
          env,
          encoding: 'utf8'
        });
      } catch (err) {
        invalidErr = err;
      }
      assert.equal(invalidErr?.status, 2, `Expected exit 2 for ${args.join(' ')}`);
      assert.equal(JSON.parse(invalidErr.stdout).error.code, 'ERR_INVALID_ARGS');
    }

    // 3. S2 tokens + icons + RAC api commands
    const tokensJson = JSON.parse(
      execFileSync(
        process.execPath,
        [s2CliBin, 'tokens', '--property', 'backgroundColor', '--version', 'latest', '--json'],
        {cwd: REPO_ROOT, env, encoding: 'utf8'}
      )
    );
    assert.ok(tokensJson.properties.some(p => p.property === 'backgroundColor'));

    const iconsJson = JSON.parse(
      execFileSync(process.execPath, [s2CliBin, 'icons', 'Edit', '--version', 'latest', '--json'], {
        cwd: REPO_ROOT,
        env,
        encoding: 'utf8'
      })
    );
    assert.ok((iconsJson.icons || iconsJson.matches || []).length > 0);

    const racApiJson = JSON.parse(
      execFileSync(
        process.execPath,
        [
          racCliBin,
          'api',
          'rac:ComboBox',
          '--prop',
          'allowsCustomValue,onInputChange',
          '--version',
          'latest',
          '--json'
        ],
        {cwd: REPO_ROOT, env, encoding: 'utf8'}
      )
    );
    const comboExport = racApiJson.exports.find(e => e.name === 'ComboBox');
    assert.ok(comboExport);
    assert.ok(comboExport.props.some(prop => prop.name === 'allowsCustomValue'));
    assert.ok(comboExport.events.some(event => event.name === 'onInputChange'));

    // Combining --events-only and --render-props returns both events and render props (union, not empty)
    const combinedApiJson = JSON.parse(
      execFileSync(
        process.execPath,
        [
          racCliBin,
          'api',
          'rac:ComboBox',
          '--export',
          'ComboBox',
          '--events-only',
          '--render-props',
          '--version',
          'latest',
          '--json'
        ],
        {cwd: REPO_ROOT, env, encoding: 'utf8'}
      )
    );
    assert.equal(combinedApiJson.exports[0].props.length, 0);
    assert.ok(combinedApiJson.exports[0].events.length > 0);
    assert.ok(combinedApiJson.exports[0].renderProps.length > 0);

    // Repeatable --version flags merge instead of dropping earlier flags
    const repeatableVerJson = JSON.parse(
      execFileSync(
        process.execPath,
        [
          s2CliBin,
          'resolve',
          '--version',
          '@react-spectrum/s2@latest',
          '--version',
          'react-aria-components@latest',
          '--json'
        ],
        {cwd: REPO_ROOT, env, encoding: 'utf8'}
      )
    );
    assert.ok(repeatableVerJson.resolution.packages['@react-spectrum/s2']);
    assert.ok(repeatableVerJson.resolution.packages['react-aria-components']);

    const missingPropArgs = [
      racCliBin,
      'api',
      'rac:ComboBox',
      '--export',
      'ComboBox',
      '--prop',
      'onInptChange',
      '--events-only',
      '--version',
      'latest'
    ];
    for (const json of [false, true]) {
      assert.throws(
        () =>
          execFileSync(process.execPath, [...missingPropArgs, ...(json ? ['--json'] : [])], {
            cwd: REPO_ROOT,
            env,
            encoding: 'utf8',
            stdio: 'pipe'
          }),
        err => {
          assert.equal(err.status, 3);
          if (json) {
            const {error} = JSON.parse(err.stdout);
            assert.equal(error.code, 'ERR_PROP_NOT_FOUND');
            assert.match(error.message, /onInptChange.*not found/);
            assert.equal(error.suggestions[0], 'onInputChange');
          } else {
            assert.match(err.stderr, /onInptChange.*not found/);
            assert.match(err.stderr, /suggested: onInputChange/);
            assert.equal(err.stdout, '');
          }
          return true;
        }
      );
    }
  } finally {
    fs.rmSync(tmpCache, {recursive: true, force: true});
  }
});

test('every CLI command documented in the generated SKILL.md files parses and runs', () => {
  const bins = {
    'npx -y @react-spectrum/cli@latest': path.join(
      REPO_ROOT,
      'packages/dev/cli/s2/dist/cli/s2/src/index.js'
    ),
    'npx -y @react-aria/cli@latest': path.join(
      REPO_ROOT,
      'packages/dev/cli/react-aria/dist/cli/react-aria/src/index.js'
    ),
    spectrum: path.join(REPO_ROOT, 'packages/dev/cli/s2/dist/cli/s2/src/index.js'),
    'react-aria': path.join(
      REPO_ROOT,
      'packages/dev/cli/react-aria/dist/cli/react-aria/src/index.js'
    )
  };
  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-skill-cache-'));
  const env = {
    ...process.env,
    RSP_AGENT_DOCS_SNAPSHOT_SOURCE: SNAPSHOT_SOURCE,
    RSP_AGENT_DOCS_CACHE_DIR: tmpCache
  };
  try {
    const skillsDir = path.join(REPO_ROOT, 'packages/dev/agent-docs-core/skills');
    let count = 0;
    for (const skill of fs.readdirSync(skillsDir)) {
      const md = fs.readFileSync(path.join(skillsDir, skill, 'SKILL.md'), 'utf8');
      for (const line of md.split('\n')) {
        const bin = Object.keys(bins).find(b => line.startsWith(`${b} `));
        if (!bin) {
          continue;
        }
        const args = (line.slice(bin.length).match(/"[^"]*"|\S+/g) || [])
          .map(a => a.replace(/^"|"$/g, ''))
          .map(a => (a === '<app-dir>' ? REPO_ROOT : a === '<path>' ? tmpCache : a));
        const stdout = execFileSync(
          process.execPath,
          [bins[bin], ...args, '--version', 'latest', '--json'],
          {cwd: REPO_ROOT, env, encoding: 'utf8'}
        );
        const results = args[0] === 'read' ? JSON.parse(stdout).results : [];
        for (const result of results) {
          assert.ok(result.ok, `${line}: ${result.requestedId} -> ${result.error?.code}`);
        }
        const guidance = results.find(
          result => result.requestedId === 's2:guide/implementation-guidance'
        );
        if (guidance) {
          assert.ok(
            guidance.entry.sections.length > 0,
            'Skill must include implementation guidance sections'
          );
          assert.ok(guidance.entry.sections.some(section => section.heading === 'Styling'));
        }
        count++;
      }
    }
    assert.ok(count >= 10, `Expected to exercise SKILL.md commands, ran ${count}`);
  } finally {
    fs.rmSync(tmpCache, {recursive: true, force: true});
  }
});

test('MCP servers support roots/list workspace discovery, reusable resolution, batched reads, SEP-2640 skills resource, and expose only current tools', async () => {
  const {Client} = await import('@modelcontextprotocol/sdk/client/index.js');
  const {StdioClientTransport} = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const {ListRootsRequestSchema} = await import('@modelcontextprotocol/sdk/types.js');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-mcp-roots-'));
  const serverStartDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-mcp-empty-cwd-'));
  const appWorkspaceDir = path.join(tmp, 'workspace-app');
  fs.mkdirSync(path.join(appWorkspaceDir, 'node_modules/react-aria-components'), {recursive: true});
  fs.writeFileSync(
    path.join(appWorkspaceDir, 'package.json'),
    JSON.stringify({
      name: 'workspace-app',
      dependencies: {'react-aria-components': CURRENT_RAC_VERSION}
    })
  );
  fs.writeFileSync(
    path.join(appWorkspaceDir, 'node_modules/react-aria-components/package.json'),
    JSON.stringify({name: 'react-aria-components', version: CURRENT_RAC_VERSION})
  );

  // Start `@react-spectrum/mcp` in an EMPTY directory (`serverStartDir`) with NO `--cwd`,
  // and provide the real workspace ONLY via MCP `roots/list` capability!
  const entry = path.join(REPO_ROOT, 'packages/dev/mcp/s2/dist/mcp/s2/src/index.js');
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    cwd: serverStartDir,
    env: {
      ...process.env,
      RSP_AGENT_DOCS_SNAPSHOT_SOURCE: SNAPSHOT_SOURCE,
      RSP_AGENT_DOCS_CACHE_DIR: path.join(tmp, 'cache')
    }
  });
  const client = new Client(
    {name: 'mcp-v2-test-client', version: '1.0.0'},
    {capabilities: {roots: {listChanged: true}}}
  );

  let rootsRequestCount = 0;
  client.setRequestHandler(ListRootsRequestSchema, async () => {
    rootsRequestCount++;
    return {
      roots: [{uri: pathToFileURL(appWorkspaceDir).href, name: 'workspace-app'}]
    };
  });

  try {
    await client.connect(transport);

    // 1. Tool surface is cleanly v2 (legacy `list_s2_pages` / `get_s2_page` removed)
    const {tools} = await client.listTools();
    const toolNames = new Set(tools.map(t => t.name));
    assert.deepEqual([...toolNames].sort(), [
      'check_s2_styles',
      'get_component_api',
      'read_docs',
      'resolve_versions',
      'search_docs',
      'search_s2_icons',
      'search_s2_tokens'
    ]);
    assert.equal(toolNames.has('list_s2_pages'), false);
    assert.equal(toolNames.has('get_s2_page'), false);

    // 2. `resolve_versions` with NO `cwd` discovers `appWorkspaceDir` via `roots/list`!
    const resolveRes = await client.callTool({name: 'resolve_versions', arguments: {}});
    assert.ok(!resolveRes.isError, resolveRes.content?.[0]?.text);
    const resolvedPayload = JSON.parse(resolveRes.content[0].text);
    const resolvedState = resolvedPayload.resolution;
    assert.equal(resolvedState.workspacePackageName, 'workspace-app');
    assert.equal(
      resolvedState.packages['react-aria-components'].packageVersion,
      CURRENT_RAC_VERSION
    );

    // 3. Pass reusable `resolution` into batched `read_docs`
    const readRes = await client.callTool({
      name: 'read_docs',
      arguments: {
        ids: ['rac:Button', 'rac:ComboBox'],
        sections: ['usage'],
        format: 'json',
        resolution: resolvedState
      }
    });
    assert.ok(!readRes.isError, readRes.content?.[0]?.text);
    const readPayload = JSON.parse(readRes.content[0].text);
    assert.equal(readPayload.results.length, 2);
    assert.ok(readPayload.results.every(r => r.ok));
    const indexRes = await client.callTool({
      name: 'read_docs',
      arguments: {
        ids: 'rac:ComboBox',
        listSections: true,
        format: 'json',
        resolution: resolvedState
      }
    });
    assert.ok(!indexRes.isError, indexRes.content?.[0]?.text);
    const index = JSON.parse(indexRes.content[0].text).results[0];
    const section = index.sectionIndex.find(section => section.heading === 'Forms');
    assert.ok(section);
    assert.equal(index.entry, undefined);
    const sectionRes = await client.callTool({
      name: 'read_docs',
      arguments: {
        ids: 'rac:ComboBox',
        sectionHeadings: [section.id],
        format: 'json',
        resolution: resolvedState
      }
    });
    assert.ok(!sectionRes.isError, sectionRes.content?.[0]?.text);
    const focused = JSON.parse(sectionRes.content[0].text).results[0];
    assert.deepEqual(focused.includedSections, [section.id]);
    assert.equal(focused.entry.sections[0].heading, section.heading);

    const boundedRes = await client.callTool({
      name: 'read_docs',
      arguments: {ids: ['rac:ComboBox'], maxTokens: 4000, format: 'json', resolution: resolvedState}
    });
    assert.ok(!boundedRes.isError, boundedRes.content?.[0]?.text);
    assert.ok(Math.ceil(Buffer.byteLength(boundedRes.content[0].text) / 4) <= 4000);
    const firstPage = JSON.parse(boundedRes.content[0].text);
    const firstItem = firstPage.results[0];
    assert.equal(firstPage.resolution, undefined);
    assert.equal(firstItem.markdown, undefined);
    assert.ok(firstItem.nextCursor);
    const resumedRes = await client.callTool({
      name: 'read_docs',
      arguments: {
        ids: ['rac:ComboBox'],
        cursor: firstItem.nextCursor,
        format: 'json',
        jsonContent: 'markdown',
        includeResolution: true,
        resolution: resolvedState
      }
    });
    assert.ok(!resumedRes.isError, resumedRes.content?.[0]?.text);
    const resumedPage = JSON.parse(resumedRes.content[0].text);
    const resumedItem = resumedPage.results[0];
    assert.deepEqual(resumedPage.resolution, resolvedState);
    assert.ok(resumedItem.markdown);
    assert.equal(resumedItem.entry, undefined);
    assert.equal(resumedItem.truncated, false);
    assert.ok(resumedItem.includedSections.every(id => !firstItem.includedSections.includes(id)));

    // Malformed or conflicting `resolution` arguments are rejected with a clear error
    await assert.rejects(
      () =>
        client.callTool({
          name: 'read_docs',
          arguments: {ids: ['rac:Button'], resolution: {cwd: appWorkspaceDir}}
        }),
      /Invalid arguments for tool read_docs/
    );
    const conflictingRes = await client.callTool({
      name: 'read_docs',
      arguments: {ids: ['rac:Button'], resolution: resolvedState, version: 'latest'}
    });
    assert.equal(conflictingRes.isError, true);
    assert.match(conflictingRes.content[0].text, /cannot be combined/);

    // `read_docs` rejects jsonContent when format !== 'json', and returns isError: true when every requested ID fails
    const badJsonContentRes = await client.callTool({
      name: 'read_docs',
      arguments: {
        ids: ['rac:Button'],
        format: 'markdown',
        jsonContent: 'markdown',
        resolution: resolvedState
      }
    });
    assert.equal(badJsonContentRes.isError, true);
    assert.equal(JSON.parse(badJsonContentRes.content[0].text).error.code, 'ERR_INVALID_ARGS');

    const allMissingMcpRes = await client.callTool({
      name: 'read_docs',
      arguments: {ids: ['rac:NoSuchComponentXYZ'], format: 'json', resolution: resolvedState}
    });
    assert.equal(allMissingMcpRes.isError, true);
    assert.equal(
      JSON.parse(allMissingMcpRes.content[0].text).results[0].error.code,
      'ERR_ENTRY_NOT_FOUND'
    );

    // MCP v2 feature parity: `get_component_api` supports eventsOnly, renderPropsOnly, includeDeprecated,
    // and `resolve_versions` supports strictVersion and allowLatestFallback
    const eventsOnlyRes = await client.callTool({
      name: 'get_component_api',
      arguments: {
        id: 'rac:ComboBox',
        exportName: 'ComboBox',
        eventsOnly: true,
        renderPropsOnly: true,
        includeDeprecated: false,
        format: 'json',
        resolution: resolvedState
      }
    });
    assert.ok(!eventsOnlyRes.isError, eventsOnlyRes.content?.[0]?.text);
    const eventsOnlyPayload = JSON.parse(eventsOnlyRes.content[0].text);
    assert.equal(eventsOnlyPayload.exports[0].props.length, 0);
    assert.ok(eventsOnlyPayload.exports[0].events.length > 0);
    assert.ok(eventsOnlyPayload.exports[0].renderProps.length > 0);

    const allowLatestRes = await client.callTool({
      name: 'resolve_versions',
      arguments: {cwd: serverStartDir, allowLatestFallback: true}
    });
    assert.ok(!allowLatestRes.isError, allowLatestRes.content?.[0]?.text);
    const allowLatestPayload = JSON.parse(allowLatestRes.content[0].text);
    assert.ok(Object.keys(allowLatestPayload.resolution.packages).length > 0);

    // Error results surface `suggestions` when available (e.g. misspelled prop)
    const propErrRes = await client.callTool({
      name: 'get_component_api',
      arguments: {
        id: 'rac:ComboBox',
        exportName: 'ComboBox',
        props: ['onInptChange'],
        resolution: resolvedState
      }
    });
    assert.equal(propErrRes.isError, true);
    const propErrPayload = JSON.parse(propErrRes.content[0].text);
    assert.equal(propErrPayload.error.code, 'ERR_PROP_NOT_FOUND');
    assert.equal(propErrPayload.error.suggestions[0], 'onInputChange');

    // `roots/list` is cached across calls and re-fetched only after `notifications/roots/list_changed`
    assert.equal(rootsRequestCount, 1);
    await client.callTool({name: 'resolve_versions', arguments: {}});
    assert.equal(rootsRequestCount, 1, 'Expected cached MCP roots across tool calls');
    await client.sendRootsListChanged();
    await client.callTool({name: 'resolve_versions', arguments: {}});
    assert.equal(
      rootsRequestCount,
      2,
      'Expected roots cache invalidation after list_changed notification'
    );

    // 4. `SEP-2640` evergreen skill resource (`skills://react-spectrum-s2/SKILL.md`) serves MCP-first variant
    const {resources} = await client.listResources();
    assert.ok(resources.some(r => r.uri === 'skills://react-spectrum-s2/SKILL.md'));
    const skillResource = await client.readResource({uri: 'skills://react-spectrum-s2/SKILL.md'});
    assert.ok(skillResource.contents[0].text.includes('name: "react-spectrum-s2"'));
    assert.ok(skillResource.contents[0].text.includes('(MCP)'));
    assert.ok(skillResource.contents[0].text.includes('check_s2_styles'));
  } finally {
    try {
      await client.close();
    } catch {
      // ignore
    }
    fs.rmSync(tmp, {recursive: true, force: true});
    fs.rmSync(serverStartDir, {recursive: true, force: true});
  }
});

test('MCP multi-root discovery ignores unrelated roots under allowLatestFallback, honors roots with explicit version, and formats MCP search_docs guidance', async () => {
  const {Client} = await import('@modelcontextprotocol/sdk/client/index.js');
  const {StdioClientTransport} = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const {ListRootsRequestSchema} = await import('@modelcontextprotocol/sdk/types.js');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-mcp-multiroot-'));
  const serverStartDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-mcp-multiroot-cwd-'));
  const unrelatedRoot = path.join(tmp, 'unrelated-docs');
  const appRoot = path.join(tmp, 'spectrum-app');
  fs.mkdirSync(unrelatedRoot, {recursive: true});
  fs.writeFileSync(path.join(unrelatedRoot, 'package.json'), JSON.stringify({name: 'unrelated'}));
  fs.mkdirSync(path.join(appRoot, 'node_modules/react-aria-components'), {recursive: true});
  fs.writeFileSync(
    path.join(appRoot, 'package.json'),
    JSON.stringify({
      name: 'spectrum-app',
      dependencies: {'react-aria-components': CURRENT_RAC_VERSION}
    })
  );
  fs.writeFileSync(
    path.join(appRoot, 'node_modules/react-aria-components/package.json'),
    JSON.stringify({name: 'react-aria-components', version: CURRENT_RAC_VERSION})
  );

  const entry = path.join(REPO_ROOT, 'packages/dev/mcp/s2/dist/mcp/s2/src/index.js');
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    cwd: serverStartDir,
    env: {
      ...process.env,
      RSP_AGENT_DOCS_SNAPSHOT_SOURCE: SNAPSHOT_SOURCE,
      RSP_AGENT_DOCS_CACHE_DIR: path.join(tmp, 'cache')
    }
  });
  const client = new Client(
    {name: 'mcp-multiroot-test-client', version: '1.0.0'},
    {capabilities: {roots: {listChanged: true}}}
  );
  client.setRequestHandler(ListRootsRequestSchema, async () => ({
    roots: [
      {uri: pathToFileURL(unrelatedRoot).href, name: 'unrelated-docs'},
      {uri: pathToFileURL(appRoot).href, name: 'spectrum-app'}
    ]
  }));

  try {
    await client.connect(transport);

    // 1. Multi-root with allowLatestFallback: true resolves the single Spectrum/Aria root instead of throwing ERR_AMBIGUOUS_WORKSPACE_ROOTS
    const multiRootRes = await client.callTool({
      name: 'resolve_versions',
      arguments: {allowLatestFallback: true}
    });
    assert.ok(!multiRootRes.isError, multiRootRes.content?.[0]?.text);
    const multiRootPayload = JSON.parse(multiRootRes.content[0].text);
    assert.equal(multiRootPayload.resolution.workspacePackageName, 'spectrum-app');

    // 1b. File-based tools run against the discovered root (or a reused `resolution`), never the
    //     server process's working directory.
    fs.mkdirSync(path.join(appRoot, 'src'), {recursive: true});
    fs.writeFileSync(
      path.join(appRoot, 'src/Card.tsx'),
      [
        "import {style} from '@react-spectrum/s2/style';",
        'export const cls = style({padding: 16});'
      ].join('\n')
    );
    fs.writeFileSync(path.join(serverStartDir, 'Decoy.tsx'), 'export const x = 1;\n');
    for (const extraArgs of [{}, {resolution: multiRootPayload.resolution}]) {
      const checkRes = await client.callTool({
        name: 'check_s2_styles',
        arguments: {paths: ['src/Card.tsx'], format: 'json', ...extraArgs}
      });
      assert.ok(!checkRes.isError, checkRes.content?.[0]?.text);
      const checkJson = JSON.parse(checkRes.content[0].text);
      assert.equal(checkJson.filesChecked, 1);
      assert.ok(
        checkJson.diagnostics.some(d => d.rule === 'macro/missing-import-attribute'),
        JSON.stringify(checkJson.diagnostics)
      );

      const scanRes = await client.callTool({
        name: 'check_s2_styles',
        arguments: {format: 'json', ...extraArgs}
      });
      assert.ok(!scanRes.isError, scanRes.content?.[0]?.text);
      assert.doesNotMatch(scanRes.content[0].text, /Decoy\.tsx/);
    }

    // 2. Explicit version override without `cwd` still discovers `appRoot` via roots/list
    const overrideRes = await client.callTool({
      name: 'resolve_versions',
      arguments: {version: '@react-spectrum/s2@latest'}
    });
    assert.ok(!overrideRes.isError, overrideRes.content?.[0]?.text);
    const overridePayload = JSON.parse(overrideRes.content[0].text);
    assert.equal(overridePayload.resolution.workspacePackageName, 'spectrum-app');
    assert.equal(
      overridePayload.resolution.packages['react-aria-components']?.packageVersion,
      CURRENT_RAC_VERSION
    );

    // 3. `search_docs` Markdown uses MCP `read_docs` guidance, not CLI shell commands
    const searchMdRes = await client.callTool({
      name: 'search_docs',
      arguments: {query: 'Button', limit: 3, format: 'markdown'}
    });
    assert.ok(!searchMdRes.isError, searchMdRes.content?.[0]?.text);
    const searchMd = searchMdRes.content[0].text;
    assert.match(searchMd, /Next: call `read_docs` with `ids: \["[^"]+"\]`/);
    assert.doesNotMatch(searchMd, /Next: `(?:spectrum|react-aria) read /);
    assert.doesNotMatch(searchMd, /Append to every `Next` command/);

    // 4. Two matching roots + partial version override without `cwd` fails with ERR_AMBIGUOUS_WORKSPACE_ROOTS,
    //    whereas a self-contained `version: 'latest'` succeeds
    const secondAppRoot = path.join(tmp, 'spectrum-app-2');
    fs.mkdirSync(path.join(secondAppRoot, 'node_modules/react-aria-components'), {recursive: true});
    fs.writeFileSync(
      path.join(secondAppRoot, 'package.json'),
      JSON.stringify({
        name: 'spectrum-app-2',
        dependencies: {'react-aria-components': CURRENT_RAC_VERSION}
      })
    );
    fs.writeFileSync(
      path.join(secondAppRoot, 'node_modules/react-aria-components/package.json'),
      JSON.stringify({name: 'react-aria-components', version: CURRENT_RAC_VERSION})
    );
    client.setRequestHandler(ListRootsRequestSchema, async () => ({
      roots: [
        {uri: pathToFileURL(appRoot).href, name: 'spectrum-app'},
        {uri: pathToFileURL(secondAppRoot).href, name: 'spectrum-app-2'}
      ]
    }));
    await client.sendRootsListChanged();

    const ambiguousPartialRes = await client.callTool({
      name: 'resolve_versions',
      arguments: {packageVersions: {'@react-spectrum/s2': 'latest'}}
    });
    assert.equal(ambiguousPartialRes.isError, true);
    assert.equal(
      JSON.parse(ambiguousPartialRes.content[0].text).error.code,
      'ERR_AMBIGUOUS_WORKSPACE_ROOTS'
    );

    const selfContainedLatestRes = await client.callTool({
      name: 'resolve_versions',
      arguments: {version: 'latest'}
    });
    assert.ok(!selfContainedLatestRes.isError, selfContainedLatestRes.content?.[0]?.text);
  } finally {
    try {
      await client.close();
    } catch {
      // ignore
    }
    fs.rmSync(tmp, {recursive: true, force: true});
    fs.rmSync(serverStartDir, {recursive: true, force: true});
  }
});

test('validateGeneratedPlugins enforces CLI vs MCP separation, duplicate-server prevention, and version-neutral SKILL.md', async () => {
  const {generateAllAgentPlugins, validateGeneratedPlugins} = await pluginModPromise;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-plugins-'));

  try {
    const pluginsDir = path.join(tmp, 'plugins');
    const skillsDir = path.join(tmp, 'skills');
    const generated = await generateAllAgentPlugins({
      pluginsOutRoot: pluginsDir,
      coreSkillsOutRoot: skillsDir
    });
    assert.equal(generated.validation.ok, true);
    const manifests = fs
      .readdirSync(pluginsDir, {recursive: true})
      .filter(file => file.endsWith('.json'))
      .map(file => path.join(pluginsDir, file));
    execFileSync('yarn', ['format:check', ...manifests], {cwd: REPO_ROOT});

    // Negative check 1: adding `.mcp.json` alongside `mcp.json` in an MCP bundle fails validation (duplicate server registration)
    fs.writeFileSync(path.join(pluginsDir, 'react-spectrum-mcp/.mcp.json'), '{"mcpServers":{}}');
    const dupCheck = validateGeneratedPlugins(pluginsDir);
    assert.equal(dupCheck.ok, false);
    assert.ok(dupCheck.errors.some(e => e.includes('duplicate MCP server')));
    fs.rmSync(path.join(pluginsDir, 'react-spectrum-mcp/.mcp.json'));

    // Negative check 2: adding `mcp.json` to CLI-only bundle fails validation
    fs.writeFileSync(path.join(pluginsDir, 'react-spectrum/mcp.json'), '{"mcpServers":{}}');
    const cliLeakCheck = validateGeneratedPlugins(pluginsDir);
    assert.equal(cliLeakCheck.ok, false);
    assert.ok(cliLeakCheck.errors.some(e => e.includes('CLI-only plugin bundle must not include')));
    fs.rmSync(path.join(pluginsDir, 'react-spectrum/mcp.json'));

    // Negative check 3: leaking version-sensitive subpath import rule into SKILL.md fails validation
    const skillPath = path.join(pluginsDir, 'react-spectrum/skills/react-spectrum-s2/SKILL.md');
    const origSkill = fs.readFileSync(skillPath, 'utf8');
    fs.writeFileSync(skillPath, origSkill + "\nImport from '@react-spectrum/s2/ComboBox'\n");
    const leakCheck = validateGeneratedPlugins(pluginsDir);
    assert.equal(leakCheck.ok, false);
    assert.ok(leakCheck.errors.some(e => e.includes('subpath import')));
    fs.writeFileSync(skillPath, origSkill);

    // Freshness check: passes when matching generator output, fails on drift or extra stale files
    const {checkGeneratedPluginsFreshness} = await pluginModPromise;
    const freshCheck = await checkGeneratedPluginsFreshness({
      pluginsRoot: pluginsDir,
      coreSkillsRoot: skillsDir
    });
    assert.equal(freshCheck.ok, true);

    fs.writeFileSync(skillPath, origSkill + '\n<!-- stale drift -->\n');
    const driftedCheck = await checkGeneratedPluginsFreshness({
      pluginsRoot: pluginsDir,
      coreSkillsRoot: skillsDir
    });
    assert.equal(driftedCheck.ok, false);
    assert.ok(driftedCheck.errors.some(e => e.includes('out of date with generator')));
    fs.writeFileSync(skillPath, origSkill);

    const staleExtra = path.join(pluginsDir, 'react-spectrum/stale.txt');
    fs.writeFileSync(staleExtra, 'stale');
    const extraCheck = await checkGeneratedPluginsFreshness({
      pluginsRoot: pluginsDir,
      coreSkillsRoot: skillsDir
    });
    assert.equal(extraCheck.ok, false);
    assert.ok(extraCheck.errors.some(e => e.includes('unexpected stale file')));
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('CLI supports bare --version / -V, rejects --version on manifest, and reads package version by walking up directories', async () => {
  const {readPackageVersion, runAgentDocsCli} = await corePromise;

  for (const flag of ['--version', '-V', '-v', '--cli-version']) {
    let out = '';
    const code = await runAgentDocsCli('s2', '9.8.7', [flag], {
      stdout: text => {
        out += text;
      }
    });
    assert.equal(code, 0, `Expected exit 0 for bare ${flag}`);
    assert.equal(out.trim(), '9.8.7');
  }

  let upperVJsonOut = '';
  const upperVJsonCode = await runAgentDocsCli('s2', '9.8.7', ['-V', '--json'], {
    stdout: text => {
      upperVJsonOut += text;
    }
  });
  assert.equal(upperVJsonCode, 0);
  assert.equal(upperVJsonOut.trim(), '9.8.7');

  for (const badArgs of [
    ['manifest', '--version', '1.2.0'],
    ['manifest', '--cli-version'],
    ['manifest', '-V']
  ]) {
    let manifestErr = '';
    const manifestCode = await runAgentDocsCli('s2', '9.8.7', badArgs, {
      stderr: text => {
        manifestErr += text;
      }
    });
    assert.equal(manifestCode, 2, `Expected exit 2 for ${badArgs.join(' ')}`);
    assert.match(manifestErr, /not valid for 'spectrum manifest'/i);
  }

  let manifestOut = '';
  const okCode = await runAgentDocsCli('s2', '9.8.7', ['manifest', '--json'], {
    stdout: text => {
      manifestOut += text;
    }
  });
  assert.equal(okCode, 0);
  const manifestObj = JSON.parse(manifestOut);
  assert.equal(manifestObj.cliName, 'spectrum');
  assert.equal(manifestObj.packageVersion, '9.8.7');

  const s2EntryUrl = new URL('../../cli/s2/dist/cli/s2/src/index.js', import.meta.url).href;
  const s2Pkg = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'packages/dev/cli/s2/package.json'), 'utf8')
  );
  assert.equal(readPackageVersion(s2EntryUrl), s2Pkg.version);
});

test('CLI supports illustration --style filters, cache status/path/clear, and MCP exposes style, canary, and includeDeprecated parity', async () => {
  const {runAgentDocsCli} = await corePromise;
  const {packTarGz} = await import(
    pathToFileURL(path.join(REPO_ROOT, 'packages/dev/s2-docs/scripts/lib/tarArchive.mjs')).href
  );
  const {Client} = await import('@modelcontextprotocol/sdk/client/index.js');
  const {StdioClientTransport} = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-test-features-'));

  try {
    const snapRoot = path.join(tmp, 'snapshots');
    const cacheDir = path.join(tmp, 'cache');
    const appDir = path.join(tmp, 'app');
    fs.mkdirSync(path.join(appDir, 'node_modules/@react-spectrum/s2'), {recursive: true});
    fs.writeFileSync(
      path.join(appDir, 'package.json'),
      JSON.stringify({name: 'feature-app', dependencies: {'@react-spectrum/s2': '1.8.2'}})
    );
    fs.writeFileSync(
      path.join(appDir, 'node_modules/@react-spectrum/s2/package.json'),
      JSON.stringify({name: '@react-spectrum/s2', version: '1.8.2'})
    );

    const buildS2Slice = (snapshotId, summaryText) => {
      const entry = {
        schemaVersion: 1,
        id: 's2:Badge',
        library: 's2',
        packageName: '@react-spectrum/s2',
        packageVersion: '1.8.2',
        slug: 'Badge',
        title: 'Badge',
        kind: 'component',
        summary: summaryText,
        keywords: ['badge'],
        sourceUrl: 'https://react-spectrum.adobe.com/Badge',
        imports: ["import {Badge} from '@react-spectrum/s2';"],
        compositionRules: [],
        sections: [
          {
            id: 'usage',
            kind: 'usage',
            heading: 'Usage',
            markdown: summaryText
          },
          {
            id: 'api',
            kind: 'api',
            heading: 'API',
            markdown: 'Props for Badge.'
          }
        ],
        exports: [
          {
            name: 'Badge',
            exportKind: 'component',
            typeParameters: [],
            props: [
              {name: 'variant', type: "'accent' | 'neutral'", required: false, description: ''},
              {
                name: 'legacyTone',
                type: 'string',
                required: false,
                deprecated: true,
                description: 'Deprecated tone prop.'
              }
            ],
            events: [],
            renderProps: [],
            slots: [],
            callSignatures: [],
            constraints: []
          }
        ]
      };
      const assets = {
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
      };
      const gz = packTarGz([
        {
          path: 'slice-manifest.json',
          content: JSON.stringify({schemaVersion: 1, snapshotId, packageName: '@react-spectrum/s2'})
        },
        {
          path: 'search-index.json',
          content: JSON.stringify([
            {
              id: entry.id,
              library: entry.library,
              packageName: entry.packageName,
              packageVersion: entry.packageVersion,
              slug: entry.slug,
              title: entry.title,
              kind: entry.kind,
              summary: entry.summary,
              keywords: ['badge']
            }
          ])
        },
        {path: 'entries/s2/Badge.json', content: JSON.stringify(entry)},
        {path: 's2-assets.json', content: JSON.stringify(assets)}
      ]);
      const rel = `by-id/${snapshotId}/packages/s2.tar.gz`;
      const abs = path.join(snapRoot, rel);
      fs.mkdirSync(path.dirname(abs), {recursive: true});
      fs.writeFileSync(abs, gz);
      const sha = crypto.createHash('sha256').update(gz).digest('hex');
      const manifest = {
        schemaVersion: 1,
        snapshotId,
        docRevision: 1,
        generatedAt: '2026-04-20T00:00:00.000Z',
        sourceTag: null,
        sourceCommit: 'abc123456789',
        extractorCommit: 'abc123456789',
        docsLayouts: {s2: 's2-docs'},
        packages: {'@react-spectrum/s2': '1.8.2'},
        files: {},
        slices: {
          '@react-spectrum/s2': {
            packageName: '@react-spectrum/s2',
            packageVersion: '1.8.2',
            snapshotId,
            docRevision: 1,
            sliceRelPath: rel,
            sliceSha256: sha,
            sliceBytes: gz.length,
            entryCount: 1
          }
        }
      };
      const manifestRel = `by-id/${snapshotId}/manifest.json`;
      const manifestBytes = Buffer.from(JSON.stringify(manifest), 'utf8');
      fs.writeFileSync(path.join(snapRoot, manifestRel), manifestBytes);
      return {
        pointer: manifest.slices['@react-spectrum/s2'],
        summary: {
          snapshotId,
          docRevision: 1,
          generatedAt: manifest.generatedAt,
          sourceTag: null,
          sourceCommit: manifest.sourceCommit,
          extractorCommit: manifest.extractorCommit,
          docsLayouts: manifest.docsLayouts,
          packages: manifest.packages,
          manifestPath: manifestRel,
          manifestSha256: crypto.createHash('sha256').update(manifestBytes).digest('hex'),
          manifestBytes: manifestBytes.length
        }
      };
    };

    const stable = buildS2Slice('snap-stable-182', 'Stable Badge docs.');
    const canary = buildS2Slice('20260421-canary-gabcdef123456-d1', 'Canary Badge docs.');
    fs.writeFileSync(
      path.join(snapRoot, 'index.json'),
      JSON.stringify({
        schemaVersion: 1,
        minReaderSchemaVersion: 1,
        updatedAt: '2026-04-21T00:00:00.000Z',
        latest: {'@react-spectrum/s2': '1.8.2'},
        channels: {canary: {'@react-spectrum/s2': canary.pointer}},
        packages: {'@react-spectrum/s2': {'1.8.2': stable.pointer}},
        snapshots: {
          'snap-stable-182': stable.summary,
          '20260421-canary-gabcdef123456-d1': canary.summary
        }
      })
    );

    const runCli = async args => {
      let stdout = '';
      let stderr = '';
      const code = await runAgentDocsCli('s2', '1.0.0', args, {
        stdout: text => {
          stdout += text;
        },
        stderr: text => {
          stderr += text;
        }
      });
      return {code, stdout, stderr};
    };

    // 1. CLI `icons --illustrations --style` filtering + rejecting `--style` without `--illustrations`
    const linearRes = await runCli([
      'icons',
      'Folder',
      '--illustrations',
      '--style',
      'linear',
      '--cwd',
      appDir,
      '--snapshot-source',
      snapRoot,
      '--cache-dir',
      cacheDir,
      '--json'
    ]);
    assert.equal(linearRes.code, 0, linearRes.stderr);
    const linearJson = JSON.parse(linearRes.stdout);
    assert.equal(linearJson.styleFilter, 'linear');
    assert.deepEqual(linearJson.matches, ['linear/Folder']);

    const gradRes = await runCli([
      'icons',
      'Folder',
      '--illustrations',
      '--style',
      'gradient',
      '--cwd',
      appDir,
      '--snapshot-source',
      snapRoot,
      '--cache-dir',
      cacheDir,
      '--json'
    ]);
    assert.equal(gradRes.code, 0, gradRes.stderr);
    assert.deepEqual(JSON.parse(gradRes.stdout).matches, [
      'gradient/generic1/Folder',
      'gradient/generic2/Folder'
    ]);

    const grad2Res = await runCli([
      'icons',
      'Folder',
      '--illustrations',
      '--style',
      'gradient2',
      '--cwd',
      appDir,
      '--snapshot-source',
      snapRoot,
      '--cache-dir',
      cacheDir,
      '--json'
    ]);
    assert.equal(grad2Res.code, 0, grad2Res.stderr);
    assert.deepEqual(JSON.parse(grad2Res.stdout).matches, ['gradient/generic2/Folder']);

    const invalidStyleRes = await runCli([
      'icons',
      'Folder',
      '--style',
      'linear',
      '--cwd',
      appDir,
      '--snapshot-source',
      snapRoot,
      '--cache-dir',
      cacheDir
    ]);
    assert.equal(invalidStyleRes.code, 2);
    assert.match(invalidStyleRes.stderr, /only be used when searching illustrations/i);

    // 2. CLI `cache path`, `cache status`, and `cache clear`
    const pathRes = await runCli(['cache', 'path', '--cache-dir', cacheDir]);
    assert.equal(pathRes.code, 0);
    assert.equal(pathRes.stdout.trim(), cacheDir);

    const statusPopulated = await runCli(['cache', 'status', '--cache-dir', cacheDir, '--json']);
    assert.equal(statusPopulated.code, 0);
    const statusObj = JSON.parse(statusPopulated.stdout);
    assert.equal(statusObj.exists, true);
    assert.equal(statusObj.sliceCount, 1);
    assert.ok(statusObj.totalBytes > 0);

    const clearRes = await runCli(['cache', 'clear', '--cache-dir', cacheDir, '--json']);
    assert.equal(clearRes.code, 0);
    const clearObj = JSON.parse(clearRes.stdout);
    assert.equal(clearObj.cleared, true);
    assert.ok(clearObj.removedBytes > 0);

    const statusAfterClear = await runCli(['cache', 'status', '--cache-dir', cacheDir, '--json']);
    assert.equal(JSON.parse(statusAfterClear.stdout).exists, false);
    assert.equal(JSON.parse(statusAfterClear.stdout).sliceCount, 0);

    const badCacheAction = await runCli(['cache', 'prune', '--cache-dir', cacheDir]);
    assert.equal(badCacheAction.code, 2);
    assert.match(badCacheAction.stderr, /Unknown cache action 'prune'/);

    // 3. MCP parity: `search_s2_icons` style filter, `read_docs` / `get_component_api` includeDeprecated, and `canary` channel
    const serverBin = path.join(REPO_ROOT, 'packages/dev/mcp/s2/dist/mcp/s2/src/index.js');
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [serverBin, '--cwd', appDir],
      env: {
        ...process.env,
        RSP_AGENT_DOCS_SNAPSHOT_SOURCE: snapRoot,
        RSP_AGENT_DOCS_CACHE_DIR: cacheDir
      }
    });
    const client = new Client({name: 'feature-parity-test', version: '1.0.0'});
    try {
      await client.connect(transport);

      const mcpIconGrad1 = await client.callTool({
        name: 'search_s2_icons',
        arguments: {query: 'Folder', kind: 'illustrations', style: 'gradient1', format: 'json'}
      });
      assert.ok(!mcpIconGrad1.isError, mcpIconGrad1.content?.[0]?.text);
      const mcpIconGrad1Json = JSON.parse(mcpIconGrad1.content[0].text);
      assert.equal(mcpIconGrad1Json.styleFilter, 'gradient1');
      assert.deepEqual(mcpIconGrad1Json.matches, ['gradient/generic1/Folder']);

      const mcpIconBadStyle = await client.callTool({
        name: 'search_s2_icons',
        arguments: {query: 'Folder', kind: 'icons', style: 'linear'}
      });
      assert.equal(mcpIconBadStyle.isError, true);

      const mcpReadDefault = await client.callTool({
        name: 'read_docs',
        arguments: {ids: 's2:Badge', sections: ['api'], format: 'json'}
      });
      assert.ok(!mcpReadDefault.isError, mcpReadDefault.content?.[0]?.text);
      const defaultParsed = JSON.parse(mcpReadDefault.content[0].text);
      assert.ok(defaultParsed.results?.[0]?.ok, mcpReadDefault.content[0].text);
      const defaultProps = defaultParsed.results[0].entry.exports[0].props;
      assert.deepEqual(
        defaultProps.map(p => p.name),
        ['variant']
      );

      const mcpReadWithDeprecated = await client.callTool({
        name: 'read_docs',
        arguments: {ids: 's2:Badge', sections: ['api'], includeDeprecated: true, format: 'json'}
      });
      const deprecatedProps = JSON.parse(mcpReadWithDeprecated.content[0].text).results[0].entry
        .exports[0].props;
      assert.deepEqual(
        deprecatedProps.map(p => p.name),
        ['variant', 'legacyTone']
      );

      const mcpApiWithDeprecated = await client.callTool({
        name: 'get_component_api',
        arguments: {id: 's2:Badge', includeDeprecated: true, format: 'json'}
      });
      assert.deepEqual(
        JSON.parse(mcpApiWithDeprecated.content[0].text).exports[0].props.map(p => p.name),
        ['variant', 'legacyTone']
      );

      const mcpCanaryRead = await client.callTool({
        name: 'read_docs',
        arguments: {ids: 's2:Badge', version: 'canary', format: 'markdown'}
      });
      assert.ok(!mcpCanaryRead.isError, mcpCanaryRead.content?.[0]?.text);
      assert.match(mcpCanaryRead.content[0].text, /Canary Badge docs\./);
    } finally {
      try {
        await client.close();
      } catch {
        // ignore
      }
    }
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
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
      'getEvergreenSkillMarkdown',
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

test('CLI supports tokens limit & ranking, Button a11y constraints, doc link rewriting, summary dedupe, S2 search ranking, and unknown-flag errors', t => {
  const run = currentCli(t);

  // 1. `tokens <query> --limit 5` respects `--limit`
  const limitedTokens = JSON.parse(run('tokens', 'padding', '--limit', '5', '--json'));
  assert.equal(limitedTokens.properties.length, 5);
  assert.ok(limitedTokens.totalMatchedProperties > 5);

  // 2. `tokens --property padding` ranks exact `padding` first
  const paddingTokens = JSON.parse(run('tokens', '--property', 'padding', '--json'));
  assert.equal(paddingTokens.properties[0]?.property, 'padding');

  // 3. Button a11y constraints (S2 & RAC) do NOT ask for a child `<Label>`, while rac:ComboBox still does
  const s2BtnApi = JSON.parse(run('api', 's2:Button', '--json'));
  const racBtnApi = JSON.parse(run('api', 'rac:Button', '--json'));
  const racComboApi = JSON.parse(run('api', 'rac:ComboBox', '--json'));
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

  // 4. Relative doc links are rewritten to CLI IDs in `read` output
  const comboMd = run('read', 's2:ComboBox');
  assert.doesNotMatch(comboMd, /\]\(collections\?component=ComboBox\)/);
  assert.match(comboMd, /\]\(s2:collections\)/);

  // 5. `read s2:guide/implementation-guidance` does not duplicate its opening paragraph
  const guideMd = run('read', 's2:guide/implementation-guidance');
  const firstSentence = 'Use subpath imports matching the documentation';
  assert.equal([...guideMd.matchAll(new RegExp(firstSentence, 'g'))].length, 1);

  // 6. S2 search ranks s2:ComboBox ahead of react-stately hooks for S2 queries
  const searchJson = JSON.parse(run('search', 'ComboBox async loading', '--limit', '5', '--json'));
  assert.equal(searchJson.results[0]?.id, 's2:ComboBox');

  // 7. Unknown-flag errors have balanced quotes and suggest closest valid flag
  const s2CliBin = path.join(REPO_ROOT, 'packages/dev/cli/s2/dist/cli/s2/src/index.js');
  assert.throws(
    () =>
      execFileSync(
        process.execPath,
        [
          s2CliBin,
          'read',
          's2:Button',
          '--secton',
          'api',
          '--version',
          'latest',
          '--snapshot-source',
          SNAPSHOT_SOURCE,
          '--offline'
        ],
        {cwd: REPO_ROOT, encoding: 'utf8', stdio: 'pipe'}
      ),
    err => {
      assert.equal(err.status, 2);
      assert.doesNotMatch(err.stderr, /'-- "--/);
      assert.match(err.stderr, /Unknown option '--secton'/);
      assert.match(err.stderr, /--section/);
      return true;
    }
  );
});

test('Evergreen SKILL.md variants (CLI vs MCP) and extracted guides include task triggers, MCP-first tools, and resolved links', async t => {
  const s2CliSkill = fs.readFileSync(
    path.join(REPO_ROOT, 'plugins/react-spectrum/skills/react-spectrum-s2/SKILL.md'),
    'utf8'
  );
  const s2McpSkill = fs.readFileSync(
    path.join(REPO_ROOT, 'plugins/react-spectrum-mcp/skills/react-spectrum-s2/SKILL.md'),
    'utf8'
  );
  const racCliSkill = fs.readFileSync(
    path.join(REPO_ROOT, 'plugins/react-aria/skills/react-aria/SKILL.md'),
    'utf8'
  );
  const racMcpSkill = fs.readFileSync(
    path.join(REPO_ROOT, 'plugins/react-aria-mcp/skills/react-aria/SKILL.md'),
    'utf8'
  );

  // S2 CLI and MCP skills point to conditional task-specific guides and offline .d.ts fallback
  for (const skill of [s2CliSkill, s2McpSkill]) {
    assert.match(skill, /s2:guide\/figma-to-s2/);
    assert.match(skill, /s2:guide\/creating-custom-components/);
    assert.match(skill, /s2:guide\/test-utils-guidance/);
    assert.match(skill, /\.d\.ts/);
    assert.doesNotMatch(skill, /follow returned guidance verbatim/i);
  }

  // RAC skills point to rac:styling and rac:guide/test-utils-guidance instead of calling rac:collections a decision guide
  for (const skill of [racCliSkill, racMcpSkill]) {
    assert.match(skill, /rac:styling/);
    assert.match(skill, /rac:guide\/test-utils-guidance/);
    assert.doesNotMatch(skill, /decision guide.*rac:collections|rac:collections.*decision guide/i);
    assert.match(skill, /\.d\.ts/);
  }

  // CLI skills mention --cwd only once in guidance instead of repeating it on every example command
  assert.equal([...s2CliSkill.matchAll(/--cwd <app-dir>/g)].length, 1);
  assert.equal([...racCliSkill.matchAll(/--cwd <app-dir>/g)].length, 1);

  // MCP plugin bundles get MCP-first skills (no shell command code fences, include check_s2_styles on S2)
  assert.match(s2McpSkill, /check_s2_styles/);
  assert.doesNotMatch(s2McpSkill, /```sh/);
  assert.doesNotMatch(racMcpSkill, /```sh/);
  assert.doesNotMatch(racMcpSkill, /check_s2_styles/);

  // Extracted guides humanize missing-H1 titles and rewrite {{guidesBase}} / {{componentsBase}} / {{testingBase}}
  const run = currentCli(t);
  const guideList = JSON.parse(run('list', '--kind', 'guide', '--json'));
  const implGuide = guideList.entries.find(e => e.id === 's2:guide/implementation-guidance');
  assert.equal(implGuide?.title, 'Implementation Guidance');
  for (const entry of guideList.entries) {
    assert.doesNotMatch(
      entry.description || '',
      /\{\{(guidesBase|componentsBase|testingBase)\}\}/,
      `Guide catalog description leaked template variable in ${entry.id}: ${entry.description}`
    );
  }
  const customCompMd = run('read', 's2:guide/creating-custom-components');
  assert.doesNotMatch(customCompMd, /\{\{(guidesBase|componentsBase|testingBase)\}\}/);
  assert.match(customCompMd, /s2:styling/);
});

test('read sections, tokens matching, render props, nested sections, API extraction, imports, and search ranking', t => {
  const s2 = currentCli(t, 's2');
  const ra = currentCli(t, 'react-aria');

  // Guide --sections returns body sections, rac:styling --sections styling includes render-props & css-variables,
  // --list-sections shows kind, and empty --sections filter warns explicitly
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

  // Tokens never emit internal group names like baseColors, exact property name queries list allowed values,
  // --property prefers exact match, and truncated values include a hint
  const borderTokens = JSON.parse(s2('tokens', 'borderColor', '--json'));
  assert.equal(borderTokens.properties[0].property, 'borderColor');
  assert.ok(!borderTokens.properties[0].matchedValues.includes('baseColors'));
  assert.ok(borderTokens.properties[0].valueNotes?.some(n => n.includes('gray-25')));

  const colorPos = JSON.parse(s2('tokens', 'color', '--json'));
  const colorEntry = colorPos.properties.find(p => p.property === 'color');
  assert.ok(colorEntry.matchedValues.includes('neutral'));
  assert.ok(colorEntry.matchedValues.includes('heading'));
  assert.ok(!colorEntry.matchedValues.includes('baseColors'));

  const colorPropOnly = JSON.parse(s2('tokens', '--property', 'color', '--json'));
  assert.deepEqual(
    colorPropOnly.properties.map(p => p.property),
    ['color']
  );

  const bgProp = s2('tokens', '--property', 'backgroundColor');
  assert.match(bgProp, /--limit <N>/);

  // ListBoxItem & ModalOverlay expose render props & data attributes
  const listBoxItemRp = JSON.parse(
    ra('api', 'rac:ListBox', '--export', 'ListBoxItem', '--render-props', '--json')
  );
  assert.ok(listBoxItemRp.exports[0].renderProps.some(rp => rp.name === 'isSelected'));
  const modalOverlayRp = JSON.parse(
    ra('api', 'rac:Modal', '--export', 'ModalOverlay', '--render-props', '--json')
  );
  assert.ok(modalOverlayRp.exports[0].renderProps.some(rp => rp.name === 'isEntering'));

  // Implementation guidance documents shared-state slot placement for Dialog
  const guidanceMd = s2(
    'read',
    's2:guide/implementation-guidance',
    '--section',
    'shared-state-in-dialog'
  );
  assert.match(guidanceMd, /Shared state in `Dialog`/);
  assert.match(guidanceMd, /above `<Dialog>`/);

  // Parent --section returns nested child subsections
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

  // mergeStyles rest param & no Array.prototype props, useAsyncList return/callback types,
  // filtered React DOM event noise on ModalOverlay, deprecated props excluded from Constraints,
  // no accessible-name constraint on OverlayArrow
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

  const modalOverlayApi = JSON.parse(ra('api', 'rac:Modal', '--export', 'ModalOverlay', '--json'));
  assert.ok(modalOverlayApi.exports[0].events.length < 15);
  assert.ok(modalOverlayApi.exports[0].events.some(e => e.name === 'onOpenChange'));

  // Inherited generic props are printed as instantiated on the component, not with the parent
  // interface's type parameter names (`ValueBase<T, C>` would otherwise leak `T` and `C`).
  const propType = (api, name) =>
    [...api.exports[0].props, ...api.exports[0].events].find(p => p.name === name)?.type;
  assert.equal(propType(modalOverlayApi, 'children'), 'ChildrenOrFunction<ModalRenderProps>');
  const racComboTypes = JSON.parse(ra('api', 'rac:ComboBox', '--export', 'ComboBox', '--json'));
  assert.notEqual(propType(racComboTypes, 'value'), 'T');
  assert.doesNotMatch(propType(racComboTypes, 'onChange'), /\(value: C\)/);
  assert.equal(propType(racComboTypes, 'style'), 'StyleOrFunction<ComboBoxRenderProps>');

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

  // Playground examples keep their initialProps (required props and accessible labels)
  const alertDialogMd = s2('read', 's2:Dialog', '--section', 'alert-dialog');
  assert.match(alertDialogMd, /title="Publish Document"/);
  assert.match(alertDialogMd, /primaryActionLabel="Publish"/);
  assert.match(alertDialogMd, /Would you like to publish this document now/);
  assert.doesNotMatch(alertDialogMd, /\{props\.children\}|PROPS/);
  const s2ComboMd = s2('read', 's2:ComboBox', '--sections', 'usage', '--max-tokens', '1500');
  assert.match(s2ComboMd, /<ComboBox label="Ice cream flavor" placeholder="Select a flavor">/);

  const racComboApi = JSON.parse(ra('api', 'rac:ComboBox', '--export', 'ComboBox', '--json'));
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

  // Clean snippets, restored install commands, and S2 simple component overview examples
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

  // Companion imports and primitive RAC api lookups
  const s2DialogEntry = JSON.parse(s2('read', 's2:Dialog', '--sections', 'usage', '--json'))
    .results[0].entry;
  const s2DialogImports = s2DialogEntry.imports.join('\n');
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
    const primRes = JSON.parse(ra('api', prim, '--json'));
    assert.equal(primRes.exports.length, 1);
  }

  // Search ranking prioritizes primary S2 components over /testing guides
  const searchRes = JSON.parse(s2('search', 'searchable picker dialog', '--limit', '10', '--json'));
  const comboRank = searchRes.results.findIndex(r => r.id === 's2:ComboBox');
  const testingRank = searchRes.results.findIndex(r => r.id.endsWith('/testing'));
  assert.ok(
    comboRank >= 0 && comboRank < 5,
    `Expected s2:ComboBox in top 5, got rank ${comboRank}`
  );
  assert.ok(testingRank === -1 || testingRank > comboRank);

  // api --prop distinction, no leading `|`, MenuTriggerAction expansion, deduplicated s2:Dialog sections,
  // and no trailing space in `Continue with ...`
  const avatarSize = s2('api', 's2:Avatar', '--prop', 'size');
  assert.doesNotMatch(avatarSize, /\| `size` \| `\|/);
  const menuTrigger = s2('api', 's2:ComboBox', '--prop', 'menuTrigger');
  assert.match(menuTrigger, /'input' \\\| 'focus' \\\| 'manual'/);
  const racComboItems = ra('api', 'rac:ComboBox', '--prop', 'items');
  assert.match(racComboItems, /\*\(requested\)\*/);
  assert.match(racComboItems, /related export/);

  const dialogSections = s2('read', 's2:Dialog', '--list-sections');
  assert.doesNotMatch(dialogSections, /\(`dialog`,/);
  assert.match(dialogSections, /Dialog \(`api:Dialog`, api\)/);

  const truncatedDialog = s2('read', 's2:Dialog', '--max-tokens', '300');
  assert.match(truncatedDialog, /Continue with `[^`]+--cursor \S+[^`]*`\./);
  assert.doesNotMatch(truncatedDialog, /Continue with `[^`]+ `\./);
});
