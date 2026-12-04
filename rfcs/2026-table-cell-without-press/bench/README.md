# Table cell hooks benchmark

A/B benchmark of the RAC `Table` `Cell` before (`useTableCell`) and after (`useTableCellWithoutPress`),
in **production React** (19.3) running in headless Chromium.

## What it measures

For a non-virtualized `Table` with `selectionMode="multiple"` and N rows x 10 columns:

- **hooksPerCell / hooksPerRow**: number of hook nodes (`fiber.memoizedState` list) in all function
  component fibers that belong to one body cell (between `<td>` and `<tr>`) / one row.
- **mountMs**: `flushSync(root.render(...))` + forced layout.
- **updateMs**: `flushSync` of a controlled `selectedKeys` change + forced layout (median of 6 updates).
- **retainedMB**: JS heap `usedSize` after mount minus before mount, each after two forced GCs
  (`HeapProfiler.collectGarbage` via CDP).
- **scrollTaskMs / scrollScriptMs** (virtualized only, `Virtualizer` + `TableLayout`, 1200x800 viewport,
  rowHeight 32): main-thread task / script time (CDP `Performance.getMetrics`) for 40 scroll steps of
  1600px, each awaited for two animation frames.

Scenarios: 100, 500 and 1000 rows x 10 columns (non-virtualized), and 10,000 rows x 10 columns virtualized.
`summary.txt` and `results.json` hold the last run (10 iterations, Apple M3 Pro, Chromium from Playwright 1.57).

Each iteration uses a fresh browser context, does 2 warm-up mount/unmount cycles, and alternates the
order of variants between iterations. Results are medians with p25/p75.

## Running

```bash
# from the repo root, with `yarn install` done
node rfcs/2026-table-cell-without-press/bench/build.mjs "$PWD" rfcs/2026-table-cell-without-press/bench/lite.js
# switch the 4 changed source files back to the base revision, then:
node rfcs/2026-table-cell-without-press/bench/build.mjs "$PWD" rfcs/2026-table-cell-without-press/bench/base.js
# restore the changed files, then:
node rfcs/2026-table-cell-without-press/bench/run.mjs "$PWD" 10
```

The bundles are built from source (`source` export condition) with esbuild, minified, with
`process.env.NODE_ENV = "production"`.
