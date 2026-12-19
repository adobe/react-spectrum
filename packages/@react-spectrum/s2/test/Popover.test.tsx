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

import {act, render} from '@react-spectrum/test-utils-internal';
import {ActionButton} from '../src/ActionButton';
import {DialogTrigger} from '../src/DialogTrigger';
import {Popover} from '../src/Popover';
import React from 'react';
import {User} from '@react-spectrum/test-utils';

describe('Popover', () => {
  let testUtilUser = new User({
    interactionType: 'mouse',
    advanceTimer: jest.advanceTimersByTime
  });

  beforeAll(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    act(() => jest.runAllTimers());
  });

  it.each(['mouse', 'touch', 'keyboard'] as const)(
    'can be opened and closed via PopoverTester (%s)',
    async interactionType => {
      let {getByRole} = render(
        <DialogTrigger>
          <ActionButton>Trigger</ActionButton>
          <Popover>Popover contents</Popover>
        </DialogTrigger>
      );

      let button = getByRole('button');
      let popoverTester = testUtilUser.createTester('Popover', {root: button, interactionType});
      expect(popoverTester.getPopover()).toBeNull();

      await popoverTester.open();
      let popover = popoverTester.getPopover();
      expect(popover).toBeVisible();
      expect(popover).toHaveTextContent('Popover contents');

      await popoverTester.close();
      expect(popover).not.toBeInTheDocument();
      expect(popoverTester.getPopover()).toBeNull();
    }
  );
});
