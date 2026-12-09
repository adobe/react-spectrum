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

import fs from 'node:fs/promises';
import {local} from './build.mjs';
import path from 'node:path';
import {percentile} from './report.mjs';
import {run} from './runner.mjs';

export function logSlope(points) {
  let values = points.filter(({size, value}) => size > 0 && value > 0);
  if (values.length < 2) {
    return null;
  }
  let xs = values.map(({size}) => Math.log(size));
  let ys = values.map(({value}) => Math.log(value));
  let xMean = xs.reduce((sum, value) => sum + value, 0) / xs.length;
  let yMean = ys.reduce((sum, value) => sum + value, 0) / ys.length;
  let numerator = 0;
  let denominator = 0;
  for (let i = 0; i < xs.length; i++) {
    numerator += (xs[i] - xMean) * (ys[i] - yMean);
    denominator += (xs[i] - xMean) ** 2;
  }
  return denominator ? numerator / denominator : null;
}

function median(samples, arm, read) {
  let values = samples
    .filter(sample => sample.arm === arm)
    .map(read)
    .filter(Number.isFinite);
  return values.length ? percentile(values, 0.5) : null;
}

function number(value, digits = 2) {
  return value == null ? '—' : value.toFixed(digits);
}

export async function sweep(options) {
  let rows = [];
  for (let size of options.sizes) {
    console.log(`\nSweep ${options.scenario} at size ${size}`);
    let {result, dir} = await run({...options, size, quiet: true});
    let scenario = result.scenarios[0];
    let metric = scenario.metric ?? 'opportunity';
    let counters = [
      ...new Set(result.samples.flatMap(sample => Object.keys(sample.counters ?? {})))
    ].sort();
    rows.push({
      size,
      dir,
      metric,
      comparison: result.comparisons?.[scenario.id],
      base: median(result.samples, 'base', sample => sample.metrics[metric]),
      candidate: median(result.samples, 'candidate', sample => sample.metrics[metric]),
      baseHeap: median(result.samples, 'base', sample => sample.metrics.retainedHeap),
      candidateHeap: median(result.samples, 'candidate', sample => sample.metrics.retainedHeap),
      counters: Object.fromEntries(
        counters.map(counter => [
          counter,
          {
            base: median(result.samples, 'base', sample => sample.counters?.[counter]),
            candidate: median(result.samples, 'candidate', sample => sample.counters?.[counter])
          }
        ])
      )
    });
  }

  let metric = rows[0].metric;
  let baseSlope = logSlope(rows.map(({size, base: value}) => ({size, value})));
  let candidateSlope = logSlope(rows.map(({size, candidate: value}) => ({size, value})));
  let lines = [
    `# Complexity sweep: ${options.scenario}`,
    '',
    `${options.base} vs ${options.candidate} · ${options.blocks} blocks × ${options.samples} trials · ${options.cpu}× CPU`,
    '',
    `Primary metric: ${metric}. Log-log slope is descriptive growth across these exact sizes, not a proof by itself.`,
    '',
    '| Size | Base | Candidate | Paired change | Result |',
    '|---:|---:|---:|---:|---|'
  ];
  for (let row of rows) {
    lines.push(
      `| ${row.size} | ${number(row.base)} | ${number(row.candidate)} | ${number(row.comparison?.delta)} | ${row.comparison?.verdict ?? 'observation only'} |`
    );
  }
  lines.push(
    '',
    `Timing slope: base ${number(baseSlope, 3)}, candidate ${number(candidateSlope, 3)}.`,
    ''
  );

  if (rows.some(row => row.baseHeap != null || row.candidateHeap != null)) {
    let baseHeapSlope = logSlope(rows.map(({size, baseHeap: value}) => ({size, value})));
    let candidateHeapSlope = logSlope(rows.map(({size, candidateHeap: value}) => ({size, value})));
    lines.push('## Retained heap', '', '| Size | Base | Candidate |', '|---:|---:|---:|');
    for (let row of rows) {
      lines.push(
        `| ${row.size} | ${number(row.baseHeap == null ? null : row.baseHeap / 1024)} KiB | ${number(row.candidateHeap == null ? null : row.candidateHeap / 1024)} KiB |`
      );
    }
    lines.push(
      '',
      `Heap slope: base ${number(baseHeapSlope, 3)}, candidate ${number(candidateHeapSlope, 3)}.`,
      ''
    );
  }

  let counterNames = [...new Set(rows.flatMap(row => Object.keys(row.counters)))].sort();
  for (let counter of counterNames) {
    let baseCounterSlope = logSlope(
      rows.map(row => ({size: row.size, value: row.counters[counter]?.base}))
    );
    let candidateCounterSlope = logSlope(
      rows.map(row => ({size: row.size, value: row.counters[counter]?.candidate}))
    );
    lines.push(`## ${counter}`, '', '| Size | Base | Candidate |', '|---:|---:|---:|');
    for (let row of rows) {
      lines.push(
        `| ${row.size} | ${number(row.counters[counter]?.base, 0)} | ${number(row.counters[counter]?.candidate, 0)} |`
      );
    }
    lines.push(
      '',
      `Counter slope: base ${number(baseCounterSlope, 3)}, candidate ${number(candidateCounterSlope, 3)}.`,
      ''
    );
  }

  lines.push('Runs:', '', ...rows.map(row => `- ${row.size}: ${row.dir}`), '');
  let dir = path.join(
    local,
    'results',
    `sweep-${new Date().toISOString().replaceAll(/[:.]/g, '-')}`
  );
  await fs.mkdir(dir, {recursive: true});
  let markdown = lines.join('\n');
  await fs.writeFile(path.join(dir, 'summary.md'), markdown);
  await fs.writeFile(
    path.join(dir, 'summary.json'),
    JSON.stringify({options, rows}, null, 2) + '\n'
  );
  console.log(`\n${markdown}\nSaved ${dir}`);
  return {dir, rows, markdown};
}
