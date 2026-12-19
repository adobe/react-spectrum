/*
 * Copyright 2026 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 */

import {build} from './build.mjs';
import {confirm} from './confirm.mjs';
import {parseArgs} from 'node:util';
import {run, smoke, validate} from './runner.mjs';
import {scenarios} from './scenarios.mjs';
import {sweep} from './sweep.mjs';

const help = `React Aria local production benchmarks

  yarn perf build --name baseline
  yarn perf build --name candidate
  yarn perf compare --base baseline --candidate candidate
  yarn perf sweep --base baseline --candidate candidate --scenario finding-list-move.move-half --sizes 10,100,1000,10000
  yarn perf run --build candidate
  yarn perf calibrate --build candidate
  yarn perf validate --build candidate --runs 20
  yarn perf confirm --results <results id> --runs 2
  yarn perf smoke [--build candidate]
  yarn perf list

Options:
  --scenario listbox.focus,table   Run named actions or entire fixtures
  --blocks 8                      Independent browser launches (even when comparing; smoke: 2)
  --samples 5                     Measured trials per arm/scenario/block (smoke: 1)
  --warmup 2                      Discarded trials per arm/scenario/block (smoke: 1)
  --scale 1                       Integer workload multiplier (1–10)
  --size N                        Exact fixture size (1–1,000,000; overrides --scale)
  --sizes N,N,...                  Exact sizes for a one-scenario complexity sweep
  --cpu 1                         CPU slowdown factor (1–20); not a device model
  --seed 2026                     Reproducible scenario order, arm order, and gaps
  --runs 20                       Runs for validate (A/A, default 20) or confirm (default 1)
  --results <id>                  Completed compare run for confirm to repeat
  --absolute-threshold 8          Exploratory completion threshold in milliseconds
  --relative-threshold 0.05       Exploratory fractional threshold
  --frame-threshold 0.25          Mean rAF interval threshold floor in milliseconds
  --headed                        Show Chromium (keep it foreground)
  --trace                         Save separate diagnostic Chrome trace reruns

Builds and results are saved only under ignored perf/.local/. Build names cannot
be overwritten. The runner never checks out branches, commits, pushes, or runs CI.
See perf/README.md for measurement boundaries and comparison limitations.`;

