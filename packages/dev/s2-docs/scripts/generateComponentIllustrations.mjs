import {chromium} from 'playwright';
import {fileURLToPath} from 'url';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_SPECS_DIR = path.resolve(__dirname, 'illustrations');
const DEFAULT_OUTPUT_DIR = path.resolve(__dirname, '../assets/component-illustrations');
const WIDTH = 960;
const HEIGHT = 600;
const AVIF_QUALITY = 80;

export const GLASS_CSS = `
  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }

  html,
  body {
    width: ${WIDTH}px;
    height: ${HEIGHT}px;
    overflow: hidden;
    background: transparent;
    font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
  }

  #canvas {
    position: relative;
    width: ${WIDTH}px;
    height: ${HEIGHT}px;
    overflow: hidden;
    background-size: ${WIDTH}px ${HEIGHT}px;
    background-repeat: no-repeat;
  }

  #shadows {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  #stage {
    position: relative;
    width: ${WIDTH}px;
    height: ${HEIGHT}px;
  }

  /* Theme tokens calibrated against light/dark gradient-bg.avif */
  [data-theme='light'] {
    --surface-fill-top: rgba(255, 255, 255, 0.065);
    --surface-fill-bot: rgba(255, 255, 255, 0.036);
    --surface-stroke-top: rgba(255, 255, 255, 0.19);
    --surface-stroke-bot: rgba(255, 255, 255, 0.04);
    --surface-shadow: 0 18px 34px rgba(20, 52, 110, 0.12);

    --panel-fill-top: rgba(255, 255, 255, 0.095);
    --panel-fill-bot: rgba(255, 255, 255, 0.055);
    --panel-stroke-top: rgba(255, 255, 255, 0.22);
    --panel-stroke-bot: rgba(255, 255, 255, 0.05);
    --panel-shadow: 0 12px 26px rgba(20, 52, 110, 0.10);

    --active-fill-top: rgba(255, 238, 232, 0.38);
    --active-fill-bot: rgba(242, 230, 230, 0.26);
    --active-stroke-top: rgba(255, 255, 255, 0.34);
    --active-stroke-bot: rgba(255, 255, 255, 0.08);
    --active-shadow: 0 12px 26px rgba(24, 62, 130, 0.15);

    --muted-fill-top: rgba(255, 255, 255, 0.085);
    --muted-fill-bot: rgba(255, 255, 255, 0.055);
    --muted-stroke-top: rgba(255, 255, 255, 0.14);
    --muted-stroke-bot: rgba(255, 255, 255, 0.03);

    --shadow-soft: 0 10px 22px rgba(20, 52, 110, 0.09);
    --shadow-strong: 0 24px 48px rgba(18, 46, 105, 0.18);

    --glyph-color: rgba(114, 148, 218, 0.92);
    --glyph-light-color: rgba(255, 255, 255, 0.72);
    --divider-color: rgba(255, 255, 255, 0.18);
    --dashed-color: rgba(255, 255, 255, 0.42);
    --ring-color: rgba(255, 255, 255, 0.62);
    --hero-color: rgba(255, 255, 255, 0.88);
    --hero-grad-top: rgba(255, 255, 255, 0.96);
    --hero-grad-bot: rgba(214, 232, 255, 0.68);
    --hero-shadow: drop-shadow(0 14px 24px rgba(20, 52, 110, 0.16));
    --svg-shadow: rgba(20, 52, 110, 0.14);
  }

  [data-theme='dark'] {
    --surface-fill-top: rgba(255, 255, 255, 0.105);
    --surface-fill-bot: rgba(255, 255, 255, 0.095);
    --surface-stroke-top: rgba(255, 255, 255, 0.22);
    --surface-stroke-bot: rgba(255, 255, 255, 0.05);
    --surface-shadow: 0 18px 38px rgba(4, 10, 44, 0.26);

    --panel-fill-top: rgba(255, 255, 255, 0.14);
    --panel-fill-bot: rgba(255, 255, 255, 0.11);
    --panel-stroke-top: rgba(255, 255, 255, 0.24);
    --panel-stroke-bot: rgba(255, 255, 255, 0.06);
    --panel-shadow: 0 14px 28px rgba(4, 10, 44, 0.22);

    --active-fill-top: rgba(255, 245, 255, 0.56);
    --active-fill-bot: rgba(232, 232, 255, 0.36);
    --active-stroke-top: rgba(255, 255, 255, 0.36);
    --active-stroke-bot: rgba(255, 255, 255, 0.08);
    --active-shadow: 0 12px 28px rgba(6, 12, 54, 0.34);

    --muted-fill-top: rgba(255, 255, 255, 0.11);
    --muted-fill-bot: rgba(255, 255, 255, 0.085);
    --muted-stroke-top: rgba(255, 255, 255, 0.16);
    --muted-stroke-bot: rgba(255, 255, 255, 0.03);

    --shadow-soft: 0 10px 24px rgba(4, 10, 44, 0.18);
    --shadow-strong: 0 26px 52px rgba(3, 8, 38, 0.38);

    --glyph-color: rgba(58, 76, 166, 0.92);
    --glyph-light-color: rgba(255, 255, 255, 0.65);
    --divider-color: rgba(255, 255, 255, 0.16);
    --dashed-color: rgba(255, 255, 255, 0.4);
    --ring-color: rgba(255, 255, 255, 0.6);
    --hero-color: rgba(255, 255, 255, 0.86);
    --hero-grad-top: rgba(255, 255, 255, 0.95);
    --hero-grad-bot: rgba(196, 208, 255, 0.58);
    --hero-shadow: drop-shadow(0 16px 28px rgba(4, 10, 44, 0.32));
    --svg-shadow: rgba(4, 10, 44, 0.3);
  }

  /* Layout helpers */
  .stage-center {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .stage-col {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 18px;
  }

  .stage-row {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: center;
    gap: 18px;
  }

  /* Glass primitives:
   * Fill (::before) and top-lit rim (::after) use mix-blend-mode: plus-lighter
   * directly against the root gradient-bg without creating a stacking context on
   * the container itself, so nested glass layers stack cleanly AND normal-blend
   * glyphs (.glass-glyph) stay crisp on top of bright active surfaces.
   */
  .glass-surface,
  .glass-panel,
  .glass-active,
  .glass-muted {
    position: relative;
    --rim-width: 2.5px;
  }

  .glass-surface > *,
  .glass-panel > *,
  .glass-active > *,
  .glass-muted > * {
    position: relative;
  }

  .glass-surface::before,
  .glass-panel::before,
  .glass-active::before,
  .glass-muted::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: linear-gradient(180deg, var(--fill-top) 0%, var(--fill-bot) 100%);
    mix-blend-mode: plus-lighter;
    pointer-events: none;
  }

  .glass-surface::after,
  .glass-panel::after,
  .glass-active::after,
  .glass-muted::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    padding: var(--rim-width);
    background: linear-gradient(180deg, var(--stroke-top) 0%, var(--stroke-bot) 100%);
    -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
    -webkit-mask-composite: xor;
    mask-composite: exclude;
    mix-blend-mode: plus-lighter;
    pointer-events: none;
  }

  [data-rim='none']::after {
    display: none;
  }

  .glass-surface {
    --fill-top: var(--surface-fill-top);
    --fill-bot: var(--surface-fill-bot);
    --stroke-top: var(--surface-stroke-top);
    --stroke-bot: var(--surface-stroke-bot);
  }

  .glass-panel {
    --fill-top: var(--panel-fill-top);
    --fill-bot: var(--panel-fill-bot);
    --stroke-top: var(--panel-stroke-top);
    --stroke-bot: var(--panel-stroke-bot);
  }

  .glass-active {
    --fill-top: var(--active-fill-top);
    --fill-bot: var(--active-fill-bot);
    --stroke-top: var(--active-stroke-top);
    --stroke-bot: var(--active-stroke-bot);
    --rim-width: 2px;
  }

  .glass-muted {
    --fill-top: var(--muted-fill-top);
    --fill-bot: var(--muted-fill-bot);
    --stroke-top: var(--muted-stroke-top);
    --stroke-bot: var(--muted-stroke-bot);
    --rim-width: 1.5px;
  }

  /* Shape utilities */
  .glass-pill {
    border-radius: 999px;
  }

  .glass-circle {
    border-radius: 50%;
  }

  /* Glyphs & dividers */
  .glass-glyph {
    color: var(--glyph-color);
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .glass-glyph-light {
    color: var(--glyph-light-color);
    mix-blend-mode: plus-lighter;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .glass-divider {
    background: var(--divider-color);
    mix-blend-mode: plus-lighter;
  }

  .glass-dashed {
    position: relative;
  }

  .glass-dashed > * {
    position: relative;
  }

  .glass-dashed::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    border: var(--dash-width, 3px) dashed var(--dashed-color);
    mix-blend-mode: plus-lighter;
    pointer-events: none;
  }

  .glass-ring {
    position: relative;
  }

  .glass-ring > * {
    position: relative;
  }

  .glass-ring::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    border: var(--ring-width, 4px) solid var(--ring-color);
    mix-blend-mode: plus-lighter;
    pointer-events: none;
  }

  .glass-hero {
    color: var(--hero-color);
    filter: var(--hero-shadow);
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .glass-fade-bar {
    border-radius: 16px;
    background: linear-gradient(90deg, var(--active-fill-top) 0%, var(--surface-fill-top) 62%, rgba(255, 255, 255, 0) 100%);
    mix-blend-mode: plus-lighter;
  }
`;

