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
import {DateRangePicker} from '../src/DateRangePicker';
import {now, parseZonedDateTime} from '@internationalized/date';
import userEvent from '@testing-library/user-event';

describe('DateRangePicker', () => {
  let user: ReturnType<typeof userEvent.setup>;

  beforeAll(() => {
    user = userEvent.setup({delay: null, pointerMap});
  });

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-11-01T12:00:00Z'));
  });

  afterEach(() => {
    act(() => jest.runAllTimers());
    jest.useRealTimers();
  });

  it('preserves the placeholder time zone when selecting a date range in an empty DateRangePicker', async () => {
    let onChange = jest.fn();
    let {container, getByRole} = render(
      <form>
        <DateRangePicker
          label="Reservation"
          startName="start"
          endName="end"
          granularity="minute"
          hourCycle={24}
          placeholderValue={now('UTC')}
          isRequired
          onChange={onChange}
        />
      </form>
    );

    let form = container.querySelector('form')!;
    expect(new FormData(form).get('start')).toBe('');
    expect(new FormData(form).get('end')).toBe('');

    await user.click(getByRole('button', {name: /Calendar/}));
    await user.click(getByRole('button', {name: /November 2, 2026/}));
    await user.click(getByRole('button', {name: /November 5, 2026/}));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({
      start: parseZonedDateTime('2026-11-02T12:00:00[UTC]'),
      end: parseZonedDateTime('2026-11-05T12:00:00[UTC]')
    });
    expect(new FormData(form).get('start')).toBe('2026-11-02T12:00:00+00:00[UTC]');
    expect(new FormData(form).get('end')).toBe('2026-11-05T12:00:00+00:00[UTC]');
  });

  it('uses placeholderValue to focus the calendar month, infer time granularity, and preserve the time zone', async () => {
    let onChange = jest.fn();
    let {getByRole} = render(
      <DateRangePicker
        label="Reservation"
        placeholderValue={parseZonedDateTime('2025-06-15T09:30[America/New_York]')}
        onChange={onChange}
      />
    );

    await user.click(getByRole('button', {name: /Calendar/}));

    let dialog = getByRole('dialog');
    expect(within(dialog).getByRole('grid')).toHaveAttribute('aria-label', 'June 2025');
    expect(within(dialog).getByText('Start time')).toBeInTheDocument();
    expect(within(dialog).getByText('End time')).toBeInTheDocument();
    expect(within(dialog).getAllByText('EDT')).toHaveLength(2);

    await user.click(within(dialog).getByRole('button', {name: /June 16, 2025/}));
    await user.click(within(dialog).getByRole('button', {name: /June 20, 2025/}));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({
      start: parseZonedDateTime('2025-06-16T09:30:00[America/New_York]'),
      end: parseZonedDateTime('2025-06-20T09:30:00[America/New_York]')
    });
  });
});
