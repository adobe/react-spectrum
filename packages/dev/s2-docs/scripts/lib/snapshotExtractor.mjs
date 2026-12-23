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

import {
  collectReferencedSnapshotIds,
  encodePackageSliceName,
  sha256Hex,
  sortSemverStrings
} from './snapshotUtils.mjs';
import {
  createMarkdownGuideEntry,
  getReactAriaPageLibrary,
  parseMdxIntoStructuredDoc
} from './mdxDocParser.mjs';
import {createTargetWorkspaceContext, extractExportIR} from './tsApiExtractor.mjs';
import crypto from 'node:crypto';
import {extractS2Assets} from './s2AssetExtractor.mjs';
import fs from 'node:fs';
import glob from 'fast-glob';
import {packTarGz} from './tarArchive.mjs';
import path from 'node:path';

export {encodePackageSliceName, extractExportIR, sha256Hex};

export const CATALOG_SCHEMA_VERSION = 1;
export const MIN_READER_SCHEMA_VERSION = 1;
export const EXTRACTOR_VERSION = '1.0.0';

/**
 * Extracts a complete or filtered versioned snapshot from `targetRoot` and writes:
 *
 * - `<outDir>/by-id/<snapshotId>/manifest.json`
 * - `<outDir>/by-id/<snapshotId>/packages/<encodedPkg>@<ver>.tar.gz` (containing `entries/*.json`,
 *   `search-index.json`, `slice-manifest.json`, and optional `s2-assets.json`)
 * - `<outDir>/by-id/<snapshotId>/catalog.tar.gz`
 * - `<outDir>/by-id/<snapshotId>/search-index.json` & optional `s2-assets.json`
 *
 * Returns the snapshot summary for merging into `<outDir>/index.json`.
 */
function normalizeIsoTimestamp(value) {
  if (typeof value !== 'string' || !value.trim()) {
    return null;
  }
  let parsed = Date.parse(value);
  return Number.isNaN(parsed) ? value : new Date(parsed).toISOString();
}

export function validateDocumentedComponentProps(entries) {
  let missing = [];
  for (let entry of entries) {
    for (let exp of entry.exports || []) {
      if (
        exp.exportKind === 'component' &&
        (exp.props?.length || 0) === 0 &&
        (exp.events?.length || 0) === 0 &&
        !exp._hasExplicitEmptyProps
      ) {
        missing.push(`${entry.id} (${entry.packageName}): ${exp.name}`);
      }
    }
  }
  if (missing.length > 0) {
    throw new Error(
      `Documented component export(s) have no extracted props or events:\n  - ${missing.join('\n  - ')}`
    );
  }
}