export const SHADOW_SCRIPT = `
  (() => {
    const svgNS = 'http://www.w3.org/2000/svg';
    let gradIdx = 0;
    for (const svg of document.querySelectorAll('.glass-hero svg')) {
      const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\\s,]+/).map(Number);
      const y1 = vb.length === 4 ? vb[1] : 0;
      const y2 = vb.length === 4 ? vb[1] + vb[3] : (Number(svg.getAttribute('height')) || 100);
      const gradId = 'glass-hero-grad-' + (gradIdx++);
      let defs = svg.querySelector('defs');
      if (!defs) {
        defs = document.createElementNS(svgNS, 'defs');
        svg.insertBefore(defs, svg.firstChild);
      }
      const grad = document.createElementNS(svgNS, 'linearGradient');
      grad.setAttribute('id', gradId);
      grad.setAttribute('gradientUnits', 'userSpaceOnUse');
      grad.setAttribute('x1', '0');
      grad.setAttribute('y1', String(y1));
      grad.setAttribute('x2', '0');
      grad.setAttribute('y2', String(y2));
      const s1 = document.createElementNS(svgNS, 'stop');
      s1.setAttribute('offset', '0%');
      s1.setAttribute('stop-color', 'var(--hero-grad-top)');
      const s2 = document.createElementNS(svgNS, 'stop');
      s2.setAttribute('offset', '100%');
      s2.setAttribute('stop-color', 'var(--hero-grad-bot)');
      grad.appendChild(s1);
      grad.appendChild(s2);
      defs.appendChild(grad);
      const url = 'url(#' + gradId + ')';
      if (svg.getAttribute('fill') === 'currentColor') {
        svg.setAttribute('fill', url);
      }
      if (svg.getAttribute('stroke') === 'currentColor') {
        svg.setAttribute('stroke', url);
      }
      for (const el of svg.querySelectorAll('[fill="currentColor"]')) {
        el.setAttribute('fill', url);
      }
      for (const el of svg.querySelectorAll('[stroke="currentColor"]')) {
        el.setAttribute('stroke', url);
      }
    }

    const shadows = document.getElementById('shadows');
    const canvas = document.getElementById('canvas');
    const canvasRect = canvas.getBoundingClientRect();

    // Occlude underlying surfaces inside hollow .glass-cursor silhouettes with the
    // exact canvas backdrop so elements underneath never bleed through the cursor
    // while preserving mix-blend-mode: plus-lighter on all glass layers beneath.
    const bgUrl = canvas.dataset.bgUrl;
    if (bgUrl) {
      const stageEl = document.getElementById('stage');
      const stageZoom = (stageEl && parseFloat(getComputedStyle(stageEl).zoom)) || 1;
      let cursorClipIdx = 0;
      for (const el of document.querySelectorAll('.glass-cursor')) {
        const svg = el.querySelector('svg');
        const path = svg?.querySelector('path');
        if (!svg || !path) continue;
        const d = path.getAttribute('d') || '';
        const zIdx = d.search(/[Zz]/);
        if (zIdx === -1) continue;
        const outerD = d.slice(0, zIdx + 1);
        const r = svg.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const vb = (svg.getAttribute('viewBox') || '0 0 20 20').trim().split(/[\\s,]+/).map(Number);
        const [vx, vy, vw, vh] = vb.length === 4 ? vb : [0, 0, 20, 20];
        const sx = vw / r.width;
        const sy = vh / r.height;
        const dx = r.left - canvasRect.left;
        const dy = r.top - canvasRect.top;
        const clipId = 'glass-cursor-clip-' + cursorClipIdx++;

        const backdrop = document.createElementNS(svgNS, 'svg');
        backdrop.setAttribute('width', String(r.width / stageZoom));
        backdrop.setAttribute('height', String(r.height / stageZoom));
        backdrop.setAttribute('viewBox', [vx, vy, vw, vh].join(' '));
        backdrop.style.position = 'fixed';
        backdrop.style.left = (dx / stageZoom) + 'px';
        backdrop.style.top = (dy / stageZoom) + 'px';
        backdrop.style.pointerEvents = 'none';
        backdrop.style.zIndex = getComputedStyle(el).zIndex !== 'auto' ? getComputedStyle(el).zIndex : '1';

        const defs = document.createElementNS(svgNS, 'defs');
        const clip = document.createElementNS(svgNS, 'clipPath');
        clip.setAttribute('id', clipId);
        const clipPath = document.createElementNS(svgNS, 'path');
        clipPath.setAttribute('d', outerD);
        clip.appendChild(clipPath);
        defs.appendChild(clip);
        backdrop.appendChild(defs);

        const img = document.createElementNS(svgNS, 'image');
        img.setAttribute('href', bgUrl);
        img.setAttribute('x', String(vx - dx * sx));
        img.setAttribute('y', String(vy - dy * sy));
        img.setAttribute('width', String(canvasRect.width * sx));
        img.setAttribute('height', String(canvasRect.height * sy));
        img.setAttribute('preserveAspectRatio', 'none');
        img.setAttribute('clip-path', 'url(#' + clipId + ')');
        backdrop.appendChild(img);

        el.parentElement.insertBefore(backdrop, el);
        if (getComputedStyle(el).zIndex === 'auto') {
          el.style.zIndex = '2';
        }
      }
    }

    const elements = document.querySelectorAll('.glass-surface, .glass-panel, .glass-active, [data-shadow]');

    for (const el of elements) {
      if (el.hasAttribute('data-no-shadow') || el.getAttribute('data-shadow') === 'none') {
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        continue;
      }
      const cs = getComputedStyle(el);
      const s = document.createElement('div');
      s.style.position = 'absolute';
      if (cs.transform && cs.transform !== 'none') {
        const w = el.offsetWidth;
        const h = el.offsetHeight;
        const cx = rect.left - canvasRect.left + rect.width / 2;
        const cy = rect.top - canvasRect.top + rect.height / 2;
        s.style.left = (cx - w / 2) + 'px';
        s.style.top = (cy - h / 2) + 'px';
        s.style.width = w + 'px';
        s.style.height = h + 'px';
        s.style.transform = cs.transform;
        s.style.transformOrigin = '50% 50%';
      } else {
        s.style.left = (rect.left - canvasRect.left) + 'px';
        s.style.top = (rect.top - canvasRect.top) + 'px';
        s.style.width = rect.width + 'px';
        s.style.height = rect.height + 'px';
      }
      s.style.borderRadius = cs.borderRadius;

      const customShadow = el.getAttribute('data-shadow');
      if (customShadow === 'soft') {
        s.style.boxShadow = 'var(--shadow-soft)';
      } else if (customShadow === 'strong') {
        s.style.boxShadow = 'var(--shadow-strong)';
      } else if (el.classList.contains('glass-active')) {
        s.style.boxShadow = 'var(--active-shadow)';
      } else if (el.classList.contains('glass-panel')) {
        s.style.boxShadow = 'var(--panel-shadow)';
      } else {
        s.style.boxShadow = 'var(--surface-shadow)';
      }
      shadows.appendChild(s);
    }
  })();
`;

