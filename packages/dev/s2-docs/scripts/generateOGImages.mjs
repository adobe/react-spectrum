import {chromium} from 'playwright';
import fg from 'fast-glob';
import {fileURLToPath} from 'url';
import fs from 'fs/promises';
import {GLASS_CSS, SHADOW_SCRIPT} from './generateComponentIllustrations.mjs';
import matter from 'gray-matter';
import {parse as parseJs} from '@babel/parser';
import path from 'path';
import remarkMdx from 'remark-mdx';
import remarkParse from 'remark-parse';
import sharp from 'sharp';
import {unified} from 'unified';
import {visit} from 'unist-util-visit';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const pagesDir = path.resolve(__dirname, '../pages');
const outputDir = path.resolve(__dirname, '../dist');
const specsDir = path.resolve(__dirname, 'illustrations');
const examplesDir = path.resolve(pagesDir, 'react-aria/examples');
const gradientBgPath = path.resolve(
  __dirname,
  '../assets/component-illustrations/dark/gradient-bg.avif'
);
const s2HomeBgPath = path.resolve(pagesDir, 's2/home/bg.svg');

const OG_W = 1200;
const OG_H = 630;

const ILLUSTRATION_ALIASES = JSON.parse(
  await fs.readFile(path.resolve(__dirname, '../src/illustrationAliases.json'), 'utf8')
);

const mdParser = unified().use(remarkParse);
const mdxParser = unified().use(remarkParse).use(remarkMdx);

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function extractPlainText(node) {
  let parts = [];
  visit(node, child => {
    if (child.type === 'mdxJsxFlowElement' || child.type === 'mdxJsxTextElement') {
      return 'skip';
    }
    if (child.type === 'text' || child.type === 'inlineCode') {
      parts.push(child.value);
    }
  });
  return parts.join('').replaceAll(/\s+/g, ' ').trim();
}

function stripMarkdown(str) {
  if (!str) {
    return '';
  }
  return extractPlainText(mdParser.parse(str));
}

function extractStringExports(source) {
  let exports = {};
  let ast;
  try {
    ast = parseJs(source, {sourceType: 'module', plugins: ['jsx', 'typescript']});
  } catch {
    return exports;
  }
  for (let stmt of ast.program.body) {
    if (
      stmt.type !== 'ExportNamedDeclaration' ||
      stmt.declaration?.type !== 'VariableDeclaration'
    ) {
      continue;
    }
    for (let decl of stmt.declaration.declarations) {
      if (decl.id?.type !== 'Identifier' || !decl.init) {
        continue;
      }
      if (decl.init.type === 'StringLiteral') {
        exports[decl.id.name] = decl.init.value;
      } else if (decl.init.type === 'TemplateLiteral' && decl.init.expressions.length === 0) {
        exports[decl.id.name] = decl.init.quasis.map(q => q.value.cooked ?? '').join('');
      }
    }
  }
  return exports;
}

