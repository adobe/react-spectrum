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

// Verifies that overlays close when a scrollable ancestor scrolls, both in
// light DOM and inside a shadow DOM (where scroll events have composed: false).
//
// Uses ComboBox which sets isNonModal: true so its Popover registers a
// document.addEventListener('scroll', ...) via useCloseOnScroll.

import {Button} from '../src/Button';
import {ComboBox} from '../src/ComboBox';
import {createRoot} from 'react-dom/client';
import {enableShadowDOM} from 'react-stately/private/flags/flags';
import {expect, it} from 'vitest';
import {Input} from '../src/Input';
import {Label} from '../src/Label';
import {ListBox, ListBoxItem} from '../src/ListBox';
import {Popover} from '../src/Popover';
import React from 'react';
import {UNSAFE_PortalProvider} from 'react-aria/PortalProvider';
import {User} from '@react-aria/test-utils';
import userEvent from '@testing-library/user-event';
import {within} from '@testing-library/dom';

function TestComboBox() {
  return (
    <ComboBox aria-label="Favorite Animal">
      <Label>Favorite Animal</Label>
      <Input />
      <Button>▼</Button>
      <Popover>
        <ListBox>
          <ListBoxItem id="cat">Cat</ListBoxItem>
          <ListBoxItem id="dog">Dog</ListBoxItem>
          <ListBoxItem id="kangaroo">Kangaroo</ListBoxItem>
        </ListBox>
      </Popover>
    </ComboBox>
  );
}

function makeScrollableContainer() {
  let scrollable = document.createElement('div');
  scrollable.style.cssText = 'height: 100px; overflow-y: auto;';
  let inner = document.createElement('div');
  inner.style.height = '500px';
  scrollable.appendChild(inner);
  let mountPoint = document.createElement('div');
  inner.appendChild(mountPoint);
  return {scrollable, mountPoint};
}

it('overlay closes when a scrollable light DOM ancestor scrolls', async () => {
  let testUtilUser = new User();
  let {scrollable, mountPoint} = makeScrollableContainer();
  document.body.appendChild(scrollable);

  let root = createRoot(mountPoint);
  root.render(<TestComboBox />);
  await new Promise<void>(resolve => setTimeout(resolve, 100));

  let comboboxTester = testUtilUser.createTester('ComboBox', {root: scrollable});
  await comboboxTester.open();

  // ComboBox listbox renders into document.body via portal.
  expect(comboboxTester.getListbox()).not.toBeNull();

  // Scroll the ancestor that contains the trigger — window capturing listener should close the overlay.
  scrollable.scrollTop = 50;
  await new Promise<void>(resolve => setTimeout(resolve, 100));

  expect(comboboxTester.getListbox()).toBeNull();

  root.unmount();
  document.body.removeChild(scrollable);
});

// https://github.com/adobe/react-spectrum/issues/11163
it('overlay stays open when scroll anchoring scrolls the page without moving the trigger', async () => {
  let testUtilUser = new User();
  let container = document.createElement('div');
  let resizing = document.createElement('div');
  resizing.style.height = '1500px';
  let spacer = document.createElement('div');
  spacer.style.height = '1000px';
  let mountPoint = document.createElement('div');
  let trailing = document.createElement('div');
  trailing.style.height = '2000px';
  container.append(resizing, spacer, mountPoint, trailing);
  document.body.appendChild(container);

  let root = createRoot(mountPoint);
  root.render(<TestComboBox />);
  await new Promise<void>(resolve => setTimeout(resolve, 100));

  mountPoint.scrollIntoView({block: 'center'});
  await new Promise<void>(resolve => setTimeout(resolve, 100));

  let comboboxTester = testUtilUser.createTester('ComboBox', {root: container});
  await comboboxTester.open();
  expect(comboboxTester.getListbox()).not.toBeNull();

  // Grow content above the viewport so scroll anchoring adjusts the scroll position.
  let scrollEvents = 0;
  let onScroll = () => scrollEvents++;
  window.addEventListener('scroll', onScroll, true);
  let scrollY = window.scrollY;
  let top = mountPoint.getBoundingClientRect().top;
  let listboxTop = comboboxTester.getListbox()!.getBoundingClientRect().top;
  resizing.style.height = '1800px';
  if (!CSS.supports('overflow-anchor', 'auto')) {
    // Emulate scroll anchoring in browsers that don't implement it.
    window.scrollBy(0, 300);
  }
  await new Promise<void>(resolve => setTimeout(resolve, 200));
  window.removeEventListener('scroll', onScroll, true);

  expect(scrollEvents).toBeGreaterThan(0);
  expect(window.scrollY).toBe(scrollY + 300);
  expect(mountPoint.getBoundingClientRect().top).toBe(top);
  expect(comboboxTester.getListbox()).not.toBeNull();
  // The overlay is repositioned so it stays aligned with the trigger.
  expect(comboboxTester.getListbox()!.getBoundingClientRect().top).toBeCloseTo(listboxTop, 0);

  // Scrolling that moves the trigger still closes the overlay.
  window.scrollBy(0, 50);
  await new Promise<void>(resolve => setTimeout(resolve, 100));
  expect(comboboxTester.getListbox()).toBeNull();

  root.unmount();
  document.body.removeChild(container);
  window.scrollTo(0, 0);
});

