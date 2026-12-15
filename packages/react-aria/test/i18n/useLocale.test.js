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

import {act} from '@react-spectrum/test-utils-internal';
import {I18nProvider, useLocale} from '../../src/i18n/I18nProvider';
import React from 'react';
import {renderToString} from 'react-dom/server';

// hydrateRoot is only available in React 18+.
const describeOrSkip = parseInt(React.version, 10) < 18 ? describe.skip : describe;

describeOrSkip('useLocale hydration', () => {
  let originalLanguage = window.navigator.language;
  let container;
  let root;
  let renders;

  function TestComponent() {
    renders++;
    let {locale, direction} = useLocale();
    return <div data-testid="locale">{`${locale} ${direction}`}</div>;
  }

  async function hydrate(element) {
    container = document.createElement('div');
    container.innerHTML = renderToString(element);
    document.body.appendChild(container);
    renders = 0;
    let {hydrateRoot} = require('react-dom/client');
    await act(async () => {
      root = hydrateRoot(container, element);
    });
    return container.textContent;
  }

  function setLanguage(language) {
    act(() => {
      Object.defineProperty(window.navigator, 'language', {
        value: language,
        writable: true,
        configurable: true
      });
      window.dispatchEvent(new Event('languagechange'));
    });
  }

  afterEach(() => {
    setLanguage(originalLanguage);
    act(() => root.unmount());
    container.remove();
  });

  it('should not re-render after hydration inside an I18nProvider with a locale', async () => {
    let text = await hydrate(
      <I18nProvider locale="fr-FR">
        <TestComponent />
      </I18nProvider>
    );

    expect(text).toBe('fr-FR ltr');
    expect(renders).toBe(1);

    setLanguage('he-IL');
    expect(container.textContent).toBe('fr-FR ltr');
    expect(renders).toBe(1);
  });

  it('should follow the browser locale after hydration without an I18nProvider', async () => {
    let text = await hydrate(<TestComponent />);
    expect(text).toBe('en-US ltr');

    setLanguage('he-IL');
    expect(container.textContent).toBe('he-IL rtl');
  });

  it('should follow the browser locale after hydration inside an I18nProvider without a locale', async () => {
    let text = await hydrate(
      <I18nProvider>
        <TestComponent />
      </I18nProvider>
    );
    expect(text).toBe('en-US ltr');

    setLanguage('he-IL');
    expect(container.textContent).toBe('he-IL rtl');
  });
});
