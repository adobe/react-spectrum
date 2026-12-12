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
import {Dialog, DialogTrigger} from '../src/Dialog';
import {expect, it} from 'vitest';
import {ListBox, ListBoxItem} from '../src/ListBox';
import {page, userEvent} from 'vitest/browser';
import {Popover} from '../src/Popover';
import React from 'react';
import {render} from 'vitest-browser-react';
import {User} from '@react-aria/test-utils';

function GridListBox() {
  return (
    <ListBox
      layout="grid"
      aria-label="Test"
      selectionMode="single"
      style={{display: 'grid', gridTemplateColumns: 'repeat(3, 100px)', gridAutoRows: '40px'}}>
      <ListBoxItem>0,0</ListBoxItem>
      <ListBoxItem>0,1</ListBoxItem>
      <ListBoxItem>0,2</ListBoxItem>
      <ListBoxItem>1,0</ListBoxItem>
      <ListBoxItem>1,1</ListBoxItem>
      <ListBoxItem>1,2</ListBoxItem>
      <ListBoxItem>2,0</ListBoxItem>
      <ListBoxItem>2,1</ListBoxItem>
      <ListBoxItem>2,2</ListBoxItem>
    </ListBox>
  );
}

it.each`
  interactionType
  ${'mouse'}
  ${'keyboard'}
`(
  'selects an option via $interactionType in real browser grid layout',
  async ({interactionType}) => {
    let testUtilUser = new User();
    let {container} = await render(<GridListBox />);

    let listbox = container.querySelector('[role=listbox]') as HTMLElement;
    let tester = testUtilUser.createTester('ListBox', {
      root: listbox,
      layout: 'grid',
      interactionType
    });

    let options = tester.getOptions();
    await tester.toggleOptionSelection({option: options[5]});
    expect(options[5].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(options[5]);

    await tester.toggleOptionSelection({option: options[0]});
    expect(options[0].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(options[0]);

    await tester.toggleOptionSelection({option: options[8]});
    expect(options[8].getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(options[8]);
  }
);

it('keeps the focused option visible when focus returns to it during a smooth scroll', async () => {
  await render(
    <DialogTrigger defaultOpen>
      <Button>Open</Button>
      <Popover>
        <Dialog aria-label="Fruit">
          <ListBox
            aria-label="Fruit"
            autoFocus="first"
            style={{height: 200, overflow: 'auto', scrollBehavior: 'smooth'}}>
            {Array.from({length: 200}, (_, i) => (
              <ListBoxItem key={i} style={{height: 30}}>
                {i === 4 ? 'Zucchini' : `Apple ${i}`}
              </ListBoxItem>
            ))}
          </ListBox>
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
  await expect.element(page.getByRole('option', {name: 'Apple 0'})).toHaveFocus();

  // End starts a long smooth scroll. Typing moves focus back to an option that is still in view.
  await userEvent.keyboard('{End}z');
  let option = page.getByRole('option', {name: 'Zucchini'});
  await expect.element(option).toHaveFocus();

  // Give the smooth scroll time to carry the option away, if it is still running.
  await new Promise(resolve => setTimeout(resolve, 500));
  let listbox = page.getByRole('listbox').element();
  expect(option.element().getBoundingClientRect().bottom).toBeGreaterThan(
    listbox.getBoundingClientRect().top
  );
});
