/*
 * Copyright 2025 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {actHook as act, renderHook} from '@react-spectrum/test-utils-internal';
import {
  CalendarDate,
  createCalendar,
  getLocalTimeZone,
  parseZonedDateTime
} from '@internationalized/date';
import {useCalendarState} from '../../src/calendar/useCalendarState';

describe('useCalendarState', () => {
  describe('selectDate', () => {
    // https://github.com/adobe/react-spectrum/issues/7779
    let selectedDate = new CalendarDate(2026, 4, 15);

    it('selects a date before the visible range when isDateUnavailable is provided', () => {
      let {result} = renderHook(() =>
        useCalendarState({
          locale: 'en-US',
          createCalendar,
          isDateUnavailable: () => false,
          defaultFocusedValue: selectedDate
        })
      );

      // Navigate to the next month so the selected date is before the visible range.
      act(() => {
        result.current.focusNextPage();
      });
      expect(result.current.visibleRange.start.compare(selectedDate)).toBeGreaterThan(0);

      // Selecting a date before the visible range should still work.
      act(() => {
        result.current.selectDate(selectedDate);
      });

      expect(result.current.value).not.toBeNull();
      expect(result.current.value!.compare(selectedDate)).toBe(0);
    });

    it('selects a date after the visible range when isDateUnavailable is provided', () => {
      let {result} = renderHook(() =>
        useCalendarState({
          locale: 'en-US',
          createCalendar,
          isDateUnavailable: () => false,
          defaultFocusedValue: selectedDate
        })
      );

      // Navigate to the previous month so the selected date is after the visible range.
      act(() => {
        result.current.focusPreviousPage();
      });
      expect(result.current.visibleRange.end.compare(selectedDate)).toBeLessThan(0);

      act(() => {
        result.current.selectDate(selectedDate);
      });

      expect(result.current.value).not.toBeNull();
      expect(result.current.value!.compare(selectedDate)).toBe(0);
    });

    it('selects the nearest earlier available date when the selected date is unavailable', () => {
      let {result} = renderHook(() =>
        useCalendarState({
          locale: 'en-US',
          createCalendar,
          isDateUnavailable: date => date.day === 15,
          defaultFocusedValue: new CalendarDate(2026, 4, 20)
        })
      );

      // Day 15 is in the visible range, but unavailable. Day 14 is available.
      act(() => {
        result.current.selectDate(new CalendarDate(2026, 4, 15));
      });

      expect(result.current.value).not.toBeNull();
      expect(result.current.value!.compare(new CalendarDate(2026, 4, 14))).toBe(0);
    });

    it('returns null when there is no available date between the selected date and the start of the visible range', () => {
      let {result} = renderHook(() =>
        useCalendarState({
          locale: 'en-US',
          createCalendar,
          isDateUnavailable: date => date.day <= 15,
          defaultFocusedValue: new CalendarDate(2026, 4, 20)
        })
      );

      // Every day from the start of the visible month through day 15 is unavailable.
      act(() => {
        result.current.selectDate(new CalendarDate(2026, 4, 15));
      });

      expect(result.current.value).toBeNull();
    });
  });

  describe('visibleRange', () => {
    // https://github.com/adobe/react-spectrum/issues/8223
    it('moves the visible range so the focused month is the first visible month when pageBehavior is single', () => {
      let {result} = renderHook(() =>
        useCalendarState({
          locale: 'en-US',
          createCalendar,
          visibleDuration: {months: 2},
          pageBehavior: 'single',
          defaultFocusedValue: new CalendarDate(2026, 5, 12)
        })
      );

      expect(result.current.visibleRange.start.toString()).toBe('2026-05-01');
      expect(result.current.visibleRange.end.toString()).toBe('2026-06-30');

      act(() => {
        result.current.setFocusedDate(new CalendarDate(2026, 2, 12));
      });
      expect(result.current.focusedDate.toString()).toBe('2026-02-12');
      expect(result.current.visibleRange.start.toString()).toBe('2026-02-01');
      expect(result.current.visibleRange.end.toString()).toBe('2026-03-31');

      act(() => {
        result.current.setFocusedDate(new CalendarDate(2026, 10, 12));
      });
      expect(result.current.visibleRange.start.toString()).toBe('2026-10-01');
      expect(result.current.visibleRange.end.toString()).toBe('2026-11-30');
    });

    it('moves the visible range so the focused month is the last visible month by default', () => {
      let {result} = renderHook(() =>
        useCalendarState({
          locale: 'en-US',
          createCalendar,
          visibleDuration: {months: 2},
          defaultFocusedValue: new CalendarDate(2026, 5, 12)
        })
      );

      act(() => {
        result.current.setFocusedDate(new CalendarDate(2026, 2, 12));
      });
      expect(result.current.visibleRange.start.toString()).toBe('2026-01-01');
      expect(result.current.visibleRange.end.toString()).toBe('2026-02-28');
    });
  });

  describe('timeZone', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      // December 11 in Berlin, but still December 10 in New York.
      jest.setSystemTime(new Date('2026-12-10T23:30:00Z'));
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('follows the timeZone prop, and defaults to the local time zone', () => {
      let {result, rerender} = renderHook(
        ({timeZone}: {timeZone?: string}) =>
          useCalendarState({
            locale: 'en-US',
            createCalendar,
            value: new CalendarDate(2026, 12, 25),
            timeZone
          }),
        {initialProps: {}}
      );
      expect(result.current.timeZone).toBe(getLocalTimeZone());

      rerender({timeZone: 'Europe/Berlin'});
      expect(result.current.timeZone).toBe('Europe/Berlin');

      rerender({timeZone: 'America/New_York'});
      expect(result.current.timeZone).toBe('America/New_York');
    });

    it('overrides the time zone of a ZonedDateTime value with the timeZone prop', () => {
      let {result, rerender} = renderHook(
        ({timeZone}: {timeZone?: string}) =>
          useCalendarState({
            locale: 'en-US',
            createCalendar,
            value: parseZonedDateTime('2026-12-25T09:00[America/New_York]'),
            timeZone
          }),
        {initialProps: {}}
      );
      expect(result.current.timeZone).toBe('America/New_York');

      rerender({timeZone: 'Europe/Berlin'});
      expect(result.current.timeZone).toBe('Europe/Berlin');
    });

    it.each([
      ['Europe/Berlin', new CalendarDate(2026, 12, 11)],
      ['America/New_York', new CalendarDate(2026, 12, 10)]
    ])('initially focuses the current date in %s', (timeZone, expected) => {
      let {result} = renderHook(() =>
        useCalendarState({locale: 'en-US', createCalendar, timeZone})
      );
      expect(result.current.focusedDate.toString()).toBe(expected.toString());
    });
  });
});
