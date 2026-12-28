/*
 * Copyright 2020 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the 'License');
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an 'AS IS' BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {
  BuddhistCalendar,
  CalendarDate,
  CalendarDateTime,
  CopticCalendar,
  EthiopicAmeteAlemCalendar,
  EthiopicCalendar,
  GregorianCalendar,
  HebrewCalendar,
  IndianCalendar,
  IslamicCivilCalendar,
  IslamicTabularCalendar,
  IslamicUmalquraCalendar,
  JapaneseCalendar,
  PersianCalendar,
  resetLocalTimeZone,
  setLocalTimeZone,
  TaiwanCalendar,
  Time,
  toCalendar,
  toCalendarDate,
  toCalendarDateTime,
  toTime,
  ZonedDateTime
} from '..';
import {Custom454Calendar} from './customCalendarImpl';
import {
  fromAbsolute,
  getTimeZoneOffset,
  possibleAbsolutes,
  toAbsolute,
  toDate
} from '../src/conversion';

describe('CalendarDate conversion', function () {
  describe('toAbsolute', function () {
    it('should handle a normal date', function () {
      let date = new CalendarDateTime(2020, 2, 3, 2);
      expect(toAbsolute(date, 'America/Los_Angeles')).toBe(new Date('2020-02-03T10:00Z').getTime());
    });

    it('should handle daylight saving time start', function () {
      let date = new CalendarDateTime(2020, 3, 8, 2);
      expect(toAbsolute(date, 'America/Los_Angeles')).toBe(new Date('2020-03-08T10:00Z').getTime());
    });

    it('should handle daylight saving time start with disambiguation = earlier', function () {
      let date = new CalendarDateTime(2020, 3, 8, 2);
      expect(toAbsolute(date, 'America/Los_Angeles', 'earlier')).toBe(
        new Date('2020-03-08T09:00Z').getTime()
      );
    });

    it('should throw with daylight saving time start if disambiguation = reject', function () {
      let date = new CalendarDateTime(2020, 3, 8, 2);
      expect(() => {
        toAbsolute(date, 'America/Los_Angeles', 'reject');
      }).toThrow('No such absolute time found');
    });

    it('should handle daylight saving time end', function () {
      let date = new CalendarDateTime(2020, 11, 1, 1);
      expect(toAbsolute(date, 'America/Los_Angeles')).toBe(
        new Date('2020-11-01T08:00:00.000Z').getTime()
      );
    });

    it('should handle daylight saving time end with disambiguation = later', function () {
      let date = new CalendarDateTime(2020, 11, 1, 1);
      expect(toAbsolute(date, 'America/Los_Angeles', 'later')).toBe(
        new Date('2020-11-01T09:00:00.000Z').getTime()
      );
    });

    it('should throw with daylight saving time end if disambiguation = reject', function () {
      let date = new CalendarDateTime(2020, 11, 1, 1);
      expect(() => {
        toAbsolute(date, 'America/Los_Angeles', 'reject');
      }).toThrow('Multiple possible absolute times found');
    });

    it('should support passing a CalendarDate without a time', function () {
      let date = new CalendarDate(2020, 2, 3);
      expect(toAbsolute(date, 'America/Los_Angeles')).toBe(new Date('2020-02-03T08:00Z').getTime());
    });

    it('should support BC dates', function () {
      let date = new CalendarDateTime('BC', 2, 1, 1);
      expect(toAbsolute(date, 'UTC')).toEqual(new Date('-000001-01-01T00:00Z').getTime());
    });
  });

  describe('toDate', function () {
    it('should handle a normal date', function () {
      let date = new CalendarDateTime(2020, 2, 3, 2);
      expect(toDate(date, 'America/Los_Angeles')).toEqual(new Date('2020-02-03T10:00Z'));
    });

    it('should handle daylight saving time start', function () {
      let date = new CalendarDateTime(2020, 3, 8, 2);
      expect(toDate(date, 'America/Los_Angeles')).toEqual(new Date('2020-03-08T10:00Z'));
    });

    it('should handle daylight saving time start with disambiguation = earlier', function () {
      let date = new CalendarDateTime(2020, 3, 8, 2);
      expect(toDate(date, 'America/Los_Angeles', 'earlier')).toEqual(new Date('2020-03-08T09:00Z'));
    });

    it('should throw with daylight saving time start if disambiguation = reject', function () {
      let date = new CalendarDateTime(2020, 3, 8, 2);
      expect(() => {
        toDate(date, 'America/Los_Angeles', 'reject');
      }).toThrow('No such absolute time found');
    });

    it('should handle daylight saving time end', function () {
      let date = new CalendarDateTime(2020, 11, 1, 1);
      expect(toDate(date, 'America/Los_Angeles')).toEqual(new Date('2020-11-01T08:00:00.000Z'));
    });

    it('should handle daylight saving time end with disambiguation = later', function () {
      let date = new CalendarDateTime(2020, 11, 1, 1);
      expect(toDate(date, 'America/Los_Angeles', 'later')).toEqual(
        new Date('2020-11-01T09:00:00.000Z')
      );
    });

    it('should throw with daylight saving time end if disambiguation = reject', function () {
      let date = new CalendarDateTime(2020, 11, 1, 1);
      expect(() => {
        toDate(date, 'America/Los_Angeles', 'reject');
      }).toThrow('Multiple possible absolute times found');
    });

    it('should support passing a CalendarDate without a time', function () {
      let date = new CalendarDate(2020, 2, 3);
      expect(toDate(date, 'America/Los_Angeles')).toEqual(new Date('2020-02-03T08:00Z'));
    });

    it('should support BC dates', function () {
      let date = new CalendarDateTime('BC', 2, 1, 1);
      expect(toDate(date, 'UTC')).toEqual(new Date('-000001-01-01T00:00Z'));
    });
  });

  describe('possibleAbsolutes', function () {
    it('should handle a normal date', function () {
      let date = new CalendarDateTime(2020, 2, 3, 2);
      expect(possibleAbsolutes(date, 'America/Los_Angeles')).toEqual([
        new Date('2020-02-03T10:00Z').getTime()
      ]);
    });

    it('should handle daylight saving time start', function () {
      let date = new CalendarDateTime(2020, 3, 8, 2);
      expect(possibleAbsolutes(date, 'America/Los_Angeles')).toEqual([]);
    });

    it('should handle daylight saving time end', function () {
      let date = new CalendarDateTime(2020, 11, 1, 1);
      expect(possibleAbsolutes(date, 'America/Los_Angeles')).toEqual([
        new Date('2020-11-01T08:00:00.000Z').getTime(),
        new Date('2020-11-01T09:00:00.000Z').getTime()
      ]);
    });
  });

  describe('fromAbsolute', function () {
    it('should convert a date from absolute using a timezone', function () {
      let date = fromAbsolute(new Date('2020-02-03T10:00Z').getTime(), 'America/Los_Angeles');
      expect(date).toEqual(new ZonedDateTime(2020, 2, 3, 'America/Los_Angeles', -28800000, 2));

      date = fromAbsolute(new Date('2020-02-03T10:00Z').getTime(), 'America/New_York');
      expect(date).toEqual(new ZonedDateTime(2020, 2, 3, 'America/New_York', -18000000, 5));
    });

    it('should convert a date from absolute in the BC era', function () {
      let date = fromAbsolute(new Date('0000-01-01T00:00:00.000Z').getTime(), 'UTC');
      expect(date).toEqual(new ZonedDateTime('BC', 1, 1, 1, 'UTC', 0, 0, 0, 0));
      date = fromAbsolute(new Date('0001-01-01T00:00:00.000Z').getTime(), 'UTC');
      expect(date).toEqual(new ZonedDateTime('AD', 1, 1, 1, 'UTC', 0, 0, 0, 0));
      date = fromAbsolute(new Date('-000001-01-01T00:00:00.000Z').getTime(), 'UTC');
      expect(date).toEqual(new ZonedDateTime('BC', 2, 1, 1, 'UTC', 0, 0, 0, 0));
      date = fromAbsolute(new Date('-000009-01-01T00:00:00.000Z').getTime(), 'UTC');
      expect(date).toEqual(new ZonedDateTime('BC', 10, 1, 1, 'UTC', 0, 0, 0, 0));
    });
  });

  describe('fromJulianDay', function () {
    it('round trips every day of the years around 1 BC', function () {
      let calendar = new GregorianCalendar();
      let start = calendar.toJulianDay(new CalendarDate('BC', 10, 1, 1));
      let end = calendar.toJulianDay(new CalendarDate(10, 12, 31));
      let prev = null;
      for (let jd = start; jd <= end; jd++) {
        let date = calendar.fromJulianDay(jd);
        expect(calendar.toJulianDay(date)).toBe(jd);
        if (prev) {
          expect(date.compare(prev)).toBe(1);
        }
        prev = date;
      }
    });

    it('round trips every day of persian years 1400 to 3000', function () {
      let calendar = new PersianCalendar();
      let mismatch = null;
      let prevJd = null;
      for (let year = 1400; year <= 3000 && !mismatch; year++) {
        for (let month = 1; month <= 12 && !mismatch; month++) {
          let daysInMonth = calendar.getDaysInMonth(new CalendarDate(calendar, year, month, 1));
          for (let day = 1; day <= daysInMonth; day++) {
            let jd = calendar.toJulianDay(new CalendarDate(calendar, year, month, day));
            let date = calendar.fromJulianDay(jd);
            if (prevJd !== null && jd !== prevJd + 1) {
              mismatch = `${year}-${month}-${day} is not the day after the previous date`;
              break;
            }
            if (date.year !== year || date.month !== month || date.day !== day) {
              mismatch = `${year}-${month}-${day} became ${date.year}-${date.month}-${date.day}`;
              break;
            }
            prevJd = jd;
          }
        }
      }
      expect(mismatch).toBeNull();
    });

    it('returns February 29 in BC leap years', function () {
      let calendar = new GregorianCalendar();
      let jd = calendar.toJulianDay(new CalendarDate('BC', 1, 2, 28)) + 1;
      let date = calendar.fromJulianDay(jd);
      expect([date.era, date.year, date.month, date.day]).toEqual(['BC', 1, 2, 29]);
    });
  });

  describe('getDaysInYear', function () {
    it('uses the gregorian year for calendars based on it', function () {
      let calendars = [
        new GregorianCalendar(),
        new BuddhistCalendar(),
        new TaiwanCalendar(),
        new JapaneseCalendar()
      ];
      let years = [
        [2024, 366],
        [2023, 365],
        [2000, 366],
        [1900, 365]
      ];
      for (let calendar of calendars) {
        for (let [year, days] of years) {
          let date = toCalendar(new CalendarDate(year, 6, 1), calendar);
          expect(calendar.getDaysInYear(date)).toBe(days);
        }
      }
    });

    it('handles BC years', function () {
      let calendar = new GregorianCalendar();
      expect(calendar.getDaysInYear(new CalendarDate('BC', 1, 1, 1))).toBe(366);
      expect(calendar.getDaysInYear(new CalendarDate('BC', 4, 1, 1))).toBe(365);
      expect(calendar.getDaysInYear(new CalendarDate('BC', 5, 1, 1))).toBe(366);
      expect(calendar.getDaysInMonth(new CalendarDate('BC', 1, 2, 1))).toBe(29);
      expect(calendar.getDaysInMonth(new CalendarDate('BC', 4, 2, 1))).toBe(28);
    });
  });

  describe('toCalendar', function () {
    it('should support converting a CalendarDateTime between calendars', function () {
      let date = new CalendarDateTime(new JapaneseCalendar(), 'heisei', 31, 4, 30, 8, 20, 30, 80);
      expect(toCalendar(date, new GregorianCalendar())).toEqual(
        new CalendarDateTime(2019, 4, 30, 8, 20, 30, 80)
      );
    });

    it('should round trip to the same date in gregorian', function () {
      let date = new CalendarDate(2020, 9, 1);
      expect(date.calendar.fromJulianDay(date.calendar.toJulianDay(date))).toEqual(
        new CalendarDate(2020, 9, 1)
      );
    });

    describe('japanese', function () {
      it('japanese to gregorian', function () {
        let date = new CalendarDate(new JapaneseCalendar(), 'heisei', 31, 4, 30);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2019, 4, 30));

        date = new CalendarDate(new JapaneseCalendar(), 'reiwa', 2, 4, 30);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2020, 4, 30));
      });

      it('gregorian to japanese', function () {
        let date = new CalendarDate(2019, 4, 30);
        expect(toCalendar(date, new JapaneseCalendar())).toEqual(
          new CalendarDate(new JapaneseCalendar(), 'heisei', 31, 4, 30)
        );

        date = new CalendarDate(2020, 4, 30);
        expect(toCalendar(date, new JapaneseCalendar())).toEqual(
          new CalendarDate(new JapaneseCalendar(), 'reiwa', 2, 4, 30)
        );
      });

      it('returns the correct number of days for leap and non-leap years', function () {
        let date = new CalendarDate(new JapaneseCalendar(), 'reiwa', 4, 2, 5);
        expect(date.calendar.getDaysInMonth(date)).toBe(28);

        date = new CalendarDate(new JapaneseCalendar(), 'reiwa', 2, 2, 5);
        expect(date.calendar.getDaysInMonth(date)).toBe(29);
      });

      it('starts the meiji era on 1868-10-23', function () {
        let date = new CalendarDate(1868, 10, 23);
        expect(toCalendar(date, new JapaneseCalendar())).toEqual(
          new CalendarDate(new JapaneseCalendar(), 'meiji', 1, 10, 23)
        );

        let meiji = new CalendarDate(new JapaneseCalendar(), 'meiji', 1, 10, 23);
        expect(toCalendar(meiji, new GregorianCalendar())).toEqual(new CalendarDate(1868, 10, 23));
      });

      it('constrains dates outside supported eras', function () {
        let date = new CalendarDate(1700, 4, 30);
        expect(toCalendar(date, new JapaneseCalendar())).toEqual(
          new CalendarDate(new JapaneseCalendar(), 'meiji', 1, 10, 30)
        );
      });
    });

    describe('taiwan', function () {
      it('taiwan to gregorian', function () {
        let date = new CalendarDate(new TaiwanCalendar(), 'minguo', 109, 2, 3);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2020, 2, 3));
      });

      it('gregorian to taiwan', function () {
        let date = new CalendarDate(2020, 2, 3);
        expect(toCalendar(date, new TaiwanCalendar())).toEqual(
          new CalendarDate(new TaiwanCalendar(), 'minguo', 109, 2, 3)
        );
      });

      it('taiwan to gregorian at era boundaries', function () {
        let date = new CalendarDate(new TaiwanCalendar(), 'minguo', 1, 1, 1);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(1912, 1, 1));

        date = new CalendarDate(new TaiwanCalendar(), 'before_minguo', 1, 1, 1);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(1911, 1, 1));
      });

      it('gregorian to taiwan at era boundaries', function () {
        let date = new CalendarDate(1912, 1, 1);
        expect(toCalendar(date, new TaiwanCalendar())).toEqual(
          new CalendarDate(new TaiwanCalendar(), 'minguo', 1, 1, 1)
        );

        date = new CalendarDate(1911, 1, 1);
        expect(toCalendar(date, new TaiwanCalendar())).toEqual(
          new CalendarDate(new TaiwanCalendar(), 'before_minguo', 1, 1, 1)
        );
      });

      it('handles BC dates', function () {
        let date = new CalendarDate('BC', 2, 1, 1);
        expect(toCalendar(date, new TaiwanCalendar())).toEqual(
          new CalendarDate(new TaiwanCalendar(), 'before_minguo', 1913, 1, 1)
        );

        date = new CalendarDate(new TaiwanCalendar(), 'before_minguo', 1913, 1, 1);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate('BC', 2, 1, 1));
      });
    });

    describe('buddhist', function () {
      it('buddhist to gregorian', function () {
        let date = new CalendarDate(new BuddhistCalendar(), 2563, 4, 30);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2020, 4, 30));
      });

      it('gregorian to buddhist', function () {
        let date = new CalendarDate(2020, 4, 30);
        expect(toCalendar(date, new BuddhistCalendar())).toEqual(
          new CalendarDate(new BuddhistCalendar(), 2563, 4, 30)
        );
      });

      it('handles BC dates', function () {
        let date = new CalendarDate('BC', 2, 1, 1);
        expect(toCalendar(date, new BuddhistCalendar())).toEqual(
          new CalendarDate(new BuddhistCalendar(), 542, 1, 1)
        );

        date = new CalendarDate(new BuddhistCalendar(), 542, 1, 1);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate('BC', 2, 1, 1));
      });
    });

    describe('indian', function () {
      it('indian to gregorian', function () {
        let date = new CalendarDate(new IndianCalendar(), 1941, 4, 30);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2019, 7, 21));

        date = new CalendarDate(new IndianCalendar(), 1941, 1, 1);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2019, 3, 22));

        date = new CalendarDate(new IndianCalendar(), 1941, 9, 1);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2019, 11, 22));
      });

      it('indian to gregorian in a leap year', function () {
        let date = new CalendarDate(new IndianCalendar(), 1942, 4, 30);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2020, 7, 21));

        date = new CalendarDate(new IndianCalendar(), 1942, 1, 1);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2020, 3, 21));

        date = new CalendarDate(new IndianCalendar(), 1942, 9, 1);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2020, 11, 22));
      });

      it('gregorian to indian', function () {
        let date = new CalendarDate(2019, 7, 21);
        expect(toCalendar(date, new IndianCalendar())).toEqual(
          new CalendarDate(new IndianCalendar(), 1941, 4, 30)
        );

        date = new CalendarDate(2019, 1, 22);
        expect(toCalendar(date, new IndianCalendar())).toEqual(
          new CalendarDate(new IndianCalendar(), 1940, 11, 2)
        );

        date = new CalendarDate(2019, 3, 22);
        expect(toCalendar(date, new IndianCalendar())).toEqual(
          new CalendarDate(new IndianCalendar(), 1941, 1, 1)
        );

        date = new CalendarDate(2019, 11, 22);
        expect(toCalendar(date, new IndianCalendar())).toEqual(
          new CalendarDate(new IndianCalendar(), 1941, 9, 1)
        );
      });

      it('gregorian to indian in a leap year', function () {
        let date = new CalendarDate(2020, 7, 21);
        expect(toCalendar(date, new IndianCalendar())).toEqual(
          new CalendarDate(new IndianCalendar(), 1942, 4, 30)
        );

        date = new CalendarDate(2021, 1, 22);
        expect(toCalendar(date, new IndianCalendar())).toEqual(
          new CalendarDate(new IndianCalendar(), 1942, 11, 2)
        );

        date = new CalendarDate(2020, 3, 21);
        expect(toCalendar(date, new IndianCalendar())).toEqual(
          new CalendarDate(new IndianCalendar(), 1942, 1, 1)
        );

        date = new CalendarDate(2020, 11, 22);
        expect(toCalendar(date, new IndianCalendar())).toEqual(
          new CalendarDate(new IndianCalendar(), 1942, 9, 1)
        );
      });
    });

    describe('islamic-civil', function () {
      it('islamic-civil to gregorian', function () {
        let date = new CalendarDate(new IslamicCivilCalendar(), 1442, 2, 4);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2020, 9, 22));
      });

      it('gregorian to islamic-civil', function () {
        let date = new CalendarDate(2020, 9, 22);
        expect(toCalendar(date, new IslamicCivilCalendar())).toEqual(
          new CalendarDate(new IslamicCivilCalendar(), 1442, 2, 4)
        );
      });
    });

    describe('islamic-tbla', function () {
      it('islamic-tbla to gregorian', function () {
        let date = new CalendarDate(new IslamicTabularCalendar(), 1442, 2, 4);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2020, 9, 21));
      });

      it('gregorian to islamic-tbla', function () {
        let date = new CalendarDate(2020, 9, 21);
        expect(toCalendar(date, new IslamicTabularCalendar())).toEqual(
          new CalendarDate(new IslamicTabularCalendar(), 1442, 2, 4)
        );
      });
    });

    describe('islamic-umalqura', function () {
      it('islamic-umalqura to gregorian', function () {
        let date = new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2021, 4, 16));

        date = new CalendarDate(new IslamicUmalquraCalendar(), 1600, 9, 4);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2174, 8, 2));

        date = new CalendarDate(new IslamicUmalquraCalendar(), 1601, 9, 4);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2175, 7, 23));

        date = new CalendarDate(new IslamicUmalquraCalendar(), 1200, 9, 4);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(1786, 7, 1));
      });

      it('gregorian to islamic-umalqura', function () {
        let date = new CalendarDate(2021, 4, 16);
        expect(toCalendar(date, new IslamicUmalquraCalendar())).toEqual(
          new CalendarDate(new IslamicUmalquraCalendar(), 1442, 9, 4)
        );

        date = new CalendarDate(2174, 8, 2);
        expect(toCalendar(date, new IslamicUmalquraCalendar())).toEqual(
          new CalendarDate(new IslamicUmalquraCalendar(), 1600, 9, 4)
        );

        date = new CalendarDate(2175, 7, 23);
        expect(toCalendar(date, new IslamicUmalquraCalendar())).toEqual(
          new CalendarDate(new IslamicUmalquraCalendar(), 1601, 9, 4)
        );

        date = new CalendarDate(1786, 7, 1);
        expect(toCalendar(date, new IslamicUmalquraCalendar())).toEqual(
          new CalendarDate(new IslamicUmalquraCalendar(), 1200, 9, 4)
        );
      });

      it('handles the last year of the umalqura table', function () {
        let umalqura = new IslamicUmalquraCalendar();
        let pairs = [
          [new CalendarDate(2173, 12, 7), new CalendarDate(umalqura, 1600, 1, 1)],
          [new CalendarDate(2173, 12, 8), new CalendarDate(umalqura, 1600, 1, 2)],
          [new CalendarDate(2174, 1, 5), new CalendarDate(umalqura, 1600, 2, 1)],
          [new CalendarDate(2174, 11, 25), new CalendarDate(umalqura, 1600, 12, 30)],
          [new CalendarDate(2174, 11, 26), new CalendarDate(umalqura, 1601, 1, 1)]
        ];
        for (let [gregorian, islamic] of pairs) {
          expect(toCalendar(gregorian, umalqura)).toEqual(islamic);
          expect(toCalendar(islamic, new GregorianCalendar())).toEqual(gregorian);
        }

        expect(umalqura.getDaysInYear(new CalendarDate(umalqura, 1600, 1, 1))).toBe(354);
      });
    });

    describe('persian', function () {
      it('persian to gregorian', function () {
        let date = new CalendarDate(new PersianCalendar(), 1399, 6, 12);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2020, 9, 2));
      });

      it('persian to gregorian for months greater than 6', function () {
        let date = new CalendarDate(new PersianCalendar(), 1403, 12, 1);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2025, 2, 19));
      });

      it('gregorian to persian', function () {
        let date = new CalendarDate(2020, 9, 2);
        expect(toCalendar(date, new PersianCalendar())).toEqual(
          new CalendarDate(new PersianCalendar(), 1399, 6, 12)
        );
      });

      it('gregorian to persian for months lower than 6', function () {
        let date = new CalendarDate(2025, 3, 21);
        expect(toCalendar(date, new PersianCalendar())).toEqual(
          new CalendarDate(new PersianCalendar(), 1404, 1, 1)
        );
      });

      it('persian to gregorian in leap years', function () {
        let date = new CalendarDate(new PersianCalendar(), 1403, 12, 30);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2025, 3, 20));
      });

      it('gregorian to persian when the 33-year rule picks the wrong leap year', function () {
        // 1502 is not a leap year, so 2124-03-20 is the first day of 1503. See #11048.
        let date = new CalendarDate(2124, 3, 19);
        expect(toCalendar(date, new PersianCalendar())).toEqual(
          new CalendarDate(new PersianCalendar(), 1502, 12, 29)
        );

        date = new CalendarDate(2124, 3, 20);
        expect(toCalendar(date, new PersianCalendar())).toEqual(
          new CalendarDate(new PersianCalendar(), 1503, 1, 1)
        );

        date = new CalendarDate(2124, 3, 21);
        expect(toCalendar(date, new PersianCalendar())).toEqual(
          new CalendarDate(new PersianCalendar(), 1503, 1, 2)
        );
      });

      it('persian to gregorian when the 33-year rule picks the wrong leap year', function () {
        let date = new CalendarDate(new PersianCalendar(), 1502, 12, 29);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2124, 3, 19));

        date = new CalendarDate(new PersianCalendar(), 1503, 1, 1);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2124, 3, 20));

        date = new CalendarDate(new PersianCalendar(), 1503, 1, 2);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2124, 3, 21));

        date = new CalendarDate(new PersianCalendar(), 1503, 12, 30);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2125, 3, 20));
      });

      it('gives Esfand 29 days in 1502 and 30 days in 1503', function () {
        let calendar = new PersianCalendar();
        expect(calendar.getDaysInMonth(new CalendarDate(calendar, 1502, 12, 1))).toBe(29);
        expect(calendar.getDaysInMonth(new CalendarDate(calendar, 1503, 12, 1))).toBe(30);
      });

      // ICU 77 added the same leap year corrections, so older versions disagree from 2124 on.
      let itWithIcu77 = parseInt(process.versions.icu, 10) >= 77 ? it : it.skip;
      itWithIcu77('matches Intl.DateTimeFormat (ICU 77+) every day from 2000 to 3700', function () {
        let formatter = new Intl.DateTimeFormat('en-u-ca-persian', {
          timeZone: 'UTC',
          year: 'numeric',
          month: 'numeric',
          day: 'numeric'
        });
        let gregorian = new GregorianCalendar();
        let persian = new PersianCalendar();
        let start = gregorian.toJulianDay(new CalendarDate(2000, 1, 1));
        let end = gregorian.toJulianDay(new CalendarDate(3700, 12, 31));
        let startTime = Date.UTC(2000, 0, 1);
        let mismatch = null;
        for (let jd = start; jd <= end; jd++) {
          let parts = {};
          for (let part of formatter.formatToParts(startTime + (jd - start) * 86400000)) {
            parts[part.type] = part.value;
          }
          let expected = `${parts.year}-${parts.month}-${parts.day}`;
          let date = persian.fromJulianDay(jd);
          let actual = `${date.year}-${date.month}-${date.day}`;
          if (actual !== expected) {
            let gregorianDate = gregorian.fromJulianDay(jd).toString();
            mismatch = `${gregorianDate}: expected ${expected}, got ${actual}`;
            break;
          }
        }
        expect(mismatch).toBeNull();
      });
    });

    describe('hebrew', function () {
      it('hebrew to gregorian', function () {
        let date = new CalendarDate(new HebrewCalendar(), 5781, 1, 1);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2020, 9, 19));
      });

      it('hebrew to gregorian in a leap year', function () {
        let date = new CalendarDate(new HebrewCalendar(), 5782, 6, 1);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(2022, 2, 2));
      });

      it('gregorian to hebrew', function () {
        let date = new CalendarDate(2020, 9, 19);
        expect(toCalendar(date, new HebrewCalendar())).toEqual(
          new CalendarDate(new HebrewCalendar(), 5781, 1, 1)
        );
      });

      it('gregorian to hebrew in a leap year', function () {
        let date = new CalendarDate(2022, 2, 2);
        expect(toCalendar(date, new HebrewCalendar())).toEqual(
          new CalendarDate(new HebrewCalendar(), 5782, 6, 1)
        );
      });
    });

    describe('ethiopic', function () {
      it('ethiopic to gregorian', function () {
        let date = new CalendarDate(new EthiopicCalendar(), 'AA', 9999, 13, 5);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(4507, 9, 29));

        date = new CalendarDate(new EthiopicCalendar(), 'AM', 9991, 13, 5);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(9999, 11, 9));
      });

      it('gregorian to ethioaa', function () {
        let date = new CalendarDate(4507, 9, 29);
        expect(toCalendar(date, new EthiopicCalendar())).toEqual(
          new CalendarDate(new EthiopicCalendar(), 'AM', 4499, 13, 5)
        );

        date = new CalendarDate(1, 9, 29);
        expect(toCalendar(date, new EthiopicCalendar())).toEqual(
          new CalendarDate(new EthiopicCalendar(), 'AA', 5494, 2, 4)
        );

        date = new CalendarDate('BC', 1200, 9, 29);
        expect(toCalendar(date, new EthiopicCalendar())).toEqual(
          new CalendarDate(new EthiopicCalendar(), 'AA', 4294, 2, 13)
        );
      });

      it('gregorian to ethiopic on new year', function () {
        // 2022-09-11 is Ethiopian New Year (1 Meskerem 2015). See #10390.
        let date = new CalendarDate(2022, 9, 10);
        expect(toCalendar(date, new EthiopicCalendar())).toEqual(
          new CalendarDate(new EthiopicCalendar(), 'AM', 2014, 13, 5)
        );

        date = new CalendarDate(2022, 9, 11);
        expect(toCalendar(date, new EthiopicCalendar())).toEqual(
          new CalendarDate(new EthiopicCalendar(), 'AM', 2015, 1, 1)
        );

        date = new CalendarDate(2022, 9, 12);
        expect(toCalendar(date, new EthiopicCalendar())).toEqual(
          new CalendarDate(new EthiopicCalendar(), 'AM', 2015, 1, 2)
        );

        // 2015 is a leap year, so the following new year is one day later.
        date = new CalendarDate(2023, 9, 11);
        expect(toCalendar(date, new EthiopicCalendar())).toEqual(
          new CalendarDate(new EthiopicCalendar(), 'AM', 2015, 13, 6)
        );

        date = new CalendarDate(2023, 9, 12);
        expect(toCalendar(date, new EthiopicCalendar())).toEqual(
          new CalendarDate(new EthiopicCalendar(), 'AM', 2016, 1, 1)
        );

        // Era boundary: first day of AM 1.
        date = new CalendarDate(8, 8, 27);
        expect(toCalendar(date, new EthiopicCalendar())).toEqual(
          new CalendarDate(new EthiopicCalendar(), 'AM', 1, 1, 1)
        );
      });

      it('round trips between gregorian and ethiopic', function () {
        let date = new CalendarDate(2020, 1, 1);
        for (let i = 0; i < 365 * 8; i++) {
          let ethiopic = toCalendar(date, new EthiopicCalendar());
          expect(toCalendar(ethiopic, new GregorianCalendar())).toEqual(date);
          date = date.add({days: 1});
        }
      });
    });

    describe('ethioaa', function () {
      it('ethioaa to gregorian', function () {
        let date = new CalendarDate(new EthiopicAmeteAlemCalendar(), 9999, 13, 5);
        expect(toCalendar(date, new GregorianCalendar())).toEqual(new CalendarDate(4507, 9, 29));
      });

      it('gregorian to ethioaa', function () {
        let date = new CalendarDate(4507, 9, 29);
        expect(toCalendar(date, new EthiopicAmeteAlemCalendar())).toEqual(
          new CalendarDate(new EthiopicAmeteAlemCalendar(), 9999, 13, 5)
        );
      });

      it('gregorian to ethioaa on new year', function () {
        let date = new CalendarDate(2022, 9, 11);
        expect(toCalendar(date, new EthiopicAmeteAlemCalendar())).toEqual(
          new CalendarDate(new EthiopicAmeteAlemCalendar(), 7515, 1, 1)
        );
      });
    });

    describe('coptic', function () {
      it('gregorian to coptic on new year', function () {
        // 2022-09-11 is Coptic New Year (1 Thout 1739). See #10390.
        let date = new CalendarDate(2022, 9, 10);
        expect(toCalendar(date, new CopticCalendar())).toEqual(
          new CalendarDate(new CopticCalendar(), 1738, 13, 5)
        );

        date = new CalendarDate(2022, 9, 11);
        expect(toCalendar(date, new CopticCalendar())).toEqual(
          new CalendarDate(new CopticCalendar(), 1739, 1, 1)
        );
      });

      it('round trips between gregorian and coptic', function () {
        let date = new CalendarDate(2020, 1, 1);
        for (let i = 0; i < 365 * 8; i++) {
          let coptic = toCalendar(date, new CopticCalendar());
          expect(toCalendar(coptic, new GregorianCalendar())).toEqual(date);
          date = date.add({days: 1});
        }
      });
    });

    describe('custom calendar', function () {
      const customCal = new Custom454Calendar();

      const dates = [
        {
          customName: 'start of FY2024',
          custom: new CalendarDate(customCal, 2024, 1, 1),
          gregorian: new CalendarDate(2024, 2, 4)
        },
        {
          customName: 'end of FY2024',
          custom: new CalendarDate(customCal, 2024, 12, 28),
          gregorian: new CalendarDate(2025, 2, 1)
        },
        {
          customName: 'end of FY2023 (big year)',
          custom: new CalendarDate(customCal, 2023, 12, 35),
          gregorian: new CalendarDate(2024, 2, 3)
        }
      ];

      describe('to gregorian', function () {
        it.each(dates)('should convert $customName to gregorian', function ({custom, gregorian}) {
          expect(toCalendar(custom, new GregorianCalendar())).toEqual(gregorian);
        });
      });

      describe('from gregorian', function () {
        it.each(dates)('should convert gregorian to $customName', function ({custom, gregorian}) {
          expect(toCalendar(gregorian, customCal)).toEqual(custom);
        });
      });
    });
  });

  describe('toCalendarDate', function () {
    it('should convert a CalendarDateTime to a CalendarDate', function () {
      let dateTime = new CalendarDateTime(2020, 2, 3, 8, 23, 10, 80);
      expect(toCalendarDate(dateTime)).toEqual(new CalendarDate(2020, 2, 3));
    });

    it('should preserve calendar', function () {
      let dateTime = new CalendarDateTime(new TaiwanCalendar(), 1912, 2, 3, 8, 23, 10, 80);
      expect(toCalendarDate(dateTime)).toEqual(new CalendarDate(new TaiwanCalendar(), 1912, 2, 3));
    });
  });

  describe('toCalendarDateTime', function () {
    it('should convert a CalendarDate to a CalendarDateTime', function () {
      let date = new CalendarDate(2020, 2, 3);
      expect(toCalendarDateTime(date)).toEqual(new CalendarDateTime(2020, 2, 3));
    });

    it('should preserve calendar', function () {
      let date = new CalendarDate(new TaiwanCalendar(), 1912, 2, 3);
      expect(toCalendarDateTime(date)).toEqual(
        new CalendarDateTime(new TaiwanCalendar(), 1912, 2, 3)
      );
    });

    it('should return the same instance if it is already a CalendarDateTime', function () {
      let dateTime = new CalendarDateTime(2020, 2, 3, 8, 23, 10, 80);
      expect(toCalendarDateTime(dateTime)).toBe(dateTime);
    });

    it('should combine a CalendarDate with a Time', function () {
      let date = new CalendarDate(2020, 2, 3);
      let time = new Time(8, 23, 10, 80);
      expect(toCalendarDateTime(date, time)).toEqual(
        new CalendarDateTime(2020, 2, 3, 8, 23, 10, 80)
      );
    });

    it('should combine a CalendarDate with a Time and preserve calendar', function () {
      let date = new CalendarDate(new TaiwanCalendar(), 1912, 2, 3);
      let time = new Time(8, 23, 10, 80);
      expect(toCalendarDateTime(date, time)).toEqual(
        new CalendarDateTime(new TaiwanCalendar(), 1912, 2, 3, 8, 23, 10, 80)
      );
    });

    it('should override the time of an existing CalendarDateTime', function () {
      let date = new CalendarDateTime(2020, 2, 3, 10, 11, 50, 80);
      let time = new Time(8, 23, 10, 80);
      expect(toCalendarDateTime(date, time)).toEqual(
        new CalendarDateTime(2020, 2, 3, 8, 23, 10, 80)
      );
    });
  });

  describe('toTime', function () {
    it('should convert a CalendarDateTime to a Time', function () {
      let dateTime = new CalendarDateTime(2020, 2, 3, 8, 23, 10, 80);
      expect(toTime(dateTime)).toEqual(new Time(8, 23, 10, 80));
    });
  });

  describe('setLocalTimeZone', function () {
    afterEach(() => {
      resetLocalTimeZone();
    });

    it('should use the overridden timezone in getTimeZoneOffset instead of native Date', function () {
      let ms = new Date('2020-06-15T12:00:00Z').getTime();

      // Get the offset using the Intl-based slow path for a non-local timezone
      let expectedOffset = getTimeZoneOffset(ms, 'Etc/GMT-10');

      // Now override the local timezone to 'Etc/GMT-10' and verify it still computes correctly
      setLocalTimeZone('Etc/GMT-10');
      let actualOffset = getTimeZoneOffset(ms, 'Etc/GMT-10');

      expect(actualOffset).toBe(expectedOffset);
    });

    it('should use the overridden timezone in toAbsolute instead of native Date', function () {
      let date = new CalendarDateTime(2020, 6, 15, 12, 0, 0);

      // Get the expected result using the Intl-based slow path for a non-local timezone
      let expected = toAbsolute(date, 'Etc/GMT-10');

      // Now override the local timezone and verify it still computes correctly
      setLocalTimeZone('Etc/GMT-10');
      let actual = toAbsolute(date, 'Etc/GMT-10');

      expect(actual).toBe(expected);
    });

    it('should produce correct results after resetLocalTimeZone', function () {
      let ms = new Date('2020-06-15T12:00:00Z').getTime();
      let tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

      // Get the offset before any override
      let offsetBefore = getTimeZoneOffset(ms, tz);

      setLocalTimeZone('Etc/GMT-10');
      resetLocalTimeZone();

      // After reset, the fast path should be restored and produce the same result
      let offsetAfter = getTimeZoneOffset(ms, tz);
      expect(offsetAfter).toBe(offsetBefore);
    });
  });
});
