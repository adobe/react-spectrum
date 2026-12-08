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

import {Calendar} from '../src/Calendar';
import {CalendarDate} from '@internationalized/date';
import {RangeCalendar} from '../src/RangeCalendar';
import React from 'react';
import {render} from '@react-spectrum/test-utils-internal';

describe('Calendar', () => {
  it.each([1, 2])('should not render a banner landmark with %i visible month(s)', visibleMonths => {
    let {getByRole, queryAllByRole} = render(
      <Calendar
        aria-label="Date"
        visibleMonths={visibleMonths}
        defaultFocusedValue={new CalendarDate(2026, 12, 1)}
      />
    );
    expect(getByRole('application')).toBeInTheDocument();
    expect(queryAllByRole('banner')).toHaveLength(0);
  });

  it('should not render a banner landmark in a RangeCalendar', () => {
    let {getByRole, queryAllByRole} = render(
      <RangeCalendar aria-label="Dates" defaultFocusedValue={new CalendarDate(2026, 12, 1)} />
    );
    expect(getByRole('application')).toBeInTheDocument();
    expect(queryAllByRole('banner')).toHaveLength(0);
  });
});