try {
  let {values, positionals} = parseArgs({
    allowPositionals: true,
    options: {
      help: {type: 'boolean'},
      name: {type: 'string'},
      base: {type: 'string'},
      candidate: {type: 'string'},
      build: {type: 'string'},
      scenario: {type: 'string'},
      blocks: {type: 'string'},
      samples: {type: 'string'},
      warmup: {type: 'string'},
      scale: {type: 'string', default: '1'},
      size: {type: 'string'},
      sizes: {type: 'string'},
      cpu: {type: 'string', default: '1'},
      seed: {type: 'string', default: '2026'},
      runs: {type: 'string'},
      results: {type: 'string'},
      'absolute-threshold': {type: 'string', default: '8'},
      'relative-threshold': {type: 'string', default: '0.05'},
      'frame-threshold': {type: 'string', default: '0.25'},
      headed: {type: 'boolean', default: false},
      trace: {type: 'boolean', default: false}
    }
  });
  let command = positionals[0];
  if (positionals.length > 1) {
    throw new Error('Expected one command. Use --help for examples.');
  }
  let number = (name, min, max, integer = true) => {
    let value = Number(values[name]);
    if (
      !Number.isFinite(value) ||
      value < min ||
      value > max ||
      (integer && !Number.isInteger(value))
    ) {
      throw new Error(
        `--${name} must be ${integer ? 'an integer' : 'a number'} between ${min} and ${max}.`
      );
    }
    return value;
  };
  if (!command || values.help) {
    console.log(help);
  } else if (command === 'confirm') {
    if (!values.results) {
      throw new Error('confirm requires --results with a completed compare run.');
    }
    values.runs ??= '1';
    await confirm({
      results: values.results,
      scenario: values.scenario,
      runs: number('runs', 1, 20)
    });
  } else if (command === 'list') {
    for (let scenario of scenarios) {
      console.log(`${scenario.id.padEnd(20)} ${scenario.label}`);
    }
  } else if (command === 'build') {
    if (!values.name) {
      throw new Error('build requires --name.');
    }
    await build(values.name);
  } else if (['run', 'compare', 'sweep', 'calibrate', 'validate', 'smoke'].includes(command)) {
    // A smoke test checks that everything runs, so it uses the fewest trials that still
    // cover both leading arms and a reset between trials.
    let smoking = command === 'smoke';
    let comparing = command === 'compare' || command === 'sweep';
    values.blocks ??= smoking ? '2' : '8';
    values.samples ??= smoking ? '1' : '5';
    values.warmup ??= smoking ? '1' : '2';
    let options = {
      base: comparing ? values.base : values.build,
      candidate: comparing ? values.candidate : undefined,
      scenario: values.scenario,
      blocks: number('blocks', 1, 100),
      samples: number('samples', 1, 100),
      warmup: number('warmup', 0, 50),
      scale: number('scale', 1, 10),
      size: values.size === undefined ? undefined : number('size', 1, 1000000),
      cpu: number('cpu', 1, 20, false),
      seed: number('seed', 0, 2147483647),
      absoluteThreshold: number('absolute-threshold', 0, 1000, false),
      relativeThreshold: number('relative-threshold', 0, 1, false),
      frameThreshold: number('frame-threshold', 0, 1000, false),
      headed: values.headed,
      trace: values.trace,
      delay: 0,
      delayMode: 'sync'
    };
    if ((!options.base && !smoking) || (comparing && !options.candidate)) {
      throw new Error(
        comparing ? `${command} requires --base and --candidate.` : `${command} requires --build.`
      );
    }
    // Each block leads with one arm, so an odd count would favor one order.
    if (command !== 'run' && options.blocks % 2) {
      throw new Error('Comparisons need an even --blocks so each arm leads equally often.');
    }
    if (smoking) {
      await smoke(options);
    } else if (command === 'sweep') {
      if (!values.scenario || values.scenario.includes(',')) {
        throw new Error('sweep requires exactly one --scenario.');
      }
      let sweepSizes = values.sizes
        ?.split(',')
        .map(value => Number(value))
        .filter(value => Number.isInteger(value) && value >= 1 && value <= 1000000);
      if (!sweepSizes?.length || sweepSizes.length !== values.sizes.split(',').length) {
        throw new Error('--sizes must be comma-separated integers between 1 and 1,000,000.');
      }
      await sweep({...options, sizes: [...new Set(sweepSizes)].sort((a, b) => a - b)});
    } else if (command === 'validate') {
      values.runs ??= '20';
      await validate({...options, runs: number('runs', 1, 100)});
    } else if (command === 'calibrate') {
      // One representative scenario per input type: a click (mount), a keydown, a
      // pointerover, and a wheel gesture scored on frame cadence.
      let experiments = [
        {
          mode: 'aa',
          scenario: 'listbox.mount,listbox.focus,select.hover,table.scroll,variable.scroll',
          delay: 0
        },
        {mode: 'sync', scenario: 'listbox.mount', delay: 40},
        {mode: 'deferred', scenario: 'listbox.mount', delay: 40},
        {mode: 'layout', scenario: 'listbox.mount', delay: 40},
        {mode: 'input', scenario: 'listbox.focus,select.hover', delay: 16},
        {mode: 'frame', scenario: 'table.scroll,variable.scroll', delay: 4}
      ];
      console.log(
        'Calibration: A/A, then 40 ms synchronous, deferred, and forced-layout mount delays, ' +
          '16 ms of input-handler work, and 4 ms of work in every scroll frame.'
      );
      for (let {mode, scenario, delay} of experiments) {
        console.log(`\nCalibration ${mode}`);
        await run({
          ...options,
          candidate: options.base,
          scenario,
          delay,
          delayMode: mode === 'aa' ? 'sync' : mode
        });
      }
    } else {
      await run(options);
    }
  } else {
    throw new Error(`Unknown command ${command}. Use --help.`);
  }
} catch (error) {
  console.error(error.diagnostics ?? error.stack ?? error);
  process.exitCode = 1;
}