function printHelp() {
  console.log(`Usage:
  node scripts/generateComponentIllustrations.mjs [options] [Name...]

Options:
  --all                 Generate all specs in scripts/illustrations/*.html
  --file <path.html>    Render a standalone HTML spec file
  --name <Name>         Output asset name (used with --file; defaults to filename)
  --out <dir>           Output root directory (default: assets/component-illustrations)
  --preview [file.html] Write a self-contained side-by-side HTML preview gallery
  --list                List available specs in scripts/illustrations/
  --help, -h            Show this help message

Glass primitives available in every .html spec (960x600 canvas, auto light + dark):
  Layout:    .stage-center, .stage-col, .stage-row
  Surfaces:  .glass-surface (primary), .glass-panel (nested), .glass-active (bright), .glass-muted (subtle)
  Accents:   .glass-dashed, .glass-ring, .glass-hero, .glass-cursor, .glass-fade-bar
  Shapes:    .glass-pill, .glass-circle
  Icons:     .glass-glyph (dark tinted on active), .glass-glyph-light (bright on surface), .glass-divider
  Modifiers: data-no-shadow, data-shadow="soft"|"strong"|"none", data-rim="none"

Examples:
  node scripts/generateComponentIllustrations.mjs PreviewTrigger
  node scripts/generateComponentIllustrations.mjs --all --out /tmp/preview-out --preview /tmp/preview.html
  node scripts/generateComponentIllustrations.mjs --file my-spec.html --name SplitView
`);
}