it('overlay stays open and aligned when the page scrolls under a fixed trigger', async () => {
  let testUtilUser = new User();
  let container = document.createElement('div');
  container.style.height = '3000px';
  let mountPoint = document.createElement('div');
  mountPoint.style.cssText = 'position: fixed; top: 100px; left: 100px;';
  container.appendChild(mountPoint);
  document.body.appendChild(container);

  let root = createRoot(mountPoint);
  root.render(<TestComboBox />);
  await new Promise<void>(resolve => setTimeout(resolve, 100));

  let comboboxTester = testUtilUser.createTester('ComboBox', {root: container});
  await comboboxTester.open();
  let listboxTop = comboboxTester.getListbox()!.getBoundingClientRect().top;

  window.scrollBy(0, 200);
  await new Promise<void>(resolve => setTimeout(resolve, 200));

  expect(window.scrollY).toBe(200);
  expect(comboboxTester.getListbox()).not.toBeNull();
  expect(comboboxTester.getListbox()!.getBoundingClientRect().top).toBeCloseTo(listboxTop, 0);

  root.unmount();
  document.body.removeChild(container);
  window.scrollTo(0, 0);
});

describe('Shadow DOM', () => {
  /**
   * EnableShadowDOM must be called before mounting.
   *
   * Cannot be turned off, so should be called after light-dom tests.
   */
  enableShadowDOM();

  it('overlay closes when a scrollable shadow DOM ancestor scrolls', async () => {
    let testUtilUser = new User();
    let outerHost = document.createElement('div');
    document.body.appendChild(outerHost);
    let shadowRoot = outerHost.attachShadow({mode: 'open'});

    let {scrollable, mountPoint} = makeScrollableContainer();
    shadowRoot.appendChild(scrollable);

    let root = createRoot(mountPoint);
    root.render(<TestComboBox />);
    await new Promise<void>(resolve => setTimeout(resolve, 100));

    let comboboxTester = testUtilUser.createTester('ComboBox', {root: scrollable});
    await comboboxTester.open();

    // Listbox renders into document.body via portal even in shadow DOM mode.
    expect(comboboxTester.getListbox()).not.toBeNull();

    // Scroll inside the shadow root.
    // Without the fix, document never sees this event (composed: false).
    // With the fix (getEventTargets + addEvent), the shadow root listener closes the overlay.
    scrollable.scrollTop = 50;
    await new Promise<void>(resolve => setTimeout(resolve, 100));

    expect(comboboxTester.getListbox()).toBeNull();

    root.unmount();
    document.body.removeChild(outerHost);
  });

  it.each`
    interactionType
    ${'mouse'}
    ${'keyboard'}
  `('selects an option via $interactionType', async ({interactionType}) => {
    const host = document.createElement('div');
    const shadowRoot = host.attachShadow({mode: 'open'});
    const appContainer = document.createElement('div');
    shadowRoot.appendChild(appContainer);
    document.body.appendChild(host);
    const portalHost = document.createElement('div');
    const shadowPortal = portalHost.attachShadow({mode: 'open'});
    const portalContainer = document.createElement('div');
    shadowPortal.appendChild(portalContainer);
    const button = document.createElement('button');
    shadowPortal.appendChild(button);
    document.body.appendChild(portalHost);
    const root = createRoot(appContainer);

    root.render(
      <UNSAFE_PortalProvider getContainer={() => portalContainer}>
        <TestComboBox />
      </UNSAFE_PortalProvider>
    );

    await new Promise(resolve => setTimeout(resolve, 100));
    const trigger = shadowRoot.querySelector('button')!;
    await open();
    const listbox = getListbox();
    expect(listbox).not.toBeNull();

    if (interactionType === 'keyboard') {
      await userEvent.keyboard('{ArrowDown}');
      await userEvent.keyboard('[Enter]');
    } else if (interactionType === 'mouse') {
      const option = within(listbox!).queryAllByRole('option')[1];
      await userEvent.click(option);
    }

    await new Promise(resolve => setTimeout(resolve, 100));
    expect(getListbox()).toBeNull();
    expect(getCombobox()).toHaveValue('Dog');
    await open();
    expect(getListbox()).not.toBeNull();
    await userEvent.click(button);
    expect(getListbox()).toBeNull();
    root.unmount();
    document.body.removeChild(host);
    document.body.removeChild(portalHost);

    async function open() {
      if (interactionType === 'mouse') {
        await userEvent.click(trigger);
      } else if (interactionType === 'keyboard') {
        // oxlint-disable-next-line rsp-rules/act-events-test
        getCombobox()?.focus();
        await userEvent.keyboard('{ArrowDown}');
      }
    }

    function getCombobox() {
      return shadowRoot.querySelector<HTMLElement>('[role="combobox"]');
    }

    function getListbox() {
      const listBoxId = getCombobox()?.getAttribute('aria-controls');
      return listBoxId ? shadowPortal.getElementById(listBoxId) || null : null;
    }
  });
});
