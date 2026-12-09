/*
 * Copyright 2026 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 */

import assert from 'node:assert/strict';
import {logSlope} from '../sweep.mjs';
import {test} from 'node:test';

test('log slope distinguishes constant, linear, and quadratic work', () => {
  let sizes = [10, 100, 1000, 10000];
  let slope = exponent => logSlope(sizes.map(size => ({size, value: size ** exponent})));
  assert.ok(Math.abs(slope(0) - 0) < 1e-12);
  assert.ok(Math.abs(slope(1) - 1) < 1e-12);
  assert.ok(Math.abs(slope(2) - 2) < 1e-12);
  assert.equal(logSlope([{size: 10, value: 0}]), null);
});