function parseArgs(argv) {
  const opts = {
    all: false,
    file: null,
    name: null,
    outDir: DEFAULT_OUTPUT_DIR,
    preview: null,
    list: false,
    help: false,
    names: []
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--all') {
      opts.all = true;
    } else if (arg === '--list') {
      opts.list = true;
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--file') {
      opts.file = argv[++i];
    } else if (arg === '--name') {
      opts.name = argv[++i];
    } else if (arg === '--out') {
      opts.outDir = path.resolve(argv[++i]);
    } else if (arg === '--preview') {
      const next = argv[i + 1];
      if (next && !next.startsWith('--') && next.endsWith('.html')) {
        opts.preview = path.resolve(argv[++i]);
      } else {
        opts.preview = path.resolve(opts.outDir, 'preview.html');
      }
    } else if (arg.startsWith('--')) {
      console.error(`Unknown option: ${arg}`);
      process.exit(1);
    } else {
      opts.names.push(arg);
    }
  }

  return opts;
}

function listAvailableSpecs() {
  if (!fs.existsSync(DEFAULT_SPECS_DIR)) {
    return [];
  }
  return fs
    .readdirSync(DEFAULT_SPECS_DIR)
    .filter(f => f.endsWith('.html'))
    .map(f => f.replace(/\.html$/, ''))
    .sort();
}

