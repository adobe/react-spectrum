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
import {DateField} from '../src/DateField';
import {DatePicker} from '../src/DatePicker';
import React from 'react';
import {TimeField} from '../src/TimeField';
import userEvent from '@testing-library/user-event';

describe('DatePicker', () => {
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
      <DatePicker
        label="Date"
        granularity="minute"
        defaultValue={new CalendarDateTime(2024, 8, 20, 8, 45)}
        keyboardNavigationBehavior="arrow"
      />
    );
    let button = getAllByRole('button')[0];
    let segments = getAllByRole('spinbutton');

    await user.tab();
    expect(segments[0]).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(segments[1]).toHaveFocus();
    await user.tab();
    expect(button).toHaveFocus();

    // The time field in the popover behaves the same way.
    await user.click(button);
    act(() => jest.runAllTimers());
    let timeSegments = within(getByRole('dialog')).getAllByRole('spinbutton');
    act(() => timeSegments[0].focus());
    await user.keyboard('{ArrowRight}');
    expect(timeSegments[1]).toHaveFocus();
    await user.tab();
    expect(timeSegments).not.toContain(document.activeElement);
  });

  it.each([
    ['DateField', <DateField label="Date" keyboardNavigationBehavior="arrow" />],
    ['TimeField', <TimeField label="Time" keyboardNavigationBehavior="arrow" />]
  ])('should pass keyboardNavigationBehavior to %s', async (_, field) => {
    let {getAllByRole} = render(field);
    let segments = getAllByRole('spinbutton');

    await user.tab();
    expect(segments[0]).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(segments[1]).toHaveFocus();
    await user.tab();
    expect(document.body).toHaveFocus();
  });
});
