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
import {flushSync} from 'react-dom';
import {Heading} from '../src/Heading';
import {Menu, MenuItem, MenuTrigger} from '../src/Menu';
import {Modal} from '../src/Modal';
import {Popover} from '../src/Popover';
import React, {act} from 'react';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

function DialogWithMenu() {
  return (
    <DialogTrigger>
      <Button>Open dialog</Button>
      <Modal>
        <Dialog>
          <Heading slot="title">Title</Heading>
          <MenuTrigger>
            <Button>Open menu</Button>
            <Popover>
              <Menu aria-label="Actions">
                <MenuItem>First item</MenuItem>
              </Menu>
            </Popover>
          </MenuTrigger>
        </Dialog>
      </Modal>
    </DialogTrigger>
  );
}

it.each([
  {virtual: true, pendingTransition: true},
  {virtual: true, pendingTransition: false},
  {virtual: false, pendingTransition: true}
])(
  'restores focus to a closed menu trigger (virtual: $virtual, transition: $pendingTransition)',
  async ({virtual, pendingTransition}) => {
    let {getByRole, unmount} = await render(<DialogWithMenu />);
    let transitionTarget = document.createElement('div');
    document.body.append(transitionTarget);
    let transition = (type: string) =>
      transitionTarget.dispatchEvent(
        new TransitionEvent(type, {bubbles: true, propertyName: 'opacity'})
      );

    try {
      if (pendingTransition) {
        transition('transitionrun');
      }
      if (virtual) {
        flushSync(() =>
          getByRole('button', {name: 'Open dialog'})
            .element()
            .dispatchEvent(new MouseEvent('click', {bubbles: true, detail: 0}))
        );
      } else {
        await userEvent.click(getByRole('button', {name: 'Open dialog'}));
      }
      await expect.element(getByRole('dialog')).toBeVisible();

      let trigger = getByRole('button', {name: 'Open menu'});
      (trigger.element() as HTMLElement).focus();
      await userEvent.keyboard('{Enter}');
      await expect.element(getByRole('menu')).toBeVisible();
      // Finish the unrelated transition in the same task as menu removal, before
      // FocusScope's next-frame restoration. A later task misses the race.
      flushSync(() =>
        document.activeElement!.dispatchEvent(
          new KeyboardEvent('keydown', {bubbles: true, key: 'Escape'})
        )
      );
      expect(document.activeElement).toBe(document.body);
      if (pendingTransition) {
        transition('transitionend');
      }
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      expect(document.activeElement).toBe(trigger.element());
    } finally {
      transition('transitionend');
      transitionTarget.remove();
      await unmount();
    }
  }
);

it('still focuses an untouched dialog after a virtual click and a transition', async () => {
  let {getByRole, unmount} = await render(<DialogWithMenu />);
  let transitionTarget = document.createElement('div');
  document.body.append(transitionTarget);
  let transition = (type: string) =>
    transitionTarget.dispatchEvent(
      new TransitionEvent(type, {bubbles: true, propertyName: 'opacity'})
    );

  try {
    transition('transitionrun');
    flushSync(() =>
      getByRole('button', {name: 'Open dialog'})
        .element()
        .dispatchEvent(new MouseEvent('click', {bubbles: true, detail: 0}))
    );
    let dialog = getByRole('dialog');
    // Let the deferred request queue without letting the transition finish.
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    expect(dialog.element()).not.toBe(document.activeElement);
    transition('transitionend');
    await expect.element(dialog).toHaveFocus();
  } finally {
    transition('transitionend');
    transitionTarget.remove();
    await unmount();
  }
});

it('still refocuses the dialog when focus is lost without moving to another element', async () => {
  let {getByRole, unmount} = await render(<DialogWithMenu />);
  try {
    await userEvent.click(getByRole('button', {name: 'Open dialog'}));
    let dialog = getByRole('dialog');
    await expect.element(dialog).toHaveFocus();
    act(() => (dialog.element() as HTMLElement).blur());
    expect(document.activeElement).toBe(document.body);
    await expect.element(dialog).toHaveFocus();
  } finally {
    await unmount();
  }
});
