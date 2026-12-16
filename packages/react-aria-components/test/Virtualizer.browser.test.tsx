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

import {expect, it} from 'vitest';
import {GridList, GridListItem} from '../src/GridList';
import {ListBox, ListBoxItem} from '../src/ListBox';
import {ListLayout} from 'react-stately/useVirtualizerState';
import React, {useState} from 'react';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';
import {Virtualizer} from '../src/Virtualizer';

function VirtualizedCollection({type, initiallyHidden}: {type: string; initiallyHidden: boolean}) {
  let [visible, setVisible] = useState(!initiallyHidden);
  let [expanded, setExpanded] = useState(false);
  let [count, setCount] = useState(100);
  let items = Array.from({length: count}, (_, id) => ({id, name: `Item ${id}`}));
  let style = {
    width: expanded ? 300 : 200,
    height: expanded ? 200 : 100,
    overflow: 'auto'
  } as const;

  return (
    <>
      <button onClick={() => setVisible(v => !v)}>Toggle visibility</button>
      <button onClick={() => setExpanded(v => !v)}>Resize</button>
      <button onClick={() => setCount(n => (n === 100 ? 2 : 100))}>Change items</button>
      <div style={{display: visible ? 'block' : 'none'}}>
        <Virtualizer layout={ListLayout} layoutOptions={{rowHeight: 25}}>
          {type === 'ListBox' ? (
            <ListBox aria-label="Items" selectionMode="single" items={items} style={style}>
              {item => <ListBoxItem style={{height: 25}}>{item.name}</ListBoxItem>}
            </ListBox>
          ) : (
            <GridList aria-label="Items" selectionMode="single" items={items} style={style}>
              {item => <GridListItem style={{height: 25}}>{item.name}</GridListItem>}
            </GridList>
          )}
        </Virtualizer>
      </div>
    </>
  );
}

it.each([
  {type: 'ListBox', role: 'listbox', itemRole: 'option', initiallyHidden: false},
  {type: 'ListBox', role: 'listbox', itemRole: 'option', initiallyHidden: true},
  {type: 'GridList', role: 'grid', itemRole: 'row', initiallyHidden: false},
  {type: 'GridList', role: 'grid', itemRole: 'row', initiallyHidden: true}
])(
  '$type preserves layout and keyboard navigation through reveal, resize, and content changes (initiallyHidden=$initiallyHidden)',
  async ({type, role, itemRole, initiallyHidden}) => {
    let {container, getByRole} = await render(
      <VirtualizedCollection type={type} initiallyHidden={initiallyHidden} />
    );
    let collection = container.querySelector(`[role=${role}]`) as HTMLElement;
    let getItems = () => Array.from(collection.querySelectorAll(`[role=${itemRole}]`));
    let getItem = (name: string) => getItems().find(item => item.textContent === name);
    let toggle = getByRole('button', {name: 'Toggle visibility'});

    if (initiallyHidden) {
      await toggle.click();
    }

    await expect.poll(() => getItem('Item 0')).toBeDefined();
    expect(getItems().length).toBeLessThan(100);
    await expect.poll(() => collection.scrollHeight).toBe(2500);

    // Let ResizeObserver observe the zero-sized state before revealing again.
    await toggle.click();
    await expect.poll(() => collection.clientHeight).toBe(0);
    await toggle.click();
    await expect.poll(() => getItem('Item 0')?.getBoundingClientRect().height).toBe(25);

    await getByRole('button', {name: 'Resize', exact: true}).click();
    await expect.poll(() => collection.clientHeight).toBe(200);
    await expect.poll(() => getItem('Item 7')).toBeDefined();

    await userEvent.click(getItem('Item 0') as HTMLElement);
    await userEvent.keyboard('{End}');
    await expect.poll(() => document.activeElement?.textContent).toBe('Item 99');
    await expect.poll(() => collection.scrollTop).toBeGreaterThan(0);
    await userEvent.keyboard('{Home}{ArrowDown}');
    await expect.poll(() => document.activeElement?.textContent).toBe('Item 1');
    await userEvent.keyboard(' ');
    expect(getItem('Item 1')?.getAttribute('aria-selected')).toBe('true');

    // Cross the scrollbar boundary in both directions, without a size context provider.
    await getByRole('button', {name: 'Change items'}).click();
    await expect.poll(() => getItems().length).toBe(2);
    await expect.poll(() => collection.scrollHeight).toBe(collection.clientHeight);
    expect(getItem('Item 1')?.getAttribute('aria-selected')).toBe('true');
    await getByRole('button', {name: 'Change items'}).click();
    await expect.poll(() => collection.scrollHeight).toBe(2500);
    await userEvent.click(getItem('Item 1') as HTMLElement);
    await userEvent.keyboard('{End}');
    await expect.poll(() => document.activeElement?.textContent).toBe('Item 99');
  }
);
