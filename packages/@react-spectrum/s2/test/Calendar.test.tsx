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
import {RangeCalendar} from '../src/RangeCalendar';
import React from 'react';
import {render} from '@react-spectrum/test-utils-internal';

describe('Calendar', () => {
  it('should not expose the month header as a banner landmark', () => {
    // https://github.com/adobe/react-spectrum/issues/11100
    let {container, queryByRole, getAllByRole} = render(<Calendar aria-label="Birthday" />);

    expect(queryByRole('banner')).toBeNull();
    expect(container.querySelector('header')).toBeNull();

    // The month header content is still rendered.
    // The header buttons are selected by slot because RAC also renders a
    // visually hidden "Next" button after the grid for touch screen readers.
    expect(container.querySelector('button[slot="previous"]')).toBeTruthy();
    expect(container.querySelector('button[slot="next"]')).toBeTruthy();
    expect(getAllByRole('heading').length).toBeGreaterThan(0);
  });

  it('should not expose the month header as a banner landmark in RangeCalendar', () => {
    // https://github.com/adobe/react-spectrum/issues/11100
    let {container, queryByRole, getAllByRole} = render(<RangeCalendar aria-label="Reservation" />);

    expect(queryByRole('banner')).toBeNull();
    expect(container.querySelector('header')).toBeNull();

    // The month header content is still rendered.
    // The header buttons are selected by slot because RAC also renders a
    // visually hidden "Next" button after the grid for touch screen readers.
    expect(container.querySelector('button[slot="previous"]')).toBeTruthy();
    expect(container.querySelector('button[slot="next"]')).toBeTruthy();
    expect(getAllByRole('heading').length).toBeGreaterThan(0);
  });
});
