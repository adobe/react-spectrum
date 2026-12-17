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
import {expect, it, vi} from 'vitest';
import {I18nProvider} from 'react-aria/I18nProvider';
import {Item} from 'react-stately/Item';
import {Menu, MenuItem, MenuTrigger, SubmenuTrigger} from '../src/Menu';
import {Popover} from '../src/Popover';
import React from 'react';
import {render} from 'vitest-browser-react';
import {UNSAFE_PortalProvider} from 'react-aria/PortalProvider';
import {useMenu, useMenuItem, useSubmenuTrigger} from 'react-aria/useMenu';
import {useMenuTriggerState, useSubmenuTriggerState} from 'react-stately/useMenuTriggerState';
import {useTreeState} from 'react-stately/useTreeState';

declare module 'vitest/browser' {
  interface BrowserCommands {
    mouseMoveBetween: (
      from: string,
      to: string,
      options?: {steps?: number; fromX?: number; toX?: number; fromY?: number; toY?: number}
    ) => Promise<void>;
  }
}

let filters = ['Status', 'Client', 'Insurer', 'Payment', 'Product', 'Contract'];
let options = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
let popoverStyle = {width: 240, padding: 4, boxSizing: 'border-box', background: 'white'} as const;
let itemStyle = {height: 36, boxSizing: 'border-box'} as const;