function resolveTargets(opts) {
  if (opts.file) {
    const filePath = path.resolve(opts.file);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Spec file not found: ${filePath}`);
    }
    const name = opts.name || path.basename(filePath, path.extname(filePath));
    return [{name, filePath}];
  }

  const available = listAvailableSpecs();
  if (opts.all) {
    return available.map(name => ({
      name,
      filePath: path.join(DEFAULT_SPECS_DIR, `${name}.html`)
    }));
  }

  if (opts.names.length === 0) {
    return [];
  }

  return opts.names.map(raw => {
    const name = raw.replace(/\.html$/i, '');
    const filePath = path.join(DEFAULT_SPECS_DIR, `${name}.html`);
    if (!fs.existsSync(filePath)) {
      throw new Error(
        `Illustration spec "${name}" not found in ${DEFAULT_SPECS_DIR}.\nAvailable: ${available.join(', ') || '(none)'}`
      );
    }
    return {name, filePath};
  });
}

async function loadGradientDataUrls() {
  const urls = {};
  for (const mode of ['light', 'dark']) {
    const bgPath = path.join(DEFAULT_OUTPUT_DIR, mode, 'gradient-bg.avif');
    if (!fs.existsSync(bgPath)) {
      throw new Error(`Missing base gradient background: ${bgPath}`);
    }
    const pngBuf = await sharp(bgPath).png().toBuffer();
    urls[mode] = `data:image/png;base64,${pngBuf.toString('base64')}`;
  }
  return urls;
}

function buildDocument(snippet, mode, bgDataUrl) {
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>${GLASS_CSS}</style>
  </head>
  <body>
    <div id="canvas" data-theme="${mode}" data-bg-url="${bgDataUrl}" style="background-image: url('${bgDataUrl}')">
      <div id="shadows"></div>
      <div id="stage">${snippet}</div>
    </div>
    <script>${SHADOW_SCRIPT}</script>
  </body>
</html>`;
}

function avifToDataUrl(filePath) {
  const buf = fs.readFileSync(filePath);
  return `data:image/avif;base64,${buf.toString('base64')}`;
}

async function writePreviewHtml(previewPath, renderedItems) {
  const cards = [];
  for (const item of renderedItems) {
    const genLight = avifToDataUrl(item.lightPath);
    const genDark = avifToDataUrl(item.darkPath);
    const existingLightPath = path.join(DEFAULT_OUTPUT_DIR, 'light', `${item.name}.avif`);
    const existingDarkPath = path.join(DEFAULT_OUTPUT_DIR, 'dark', `${item.name}.avif`);
    const isSeparateOut = path.resolve(item.lightPath) !== path.resolve(existingLightPath);
    const hasExisting =
      isSeparateOut && fs.existsSync(existingLightPath) && fs.existsSync(existingDarkPath);
    const refLight = hasExisting ? avifToDataUrl(existingLightPath) : null;
    const refDark = hasExisting ? avifToDataUrl(existingDarkPath) : null;

    cards.push(`
      <section class="item" data-name="${item.name.toLowerCase()}">
        <div class="item-header">
          <h2>${item.name}</h2>
          <span class="badge ${hasExisting ? 'badge-ref' : 'badge-new'}">
            ${hasExisting ? 'Comparison vs existing' : 'Generated'}
          </span>
        </div>
        <div class="grid">
          <div class="panel panel-light">
            <div class="label">Light (${item.lightBytes} B)</div>
            <div class="card-mockup light">
              <img src="${genLight}" alt="${item.name} generated light" />
              <div class="card-title">${item.name}</div>
            </div>
          </div>
          <div class="panel panel-dark">
            <div class="label">Dark (${item.darkBytes} B)</div>
            <div class="card-mockup dark">
              <img src="${genDark}" alt="${item.name} generated dark" />
              <div class="card-title">${item.name}</div>
            </div>
          </div>
          ${
            hasExisting
              ? `
          <div class="panel panel-light">
            <div class="label">Existing — Light</div>
            <div class="card-mockup light">
              <img src="${refLight}" alt="${item.name} existing light" />
              <div class="card-title">${item.name}</div>
            </div>
          </div>
          <div class="panel panel-dark">
            <div class="label">Existing — Dark</div>
            <div class="card-mockup dark">
              <img src="${refDark}" alt="${item.name} existing dark" />
              <div class="card-title">${item.name}</div>
            </div>
          </div>`
              : ''
          }
        </div>
      </section>
    `);
  }

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Component Illustration Preview (${renderedItems.length})</title>
    <style>
      * { box-sizing: border-box; }
      body {
        margin: 0;
        padding: 24px 32px;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        background: #f5f5f7;
        color: #1d1d1f;
      }
      header {
        max-width: 1440px;
        margin: 0 auto 24px;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
      }
      h1 { margin: 0; font-size: 22px; }
      .sub { color: #6e6e73; font-size: 13px; }
      .controls { display: flex; align-items: center; gap: 10px; }
      .search {
        padding: 8px 12px;
        border-radius: 8px;
        border: 1px solid #d2d2d7;
        font-size: 14px;
        min-width: 220px;
        background: #fff;
      }
      .items {
        max-width: 1440px;
        margin: 0 auto;
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(560px, 1fr));
        gap: 20px;
      }
      .item {
        background: #fff;
        border-radius: 14px;
        padding: 16px 18px 18px;
        box-shadow: 0 1px 4px rgba(0,0,0,0.06);
      }
      .item[hidden] { display: none; }
      .item-header {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-bottom: 12px;
      }
      h2 { margin: 0; font-size: 16px; }
      .badge {
        font-size: 11px;
        font-weight: 600;
        padding: 2px 8px;
        border-radius: 999px;
      }
      .badge-new { background: #e6f4ea; color: #137333; }
      .badge-ref { background: #e8f0fe; color: #1967d2; }
      .grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 12px;
      }
      .panel {
        border-radius: 10px;
        padding: 10px;
      }
      .panel-light { background: #f3f4f6; }
      .panel-dark { background: #1c1c1e; color: #f5f5f7; }
      .label {
        font-size: 11px;
        font-weight: 600;
        margin-bottom: 8px;
        opacity: 0.8;
      }
      .card-mockup {
        border-radius: 10px;
        overflow: hidden;
        border: 1px solid rgba(0,0,0,0.08);
      }
      .card-mockup.light { background: #ffffff; color: #1d1d1f; }
      .card-mockup.dark { background: #2c2c2e; color: #f5f5f7; border-color: rgba(255,255,255,0.1); }
      .card-mockup img {
        display: block;
        width: 100%;
        aspect-ratio: 8 / 5;
        object-fit: cover;
      }
      .card-title {
        padding: 8px 10px;
        font-size: 13px;
        font-weight: 600;
      }
    </style>
  </head>
  <body>
    <header>
      <div>
        <h1>Component Illustration Preview (${renderedItems.length})</h1>
        <div class="sub">960×600 (8:5) AVIF · quality ${AVIF_QUALITY}</div>
      </div>
      <div class="controls">
        <input class="search" type="search" placeholder="Filter illustrations..." oninput="filterItems(this.value)" />
      </div>
    </header>
    <div class="items">
      ${cards.join('\n')}
    </div>
    <script>
      function filterItems(q) {
        const query = q.trim().toLowerCase();
        for (const el of document.querySelectorAll('.item')) {
          el.hidden = query && !el.dataset.name.includes(query);
        }
      }
    </script>
  </body>
</html>`;

  fs.mkdirSync(path.dirname(previewPath), {recursive: true});
  fs.writeFileSync(previewPath, html, 'utf8');
  console.log(`\nPreview gallery written to: ${previewPath}`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.help) {
    printHelp();
    return;
  }

  if (opts.list) {
    const specs = listAvailableSpecs();
    console.log(specs.length ? specs.join('\n') : '(no specs found)');
    return;
  }

  const targets = resolveTargets(opts);
  if (targets.length === 0) {
    printHelp();
    process.exit(1);
  }

  const bgUrls = await loadGradientDataUrls();
  fs.mkdirSync(path.join(opts.outDir, 'light'), {recursive: true});
  fs.mkdirSync(path.join(opts.outDir, 'dark'), {recursive: true});

  const browser = await chromium.launch();
  const rendered = new Array(targets.length);
  const concurrency = Math.min(4, targets.length);
  let nextIndex = 0;

  try {
    const workers = Array.from({length: concurrency}, async () => {
      const page = await browser.newPage({
        viewport: {width: WIDTH, height: HEIGHT},
        deviceScaleFactor: 1
      });
      try {
        while (true) {
          const idx = nextIndex++;
          if (idx >= targets.length) {
            break;
          }
          const target = targets[idx];
          const snippet = fs.readFileSync(target.filePath, 'utf8');
          const result = {name: target.name};

          for (const mode of ['light', 'dark']) {
            const html = buildDocument(snippet, mode, bgUrls[mode]);
            await page.setContent(html, {waitUntil: 'load'});
            const pngBuf = await page.locator('#canvas').screenshot({type: 'png'});
            const outPath = path.join(opts.outDir, mode, `${target.name}.avif`);
            await sharp(pngBuf).avif({quality: AVIF_QUALITY}).toFile(outPath);
            const bytes = fs.statSync(outPath).size;
            result[`${mode}Path`] = outPath;
            result[`${mode}Bytes`] = bytes;
            console.log(`✓ ${mode}/${target.name}.avif (${bytes} B)`);
          }

          rendered[idx] = result;
        }
      } finally {
        await page.close();
      }
    });

    await Promise.all(workers);
  } finally {
    await browser.close();
  }

  if (opts.preview) {
    await writePreviewHtml(opts.preview, rendered);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
