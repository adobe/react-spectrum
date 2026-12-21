// Usage: node run.mjs <repoRoot> [iterations]
// A/B benchmark of base.js vs lite.js (production React + RAC Table) in headless Chromium.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const [, , repo, itersArg] = process.argv;
const ITERS = Number(itersArg || 8);
const here = path.dirname(fileURLToPath(import.meta.url));
const {chromium} = await import(path.join(repo, 'node_modules/playwright/index.mjs'));

const SIZES = [
  // [rows, cols, virtualized]
  [100, 10, false],
  [500, 10, false],
  [1000, 10, false],
  [10000, 10, true]
];
const SCROLL_STEPS = 40;
const SCROLL_PX = 1600;
const VARIANTS = ['base', 'lite'];
const UPDATES = 6;

for (let v of VARIANTS) {
  fs.writeFileSync(
    path.join(here, `${v}.html`),
    `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script src="${v}.js"></script></body></html>`
  );
}

const median = a => {
  let s = [...a].sort((x, y) => x - y);
  let m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

let browser = await chromium.launch({headless: true, args: ['--js-flags=--expose-gc']});
let results = {};

async function runOnce(variant, rows, cols, virt) {
  let context = await browser.newContext();
  let page = await context.newPage();
  await page.goto('file://' + path.join(here, `${variant}.html`));
  await page.waitForFunction(() => window.bench);
  let cdp = await context.newCDPSession(page);
  await cdp.send('HeapProfiler.enable');
  await cdp.send('Performance.enable');
  const metrics = async () => {
    let m = (await cdp.send('Performance.getMetrics')).metrics;
    let get = n => m.find(x => x.name === n).value;
    return {task: get('TaskDuration'), script: get('ScriptDuration')};
  };
  const gc = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.collectGarbage');
  };
  const heap = async () => (await cdp.send('Runtime.getHeapUsage')).usedSize;

  // warm-up (JIT), not measured
  for (let i = 0; i < 2; i++) {
    await page.evaluate(([r, c, v]) => window.bench.mount(r, c, v), [rows, cols, virt]);
    await page.evaluate(() => window.bench.unmount());
  }

  await gc();
  let h0 = await heap();
  let mount = await page.evaluate(([r, c, v]) => window.bench.mount(r, c, v), [rows, cols, virt]);
  await gc();
  let h1 = await heap();
  let info = await page.evaluate(() => ({
    hooksPerCell: window.bench.hooksPerCell(),
    hooksPerRow: window.bench.hooksPerRow(),
    cells: window.bench.cellCount()
  }));
  let updates = [];
  for (let i = 0; i < UPDATES; i++) {
    let keys = i % 2 === 0 ? ['r' + i, 'r' + (i + 1)] : [];
    updates.push(await page.evaluate(k => window.bench.select(k), keys));
  }
  let scroll = null;
  if (virt) {
    let m0 = await metrics();
    for (let i = 0; i < SCROLL_STEPS; i++) {
      await page.evaluate(px => window.bench.scrollStep(px), SCROLL_PX);
    }
    let m1 = await metrics();
    scroll = {taskMs: (m1.task - m0.task) * 1000, scriptMs: (m1.script - m0.script) * 1000};
  }
  await page.evaluate(() => window.bench.unmount());
  await context.close();
  return {mount, update: median(updates), retainedBytes: h1 - h0, scroll, ...info};
}

for (let [rows, cols, virt] of SIZES) {
  let key = `${rows}x${cols}${virt ? '-virtualized' : ''}`;
  results[key] = {base: [], lite: []};
  for (let i = 0; i < ITERS; i++) {
    // alternate order each iteration to cancel drift
    let order = i % 2 ? ['lite', 'base'] : ['base', 'lite'];
    for (let v of order) {
      results[key][v].push(await runOnce(v, rows, cols, virt));
    }
  }
  let summary = {};
  for (let v of VARIANTS) {
    let r = results[key][v];
    const q = (a, p) => {
      let s = [...a].sort((x, y) => x - y);
      return s[Math.min(s.length - 1, Math.round((s.length - 1) * p))];
    };
    const stat = a => ({p25: q(a, 0.25), median: median(a), p75: q(a, 0.75)});
    summary[v] = {
      cells: r[0].cells,
      hooksPerCell: r[0].hooksPerCell,
      hooksPerRow: r[0].hooksPerRow,
      mountMs: stat(r.map(x => x.mount)),
      updateMs: stat(r.map(x => x.update)),
      retainedMB: stat(r.map(x => x.retainedBytes / 1024 / 1024)),
      ...(virt
        ? {
            scrollTaskMs: stat(r.map(x => x.scroll.taskMs)),
            scrollScriptMs: stat(r.map(x => x.scroll.scriptMs))
          }
        : {})
    };
  }
  console.log(key, JSON.stringify(summary));
}

await browser.close();
fs.writeFileSync(path.join(here, 'results.json'), JSON.stringify(results, null, 2));
console.log('raw results ->', path.join(here, 'results.json'));