export async function generateSnapshotFromTarget({
  targetRoot,
  repoRoot,
  outRoot,
  snapshotId,
  docRevision = 1,
  sourceTag = null,
  sourceCommit,
  sourceDate = null,
  generatedAt = null,
  extractorCommit,
  libraries = ['s2', 'rac', 'internationalized'],
  filterSlugs = null
}) {
  let ctx = createTargetWorkspaceContext(targetRoot, repoRoot);
  let entries = [];
  let docsLayouts = {};

  let s2DocsPagesDir = path.join(targetRoot, 'packages/dev/s2-docs/pages');
  let slugAllowSet = filterSlugs ? new Set(filterSlugs) : null;

  // 1. Extract `@react-spectrum/s2` if present in targetRoot and requested
  let s2Pkg = ctx.packagesByName.get('@react-spectrum/s2');
  if (libraries.includes('s2') && s2Pkg && fs.existsSync(path.join(s2DocsPagesDir, 's2'))) {
    docsLayouts['@react-spectrum/s2'] = 's2-docs';
    let s2MdxFiles = glob
      .sync('**/*.mdx', {
        cwd: path.join(s2DocsPagesDir, 's2'),
        ignore: ['**/releases/**', '**/error.mdx']
      })
      .sort();

    for (let relMdx of s2MdxFiles) {
      let slug = relMdx.replace(/\.mdx$/, '').replace(/\/index$/, '') || 'index';
      if (slugAllowSet && !slugAllowSet.has(`s2:${slug}`) && !slugAllowSet.has(slug)) {
        continue;
      }
      let absPath = path.join(s2DocsPagesDir, 's2', relMdx);
      let raw = fs.readFileSync(absPath, 'utf8');
      if (raw.includes('<meta http-equiv="refresh"')) {
        continue;
      }

      let parsed = parseMdxIntoStructuredDoc({
        ctx,
        rawMdx: raw,
        filePath: absPath,
        slug,
        library: 's2',
        defaultPackageName: '@react-spectrum/s2',
        supportsSubpathExports: s2Pkg.supportsSubpathExports
      });

      entries.push({
        schemaVersion: CATALOG_SCHEMA_VERSION,
        id: `s2:${slug}`,
        slug,
        library: 's2',
        kind: parsed.kind,
        title: parsed.title,
        packageName: '@react-spectrum/s2',
        packageVersion: s2Pkg.version,
        summary: parsed.summary,
        keywords: parsed.keywords,
        imports: parsed.imports,
        compositionRules: parsed.compositionRules,
        sections: parsed.sections,
        exports: parsed.exports,
        sourceUrl: `https://react-spectrum.adobe.com/s2/${slug}`
      });
    }

    // Catalog S2 implementation guides, decision tree, migration, and audit docs from targetRoot (or synthesize version-accurate guide if pre-skills tag!)
    let s2SkillsDir = path.join(targetRoot, 'packages/dev/s2-docs/skills/react-spectrum-s2');
    if (fs.existsSync(s2SkillsDir)) {
      for (let mdFile of glob.sync('**/*.md', {cwd: s2SkillsDir, ignore: ['SKILL.md']}).sort()) {
        let guideSlug = `guide/${mdFile.replace(/\.md$/, '').replace(/^references\//, '')}`;
        if (slugAllowSet && !slugAllowSet.has(`s2:${guideSlug}`)) {
          continue;
        }
        entries.push(
          createMarkdownGuideEntry({
            id: `s2:${guideSlug}`,
            slug: guideSlug,
            library: 's2',
            kind: 'guide',
            packageName: '@react-spectrum/s2',
            packageVersion: s2Pkg.version,
            rawMarkdown: fs.readFileSync(path.join(s2SkillsDir, mdFile), 'utf8'),
            fallbackTitle: guideSlug,
            sourceUrl: 'https://react-spectrum.adobe.com/s2/'
          })
        );
      }
    } else if (!slugAllowSet || slugAllowSet.has('s2:guide/implementation-guidance')) {
      let importExample = s2Pkg.supportsSubpathExports
        ? `import {Button} from '@react-spectrum/s2/Button';`
        : `import {Button} from '@react-spectrum/s2';`;
      entries.push(
        createMarkdownGuideEntry({
          id: 's2:guide/implementation-guidance',
          slug: 'guide/implementation-guidance',
          library: 's2',
          kind: 'guide',
          packageName: '@react-spectrum/s2',
          packageVersion: s2Pkg.version,
          rawMarkdown: `# Spectrum 2 Implementation Guidance (@react-spectrum/s2@${s2Pkg.version})\n\n## Imports\n\`\`\`tsx\n${importExample}\nimport {style} from '@react-spectrum/s2/style' with {type: 'macro'};\n\`\`\`\n\n## Labeling & Forms\nPass the \`label\` prop directly to Spectrum 2 form controls (or \`aria-label\` / \`aria-labelledby\` when visually unlabeled).\n\n## Styling\nUse the \`style\` macro from \`@react-spectrum/s2/style\` with \`{type: 'macro'}\`. Spectrum components accept layout tokens via the \`styles\` prop.`,
          fallbackTitle: 'Spectrum 2 Implementation Guidance',
          sourceUrl: 'https://react-spectrum.adobe.com/s2/'
        })
      );
    }

    let migDir = path.join(targetRoot, 'packages/dev/s2-docs/migration-references');
    if (fs.existsSync(migDir) && !slugAllowSet) {
      for (let mdFile of glob.sync('**/*.md', {cwd: migDir}).sort()) {
        let migSlug = `migration/${mdFile.replace(/\.md$/, '')}`;
        entries.push(
          createMarkdownGuideEntry({
            id: `s2:${migSlug}`,
            slug: migSlug,
            library: 's2',
            kind: 'migration',
            packageName: '@react-spectrum/s2',
            packageVersion: s2Pkg.version,
            rawMarkdown: fs.readFileSync(path.join(migDir, mdFile), 'utf8'),
            fallbackTitle: migSlug,
            sourceUrl: 'https://react-spectrum.adobe.com/s2/migrating'
          })
        );
      }
    }

    let auditDir = path.join(targetRoot, 'packages/dev/s2-docs/skills/spectrum-audit');
    if (fs.existsSync(auditDir) && !slugAllowSet) {
      for (let mdFile of glob.sync('**/*.md', {cwd: auditDir, ignore: ['SKILL.md']}).sort()) {
        let auditSlug = `audit/${mdFile.replace(/\.md$/, '').replace(/^references\//, '')}`;
        entries.push(
          createMarkdownGuideEntry({
            id: `s2:${auditSlug}`,
            slug: auditSlug,
            library: 's2',
            kind: 'audit',
            packageName: '@react-spectrum/s2',
            packageVersion: s2Pkg.version,
            rawMarkdown: fs.readFileSync(path.join(auditDir, mdFile), 'utf8'),
            fallbackTitle: auditSlug,
            sourceUrl: 'https://react-spectrum.adobe.com/s2/'
          })
        );
      }
    }
  }

  // 2. Extract `react-aria-components` (supports BOTH s2-docs/pages/react-aria AND pre-s2-docs packages/react-aria-components/docs!)
  let racPkg = ctx.packagesByName.get('react-aria-components');
  if (libraries.includes('rac') && racPkg) {
    let s2RacPagesDir = path.join(s2DocsPagesDir, 'react-aria');
    let legacyRacDocsDir = path.join(targetRoot, 'packages/react-aria-components/docs');

    let useS2RacLayout =
      fs.existsSync(s2RacPagesDir) && fs.existsSync(path.join(s2RacPagesDir, 'ComboBox.mdx'));
    let activeRacDir = useS2RacLayout ? s2RacPagesDir : legacyRacDocsDir;
    docsLayouts['react-aria-components'] = useS2RacLayout ? 's2-docs' : 'legacy-docs';

    if (fs.existsSync(activeRacDir)) {
      let racMdxFiles = glob
        .sync('**/*.mdx', {
          cwd: activeRacDir,
          ignore: ['**/releases/**', '**/blog/**', '**/examples/**', '**/error.mdx']
        })
        .sort();

      for (let relMdx of racMdxFiles) {
        let slug = relMdx.replace(/\.mdx$/, '').replace(/\/index$/, '') || 'index';
        // `@internationalized/*` pages under `pages/react-aria/internationalized/` are handled in section 3
        if (slug.startsWith('internationalized/')) {
          continue;
        }
        let matchesPageFilter =
          !slugAllowSet || slugAllowSet.has(`rac:${slug}`) || slugAllowSet.has(slug);
        if (
          !matchesPageFilter &&
          !slugAllowSet.has(`react-aria:${slug}`) &&
          !slugAllowSet.has(`react-stately:${slug}`)
        ) {
          continue;
        }
        let absPath = path.join(activeRacDir, relMdx);
        let raw = fs.readFileSync(absPath, 'utf8');
        if (raw.includes('<meta http-equiv="refresh"')) {
          continue;
        }

        let pageName = path.posix.basename(slug);
        let entryLib = getReactAriaPageLibrary(raw, pageName, slug);
        if (!matchesPageFilter && !slugAllowSet.has(`${entryLib}:${slug}`)) {
          continue;
        }
        let ownerPkgName = entryLib === 'rac' ? 'react-aria-components' : entryLib;
        let ownerPkg = ctx.packagesByName.get(ownerPkgName);
        if (entryLib === 'react-stately' && !ownerPkg) {
          continue;
        }
        if (ownerPkg && (entryLib === 'react-stately' || entryLib === 'react-aria')) {
          docsLayouts[ownerPkg.name] = useS2RacLayout ? 's2-docs' : 'legacy-docs';
        }
        ownerPkg ||= racPkg;

        let parsed = parseMdxIntoStructuredDoc({
          ctx,
          rawMdx: raw,
          filePath: absPath,
          slug,
          library: entryLib,
          defaultPackageName: ownerPkg.name,
          supportsSubpathExports: ownerPkg.supportsSubpathExports
        });

        entries.push({
          schemaVersion: CATALOG_SCHEMA_VERSION,
          id: `${entryLib}:${slug}`,
          slug,
          library: entryLib === 'rac' ? 'rac' : entryLib,
          kind: parsed.kind,
          title: parsed.title,
          packageName: ownerPkg.name,
          packageVersion: ownerPkg.version,
          summary: parsed.summary,
          keywords: parsed.keywords,
          imports: parsed.imports,
          compositionRules: parsed.compositionRules,
          sections: parsed.sections,
          exports: parsed.exports,
          sourceUrl: `https://react-aria.adobe.com/${slug}`
        });
      }
    }

    // In legacy layout, also pick up hook docs in `packages/@react-aria/*/docs/*.mdx` & `packages/@react-stately/*/docs/*.mdx` when unfiltered (or matching filterSlugs)
    if (!useS2RacLayout) {
      let legacyHookDocs = glob
        .sync('packages/{@react-aria,@react-stately}/*/docs/*.mdx', {cwd: targetRoot})
        .sort();
      for (let relPath of legacyHookDocs) {
        let slug = path.basename(relPath, '.mdx');
        let isStately = relPath.includes('@react-stately/');
        let libPrefix = isStately ? 'react-stately' : 'react-aria';
        if (slugAllowSet && !slugAllowSet.has(`${libPrefix}:${slug}`) && !slugAllowSet.has(slug)) {
          continue;
        }
        let umbrellaPkg = ctx.packagesByName.get(libPrefix);
        let subPkgDir = path.dirname(path.dirname(path.join(targetRoot, relPath)));
        let subPkgJson = JSON.parse(fs.readFileSync(path.join(subPkgDir, 'package.json'), 'utf8'));
        docsLayouts[umbrellaPkg?.name || subPkgJson.name] = 'legacy-docs';
        let absPath = path.join(targetRoot, relPath);
        let raw = fs.readFileSync(absPath, 'utf8');

        let parsed = parseMdxIntoStructuredDoc({
          ctx,
          rawMdx: raw,
          filePath: absPath,
          slug,
          library: libPrefix,
          defaultPackageName: subPkgJson.name,
          supportsSubpathExports: false
        });

        entries.push({
          schemaVersion: CATALOG_SCHEMA_VERSION,
          id: `${libPrefix}:${slug}`,
          slug,
          library: libPrefix,
          kind: 'hook',
          title: parsed.title,
          packageName: umbrellaPkg?.name || subPkgJson.name,
          packageVersion: umbrellaPkg?.version || subPkgJson.version,
          summary: parsed.summary,
          keywords: parsed.keywords,
          imports: parsed.imports,
          compositionRules: parsed.compositionRules,
          sections: parsed.sections,
          exports: parsed.exports,
          sourceUrl: `https://react-aria.adobe.com/${slug}`
        });
      }
    }

    // Catalog RAC implementation guides if present
    let racSkillsDir = path.join(targetRoot, 'packages/dev/s2-docs/skills/react-aria');
    if (fs.existsSync(racSkillsDir)) {
      for (let mdFile of glob.sync('**/*.md', {cwd: racSkillsDir, ignore: ['SKILL.md']}).sort()) {
        let guideSlug = `guide/${mdFile.replace(/\.md$/, '').replace(/^references\//, '')}`;
        if (slugAllowSet && !slugAllowSet.has(`rac:${guideSlug}`)) {
          continue;
        }
        entries.push(
          createMarkdownGuideEntry({
            id: `rac:${guideSlug}`,
            slug: guideSlug,
            library: 'rac',
            kind: 'guide',
            packageName: 'react-aria-components',
            packageVersion: racPkg.version,
            rawMarkdown: fs.readFileSync(path.join(racSkillsDir, mdFile), 'utf8'),
            fallbackTitle: guideSlug,
            sourceUrl: 'https://react-aria.adobe.com/'
          })
        );
      }
    }
  }

  // Synthesize standalone API entries for primitive RAC sub-components that have no dedicated MDX page
  if (libraries.includes('rac') && racPkg) {
    const STANDALONE_RAC_PRIMITIVES = [
      'Input',
      'Label',
      'Heading',
      'Text',
      'TextArea',
      'FieldError',
      'Header',
      'Keyboard',
      'OverlayArrow',
      'Section',
      'Collection'
    ];
    let existingRacIds = new Set(entries.map(e => e.id.toLowerCase()));
    for (let primName of STANDALONE_RAC_PRIMITIVES) {
      let id = `rac:${primName}`;
      if (existingRacIds.has(id.toLowerCase())) {
        continue;
      }
      if (slugAllowSet && !slugAllowSet.has(id) && !slugAllowSet.has(primName)) {
        continue;
      }
      let exp = extractExportIR(ctx, 'react-aria-components', primName, 'rac');
      if (!exp) {
        continue;
      }
      let importTarget = racPkg.supportsSubpathExports
        ? `react-aria-components/${primName}`
        : 'react-aria-components';
      entries.push({
        schemaVersion: CATALOG_SCHEMA_VERSION,
        id,
        slug: primName,
        library: 'rac',
        kind: 'component',
        title: primName,
        packageName: racPkg.name,
        packageVersion: racPkg.version,
        summary:
          exp.description || `${primName} primitive component exported from react-aria-components.`,
        keywords: ['rac', 'primitive', primName.toLowerCase()],
        imports: [`import {${primName}} from '${importTarget}';`],
        compositionRules: [],
        sections: [],
        exports: [exp],
        sourceUrl: 'https://react-aria.adobe.com/'
      });
      existingRacIds.add(id.toLowerCase());
    }
  }

  // 3. Extract `@internationalized/*` docs (live under `pages/react-aria/internationalized/` in s2-docs)
  if (libraries.includes('internationalized')) {
    let intlDirs = [
      path.join(s2DocsPagesDir, 'react-aria', 'internationalized'),
      path.join(s2DocsPagesDir, 'internationalized')
    ].filter(dir => fs.existsSync(dir));
    let seenIntlSlugs = new Set();
    for (let s2IntlDir of intlDirs) {
      let intlMdxFiles = glob.sync('**/*.mdx', {cwd: s2IntlDir, ignore: ['**/error.mdx']}).sort();
      for (let relMdx of intlMdxFiles) {
        let slug = relMdx.replace(/\.mdx$/, '').replace(/\/index$/, '') || 'index';
        if (seenIntlSlugs.has(slug)) {
          continue;
        }
        if (
          slugAllowSet &&
          !slugAllowSet.has(`internationalized:${slug}`) &&
          !slugAllowSet.has(`internationalized/${slug}`) &&
          !slugAllowSet.has(slug)
        ) {
          continue;
        }
        let subArea = slug.split('/')[0]; // date | number | string | message
        let pkgName = `@internationalized/${subArea}`;
        let intlPkg =
          ctx.packagesByName.get(pkgName) || ctx.packagesByName.get('@internationalized/date');
        if (!intlPkg) {
          continue;
        }
        let absPath = path.join(s2IntlDir, relMdx);
        let raw = fs.readFileSync(absPath, 'utf8');
        if (raw.includes('<meta http-equiv="refresh"')) {
          continue;
        }
        seenIntlSlugs.add(slug);
        docsLayouts[intlPkg.name] = 's2-docs';
        let parsed = parseMdxIntoStructuredDoc({
          ctx,
          rawMdx: raw,
          filePath: absPath,
          slug,
          library: 'internationalized',
          defaultPackageName: intlPkg.name,
          supportsSubpathExports: false
        });
        entries.push({
          schemaVersion: CATALOG_SCHEMA_VERSION,
          id: `internationalized:${slug}`,
          slug,
          library: 'internationalized',
          kind: 'utility',
          title: parsed.title,
          packageName: intlPkg.name,
          packageVersion: intlPkg.version,
          summary: parsed.summary,
          keywords: parsed.keywords,
          imports: parsed.imports,
          compositionRules: parsed.compositionRules,
          sections: parsed.sections,
          exports: parsed.exports,
          sourceUrl: `https://react-aria.adobe.com/internationalized/${slug}`
        });
      }
    }
  }

  entries.sort((a, b) => a.id.localeCompare(b.id));

  // Extract S2 assets (`s2-assets.json`) if S2 was extracted
  let s2Assets =
    libraries.includes('s2') && s2Pkg ? await extractS2Assets(targetRoot, s2Pkg.version) : null;

  // Build search index items
  const toSearchRecord = entry => ({
    id: entry.id,
    slug: entry.slug,
    library: entry.library,
    packageName: entry.packageName,
    packageVersion: entry.packageVersion,
    kind: entry.kind,
    title: entry.title,
    summary: entry.summary,
    keywords: entry.keywords,
    exports: entry.exports.map(e => e.name),
    imports: entry.imports,
    sourceUrl: entry.sourceUrl
  });

  // Fail generation if any documented component has no extracted props or events
  validateDocumentedComponentProps(entries);

  let fullSearchIndex = {
    schemaVersion: CATALOG_SCHEMA_VERSION,
    snapshotId,
    docRevision,
    entries: entries.map(toSearchRecord)
  };

  // Write snapshot artifacts under `<outRoot>/by-id/<snapshotId>/`
  let snapshotDir = path.join(outRoot, 'by-id', snapshotId);
  fs.mkdirSync(snapshotDir, {recursive: true});

  let fileHashes = {};
  let catalogTarEntries = [];

  const writeSnapshotArtifact = (relPosixPath, content) => {
    let buf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    fileHashes[relPosixPath] = {
      sha256: sha256Hex(buf),
      bytes: buf.length
    };
    let diskPath = path.join(snapshotDir, ...relPosixPath.split('/'));
    fs.mkdirSync(path.dirname(diskPath), {recursive: true});
    fs.writeFileSync(diskPath, buf);
    return buf;
  };

  // Group entries by `packageName@packageVersion` to create independent per-package slices.
  // Slices pack `.json` IR only (`agent-docs-core` renders Markdown from the IR at query time),
  // avoiding redundant loose `entries/*` uploads and duplicate `.md` payloads.
  let entriesByPkg = new Map();
  for (let entry of entries) {
    let relBase = `entries/${entry.library}/${entry.slug}`;
    let jsonStr = JSON.stringify(entry, null, 2) + '\n';

    catalogTarEntries.push({path: `${relBase}.json`, content: jsonStr});

    let pkgKey = `${entry.packageName}@${entry.packageVersion}`;
    if (!entriesByPkg.has(pkgKey)) {
      entriesByPkg.set(pkgKey, {
        packageName: entry.packageName,
        packageVersion: entry.packageVersion,
        entries: [],
        tarFiles: []
      });
    }
    let bucket = entriesByPkg.get(pkgKey);
    bucket.entries.push(entry);
    bucket.tarFiles.push({path: `${relBase}.json`, content: jsonStr});
  }

  if (s2Assets) {
    let assetsJson = JSON.stringify(s2Assets, null, 2) + '\n';
    writeSnapshotArtifact('s2-assets.json', assetsJson);
    catalogTarEntries.push({path: 's2-assets.json', content: assetsJson});
    let s2Key = `@react-spectrum/s2@${s2Pkg.version}`;
    if (entriesByPkg.has(s2Key)) {
      entriesByPkg.get(s2Key).tarFiles.push({path: 's2-assets.json', content: assetsJson});
    }
  }

  let searchIndexStr = JSON.stringify(fullSearchIndex, null, 2) + '\n';
  writeSnapshotArtifact('search-index.json', searchIndexStr);
  catalogTarEntries.push({path: 'search-index.json', content: searchIndexStr});

  // Pack per-package slice `.tar.gz` archives
  let sliceMetadataByPackage = {};
  for (let [, bucket] of entriesByPkg) {
    let sliceSearch = {
      schemaVersion: CATALOG_SCHEMA_VERSION,
      snapshotId,
      docRevision,
      packageName: bucket.packageName,
      packageVersion: bucket.packageVersion,
      entries: bucket.entries.map(toSearchRecord)
    };
    let sliceManifest = {
      schemaVersion: CATALOG_SCHEMA_VERSION,
      minReaderSchemaVersion: MIN_READER_SCHEMA_VERSION,
      snapshotId,
      docRevision,
      sourceTag,
      sourceCommit,
      extractorCommit,
      extractorVersion: EXTRACTOR_VERSION,
      docsLayout: docsLayouts[bucket.packageName] || 's2-docs',
      packageName: bucket.packageName,
      packageVersion: bucket.packageVersion,
      entryCount: bucket.entries.length
    };

    let sliceFiles = [
      ...bucket.tarFiles,
      {path: 'search-index.json', content: JSON.stringify(sliceSearch, null, 2) + '\n'},
      {path: 'slice-manifest.json', content: JSON.stringify(sliceManifest, null, 2) + '\n'}
    ];

    let encodedName = encodePackageSliceName(bucket.packageName, bucket.packageVersion);
    let relSlicePath = `packages/${encodedName}.tar.gz`;
    let sliceGz = packTarGz(sliceFiles);
    writeSnapshotArtifact(relSlicePath, sliceGz);

    // Content-only hash excluding volatile metadata (snapshotId, sourceCommit, extractorCommit,
    // docRevision) so an empty commit or unchanged docs rebuild produces the same digest.
    let contentHash = crypto.createHash('sha256');
    for (let file of [...bucket.tarFiles].sort((a, b) => a.path.localeCompare(b.path))) {
      contentHash.update(file.path);
      contentHash.update('\0');
      contentHash.update(
        typeof file.content === 'string' ? Buffer.from(file.content, 'utf8') : file.content
      );
      contentHash.update('\0');
    }
    let contentSha256 = contentHash.digest('hex');

    sliceMetadataByPackage[bucket.packageName] = {
      packageName: bucket.packageName,
      packageVersion: bucket.packageVersion,
      snapshotId,
      docRevision,
      schemaVersion: CATALOG_SCHEMA_VERSION,
      minReaderSchemaVersion: MIN_READER_SCHEMA_VERSION,
      docsLayout: sliceManifest.docsLayout,
      entryCount: bucket.entries.length,
      sliceRelPath: `by-id/${snapshotId}/${relSlicePath}`,
      sliceSha256: fileHashes[relSlicePath].sha256,
      contentSha256,
      sliceBytes: fileHashes[relSlicePath].bytes,
      verifiedEquivalentPatches: []
    };
  }

  // Pack release-wide `catalog.tar.gz` bundle
  let resolvedGeneratedAt = normalizeIsoTimestamp(generatedAt || sourceDate);
  let preliminaryManifest = {
    schemaVersion: CATALOG_SCHEMA_VERSION,
    minReaderSchemaVersion: MIN_READER_SCHEMA_VERSION,
    snapshotId,
    docRevision,
    ...(resolvedGeneratedAt ? {generatedAt: resolvedGeneratedAt} : {}),
    sourceDate,
    sourceTag,
    sourceCommit,
    extractorCommit,
    extractorVersion: EXTRACTOR_VERSION,
    docsLayouts,
    packages: Object.fromEntries(
      Object.values(sliceMetadataByPackage).map(s => [s.packageName, s.packageVersion])
    ),
    allWorkspacePackageVersions: ctx.packageVersions,
    entryCount: entries.length
  };
  catalogTarEntries.push({
    path: 'manifest.json',
    content: JSON.stringify(preliminaryManifest, null, 2) + '\n'
  });
  let catalogGz = packTarGz(catalogTarEntries);
  writeSnapshotArtifact('catalog.tar.gz', catalogGz);

  let finalManifest = {
    ...preliminaryManifest,
    slices: sliceMetadataByPackage,
    files: fileHashes
  };
  let manifestStr = JSON.stringify(finalManifest, null, 2) + '\n';
  fs.writeFileSync(path.join(snapshotDir, 'manifest.json'), manifestStr, 'utf8');

  return {
    manifest: finalManifest,
    slices: sliceMetadataByPackage,
    entryCount: entries.length,
    entries,
    s2Assets
  };
}

