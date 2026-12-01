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

import {act, pointerMap, render} from '@react-spectrum/test-utils-internal';
import {Button} from '../src/Button';
import React from 'react';
import {SegmentedControl, SegmentedControlItem} from '../src/SegmentedControl';
import userEvent from '@testing-library/user-event';

describe('SegmentedControl', () => {
  let user;
  let originalGetAnimations: typeof Element.prototype.getAnimations;
  beforeAll(() => {
    jest.useFakeTimers();
    user = userEvent.setup({delay: null, pointerMap});
    originalGetAnimations = Element.prototype.getAnimations;
    Element.prototype.getAnimations = jest.fn().mockImplementation(() => []);
  });

  afterEach(() => {
    jest.clearAllMocks();
    act(() => jest.runAllTimers());
  });

  afterAll(() => {
    if (originalGetAnimations) {
      Element.prototype.getAnimations = originalGetAnimations;
    } else {
      delete (Element.prototype as {getAnimations?: typeof Element.prototype.getAnimations})
        .getAnimations;
    }
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('focuses the selected item when tabbing into the control', async () => {
    let {getByRole} = render(
      <>
        <Button>Before</Button>
        <SegmentedControl aria-label="Granularity" defaultSelectedKey="month">
          <SegmentedControlItem id="day">Day</SegmentedControlItem>
          <SegmentedControlItem id="month">Month</SegmentedControlItem>
          <SegmentedControlItem id="year">Year</SegmentedControlItem>
        </SegmentedControl>
        <Button>After</Button>
      </>
    );

    let before = getByRole('button', {name: 'Before'});
    let month = getByRole('radio', {name: 'Month'});
    let year = getByRole('radio', {name: 'Year'});
    let after = getByRole('button', {name: 'After'});

    await user.tab();
    expect(before).toHaveFocus();

    await user.tab();
    expect(month).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(year).toHaveFocus();
    expect(month).toHaveAttribute('aria-checked', 'true');
    expect(year).toHaveAttribute('aria-checked', 'false');

    await user.tab();
    act(() => {
      after.focus();
    });
    expect(after).toHaveFocus();

    await user.tab({shift: true});
    expect(month).toHaveFocus();
  });
});