async function parsePageMeta(filePath) {
  let raw = await fs.readFile(filePath, 'utf8');
  let parsed = matter(raw);

  let headingTitle = '';
  let exportedTitle = '';
  let exportedDescription = '';
  let isRedirect = false;

  let tree = mdxParser.parse(parsed.content);
  visit(tree, node => {
    if (node.type === 'heading' && node.depth === 1 && !headingTitle) {
      headingTitle = extractPlainText(node);
    } else if (node.type === 'mdxjsEsm') {
      let exported = extractStringExports(node.value);
      if (exported.title && !exportedTitle) {
        exportedTitle = exported.title;
      }
      if (exported.description && !exportedDescription) {
        exportedDescription = exported.description;
      }
    } else if (
      (node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') &&
      node.name === 'meta'
    ) {
      let hasRefresh = node.attributes?.some(
        attr =>
          attr.type === 'mdxJsxAttribute' &&
          attr.name.toLowerCase() === 'http-equiv' &&
          typeof attr.value === 'string' &&
          attr.value.toLowerCase() === 'refresh'
      );
      if (hasRefresh) {
        isRedirect = true;
      }
    }
  });

  let title =
    parsed.data?.title ||
    headingTitle ||
    exportedTitle ||
    path.basename(filePath, path.extname(filePath));
  let description = parsed.data?.description || exportedDescription || '';

  return {title: title.trim(), description: stripMarkdown(description), isRedirect};
}

function getSubtitle(slug) {
  let slugParts = slug.split('/');
  if (slugParts.length === 1) {
    return 'React Spectrum';
  }

  const folder = slugParts[0];
  switch (folder) {
    case 'react-aria':
      return 'React Aria';
    case 's2':
    default:
      return 'React Spectrum';
  }
}

function getLibraryLogoHTML(subtitle, size = 40) {
  if (subtitle === 'React Aria' || subtitle === 'Internationalized') {
    return `<svg width="${Math.round(size * (801 / 789))}" height="${size}" viewBox="0 0 801 789" xmlns="http://www.w3.org/2000/svg">
      <path d="M196.982 514.709C208.175 499.409 230.82 498.847 242.758 513.572L304.192 591.02H303.164L335.947 632.935C348.452 648.36 350.322 671.192 338.426 687.091L269.192 776.667C263.18 784.445 253.904 789 244.073 789H15.9042C2.67099 789 -4.75388 773.758 3.40515 763.34L138.368 591.02H138.3L196.982 514.709Z" fill="#ffffff" />
      <path d="M521.047 0C667.958 0 787.056 119.096 787.056 266.007C787.056 384.756 709.241 485.326 601.824 519.523L796.6 763.217C804.908 773.611 797.508 789 784.201 789H584.008C574.743 789 565.94 784.952 559.909 777.918L497.742 705.421L293.505 447.391C257.513 401.92 289.897 334.983 347.889 334.98L521.047 334.973C559.134 334.973 590.011 304.095 590.012 266.007C590.011 227.92 559.134 197.042 521.047 197.042H230.317C205.333 197.042 189.001 185.889 174.373 167.626L77.727 46.9705C62.5727 28.0503 76.0433 0.00115052 100.284 0H521.047Z" fill="#ffffff" />
    </svg>`;
  }
  return `<svg width="${Math.round(size * (501.71 / 444.05))}" height="${size}" viewBox="0 0 501.71 444.05" xmlns="http://www.w3.org/2000/svg">
    <polygon fill="#ffffff" points="297.58 444.05 261.13 342.65 169.67 342.65 246.54 149.12 363.19 444.05 501.71 444.05 316.8 0 186.23 0 0 444.05 297.58 444.05 297.58 444.05" />
  </svg>`;
}

const REACT_ARIA_HERO_SPEC = `<div class="stage-center">
  <span class="glass-hero">
    <svg width="284" height="280" viewBox="0 0 801 789" fill="currentColor">
      <path d="M196.982 514.709C208.175 499.409 230.82 498.847 242.758 513.572L304.192 591.02H303.164L335.947 632.935C348.452 648.36 350.322 671.192 338.426 687.091L269.192 776.667C263.18 784.445 253.904 789 244.073 789H15.9042C2.67099 789 -4.75388 773.758 3.40515 763.34L138.368 591.02H138.3L196.982 514.709Z" />
      <path d="M521.047 0C667.958 0 787.056 119.096 787.056 266.007C787.056 384.756 709.241 485.326 601.824 519.523L796.6 763.217C804.908 773.611 797.508 789 784.201 789H584.008C574.743 789 565.94 784.952 559.909 777.918L497.742 705.421L293.505 447.391C257.513 401.92 289.897 334.983 347.889 334.98L521.047 334.973C559.134 334.973 590.011 304.095 590.012 266.007C590.011 227.92 559.134 197.042 521.047 197.042H230.317C205.333 197.042 189.001 185.889 174.373 167.626L77.727 46.9705C62.5727 28.0503 76.0433 0.00115052 100.284 0H521.047Z" />
    </svg>
  </span>
</div>`;

function getTitleFontSize(title) {
  if (title.length <= 15) {
    return 76;
  }
  if (title.length <= 24) {
    return 62;
  }
  if (title.length <= 38) {
    return 50;
  }
  return 40;
}

async function loadFontBase64(url) {
  let res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch font: ${url}`);
  }
  return Buffer.from(await res.arrayBuffer()).toString('base64');
}

async function loadSpecs() {
  let files = await fs.readdir(specsDir);
  let specs = new Map();
  await Promise.all(
    files
      .filter(f => f.endsWith('.html'))
      .map(async f => {
        specs.set(path.basename(f, '.html'), await fs.readFile(path.join(specsDir, f), 'utf8'));
      })
  );
  return specs;
}

async function resolveExampleImageUrl(slug) {
  let parts = slug.split('/');
  if (parts.length !== 3 || parts[0] !== 'react-aria' || parts[1] !== 'examples') {
    return null;
  }
  let name = parts[2];
  for (let filename of [`${name}-dark.png`, `${name}.png`]) {
    let imgPath = path.join(examplesDir, filename);
    try {
      let buf = await fs.readFile(imgPath);
      return `data:image/png;base64,${buf.toString('base64')}`;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function resolveIllustrationSpec(slug, title, specs) {
  let candidates = [];
  if (title) {
    candidates.push(title);
  }
  let parts = slug.split('/');
  let basename = parts[parts.length - 1];
  if (basename && basename !== 'index') {
    candidates.push(basename);
  }
  // Subpages like s2/ComboBox/testing or react-aria/Button/useButton
  if (parts.length >= 3) {
    candidates.push(parts[parts.length - 2]);
  }

  for (let key of candidates) {
    let aliased = ILLUSTRATION_ALIASES[key] || key;
    if (specs.has(aliased)) {
      return specs.get(aliased);
    }
  }

  // Library-specific fallbacks matching ComponentCard.tsx
  if (slug.includes('/internationalized/')) {
    return specs.get('DateRangePicker') || '';
  }
  if (slug.startsWith('react-aria/')) {
    return REACT_ARIA_HERO_SPEC;
  }
  return specs.get('Adobe') || '';
}

// Positions the 960x600 illustration stage inside the right column of the 1200x630 OG canvas.
// Runs before SHADOW_SCRIPT so generated drop shadows match the final illustration positions.
const POSITION_STAGE_SCRIPT = `
  (() => {
    const stage = document.getElementById('stage');
    if (!stage) return;
    const stageRect = stage.getBoundingClientRect();

    let minL = Infinity, minT = Infinity, maxR = -Infinity, maxB = -Infinity;
    for (const el of stage.querySelectorAll('*')) {
      if (el.classList.contains('stage-center') || el.classList.contains('stage-col') || el.classList.contains('stage-row')) {
        continue;
      }
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const l = r.left - stageRect.left;
      const t = r.top - stageRect.top;
      const ri = r.right - stageRect.left;
      const b = r.bottom - stageRect.top;
      if (l < minL) minL = l;
      if (t < minT) minT = t;
      if (ri > maxR) maxR = ri;
      if (b > maxB) maxB = b;
    }

    if (!Number.isFinite(minL)) return;

    const bleedsBottom = maxB >= 585;
    const bleedsRight = maxR >= 940;
    const contentW = Math.max(1, maxR - minL);
    const contentH = Math.max(1, maxB - minT);

    // Keep at least a 50px gutter from the left text column (left: 64px, width: 490px -> x = 554px)
    const zoneLeft = 604;
    const zoneRight = bleedsRight ? ${OG_W} : 1148;
    const zoneW = zoneRight - zoneLeft;

    let zoom = 0.82;
    if (bleedsRight) {
      const visibleRightW = 960 - minL;
      if (visibleRightW * zoom > zoneW) {
        zoom = Math.max(0.58, zoneW / visibleRightW);
      }
    } else if (contentW * zoom > zoneW) {
      zoom = Math.max(0.58, zoneW / contentW);
    }

    if (!bleedsBottom && contentH * zoom > 520) {
      zoom = Math.min(zoom, 520 / contentH);
    }

    let targetLeft;
    if (bleedsRight) {
      targetLeft = ${OG_W} - 960 * zoom;
    } else {
      const contentCenterX = (minL + maxR) / 2;
      const zoneCenterX = (zoneLeft + zoneRight) / 2;
      targetLeft = zoneCenterX - contentCenterX * zoom;
    }

    let targetTop;
    if (bleedsBottom) {
      targetTop = ${OG_H} - 600 * zoom;
    } else {
      const contentCenterY = (minT + maxB) / 2;
      targetTop = ${OG_H / 2} - contentCenterY * zoom;
    }

    stage.style.zoom = String(zoom);
    stage.style.left = (targetLeft / zoom) + 'px';
    stage.style.top = (targetTop / zoom) + 'px';
  })();
`;

function buildOgDocument({
  title,
  description,
  subtitle,
  isRootIndex,
  specHtml,
  exampleImageUrl,
  bgUrl,
  adobeCleanRegularB64,
  adobeCleanBoldB64
}) {
  let fontFaces = `
    @font-face {
      font-family: 'adobe-clean';
      src: url(data:font/woff2;base64,${adobeCleanRegularB64}) format('woff2');
      font-weight: 400;
      font-style: normal;
    }
    @font-face {
      font-family: 'adobe-clean';
      src: url(data:font/woff2;base64,${adobeCleanBoldB64}) format('woff2');
      font-weight: 700;
      font-style: normal;
    }
  `;

  if (isRootIndex) {
    return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  ${fontFaces}
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${OG_W}px;
    height: ${OG_H}px;
    overflow: hidden;
    font-family: 'adobe-clean', -apple-system, BlinkMacSystemFont, 'Apple Color Emoji', 'Noto Color Emoji', sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  #canvas {
    position: relative;
    width: ${OG_W}px;
    height: ${OG_H}px;
    background-image: url(${bgUrl});
    background-size: ${OG_W}px ${OG_H}px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 36px;
    padding: 64px;
    color: #ffffff;
  }
  .root-brand {
    display: flex;
    align-items: center;
    gap: 28px;
  }
  .root-brand svg {
    filter: drop-shadow(0 4px 24px rgba(4, 10, 44, 0.36));
  }
  .root-title {
    font-size: 96px;
    font-weight: 700;
    line-height: 1.05;
    letter-spacing: -0.025em;
    text-shadow: 0 4px 24px rgba(4, 10, 44, 0.36);
  }
  .root-desc {
    max-width: 960px;
    text-align: center;
    font-size: 44px;
    font-weight: 400;
    line-height: 1.3;
    text-wrap: balance;
    color: rgba(255, 255, 255, 0.9);
    text-shadow: 0 2px 12px rgba(4, 10, 44, 0.3);
  }
</style>
</head>
<body>
  <div id="canvas">
    <div class="root-brand">
      ${getLibraryLogoHTML(subtitle, 104)}
      <div class="root-title">${escapeHtml(subtitle)}</div>
    </div>
    ${description ? `<div class="root-desc">${escapeHtml(description)}</div>` : ''}
  </div>
</body>
</html>`;
  }

  let titleFontSize = getTitleFontSize(title);

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  ${fontFaces}
  ${GLASS_CSS}

  html, body {
    width: ${OG_W}px !important;
    height: ${OG_H}px !important;
    font-family: 'adobe-clean', -apple-system, BlinkMacSystemFont, 'Apple Color Emoji', 'Noto Color Emoji', sans-serif !important;
  }

  #canvas {
    width: ${OG_W}px !important;
    height: ${OG_H}px !important;
    background-size: ${OG_W}px ${OG_H}px !important;
    background-image: url(${bgUrl});
  }

  .og-text {
    position: absolute;
    left: 64px;
    top: 60px;
    bottom: 60px;
    width: 490px;
    display: flex;
    flex-direction: column;
    z-index: 10;
    color: #ffffff;
  }

  .og-brand {
    display: inline-flex;
    align-items: center;
    gap: 18px;
    align-self: flex-start;
    min-height: 76px;
    padding: 16px 32px 16px 28px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.14);
    border: 1.5px solid rgba(255, 255, 255, 0.34);
    box-shadow: 0 8px 24px rgba(4, 10, 44, 0.2);
  }

  .og-brand-name {
    font-size: 30px;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: #ffffff;
    text-shadow: 0 1px 4px rgba(4, 10, 44, 0.25);
  }

  .og-main {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 20px;
    padding-bottom: 16px;
  }

  .og-title {
    font-size: ${titleFontSize}px;
    font-weight: 700;
    line-height: 1.08;
    letter-spacing: -0.025em;
    color: #ffffff;
    text-shadow: 0 4px 24px rgba(4, 10, 44, 0.36);
    overflow-wrap: normal;
    text-wrap: balance;
  }

  .og-desc {
    font-size: 36px;
    font-weight: 400;
    line-height: 1.32;
    text-wrap: pretty;
    color: rgba(255, 255, 255, 0.9);
    text-shadow: 0 2px 12px rgba(4, 10, 44, 0.3);
    display: -webkit-box;
    -webkit-line-clamp: 4;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  #stage {
    position: absolute !important;
    left: 0;
    top: 0;
    width: 960px !important;
    height: 600px !important;
  }

  .og-example-wrap {
    position: absolute;
    left: 604px;
    right: 52px;
    top: 56px;
    bottom: 56px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .og-example-frame {
    width: 100%;
    max-height: 100%;
    border-radius: 22px;
    overflow: hidden;
    border: 1.5px solid rgba(255, 255, 255, 0.24);
    box-shadow: 0 28px 64px rgba(4, 10, 44, 0.48), 0 8px 20px rgba(4, 10, 44, 0.3);
    background: rgba(15, 19, 32, 0.72);
    display: flex;
  }

  .og-example-frame img {
    display: block;
    width: 100%;
    height: auto;
    max-height: 518px;
    object-fit: cover;
    object-position: top center;
  }
</style>
</head>
<body>
  <div id="canvas" data-theme="dark" data-bg-url="${bgUrl}">
    ${
      exampleImageUrl
        ? `<div class="og-example-wrap"><div class="og-example-frame"><img src="${exampleImageUrl}" alt="" /></div></div>`
        : `<div id="shadows"></div>
    <div id="stage">
      ${specHtml}
    </div>`
    }
    <div class="og-text">
      <div class="og-brand">
        ${getLibraryLogoHTML(subtitle, subtitle === 'React Aria' ? 42 : 36)}
        <span class="og-brand-name">${escapeHtml(subtitle)}</span>
      </div>
      <div class="og-main">
        <div class="og-title">${escapeHtml(title)}</div>
        ${description ? `<div class="og-desc">${escapeHtml(description)}</div>` : ''}
      </div>
    </div>
  </div>
  ${
    exampleImageUrl
      ? ''
      : `<script>
    ${POSITION_STAGE_SCRIPT}
    ${SHADOW_SCRIPT}
  </script>`
  }
</body>
</html>`;
}

async function renderS2BgUrl(browser, homeBgSvg) {
  let homeBgDataUrl = `data:image/svg+xml;base64,${Buffer.from(homeBgSvg).toString('base64')}`;
  let page = await browser.newPage({
    viewport: {width: OG_W, height: OG_H},
    deviceScaleFactor: 1
  });
  try {
    await page.setContent(
      `<!doctype html><html><body style="margin:0;overflow:hidden"><div style="width:${OG_W}px;height:${OG_H}px;background-image:linear-gradient(125deg,rgba(16,10,38,0.56) 0%,rgba(16,10,38,0.22) 55%,rgba(16,10,38,0.35) 100%),url(${homeBgDataUrl}),linear-gradient(15deg,#4b2fd6 0%,#9821a8 45%,#d91808 100%);background-size:cover,105% auto,cover;background-position:center,center 22%,center;"></div></body></html>`,
      {waitUntil: 'load'}
    );
    let buf = await page.screenshot({type: 'png'});
    return `data:image/png;base64,${buf.toString('base64')}`;
  } finally {
    await page.close();
  }
}

const filters = process.argv.slice(2).map(arg => arg.replace(/\.mdx?$/, ''));

const [adobeCleanRegularB64, adobeCleanBoldB64, bgPng, s2HomeBgSvg, specs] = await Promise.all([
  loadFontBase64(
    'https://use.typekit.net/af/cb695f/000000000000000000017701/27/d?primer=7cdcb44be4a7db8877ffa5c0007b8dd865b3bbc383831fe2ea177f62257a9191&fvd=n4&v=3'
  ),
  loadFontBase64(
    'https://use.typekit.net/af/eaf09c/000000000000000000017703/27/d?primer=7cdcb44be4a7db8877ffa5c0007b8dd865b3bbc383831fe2ea177f62257a9191&fvd=n7&v=3'
  ),
  sharp(gradientBgPath).resize(OG_W, OG_H, {fit: 'cover'}).png().toBuffer(),
  fs.readFile(s2HomeBgPath, 'utf8'),
  loadSpecs()
]);

const reactAriaBgUrl = `data:image/png;base64,${bgPng.toString('base64')}`;

await fs.mkdir(outputDir, {recursive: true});

let files = await fg('pages/*/**/*.mdx', {cwd: path.resolve(__dirname, '..')});
let tasks = [];
for (let file of files) {
  let fullPath = path.resolve(__dirname, '..', file);
  let slug = path
    .relative(pagesDir, fullPath)
    .replace(/\\/g, '/')
    .replace(/\.mdx?$/, '');

  // Skip error pages
  if (slug === 'error' || slug.endsWith('/error')) {
    continue;
  }

  if (filters.length > 0 && !filters.includes(slug)) {
    continue;
  }

  tasks.push({fullPath, slug});
}

const browser = await chromium.launch();
const concurrency = Math.min(4, Math.max(1, tasks.length));
let nextIndex = 0;
let generatedCount = 0;

try {
  const s2BgUrl = await renderS2BgUrl(browser, s2HomeBgSvg);
  const workers = Array.from({length: concurrency}, async () => {
    const page = await browser.newPage({
      viewport: {width: OG_W, height: OG_H},
      deviceScaleFactor: 1
    });
    try {
      while (true) {
        let idx = nextIndex++;
        if (idx >= tasks.length) {
          break;
        }
        let {fullPath, slug} = tasks[idx];
        let {title, description, isRedirect} = await parsePageMeta(fullPath);
        if (isRedirect) {
          continue;
        }
        let subtitle = getSubtitle(slug);
        let isRootIndex = slug === 's2/index' || slug === 'react-aria/index' || slug === 'index';
        let exampleImageUrl = isRootIndex ? null : await resolveExampleImageUrl(slug);
        let specHtml =
          isRootIndex || exampleImageUrl ? '' : resolveIllustrationSpec(slug, title, specs);

        let html = buildOgDocument({
          title,
          description,
          subtitle,
          isRootIndex,
          specHtml,
          exampleImageUrl,
          bgUrl: subtitle === 'React Spectrum' ? s2BgUrl : reactAriaBgUrl,
          adobeCleanRegularB64,
          adobeCleanBoldB64
        });

        await page.setContent(html, {waitUntil: 'load'});
        await page.evaluate(async () => {
          await document.fonts.ready;
          const el = document.querySelector('.og-title');
          if (!el) return;
          let size = parseFloat(getComputedStyle(el).fontSize);
          const minSize = 36;
          const maxHeight = 220;
          while (
            size > minSize &&
            (el.scrollWidth > el.clientWidth || el.scrollHeight > maxHeight)
          ) {
            size -= 2;
            el.style.fontSize = size + 'px';
          }
          // If a single long identifier still overflows at minSize, allow clean camelCase breaks
          if (el.scrollWidth > el.clientWidth) {
            el.innerHTML = el.textContent.replace(/([a-z])([A-Z])/g, '$1<wbr>$2');
            el.style.overflowWrap = 'break-word';
          }
        });

        let rawPng = await page.screenshot({type: 'png'});
        let pngBuffer = await sharp(rawPng).png({compressionLevel: 9}).toBuffer();
        let [library, ...rest] = slug.split('/');
        let outFile = path.join(outputDir, `${library}/og/${rest.join('/')}.png`);
        await fs.mkdir(path.dirname(outFile), {recursive: true});
        await fs.writeFile(outFile, pngBuffer);
        generatedCount++;
        console.log(`✓ ${slug}.png`);
      }
    } finally {
      await page.close();
    }
  });

  await Promise.all(workers);
} finally {
  await browser.close();
}

console.log(
  `Finished! Generated ${generatedCount} OG images in ${path.relative(process.cwd(), outputDir)}`
);
