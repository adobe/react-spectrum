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

import {act, pointerMap, render, within} from '@react-spectrum/test-utils-internal';
import {CalendarDateTime} from '@internationalized/date';
import {DateRangePicker} from '../src/DateRangePicker';
import React from 'react';
import userEvent from '@testing-library/user-event';

describe('DateRangePicker', () => {
  let user;
  beforeAll(() => {
    jest.useFakeTimers();
    user = userEvent.setup({delay: null, pointerMap});
  });

  afterEach(() => {
    act(() => jest.runAllTimers());
  });

  it('should have a single tab stop per field when keyboardNavigationBehavior="arrow"', async () => {
    let {getAllByRole, getByRole} = render(
      <DateRangePicker
        label="Date range"
        granularity="minute"
        defaultValue={{
          start: new CalendarDateTime(2024, 8, 20, 8, 45),
          end: new CalendarDateTime(2024, 8, 22, 9, 30)
        }}
        keyboardNavigationBehavior="arrow"
      />
    );
    let button = getAllByRole('button')[0];
    let segments = getAllByRole('spinbutton');

    for (let element of [segments[0], segments[segments.length / 2], button]) {
      await user.tab();
      expect(element).toHaveFocus();
    }

    // The time fields in the popover behave the same way.
    await user.click(button);
    act(() => jest.runAllTimers());
    let timeSegments = within(getByRole('dialog')).getAllByRole('spinbutton');
    act(() => timeSegments[0].focus());
    await user.keyboard('{ArrowRight}');
    expect(timeSegments[1]).toHaveFocus();
    await user.tab();
    expect(timeSegments[timeSegments.length / 2]).toHaveFocus();
  });
});
