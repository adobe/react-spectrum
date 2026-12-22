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

import {act} from '../src/act';
import React, {useState} from 'react';
import ReactDOM from 'react-dom';

function mountTestElement(container: HTMLElement) {
  try {
    let {createRoot} = require('react-dom/client');
    let root = createRoot(container);
    return {
      render: (element: React.ReactElement) => root.render(element),
      unmount: () => root.unmount()
    };
  } catch {
    return {
      render: (element: React.ReactElement) => {
        (ReactDOM as any).render(element, container);
      },
      unmount: () => {
        (ReactDOM as any).unmountComponentAtNode(container);
      }
    };
  }
}

describe('act', () => {
  it('sets and restores IS_REACT_ACT_ENVIRONMENT when undefined in Vitest Node environment', async () => {
    let g = globalThis as {
      IS_REACT_ACT_ENVIRONMENT?: boolean;
      __vitest_browser__?: boolean;
      jest?: unknown;
    };
    let prevAct = g.IS_REACT_ACT_ENVIRONMENT;
    let prevVitest = process.env.VITEST;
    let prevBrowser = g.__vitest_browser__;
    let prevJest = g.jest;

    let container = document.createElement('div');
    document.body.appendChild(container);
    let root = mountTestElement(container);

    let setCountRef: React.Dispatch<React.SetStateAction<number>> | null = null;
    function Counter() {
      let [count, setCount] = useState(0);
      setCountRef = setCount;
      return <span data-testid="count">{count}</span>;
    }

    try {
      delete g.IS_REACT_ACT_ENVIRONMENT;
      delete g.jest;
      delete g.__vitest_browser__;
      process.env.VITEST = 'true';

      act(() => {
        root.render(<Counter />);
      });
      expect(g.IS_REACT_ACT_ENVIRONMENT).toBeUndefined();
      expect(container.textContent).toBe('0');

      await act(async () => {
        await Promise.resolve();
        setCountRef!(1);
      });
      expect(g.IS_REACT_ACT_ENVIRONMENT).toBeUndefined();
      expect(container.textContent).toBe('1');
    } finally {
      g.IS_REACT_ACT_ENVIRONMENT = prevAct;
      g.jest = prevJest;
      if (prevVitest === undefined) {
        delete process.env.VITEST;
      } else {
        process.env.VITEST = prevVitest;
      }
      if (prevBrowser === undefined) {
        delete g.__vitest_browser__;
      } else {
        g.__vitest_browser__ = prevBrowser;
      }
      act(() => {
        root.unmount();
      });
      container.remove();
    }
  });

  it('skips React.act when IS_REACT_ACT_ENVIRONMENT is explicitly false', () => {
    let g = globalThis as {IS_REACT_ACT_ENVIRONMENT?: boolean};
    let prevAct = g.IS_REACT_ACT_ENVIRONMENT;
    try {
      g.IS_REACT_ACT_ENVIRONMENT = false;
      let ran = false;
      act(() => {
        expect(g.IS_REACT_ACT_ENVIRONMENT).toBe(false);
        ran = true;
      });
      expect(ran).toBe(true);
    } finally {
      g.IS_REACT_ACT_ENVIRONMENT = prevAct;
    }
  });

  it('skips React.act in Vitest browser mode when IS_REACT_ACT_ENVIRONMENT is unset', () => {
    let g = globalThis as {
      IS_REACT_ACT_ENVIRONMENT?: boolean;
      __vitest_browser__?: boolean;
    };
    let prevAct = g.IS_REACT_ACT_ENVIRONMENT;
    let prevVitest = process.env.VITEST;
    let prevBrowser = g.__vitest_browser__;
    try {
      delete g.IS_REACT_ACT_ENVIRONMENT;
      process.env.VITEST = 'true';
      g.__vitest_browser__ = true;

      let ran = false;
      act(() => {
        expect(g.IS_REACT_ACT_ENVIRONMENT).toBeUndefined();
        ran = true;
      });
      expect(ran).toBe(true);
    } finally {
      g.IS_REACT_ACT_ENVIRONMENT = prevAct;
      if (prevVitest === undefined) {
        delete process.env.VITEST;
      } else {
        process.env.VITEST = prevVitest;
      }
      if (prevBrowser === undefined) {
        delete g.__vitest_browser__;
      } else {
        g.__vitest_browser__ = prevBrowser;
      }
    }
  });
});