/**
 * Merges one or more generated snapshot results into `<outRoot>/index.json` atomically. Preserves
 * existing package/version pointers unless a higher `docRevision` is published for the same package
 * version.
 */
function pruneUnreferencedChannelSnapshots(indexData, candidateIds, keepSnapshotId) {
  if (candidateIds.size === 0) {
    return;
  }
  let referenced = collectReferencedSnapshotIds(indexData.packages, indexData.channels, [
    keepSnapshotId
  ]);
  for (let oldSnapId of candidateIds) {
    if (!referenced.has(oldSnapId)) {
      delete indexData.snapshots[oldSnapId];
    }
  }
}

export function updateSnapshotsIndex(outRoot, snapshotResults, options = {}) {
  let indexPath = path.join(outRoot, 'index.json');
  let indexData = {
    schemaVersion: CATALOG_SCHEMA_VERSION,
    minReaderSchemaVersion: MIN_READER_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    latest: {},
    snapshots: {},
    packages: {}
  };

  if (fs.existsSync(indexPath)) {
    try {
      indexData = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    } catch {
      // recreate clean index
    }
  }

  for (let res of snapshotResults) {
    let {manifest, slices} = res;
    const manifestBytes = fs.readFileSync(
      path.join(outRoot, 'by-id', manifest.snapshotId, 'manifest.json')
    );
    let channelName =
      typeof options.channel === 'string' && options.channel.trim() ? options.channel.trim() : null;
    let indexGeneratedAt =
      normalizeIsoTimestamp(manifest.generatedAt || manifest.sourceDate) ||
      new Date().toISOString();

    indexData.snapshots[manifest.snapshotId] = {
      snapshotId: manifest.snapshotId,
      docRevision: manifest.docRevision,
      generatedAt: indexGeneratedAt,
      ...(channelName ? {channel: channelName} : {}),
      sourceTag: manifest.sourceTag,
      sourceCommit: manifest.sourceCommit,
      extractorCommit: manifest.extractorCommit,
      docsLayouts: manifest.docsLayouts,
      packages: manifest.packages,
      manifestPath: `by-id/${manifest.snapshotId}/manifest.json`,
      manifestSha256: sha256Hex(manifestBytes),
      manifestBytes: manifestBytes.length,
      catalogPath: `by-id/${manifest.snapshotId}/catalog.tar.gz`,
      catalogSha256: manifest.files['catalog.tar.gz']?.sha256,
      catalogBytes: manifest.files['catalog.tar.gz']?.bytes
    };

    if (channelName) {
      indexData.channels ??= {};
      let prevChannelSnapshotIds = new Set(
        Object.values(indexData.channels[channelName] || {})
          .map(ptr => ptr?.snapshotId)
          .filter(Boolean)
      );
      indexData.channels[channelName] ??= {};
      for (let [pkgName, sliceInfo] of Object.entries(slices)) {
        indexData.channels[channelName][pkgName] = {...sliceInfo};
      }
      pruneUnreferencedChannelSnapshots(indexData, prevChannelSnapshotIds, manifest.snapshotId);
      continue;
    }

    for (let [pkgName, sliceInfo] of Object.entries(slices)) {
      if (!indexData.packages[pkgName]) {
        indexData.packages[pkgName] = {};
      }
      let existing = indexData.packages[pkgName][sliceInfo.packageVersion];
      let stagedDocRevision = sliceInfo.docRevision || 1;
      let existingDocRevision = existing?.docRevision || 1;
      let unionPatches = sortSemverStrings(
        new Set([
          ...(existing?.verifiedEquivalentPatches || []),
          ...(sliceInfo.verifiedEquivalentPatches || [])
        ])
      );
      if (
        !existing ||
        stagedDocRevision > existingDocRevision ||
        existing.snapshotId === sliceInfo.snapshotId
      ) {
        indexData.packages[pkgName][sliceInfo.packageVersion] = {
          ...sliceInfo,
          verifiedEquivalentPatches: unionPatches
        };
      } else {
        indexData.packages[pkgName][sliceInfo.packageVersion] = {
          ...existing,
          verifiedEquivalentPatches: unionPatches
        };
      }
      if (options.markAsLatest) {
        indexData.latest[pkgName] = sliceInfo.packageVersion;
      }
    }
  }

  indexData.updatedAt = new Date().toISOString();
  let tmpPath = `${indexPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  fs.mkdirSync(outRoot, {recursive: true});
  fs.writeFileSync(tmpPath, JSON.stringify(indexData, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpPath, indexPath);
  return indexData;
}
