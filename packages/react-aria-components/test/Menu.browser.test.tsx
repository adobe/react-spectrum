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

import {Button} from '../src/Button';
import {commands, userEvent} from 'vitest/browser';
import {createRoot} from 'react-dom/client';
import {enableShadowDOM} from 'react-stately/private/flags/flags';
import {expect, it} from 'vitest';
import {Menu, MenuItem, MenuTrigger, SubmenuTrigger} from '../src/Menu';
import {Popover} from '../src/Popover';
import React from 'react';
import {render} from 'vitest-browser-react';
import {UNSAFE_PortalProvider} from 'react-aria/PortalProvider';

declare module 'vitest/browser' {
  interface BrowserCommands {
    mouseMoveBetween: (
      from: string,
      to: string,
      options?: {steps?: number; fromX?: number; toX?: number}
    ) => Promise<void>;
  }
}

let filters = ['Status', 'Client', 'Insurer', 'Payment', 'Product', 'Contract'];
let options = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
let popoverStyle = {width: 240, padding: 4, boxSizing: 'border-box', background: 'white'} as const;
let itemStyle = {height: 36, boxSizing: 'border-box'} as const;

function FilterMenu() {
  return (
    <MenuTrigger>
      <Button>Filter</Button>
      <Popover placement="bottom start" style={popoverStyle}>
        <Menu>
          {filters.map(filter => (
            <SubmenuTrigger key={filter}>
              <MenuItem data-testid={filter} textValue={filter} style={itemStyle}>
                {filter}
              </MenuItem>
              <Popover offset={0} style={popoverStyle}>
                <Menu>
                  {options.map(option => (
                    <MenuItem
                      key={option}
                      data-testid={`${filter}-${option}`}
                      textValue={`${filter} ${option}`}
                      style={itemStyle}>
                      {filter} {option}
                    </MenuItem>
                  ))}
                </Menu>
              </Popover>
            </SubmenuTrigger>
          ))}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}

let byId = (id: string) => `[data-testid="${id}"]`;
let query = (id: string, root: ParentNode = document) => root.querySelector(byId(id));

async function openStatusSubmenu(root?: ShadowRoot) {
  let container = root ?? (await render(<FilterMenu />)).container;
  await expect.poll(() => container.querySelector('button')).not.toBeNull();
  await userEvent.click(container.querySelector('button')!);
  await expect.poll(() => query('Status', root)).not.toBeNull();
  await commands.mouseMoveBetween(byId('Status'), byId('Status'), {fromX: 0.29, toX: 0.3});
  // Wait for the submenu to be in place, beside the menu.
  let menuRight = query('Status', root)!.getBoundingClientRect().right;
  await expect
    .poll(() => query('Status-10', root)?.getBoundingClientRect().left)
    .toBeGreaterThanOrEqual(menuRight);
}

// More steps means a slower pointer. The pointer crosses the items between both.
it.each([6, 12, 60])(
  'keeps a submenu open while the pointer moves diagonally to its last option in %i steps',
  async steps => {
    await openStatusSubmenu();
    await commands.mouseMoveBetween(byId('Status'), byId('Status-10'), {
      steps,
      fromX: 0.3,
      toX: 0.25
    });
    await expect.poll(() => query('Status-10')?.hasAttribute('data-hovered')).toBe(true);
    expect(query('Client')!.hasAttribute('data-hovered')).toBe(false);
  }
);

it('switches submenu as soon as the pointer moves down the menu', async () => {
  await openStatusSubmenu();
  await commands.mouseMoveBetween(byId('Status'), byId('Contract'), {steps: 12});
  expect(query('Contract')!.hasAttribute('data-hovered')).toBe(true);
  await expect.poll(() => query('Status-10')).toBeNull();
  await expect.poll(() => query('Contract-10')).not.toBeNull();
});

it('hovers the item where the pointer stops on its way to the submenu', async () => {
  await openStatusSubmenu();
  await commands.mouseMoveBetween(byId('Status'), byId('Payment'), {steps: 12, toX: 0.8});
  await expect.poll(() => query('Payment')!.hasAttribute('data-hovered')).toBe(true);
  await expect.poll(() => query('Status-10')).toBeNull();
});

it('keeps a submenu open while the pointer moves diagonally to it in a shadow root', async () => {
  enableShadowDOM();
  let host = document.body.appendChild(document.createElement('div'));
  let shadowRoot = host.attachShadow({mode: 'open'});
  let mountPoint = shadowRoot.appendChild(document.createElement('div'));
  let root = createRoot(mountPoint);
  root.render(
    <UNSAFE_PortalProvider getContainer={() => mountPoint}>
      <FilterMenu />
    </UNSAFE_PortalProvider>
  );
  try {
    await openStatusSubmenu(shadowRoot);
    await commands.mouseMoveBetween(byId('Status'), byId('Status-10'), {
      steps: 12,
      fromX: 0.3,
      toX: 0.25
    });
    await expect
      .poll(() => query('Status-10', shadowRoot)?.hasAttribute('data-hovered'))
      .toBe(true);
  } finally {
    root.unmount();
    host.remove();
  }
});
