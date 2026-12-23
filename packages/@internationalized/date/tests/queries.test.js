/*
 * Copyright 2020 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {
  CalendarDate,
  endOfMonth,
  endOfWeek,
  endOfYear,
  EthiopicCalendar,
  getDayOfWeek,
  getLocalTimeZone,
  getMinimumDayInMonth,
  getMinimumMonthInYear,
  getWeeksInMonth,
  isEqualDay,
  isEqualMonth,
  isEqualYear,
  IslamicUmalquraCalendar,
  isSameDay,
  isSameMonth,
  isSameYear,
  isWeekday,
  isWeekend,
  JapaneseCalendar,
  maxDate,
  minDate,
  PersianCalendar,
  resetLocalTimeZone,
  setLocalTimeZone,
  startOfMonth,
  startOfWeek,
  startOfYear,
  ZonedDateTime
} from '..';
import {isLocalTimeZoneOverridden} from '../src/queries';

describe('queries', function () {
  describe('isSameDay', function () {
    it('works with two dates in the same calendar', function () {
      expect(isSameDay(new CalendarDate(2020, 2, 3), new CalendarDate(2020, 2, 3))).toBe(true);
      expect(isSameDay(new CalendarDate(2019, 2, 3), new CalendarDate(2020, 2, 3))).toBe(false);
      expect(isSameDay(new CalendarDate(2020, 3, 3), new CalendarDate(2020, 2, 3))).toBe(false);
      expect(isSameDay(new CalendarDate(2020, 2, 4), new CalendarDate(2020, 2, 3))).toBe(false);
      expect(isSameDay(new CalendarDate('AD', 1, 1, 1), new CalendarDate('BC', 1, 1, 1))).toBe(
        false
      );
    });

    it('works with two dates in different calendars', function () {
      expect(
        isSameDay(
          new CalendarDate(2021, 4, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4)
        )
      ).toBe(true);
      expect(
        isSameDay(
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4),
          new CalendarDate(2021, 4, 16)
        )
      ).toBe(true);
      expect(
        isSameDay(
          new CalendarDate(2019, 4, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4)
        )
      ).toBe(false);
      expect(
        isSameDay(
          new CalendarDate(2021, 4, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1441, 9, 4)
        )
      ).toBe(false);
      expect(
        isSameDay(
          new CalendarDate(2021, 5, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4)
        )
      ).toBe(false);
      expect(
        isSameDay(
          new CalendarDate(2021, 4, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 10, 4)
        )
      ).toBe(false);
      expect(
        isSameDay(
          new CalendarDate(2021, 4, 17),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4)
        )
      ).toBe(false);
      expect(
        isSameDay(
          new CalendarDate(2021, 4, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 3)
        )
      ).toBe(false);
    });

    it('works in Persian calendar', function () {
      const persian = new CalendarDate(new PersianCalendar(), 1401, 12, 8);
      const gregorian = new CalendarDate(2023, 2, 27);
      expect(isSameDay(gregorian, persian)).toBe(true);
      expect(isSameDay(persian, gregorian)).toBe(true);
    });
  });

  describe('isSameMonth', function () {
    it('works with two dates in the same calendar', function () {
      expect(isSameMonth(new CalendarDate(2020, 2, 3), new CalendarDate(2020, 2, 3))).toBe(true);
      expect(isSameMonth(new CalendarDate(2019, 2, 3), new CalendarDate(2020, 2, 3))).toBe(false);
      expect(isSameMonth(new CalendarDate(2020, 3, 3), new CalendarDate(2020, 2, 3))).toBe(false);
      expect(isSameMonth(new CalendarDate(2020, 2, 4), new CalendarDate(2020, 2, 3))).toBe(true);
    });

    it('works with two dates in different calendars', function () {
      expect(
        isSameMonth(
          new CalendarDate(2021, 4, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4)
        )
      ).toBe(true);
      expect(
        isSameMonth(
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4),
          new CalendarDate(2021, 4, 16)
        )
      ).toBe(true);
      expect(
        isSameMonth(
          new CalendarDate(2019, 4, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4)
        )
      ).toBe(false);
      expect(
        isSameMonth(
          new CalendarDate(2021, 4, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1441, 9, 4)
        )
      ).toBe(false);
      expect(
        isSameMonth(
          new CalendarDate(2021, 5, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4)
        )
      ).toBe(false);
      expect(
        isSameMonth(
          new CalendarDate(2021, 4, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 10, 4)
        )
      ).toBe(false);
      expect(
        isSameMonth(
          new CalendarDate(2021, 4, 17),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4)
        )
      ).toBe(true);
      expect(
        isSameMonth(
          new CalendarDate(2021, 4, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 3)
        )
      ).toBe(true);
    });

    it('works with months that span different eras', function () {
      expect(
        isSameMonth(
          new CalendarDate(new JapaneseCalendar(), 'showa', 64, 1, 3),
          new CalendarDate(new JapaneseCalendar(), 'heisei', 1, 1, 10)
        )
      ).toBe(true);
      expect(
        isSameMonth(
          new CalendarDate(new JapaneseCalendar(), 'showa', 64, 1, 3),
          new CalendarDate(1989, 1, 10)
        )
      ).toBe(true);
    });
  });

  describe('isSameYear', function () {
    it('works with two dates in the same calendar', function () {
      expect(isSameYear(new CalendarDate(2020, 2, 3), new CalendarDate(2020, 2, 3))).toBe(true);
      expect(isSameYear(new CalendarDate(2019, 2, 3), new CalendarDate(2020, 2, 3))).toBe(false);
      expect(isSameYear(new CalendarDate(2020, 3, 3), new CalendarDate(2020, 2, 3))).toBe(true);
      expect(isSameYear(new CalendarDate(2020, 2, 4), new CalendarDate(2020, 2, 3))).toBe(true);
    });

    it('works with two dates in different calendars', function () {
      expect(
        isSameYear(
          new CalendarDate(2021, 4, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4)
        )
      ).toBe(true);
      expect(
        isSameYear(
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4),
          new CalendarDate(2021, 4, 16)
        )
      ).toBe(true);
      expect(
        isSameYear(
          new CalendarDate(2019, 4, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4)
        )
      ).toBe(false);
      expect(
        isSameYear(
          new CalendarDate(2021, 4, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1441, 9, 4)
        )
      ).toBe(false);
      expect(
        isSameYear(
          new CalendarDate(2021, 5, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4)
        )
      ).toBe(true);
      expect(
        isSameYear(
          new CalendarDate(2021, 4, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 10, 4)
        )
      ).toBe(true);
      expect(
        isSameYear(
          new CalendarDate(2021, 4, 17),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4)
        )
      ).toBe(true);
      expect(
        isSameYear(
          new CalendarDate(2021, 4, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 3)
        )
      ).toBe(true);
    });

    it('works with months that span different eras', function () {
      expect(
        isSameYear(
          new CalendarDate(new JapaneseCalendar(), 'showa', 64, 1, 3),
          new CalendarDate(new JapaneseCalendar(), 'heisei', 1, 1, 10)
        )
      ).toBe(true);
      expect(
        isSameYear(
          new CalendarDate(new JapaneseCalendar(), 'showa', 64, 1, 3),
          new CalendarDate(1989, 1, 10)
        )
      ).toBe(true);
    });
  });

  describe('isEqualDay', function () {
    it('works with two dates in the same calendar', function () {
      expect(isEqualDay(new CalendarDate(2020, 2, 3), new CalendarDate(2020, 2, 3))).toBe(true);
      expect(isEqualDay(new CalendarDate(2019, 2, 3), new CalendarDate(2020, 2, 3))).toBe(false);
      expect(isEqualDay(new CalendarDate(2020, 3, 3), new CalendarDate(2020, 2, 3))).toBe(false);
      expect(isEqualDay(new CalendarDate(2020, 2, 4), new CalendarDate(2020, 2, 3))).toBe(false);
    });

    it('does not work with two dates in different calendars', function () {
      expect(
        isEqualDay(
          new CalendarDate(2021, 4, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4)
        )
      ).toBe(false);
      expect(
        isEqualDay(
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4),
          new CalendarDate(2021, 4, 16)
        )
      ).toBe(false);
    });
  });

  describe('isEqualMonth', function () {
    it('works with two dates in the same calendar', function () {
      expect(isEqualMonth(new CalendarDate(2020, 2, 3), new CalendarDate(2020, 2, 3))).toBe(true);
      expect(isEqualMonth(new CalendarDate(2019, 2, 3), new CalendarDate(2020, 2, 3))).toBe(false);
      expect(isEqualMonth(new CalendarDate(2020, 3, 3), new CalendarDate(2020, 2, 3))).toBe(false);
      expect(isEqualMonth(new CalendarDate(2020, 2, 4), new CalendarDate(2020, 2, 3))).toBe(true);
    });

    it('does not work with two dates in different calendars', function () {
      expect(
        isEqualMonth(
          new CalendarDate(2021, 4, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4)
        )
      ).toBe(false);
      expect(
        isEqualMonth(
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4),
          new CalendarDate(2021, 4, 16)
        )
      ).toBe(false);
    });

    it('works with months that span different eras', function () {
      expect(
        isEqualMonth(
          new CalendarDate(new JapaneseCalendar(), 'showa', 64, 1, 3),
          new CalendarDate(new JapaneseCalendar(), 'heisei', 1, 1, 10)
        )
      ).toBe(true);
      expect(
        isEqualMonth(
          new CalendarDate(new JapaneseCalendar(), 'showa', 64, 1, 3),
          new CalendarDate(1989, 1, 10)
        )
      ).toBe(false);
    });
  });

  describe('isEqualYear', function () {
    it('works with two dates in the same calendar', function () {
      expect(isEqualYear(new CalendarDate(2020, 2, 3), new CalendarDate(2020, 2, 3))).toBe(true);
      expect(isEqualYear(new CalendarDate(2019, 2, 3), new CalendarDate(2020, 2, 3))).toBe(false);
      expect(isEqualYear(new CalendarDate(2020, 3, 3), new CalendarDate(2020, 2, 3))).toBe(true);
      expect(isEqualYear(new CalendarDate(2020, 2, 4), new CalendarDate(2020, 2, 3))).toBe(true);
    });

    it('does not work with two dates in different calendars', function () {
      expect(
        isEqualYear(
          new CalendarDate(2021, 4, 16),
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4)
        )
      ).toBe(false);
      expect(
        isEqualYear(
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4),
          new CalendarDate(2021, 4, 16)
        )
      ).toBe(false);
    });

    it('works with months that span different eras', function () {
      expect(
        isEqualYear(
          new CalendarDate(new JapaneseCalendar(), 'showa', 64, 1, 3),
          new CalendarDate(new JapaneseCalendar(), 'heisei', 1, 1, 10)
        )
      ).toBe(true);
      expect(
        isEqualYear(
          new CalendarDate(new JapaneseCalendar(), 'showa', 64, 1, 3),
          new CalendarDate(1989, 1, 10)
        )
      ).toBe(false);
    });
  });

  describe('startOfMonth', function () {
    it('moves the day to the first of the month', function () {
      expect(startOfMonth(new CalendarDate(2020, 2, 3))).toEqual(new CalendarDate(2020, 2, 1));
      expect(startOfMonth(new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4))).toEqual(
        new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 1)
      );
    });

    it('works in months that span eras', function () {
      expect(startOfMonth(new CalendarDate(new JapaneseCalendar(), 'showa', 64, 1, 3))).toEqual(
        new CalendarDate(new JapaneseCalendar(), 'showa', 64, 1, 1)
      );
      expect(startOfMonth(new CalendarDate(new JapaneseCalendar(), 'heisei', 1, 1, 10))).toEqual(
        new CalendarDate(new JapaneseCalendar(), 'showa', 64, 1, 1)
      );
    });

    it('works with zoned date times', function () {
      expect(
        startOfMonth(new ZonedDateTime(2021, 11, 10, 'America/Los_Angeles', -28800000, 1, 0, 0))
      ).toEqual(new ZonedDateTime(2021, 11, 1, 'America/Los_Angeles', -25200000, 1, 0, 0));
    });
  });

  describe('endOfMonth', function () {
    it('moves the day to the last day of the month', function () {
      expect(endOfMonth(new CalendarDate(2020, 2, 3))).toEqual(new CalendarDate(2020, 2, 29));
      expect(endOfMonth(new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4))).toEqual(
        new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 30)
      );
    });

    it('works in years that span eras', function () {
      expect(endOfMonth(new CalendarDate(new JapaneseCalendar(), 'showa', 64, 1, 3))).toEqual(
        new CalendarDate(new JapaneseCalendar(), 'heisei', 1, 1, 31)
      );
      expect(endOfMonth(new CalendarDate(new JapaneseCalendar(), 'heisei', 1, 1, 10))).toEqual(
        new CalendarDate(new JapaneseCalendar(), 'heisei', 1, 1, 31)
      );
    });

    it('works with zoned date times', function () {
      expect(
        endOfMonth(new ZonedDateTime(2021, 11, 5, 'America/Los_Angeles', -25200000, 1, 0, 0))
      ).toEqual(new ZonedDateTime(2021, 11, 30, 'America/Los_Angeles', -28800000, 1, 0, 0));
    });
  });

  describe('startOfYear', function () {
    it('moves the day to the first of the year', function () {
      expect(startOfYear(new CalendarDate(2020, 2, 3))).toEqual(new CalendarDate(2020, 1, 1));
    });

    it('works in years that span eras', function () {
      expect(startOfYear(new CalendarDate(new JapaneseCalendar(), 'showa', 64, 1, 3))).toEqual(
        new CalendarDate(new JapaneseCalendar(), 'showa', 64, 1, 1)
      );
      expect(startOfYear(new CalendarDate(new JapaneseCalendar(), 'heisei', 1, 5, 10))).toEqual(
        new CalendarDate(new JapaneseCalendar(), 'showa', 64, 1, 1)
      );
    });

    it('works with zoned date times', function () {
      expect(
        startOfYear(new ZonedDateTime(2021, 11, 5, 'America/Los_Angeles', -25200000, 1, 0, 0))
      ).toEqual(new ZonedDateTime(2021, 1, 1, 'America/Los_Angeles', -28800000, 1, 0, 0));
    });
  });

  describe('endOfYear', function () {
    it('moves the day to the last day of the year', function () {
      expect(endOfYear(new CalendarDate(2020, 2, 3))).toEqual(new CalendarDate(2020, 12, 31));
    });

    it('works in years that span eras', function () {
      expect(endOfYear(new CalendarDate(new JapaneseCalendar(), 'showa', 64, 1, 3))).toEqual(
        new CalendarDate(new JapaneseCalendar(), 'heisei', 1, 12, 31)
      );
      expect(endOfYear(new CalendarDate(new JapaneseCalendar(), 'heisei', 1, 5, 10))).toEqual(
        new CalendarDate(new JapaneseCalendar(), 'heisei', 1, 12, 31)
      );
    });

    it('works with zoned date times', function () {
      expect(
        endOfYear(new ZonedDateTime(2021, 11, 5, 'America/Los_Angeles', -25200000, 1, 0, 0))
      ).toEqual(new ZonedDateTime(2021, 12, 31, 'America/Los_Angeles', -28800000, 1, 0, 0));
    });
  });

  describe('getDayOfWeek', function () {
    it('should return the day of week in en-US', function () {
      expect(getDayOfWeek(new CalendarDate(2021, 8, 4), 'en-US')).toBe(3);
    });

    it('should return the day of week in fr-CA', function () {
      expect(getDayOfWeek(new CalendarDate(2021, 8, 4), 'fr-CA')).toBe(3);
    });

    it('should return the day of week in fr-FR', function () {
      expect(getDayOfWeek(new CalendarDate(2021, 8, 4), 'fr-FR')).toBe(2);
    });

    it('should return the day of week in fr', function () {
      expect(getDayOfWeek(new CalendarDate(2021, 8, 4), 'fr')).toBe(2);
    });

    it('should return the day of the week with a custom firstDayOfWeek', function () {
      expect(getDayOfWeek(new CalendarDate(2021, 8, 4), 'en-US', 'mon')).toBe(2);
      expect(getDayOfWeek(new CalendarDate(2021, 8, 4), 'en-US', 'tue')).toBe(1);
      expect(getDayOfWeek(new CalendarDate(2021, 8, 4), 'fr-FR', 'mon')).toBe(2);
      expect(getDayOfWeek(new CalendarDate(2021, 8, 4), 'fr-FR', 'tue')).toBe(1);
    });
  });

  describe('isWeekend', function () {
    // Monday, December 14, 2026 to Sunday, December 20, 2026.
    let week = [14, 15, 16, 17, 18, 19, 20].map(day => new CalendarDate(2026, 12, day));
    let weekendDays = locale => week.filter(date => isWeekend(date, locale)).map(date => date.day);

    it('should treat Saturday and Sunday as the weekend in the US', function () {
      expect(weekendDays('en-US')).toEqual([19, 20]);
    });

    it('should treat Saturday and Sunday as the weekend in the UAE', function () {
      expect(weekendDays('ar-AE')).toEqual([19, 20]);
      expect(weekendDays('en-AE')).toEqual([19, 20]);
      expect(isWeekday(new CalendarDate(2026, 12, 18), 'ar-AE')).toBe(true);
    });

    it('should treat Friday and Saturday as the weekend in Saudi Arabia', function () {
      expect(weekendDays('ar-SA')).toEqual([18, 19]);
    });

    it('should use the weekend from Intl.Locale getWeekInfo when it is supported', function () {
      let getWeekInfo = jest
        .spyOn(Intl.Locale.prototype, 'getWeekInfo')
        .mockReturnValue({weekend: [7]});
      try {
        expect(weekendDays('de-DE')).toEqual([20]);
        expect(getWeekInfo).toHaveBeenCalledTimes(1);
      } finally {
        getWeekInfo.mockRestore();
      }
    });

    it('should fall back to its own data when getWeekInfo is not supported', function () {
      let getWeekInfo = Intl.Locale.prototype.getWeekInfo;
      delete Intl.Locale.prototype.getWeekInfo;
      try {
        expect(weekendDays('fr-CA')).toEqual([19, 20]);
        expect(weekendDays('hi-AE')).toEqual([19, 20]);
        expect(weekendDays('ar-KW')).toEqual([18, 19]);
        expect(weekendDays('hi-IN')).toEqual([20]);
        expect(weekendDays('en-UG')).toEqual([20]);
      } finally {
        Intl.Locale.prototype.getWeekInfo = getWeekInfo;
      }
    });
  });

  describe('startOfWeek', function () {
    it('should return the start of week in en-US', function () {
      expect(startOfWeek(new CalendarDate(2021, 8, 4), 'en-US')).toEqual(
        new CalendarDate(2021, 8, 1)
      );
    });

    it('should return the start of week in fr-FR', function () {
      expect(startOfWeek(new CalendarDate(2021, 8, 4), 'fr-FR')).toEqual(
        new CalendarDate(2021, 8, 2)
      );
    });

    it('should return the start of the week with a custom firstDayOfWeek', function () {
      expect(startOfWeek(new CalendarDate(2021, 8, 4), 'en-US', 'mon')).toEqual(
        new CalendarDate(2021, 8, 2)
      );
      expect(startOfWeek(new CalendarDate(2021, 8, 4), 'en-US', 'tue')).toEqual(
        new CalendarDate(2021, 8, 3)
      );
      expect(startOfWeek(new CalendarDate(2021, 8, 4), 'fr-FR', 'sun')).toEqual(
        new CalendarDate(2021, 8, 1)
      );
      expect(startOfWeek(new CalendarDate(2021, 8, 4), 'en-US', 'thu')).toEqual(
        new CalendarDate(2021, 7, 29)
      );
    });

    it('should return the start of the week in en-US-u-ca-iso8601', function () {
      // start of week is monday
      expect(startOfWeek(new CalendarDate(2021, 8, 4), 'en-US-u-ca-iso8601')).toEqual(
        new CalendarDate(2021, 8, 2)
      );
      expect(startOfWeek(new CalendarDate(2021, 8, 4), 'fr-FR-u-ca-iso8601')).toEqual(
        new CalendarDate(2021, 8, 2)
      );

      // override first day of week
      expect(startOfWeek(new CalendarDate(2021, 8, 4), 'en-US-u-ca-iso8601-fw-tue')).toEqual(
        new CalendarDate(2021, 8, 3)
      );

      // override applied if extension appears in the middle of other extensions
      expect(startOfWeek(new CalendarDate(2021, 8, 4), 'en-US-u-nu-thai-ca-iso8601')).toEqual(
        new CalendarDate(2021, 8, 2)
      );
      expect(
        startOfWeek(new CalendarDate(2021, 8, 4), 'en-US-u-nu-thai-ca-iso8601-fw-tue')
      ).toEqual(new CalendarDate(2021, 8, 3));
      expect(
        startOfWeek(new CalendarDate(2021, 8, 4), 'en-US-u-ca-iso8601-fw-tue-nu-thai')
      ).toEqual(new CalendarDate(2021, 8, 3));
    });
  });

  describe('endOfWeek', function () {
    it('should return the end of week in en-US', function () {
      expect(endOfWeek(new CalendarDate(2021, 8, 4), 'en-US')).toEqual(
        new CalendarDate(2021, 8, 7)
      );
    });

    it('should return the end of week in fr-FR', function () {
      expect(endOfWeek(new CalendarDate(2021, 8, 4), 'fr-FR')).toEqual(
        new CalendarDate(2021, 8, 8)
      );
    });

    it('should return the end of the week with a custom firstDayOfWeek', function () {
      expect(endOfWeek(new CalendarDate(2021, 8, 4), 'en-US', 'mon')).toEqual(
        new CalendarDate(2021, 8, 8)
      );
      expect(endOfWeek(new CalendarDate(2021, 8, 4), 'en-US', 'tue')).toEqual(
        new CalendarDate(2021, 8, 9)
      );
      expect(endOfWeek(new CalendarDate(2021, 8, 4), 'fr-FR', 'sun')).toEqual(
        new CalendarDate(2021, 8, 7)
      );
    });
  });

  describe('getWeeksInMonth', function () {
    it('should work for months starting at the beginning of the week', function () {
      expect(getWeeksInMonth(new CalendarDate(2021, 8, 4), 'en-US')).toBe(5);
    });

    it('should work for months starting at the end of the week', function () {
      expect(getWeeksInMonth(new CalendarDate(2021, 10, 4), 'en-US')).toBe(6);
    });

    it('should work for other calendars', function () {
      expect(getWeeksInMonth(new CalendarDate(new EthiopicCalendar(), 2013, 13, 4), 'en-US')).toBe(
        1
      );
    });

    it('should support custom firstDayOfWeek', function () {
      expect(getWeeksInMonth(new CalendarDate(2021, 8, 4), 'en-US', 'sun')).toBe(5);
      expect(getWeeksInMonth(new CalendarDate(2021, 8, 4), 'en-US', 'mon')).toBe(6);
      expect(getWeeksInMonth(new CalendarDate(2021, 10, 4), 'en-US', 'sun')).toBe(6);
      expect(getWeeksInMonth(new CalendarDate(2021, 10, 4), 'en-US', 'mon')).toBe(5);
    });
  });

  describe('getMinimumMonthInYear', function () {
    it('returns the minimum month of the year', function () {
      expect(getMinimumMonthInYear(new CalendarDate(2020, 2, 3))).toBe(1);
    });
  });

  describe('getMinimumDayInMonth', function () {
    it('returns the minimum day in a month', function () {
      expect(getMinimumDayInMonth(new CalendarDate(2020, 2, 3))).toBe(1);
    });
  });

  describe('minDate', function () {
    it('should return the minimum date', function () {
      expect(minDate(new CalendarDate(2020, 2, 3), new CalendarDate(2020, 5, 3))).toEqual(
        new CalendarDate(2020, 2, 3)
      );
      expect(minDate(new CalendarDate(2020, 5, 3), new CalendarDate(2020, 2, 3))).toEqual(
        new CalendarDate(2020, 2, 3)
      );
    });
  });

  describe('maxDate', function () {
    it('should return the maximum date', function () {
      expect(maxDate(new CalendarDate(2020, 2, 3), new CalendarDate(2020, 5, 3))).toEqual(
        new CalendarDate(2020, 5, 3)
      );
      expect(maxDate(new CalendarDate(2020, 5, 3), new CalendarDate(2020, 2, 3))).toEqual(
        new CalendarDate(2020, 5, 3)
      );
    });
  });

  describe('compare', function () {
    it('works with dates in different eras', function () {
      let a = new CalendarDate('BC', 1, 1, 1);
      let b = new CalendarDate('AD', 1, 1, 1);
      expect(a.compare(b)).toBeLessThan(0);
      expect(b.compare(a)).toBeGreaterThan(0);
    });
  });

  describe('getLocalTimeZone', function () {
    it('gets local time zone', function () {
      const systemTimeZone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
      expect(getLocalTimeZone()).toBe(systemTimeZone);
      setLocalTimeZone('America/Denver');
      expect(getLocalTimeZone()).toBe('America/Denver');
      resetLocalTimeZone();
      expect(getLocalTimeZone()).toBe(systemTimeZone);
    });
  });

  describe('isLocalTimeZoneOverridden', function () {
    afterEach(() => {
      resetLocalTimeZone();
    });

    it('returns false by default', function () {
      expect(isLocalTimeZoneOverridden()).toBe(false);
    });

    it('returns true after setLocalTimeZone', function () {
      setLocalTimeZone('America/Denver');
      expect(isLocalTimeZoneOverridden()).toBe(true);
    });

    it('returns false after resetLocalTimeZone', function () {
      setLocalTimeZone('America/Denver');
      expect(isLocalTimeZoneOverridden()).toBe(true);
      resetLocalTimeZone();
      expect(isLocalTimeZoneOverridden()).toBe(false);
    });
  });
});