function FilterMenu({
  onClientHover,
  onClientHoverChange
}: {
  onClientHover?: () => void;
  onClientHoverChange?: (value: boolean) => void;
}) {
  return (
    <MenuTrigger>
      <Button>Filter</Button>
      <Popover placement="bottom start" style={popoverStyle}>
        <Menu>
          {filters.map(filter => (
            <SubmenuTrigger key={filter}>
              <MenuItem
                onHoverChange={filter === 'Client' ? onClientHoverChange : undefined}
                onHoverStart={filter === 'Client' ? onClientHover : undefined}
                data-testid={filter}
                textValue={filter}
                style={itemStyle}>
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

async function openStatusSubmenu({
  root,
  menu = <FilterMenu />,
  left = false
}: {root?: ShadowRoot; menu?: React.ReactElement; left?: boolean} = {}) {
  let container = root ?? (await render(menu)).container;
  await expect.poll(() => container.querySelector('button')).not.toBeNull();
  await userEvent.click(container.querySelector('button')!);
  await expect.poll(() => query('Status', root)).not.toBeNull();
  await commands.mouseMoveBetween(byId('Status'), byId('Status'), {fromX: 0.29, toX: 0.3});
  // Wait for the submenu to be in place, beside the menu.
  let rect = query('Status', root)!.getBoundingClientRect();
  await expect
    .poll(() => {
      let option = query('Status-10', root)?.getBoundingClientRect();
      return option && (left ? option.right <= rect.left : option.left >= rect.right);
    })
    .toBe(true);
}

// Playwright can pause between moves on a busy machine. Keep the rest timer from
// firing during continuous movement while leaving pointer events and animation frames real.
async function moveWithoutRest(...args: Parameters<typeof commands.mouseMoveBetween>) {
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
  try {
    await commands.mouseMoveBetween(...args);
  } finally {
    vi.useRealTimers();
  }
}

function HookMenu({onHover}: {onHover: () => void}) {
  let parentMenuRef = React.useRef<HTMLDivElement>(null);
  let triggerRef = React.useRef<HTMLDivElement>(null);
  let siblingRef = React.useRef<HTMLDivElement>(null);
  let submenuRef = React.useRef<HTMLDivElement>(null);
  let state = useTreeState({
    children: [<Item key="status">Status</Item>, <Item key="client">Client</Item>]
  });
  let {menuProps} = useMenu({'aria-label': 'Filters'}, state, parentMenuRef);
  let root = useMenuTriggerState({});
  let submenu = useSubmenuTriggerState({triggerKey: 'status'}, root);
  let {submenuTriggerProps: trigger, submenuProps} = useSubmenuTrigger(
    {parentMenuRef, submenuRef},
    submenu,
    triggerRef
  );
  // Custom consumers may forward only the public fields they use.
  let {menuItemProps: statusProps} = useMenuItem(
    {
      key: 'status',
      id: trigger.id,
      'aria-haspopup': trigger['aria-haspopup'],
      'aria-expanded': trigger['aria-expanded'],
      'aria-controls': trigger['aria-controls'],
      onHoverChange: trigger.onHoverChange,
      onPress: trigger.onPress
    },
    state,
    triggerRef
  );
  let {menuItemProps: clientProps} = useMenuItem(
    {key: 'client', onHoverStart: onHover},
    state,
    siblingRef
  );
  return (
    <div style={{display: 'flex', alignItems: 'flex-start'}}>
      <div {...menuProps} ref={parentMenuRef} style={{width: 200}}>
        <div {...statusProps} ref={triggerRef} data-testid="Status" style={itemStyle}>
          Status
        </div>
        <div {...clientProps} ref={siblingRef} data-testid="Client" style={itemStyle}>
          Client
        </div>
      </div>
      {submenu.isOpen && (
        <div
          ref={submenuRef}
          id={submenuProps.id}
          data-testid="options"
          style={{width: 100, height: 120}}>
          Options
        </div>
      )}
    </div>
  );
}

it('protects the submenu when a hook consumer forwards selected trigger props', async () => {
  let onHover = vi.fn();
  await render(<HookMenu onHover={onHover} />);
  await commands.mouseMoveBetween(byId('Status'), byId('Status'), {fromX: 0.29, toX: 0.3});
  await expect.poll(() => query('options')).not.toBeNull();
  let onOver = vi.fn();
  query('Client')!.addEventListener('pointerover', onOver);
  await moveWithoutRest(byId('Status'), byId('options'), {steps: 12, fromX: 0.3});
  expect(onOver).toHaveBeenCalled();
  expect(onHover).not.toHaveBeenCalled();
  expect(query('options')).not.toBeNull();
});

// More steps means a slower pointer. The pointer crosses the items between both.
it.each([6, 12, 60])(
  'keeps a submenu open while the pointer moves diagonally to its last option in %i steps',
  async steps => {
    await openStatusSubmenu();
    await moveWithoutRest(byId('Status'), byId('Status-10'), {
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

it('protects the newly opened submenu after moving down to another trigger', async () => {
  await openStatusSubmenu();
  await commands.mouseMoveBetween(byId('Status'), byId('Client'), {fromX: 0.3, toX: 0.3});
  await expect.poll(() => query('Client-10')).not.toBeNull();
  await moveWithoutRest(byId('Client'), byId('Client-10'), {
    steps: 12,
    fromX: 0.3,
    toX: 0.25
  });
  await expect.poll(() => query('Client-10')?.hasAttribute('data-hovered')).toBe(true);
  expect(query('Insurer')!.hasAttribute('data-hovered')).toBe(false);
});

it('hovers the item where the pointer stops on its way to the submenu', async () => {
  await openStatusSubmenu();
  await commands.mouseMoveBetween(byId('Status'), byId('Payment'), {steps: 12, toX: 0.8});
  await expect.poll(() => query('Payment')!.hasAttribute('data-hovered')).toBe(true);
  await expect.poll(() => query('Status-10')).toBeNull();
});

it('starts hover once when the pointer turns away within the same item', async () => {
  let onHover = vi.fn();
  let onHoverChange = vi.fn();
  await openStatusSubmenu({
    menu: <FilterMenu onClientHover={onHover} onClientHoverChange={onHoverChange} />
  });
  await moveWithoutRest(byId('Status'), byId('Client'), {fromX: 0.3, toX: 0.6});
  expect(onHover).not.toHaveBeenCalled();
  expect(onHoverChange).not.toHaveBeenCalled();
  await commands.mouseMoveBetween(byId('Client'), byId('Client'), {fromX: 0.6, toX: 0.4});
  expect(onHover).toHaveBeenCalledTimes(1);
  expect(onHoverChange.mock.calls).toEqual([[true]]);
  expect(query('Client')!.hasAttribute('data-hovered')).toBe(true);
  await commands.mouseMoveBetween(byId('Client'), byId('Status'), {fromX: 0.4, toX: 0.4});
  expect(onHoverChange.mock.calls).toEqual([[true], [false]]);
  expect(query('Client')!.hasAttribute('data-hovered')).toBe(false);
});

it('switches immediately when the submenu opens just before crossing a row boundary', async () => {
  await render(<FilterMenu />);
  await userEvent.click(document.querySelector('button')!);
  await expect.poll(() => query('Status')).not.toBeNull();
  await commands.mouseMoveBetween(byId('Status'), byId('Status'), {toY: 0.95});
  await expect.poll(() => query('Status-10')).not.toBeNull();
  await commands.mouseMoveBetween(byId('Status'), byId('Client'), {fromY: 0.95, toY: 0.05});
  expect(query('Client')!.hasAttribute('data-hovered')).toBe(true);
});

it('delivers native pointer events but skips hover callbacks for items crossed diagonally', async () => {
  let onHover = vi.fn();
  let onHoverChange = vi.fn();
  await openStatusSubmenu({
    menu: <FilterMenu onClientHover={onHover} onClientHoverChange={onHoverChange} />
  });
  let onOut = vi.fn();
  let onOver = vi.fn();
  query('Status')!.addEventListener('pointerout', onOut);
  query('Client')!.addEventListener('pointerover', onOver);
  await moveWithoutRest(byId('Status'), byId('Status-10'), {steps: 12, fromX: 0.3});
  expect(onOut).toHaveBeenCalledTimes(1);
  expect(onOver).toHaveBeenCalledTimes(1);
  expect(onHover).not.toHaveBeenCalled();
  expect(onHoverChange).not.toHaveBeenCalled();
  expect(query('Status-10')!.hasAttribute('data-hovered')).toBe(true);
});

it.each(['en-US', 'ar'])('reaches a left-opening submenu in %s', async locale => {
  await openStatusSubmenu({
    left: true,
    menu: (
      <I18nProvider locale={locale}>
        <div style={{display: 'flex', justifyContent: 'flex-end', direction: 'ltr'}}>
          <FilterMenu />
        </div>
      </I18nProvider>
    )
  });
  await moveWithoutRest(byId('Status'), byId('Status-10'), {
    steps: 12,
    fromX: 0.7,
    toX: 0.75
  });
  await expect.poll(() => query('Status-10')?.hasAttribute('data-hovered')).toBe(true);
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
    await openStatusSubmenu({root: shadowRoot});
    await moveWithoutRest(byId('Status'), byId('Status-10'), {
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
