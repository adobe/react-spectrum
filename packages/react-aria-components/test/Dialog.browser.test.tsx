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
import {Heading} from '../src/Heading';
import {ListBox, ListBoxItem} from '../src/ListBox';
import {Modal} from '../src/Modal';
import {Popover} from '../src/Popover';
import React, {useState} from 'react';
import {render} from 'vitest-browser-react';
import {Select, SelectValue} from '../src/Select';
import {User} from '@react-aria/test-utils';
import {userEvent} from 'vitest/browser';

function DialogExample() {
  return (
    <DialogTrigger>
      <Button>Open dialog</Button>
      <Modal>
        <Dialog>
          <Heading slot="title">Hello</Heading>
          <Button slot="close" autoFocus>
            Close
          </Button>
        </Dialog>
      </Modal>
    </DialogTrigger>
  );
}

it.each`
  interactionType
  ${'mouse'}
  ${'keyboard'}
`('opens via $interactionType and closes', async ({interactionType}) => {
  let testUtilUser = new User();
  let {container} = await render(<DialogExample />);

  let tester = testUtilUser.createTester('Dialog', {
    root: container.querySelector('button') as HTMLElement,
    interactionType
  });

  await tester.open();
  expect(tester.getDialog()).not.toBeNull();
  expect(tester.getDialog()!.contains(document.activeElement)).toBe(true);

  await tester.close();
  expect(tester.getDialog()).toBeNull();
});

function OpenAtMount({type}: {type: 'Popover' | 'Select' | 'Modal'}) {
  if (type === 'Select') {
    return (
      <Select aria-label="Animal" defaultOpen>
        <Button>
          <SelectValue />
        </Button>
        <Popover>
          <ListBox>
            <ListBoxItem id="cat">Cat</ListBoxItem>
          </ListBox>
        </Popover>
      </Select>
    );
  }

  let Overlay = type === 'Modal' ? Modal : Popover;
  return (
    <DialogTrigger defaultOpen>
      <Button>Open</Button>
      <Overlay>
        <Dialog aria-label="Dialog">
          <Button slot="close">Close</Button>
        </Dialog>
      </Overlay>
    </DialogTrigger>
  );
}

it.each(['Popover', 'Select', 'Modal'] as const)(
  'a %s that was open on mount restores focus to its trigger',
  async type => {
    let {getByRole} = await render(<OpenAtMount type={type} />);
    await expect
      .poll(() => getByRole('dialog').element().contains(document.activeElement))
      .toBe(true);

    await userEvent.keyboard('{Escape}');
    await expect.element(getByRole('button')).toHaveFocus();
  }
);

it.each(['Popover', 'Select', 'Modal'] as const)(
  'a %s that was open on mount restores focus to the element focused before it',
  async type => {
    function Test() {
      let [isShown, setShown] = useState(false);
      return (
        <>
          <Button autoFocus onPress={() => setShown(true)}>
            Show
          </Button>
          {isShown && <OpenAtMount type={type} />}
        </>
      );
    }

    let {getByRole} = await render(<Test />);
    let show = getByRole('button', {name: 'Show'});
    await expect.element(show).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect
      .poll(() => getByRole('dialog').element().contains(document.activeElement))
      .toBe(true);

    await userEvent.keyboard('{Escape}');
    await expect.element(show).toHaveFocus();
  }
);

function FiltersDialog() {
  let [isApplied, setApplied] = useState(false);
  return (
    <DialogTrigger>
      <Button>Filters</Button>
      <Modal>
        <Dialog>
          <Heading slot="title">Filters</Heading>
          <Button slot="close" autoFocus>
            Close
          </Button>
          <Button isDisabled={isApplied} onPress={() => setApplied(true)}>
            Apply
          </Button>
        </Dialog>
      </Modal>
    </DialogTrigger>
  );
}

it('keeps focus in a modal when the focused button becomes disabled', async () => {
  await render(<FiltersDialog />);
  await userEvent.tab();
  await userEvent.keyboard('{Enter}');
  let [close, apply] = document.querySelectorAll<HTMLButtonElement>('[role=dialog] button');

  await userEvent.tab();
  expect(document.activeElement).toBe(apply);
  await userEvent.keyboard('{Enter}');
  await expect.poll(() => document.activeElement).toBe(close);
  expect(apply.disabled).toBe(true);

  await userEvent.keyboard('{Escape}');
  await expect.poll(() => document.querySelector('[role=dialog]')).toBeNull();
});
