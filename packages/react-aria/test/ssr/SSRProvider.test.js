/*
 * Copyright 2020 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {act, render} from '@react-spectrum/test-utils-internal';
import React from 'react';
import {renderToString} from 'react-dom/server';
import {SSRProvider, useIsSSR} from '../../src/ssr/SSRProvider';
import {useId} from '../../src/utils/useId';

function Test() {
  return <div data-testid="test" id={useId()} />;
}

describe('SSRProvider', function () {
  it('it should generate consistent unique ids', function () {
    let tree = render(
      <SSRProvider>
        <Test />
        <Test />
      </SSRProvider>
    );

    let divs = tree.getAllByTestId('test');
    if (React.useId) {
      expect(divs[0].id.startsWith('react-aria')).toBe(true);
      expect(divs[0].id).not.toBe(divs[1].id);
    } else {
      expect(divs[0].id).toBe('react-aria-1');
      expect(divs[1].id).toBe('react-aria-2');
    }
  });

  it('it should generate consistent unique ids with nested SSR providers', function () {
    let tree = render(
      <SSRProvider>
        <Test />
        <SSRProvider>
          <Test />
          <SSRProvider>
            <Test />
          </SSRProvider>
        </SSRProvider>
        <Test />
        <SSRProvider>
          <Test />
        </SSRProvider>
      </SSRProvider>
    );

    let divs = tree.getAllByTestId('test');
    if (React.useId) {
      expect(new Set(divs.map(div => div.id)).size).toBe(5);
    } else {
      expect(divs.map(div => div.id)).toMatchInlineSnapshot(`
        [
          "react-aria-1",
          "react-aria-2-1",
          "react-aria-2-2-1",
          "react-aria-3",
          "react-aria-4-1",
        ]
      `);
    }
  });

  it('it should generate consistent unique ids in React strict mode', function () {
    let tree = render(
      <React.StrictMode>
        <SSRProvider>
          <Test />
          <Test />
        </SSRProvider>
      </React.StrictMode>
    );

    let divs = tree.getAllByTestId('test');
    if (React.useId) {
      expect(divs[0].id).not.toBe(divs[1].id);
    } else {
      expect(divs[0].id).toBe('react-aria-1');
      expect(divs[1].id).toBe('react-aria-2');
    }
  });

  it('it should generate consistent unique ids in React strict mode with Suspense', function () {
    let tree = render(
      <React.StrictMode>
        <SSRProvider>
          <SSRProvider>
            <React.Suspense fallback={<span>Loading</span>}>
              <Test />
            </React.Suspense>
          </SSRProvider>
          <SSRProvider>
            <React.Suspense fallback={<span>Loading</span>}>
              <Test />
            </React.Suspense>
          </SSRProvider>
        </SSRProvider>
      </React.StrictMode>
    );

    let divs = tree.getAllByTestId('test');
    if (React.useId) {
      expect(divs[0].id).not.toBe(divs[1].id);
    } else {
      expect(divs[0].id).toBe('react-aria-1-1');
      expect(divs[1].id).toBe('react-aria-2-1');
    }
  });

  it('should generate a random prefix when not server rendered', function () {
    let env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    let tree = render(<Test />);
    expect(/^react-aria\d+-/.test(tree.getByTestId('test').id)).toBe(true);
    process.env.NODE_ENV = env;
  });

  it('should not generate a random prefix in tests', function () {
    let env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'test';
    let tree = render(<Test />);
    expect(/^react-aria-/.test(tree.getByTestId('test').id)).toBe(true);
    process.env.NODE_ENV = env;
  });

  // hydrateRoot and createRoot are only available in React 18+.
  let isReact18 = parseInt(React.version, 10) >= 18;
  let describeOrSkip = isReact18 ? describe : describe.skip;

  describeOrSkip('hydration', function () {
    let {createRoot, hydrateRoot} = isReact18 ? require('react-dom/client') : {};
    let env = process.env.NODE_ENV;
    let containers = [];
    let roots = [];

    function renderOnServer(element) {
      // jsdom has a document, so useLayoutEffect is not replaced with a noop, and React 18
      // warns about it in renderToString.
      let consoleError = console.error;
      console.error = (message, ...args) => {
        if (
          typeof message !== 'string' ||
          !message.includes('useLayoutEffect does nothing on the server')
        ) {
          consoleError(message, ...args);
        }
      };
      try {
        return renderToString(element);
      } finally {
        console.error = consoleError;
      }
    }

    function mount(html) {
      let container = document.createElement('div');
      container.innerHTML = html;
      document.body.appendChild(container);
      containers.push(container);
      return container;
    }

    beforeEach(function () {
      // Random prefixes are disabled in tests, so emulate a production client.
      process.env.NODE_ENV = 'production';
    });

    afterEach(function () {
      process.env.NODE_ENV = env;
      act(() => roots.forEach(root => root.unmount()));
      roots = [];
      for (let container of containers) {
        container.remove();
      }
      containers = [];
    });

    it('should not re-render after hydration, and only add a random prefix to client rendered ids', async function () {
      let renders = 0;
      function Counted() {
        renders++;
        return <div data-testid="hydrated" id={useId()} />;
      }

      function MountAfterHydration() {
        return useIsSSR() ? null : <Test />;
      }

      function App() {
        return (
          <>
            <Counted />
            <MountAfterHydration />
          </>
        );
      }

      let html = renderOnServer(<App />);
      renders = 0;
      let hydrated = mount(html);
      let serverId = hydrated.querySelector('[data-testid="hydrated"]').id;
      await act(async () => {
        roots.push(hydrateRoot(hydrated, <App />));
      });

      // A separate client rendered root next to the hydrated one.
      let client = mount('');
      await act(async () => {
        let root = createRoot(client);
        roots.push(root);
        root.render(<Test />);
      });

      expect(renders).toBe(1);
      let hydratedId = hydrated.querySelector('[data-testid="hydrated"]').id;
      let mountedId = hydrated.querySelector('[data-testid="test"]').id;
      let clientId = client.querySelector('[data-testid="test"]').id;
      expect(hydratedId).toBe(serverId);
      expect(hydratedId).toMatch(/^react-aria-/);
      expect(mountedId).toMatch(/^react-aria\d+-/);
      expect(clientId).toMatch(/^react-aria\d+-/);
      expect(new Set([hydratedId, mountedId, clientId]).size).toBe(3);
    });

    it('should keep server rendered ids when a component updates its state during hydration', async function () {
      let ids = new Set();
      function UpdateDuringRender({value}) {
        let [prevValue, setPrevValue] = React.useState(null);
        let id = useId();
        if (value !== prevValue) {
          setPrevValue(value);
        }
        ids.add(id);
        return <div data-testid="test" id={id} />;
      }

      let container = mount(renderOnServer(<UpdateDuringRender value="a" />));
      let serverId = container.querySelector('[data-testid="test"]').id;
      ids.clear();
      await act(async () => {
        roots.push(hydrateRoot(container, <UpdateDuringRender value="a" />));
      });

      expect([...ids]).toEqual([serverId]);
    });

    it('should keep server rendered ids when hydrating in StrictMode', async function () {
      let element = (
        <React.StrictMode>
          <Test />
          <Test />
        </React.StrictMode>
      );
      let container = mount(renderOnServer(element));
      let serverIds = [...container.querySelectorAll('[data-testid="test"]')].map(div => div.id);
      await act(async () => {
        roots.push(hydrateRoot(container, element));
      });

      let ids = [...container.querySelectorAll('[data-testid="test"]')].map(div => div.id);
      expect(ids).toEqual(serverIds);
      expect(ids[0]).toMatch(/^react-aria-/);
      expect(ids[0]).not.toBe(ids[1]);
    });
  });
});
