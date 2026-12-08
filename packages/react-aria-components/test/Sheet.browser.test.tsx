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
import {expect, it} from 'vitest';
import {Menu, MenuItem, MenuTrigger} from '../src/Menu';
import {page, userEvent} from 'vitest/browser';
import React from 'react';
import {render} from 'vitest-browser-react';
import {Sheet, SheetBackdrop, SheetContent, SheetOverlay} from '../src/Sheet';

it('slides a menu into view when it is opened with the keyboard', async () => {
  await render(
    <MenuTrigger>
      <Button autoFocus>Season</Button>
      <SheetOverlay>
        <SheetBackdrop />
        <Sheet style={{width: '100%'}}>
          <SheetContent>
            <Menu>
              <MenuItem>2027</MenuItem>
              <MenuItem>2026</MenuItem>
            </Menu>
          </SheetContent>
        </Sheet>
      </SheetOverlay>
    </MenuTrigger>
  );

  await expect.element(page.getByRole('button', {name: 'Season'})).toHaveFocus();
  await userEvent.keyboard('{Enter}');

  let item = page.getByRole('menuitem', {name: '2027'});
  await expect.element(item).toHaveFocus();
  await expect
    .poll(() => item.element().getBoundingClientRect().bottom)
    .toBeLessThanOrEqual(window.innerHeight);
});
