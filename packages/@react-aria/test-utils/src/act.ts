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

import * as React from 'react';
import * as ReactDOMTestUtils from 'react-dom/test-utils';

let actImpl: typeof ReactDOMTestUtils.act;
if (typeof React.act === 'function') {
  actImpl = React.act;
} else {
  actImpl = ReactDOMTestUtils.act;
}

function withGlobalActEnvironment<T>(fn: () => T): T {
  let g = globalThis as {IS_REACT_ACT_ENVIRONMENT?: boolean};
  let previousActEnvironment = g.IS_REACT_ACT_ENVIRONMENT;
  g.IS_REACT_ACT_ENVIRONMENT = true;
  try {
    let isAsync = false;
    let actResult = actImpl(() => {
      let result = fn();
      if (
        result !== null &&
        typeof result === 'object' &&
        typeof (result as {then?: unknown}).then === 'function'
      ) {
        isAsync = true;
      }
      return result as any;
    });
    if (isAsync) {
      return Promise.resolve(actResult).finally(() => {
        g.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
      }) as unknown as T;
    }
    g.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    return actResult as unknown as T;
  } catch (error) {
    g.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
    throw error;
  }
}

export const act: typeof actImpl = fn => {
  // only wrap in act if in test environment, breaks vite browser test if test utils are used otherwise
  let g = globalThis as {IS_REACT_ACT_ENVIRONMENT?: boolean; __vitest_browser__?: boolean};
  if (typeof g.IS_REACT_ACT_ENVIRONMENT === 'boolean') {
    return g.IS_REACT_ACT_ENVIRONMENT ? actImpl(fn) : (fn() as any);
  }
  if (g.__vitest_browser__) {
    return fn() as any;
  }
  if (
    typeof jest !== 'undefined' ||
    (typeof process !== 'undefined' && process.env?.VITEST === 'true')
  ) {
    return withGlobalActEnvironment(fn) as any;
  }
  return fn() as any;
};
