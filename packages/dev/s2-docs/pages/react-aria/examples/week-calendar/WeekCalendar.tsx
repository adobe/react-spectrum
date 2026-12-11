'use client';
import React, {createContext, useCallback, useMemo, useRef, useState} from 'react';
import {
  CalendarDate,
  CalendarDateTime,
  Time,
  endOfWeek,
  getLocalTimeZone,
  isSameDay,
  startOfWeek,
  toCalendarDate,
  toCalendarDateTime
} from '@internationalized/date';
import {useGrid} from 'react-aria/private/grid/useGrid';
import {GridState, useGridState} from 'react-stately/private/grid/useGridState';
import {GridCollection, type GridRow} from 'react-stately/private/grid/GridCollection';
import {useDateFormatter} from 'react-aria/useDateFormatter';
import {useCollator} from 'react-aria/useCollator';
import {useLocale} from 'react-aria/I18nProvider';
import {useKeyboard} from 'react-aria/useKeyboard';
import {mergeProps} from 'react-aria/mergeProps';
import {announce} from 'react-aria/private/live-announcer/LiveAnnouncer';
import {Button} from 'vanilla-starter/Button';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import {WeekCalendarKeyboardDelegate} from './WeekCalendarKeyboardDelegate';
import {WeekDayColumn} from './WeekDayColumn';
import {
  CATEGORIES,
  CATEGORY_LABELS,
  type CalendarWeekEvent,
  END_HOUR,
  HOUR_HEIGHT,
  START_HOUR,
  formatDateRange,
  formatDateValue,
  getTimeMinutes
} from './utils';
import './WeekCalendar.css';

export type {CalendarWeekEvent, WeekEventCategory} from './utils';

export interface WeekCalendarProps {
  events: CalendarWeekEvent[];
  defaultDate?: CalendarDate;
  todayDate?: CalendarDate;
  currentTime?: Time;
  startHour?: number;
  endHour?: number;
  hourHeight?: number;
  onMoveEvent: (eventId: string, start: CalendarDateTime, end: CalendarDateTime) => void;
  onResizeEvent: (eventId: string, start: CalendarDateTime, end: CalendarDateTime) => void;
  onDeleteEvent?: (eventId: string) => void;
  'aria-label'?: string;
}

export interface WeekCalendarContextValue {
  state: GridState<CalendarWeekEvent, GridCollection<CalendarWeekEvent>>;
  direction: 'ltr' | 'rtl';
  timeZone: string;
  startHour: number;
  endHour: number;
  hourHeight: number;
  fullDateFormatter: ReturnType<typeof useDateFormatter>;
  timeFormatter: ReturnType<typeof useDateFormatter>;
  onMoveEvent: (eventId: string, start: CalendarDateTime, end: CalendarDateTime) => void;
  onResizeEvent: (eventId: string, start: CalendarDateTime, end: CalendarDateTime) => void;
  onDeleteEvent?: (eventId: string) => void;
  onDragTargetDayChange: (dayIndex: number | null) => void;
}

export const WeekCalendarContext = createContext<WeekCalendarContextValue | null>(null);

const DEFAULT_DATE = new CalendarDate(2026, 12, 9);
const DEFAULT_CURRENT_TIME = new Time(11, 20);

export function WeekCalendar({
  events,
  defaultDate = DEFAULT_DATE,
  todayDate = DEFAULT_DATE,
  currentTime = DEFAULT_CURRENT_TIME,
  startHour = START_HOUR,
  endHour = END_HOUR,
  hourHeight = HOUR_HEIGHT,
  onMoveEvent,
  onResizeEvent,
  onDeleteEvent,
  'aria-label': ariaLabel = 'Week calendar'
}: WeekCalendarProps) {
  let {locale, direction} = useLocale();
  let timeZone = getLocalTimeZone();

  let [visibleDate, setVisibleDate] = useState<CalendarDate>(defaultDate);
  let [dragTargetDayIndex, setDragTargetDayIndex] = useState<number | null>(null);

  let gridRef = useRef<HTMLDivElement>(null);

  let weekRangeFormatter = useDateFormatter({
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone
  });
  let weekdayShortFormatter = useDateFormatter({weekday: 'short', timeZone});
  let fullDateFormatter = useDateFormatter({
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone
  });
  let shortDayFormatter = useDateFormatter({
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone
  });
  let hourFormatter = useDateFormatter({hour: 'numeric', timeZone});
  let timeFormatter = useDateFormatter({hour: 'numeric', minute: '2-digit', timeZone});

  let weekStart = useMemo(() => startOfWeek(visibleDate, locale), [visibleDate, locale]);
  let weekEnd = useMemo(() => endOfWeek(visibleDate, locale), [visibleDate, locale]);

  let weekDays = useMemo(
    () => Array.from({length: 7}, (_, i) => weekStart.add({days: i})),
    [weekStart]
  );

  let hours = useMemo(
    () =>
      Array.from({length: endHour - startHour}, (_, i) => {
        let hour = startHour + i;
        let sample = toCalendarDateTime(weekStart, new Time(hour, 0));
        return {
          hour,
          label: formatDateValue(hourFormatter, sample.toDate(timeZone))
        };
      }),
    [startHour, endHour, weekStart, hourFormatter, timeZone]
  );

  let collection = useMemo(() => {
    let maxCols = 1;
    let items: GridRow<CalendarWeekEvent>[] = weekDays.map((day, dayIndex) => {
      let dayEvents = events
        .filter(event => isSameDay(event.start, day))
        .sort((a, b) => {
          let diff = getTimeMinutes(a.start) - getTimeMinutes(b.start);
          return diff !== 0 ? diff : a.id.localeCompare(b.id);
        });
      maxCols = Math.max(maxCols, dayEvents.length);

      return {
        key: day.toString(),
        type: 'item',
        index: dayIndex,
        textValue: fullDateFormatter.format(day.toDate(timeZone)),
        childNodes: dayEvents.map((event, idx) => ({
          key: event.id,
          type: 'cell',
          value: event,
          level: 1,
          index: idx,
          hasChildNodes: false,
          childNodes: [],
          rendered: event.title,
          textValue: event.title
        }))
      };
    });

    return new GridCollection<CalendarWeekEvent>({
      columnCount: maxCols,
      items
    });
  }, [weekDays, events, fullDateFormatter, timeZone]);

  let state = useGridState({
    collection,
    focusMode: 'cell',
    selectionMode: 'none'
  });

  let collator = useCollator({usage: 'search', sensitivity: 'base'});
  let keyboardDelegate = useMemo(
    () =>
      new WeekCalendarKeyboardDelegate({
        collection: state.collection,
        disabledKeys: state.disabledKeys,
        ref: gridRef,
        direction,
        collator,
        focusMode: 'cell'
      }),
    [state.collection, state.disabledKeys, direction, collator]
  );

  let weekTitle = formatDateRange(
    weekRangeFormatter,
    weekStart.toDate(timeZone),
    weekEnd.toDate(timeZone)
  );

  let {gridProps} = useGrid(
    {
      'aria-label': `${ariaLabel}, ${weekTitle}`,
      focusMode: 'cell',
      keyboardNavigationBehavior: 'tab',
      shouldSelectOnPressUp: true,
      keyboardDelegate
    },
    state,
    gridRef
  );

  let handleMoveEvent = useCallback(
    (eventId: string, nextStart: CalendarDateTime, nextEnd: CalendarDateTime) => {
      onMoveEvent(eventId, nextStart, nextEnd);

      let targetDate = toCalendarDate(nextStart);
      if (targetDate.compare(weekStart) < 0 || targetDate.compare(weekEnd) > 0) {
        setVisibleDate(targetDate);
      }
    },
    [onMoveEvent, weekStart, weekEnd]
  );

  let handleDeleteEvent = useCallback(
    (eventId: string) => {
      if (!onDeleteEvent) {
        return;
      }
      let deletedEvent = state.collection.getItem(eventId);
      onDeleteEvent(eventId);

      if (deletedEvent) {
        announce(`Deleted ${deletedEvent.value!.title}`, 'polite');
      }
    },
    [onDeleteEvent, state.collection]
  );

  let goToPreviousWeek = () => {
    setVisibleDate(prev => prev.subtract({weeks: 1}));
  };

  let goToNextWeek = () => {
    setVisibleDate(prev => prev.add({weeks: 1}));
  };

  let goToToday = () => {
    setVisibleDate(todayDate);
  };

  let {keyboardProps: navKeyboardProps} = useKeyboard({
    shortcuts: {
      PageUp: goToPreviousWeek,
      PageDown: goToNextWeek
    }
  });

  const selectedEventId = state.selectionManager.focusedKey;
  let selectedEvent = useMemo(
    () => (selectedEventId ? (events.find(e => e.id === selectedEventId) ?? null) : null),
    [events, selectedEventId]
  );

  let totalGridHeight = (endHour - startHour) * hourHeight;

  let contextValue = useMemo<WeekCalendarContextValue>(
    () => ({
      state,
      direction,
      timeZone,
      startHour,
      endHour,
      hourHeight,
      fullDateFormatter,
      timeFormatter,
      onMoveEvent: handleMoveEvent,
      onResizeEvent,
      onDeleteEvent: onDeleteEvent ? handleDeleteEvent : undefined,
      onDragTargetDayChange: setDragTargetDayIndex
    }),
    [
      state,
      direction,
      timeZone,
      startHour,
      endHour,
      hourHeight,
      fullDateFormatter,
      timeFormatter,
      handleMoveEvent,
      onResizeEvent,
      onDeleteEvent,
      handleDeleteEvent
    ]
  );

  return (
    <WeekCalendarContext.Provider value={contextValue}>
      <div className="week-calendar">
        <div className="week-calendar-header">
          <h2 className="week-calendar-title" aria-live="polite">
            {weekTitle}
          </h2>

          <div className="week-calendar-controls">
            <div className="week-calendar-legend" aria-label="Event categories">
              {CATEGORIES.map(category => (
                <span key={category} className="week-calendar-legend-item" data-category={category}>
                  <span className="week-calendar-legend-dot" aria-hidden="true" />
                  {CATEGORY_LABELS[category]}
                </span>
              ))}
            </div>

            <div className="week-calendar-nav" role="group" aria-label="Week navigation">
              <Button variant="secondary" aria-label="Previous week" onPress={goToPreviousWeek}>
                <ChevronLeft size={16} />
              </Button>
              <Button variant="secondary" onPress={goToToday}>
                Today
              </Button>
              <Button variant="secondary" aria-label="Next week" onPress={goToNextWeek}>
                <ChevronRight size={16} />
              </Button>
            </div>
          </div>
        </div>

        <div className="week-calendar-scroll">
          <div className="week-calendar-inner">
            <div className="week-calendar-day-headers" aria-hidden="true">
              <div className="week-calendar-gutter-corner" />
              <div className="week-calendar-day-header-row">
                {weekDays.map((day, idx) => {
                  let isToday = isSameDay(day, todayDate);
                  let isDropTarget = dragTargetDayIndex === idx;
                  return (
                    <div
                      key={day.toString()}
                      className="week-calendar-day-header"
                      data-today={isToday || undefined}
                      data-drop-target={isDropTarget || undefined}>
                      <span className="week-calendar-day-name">
                        {weekdayShortFormatter.format(day.toDate(timeZone))}
                      </span>
                      <span className="week-calendar-day-number" data-today={isToday || undefined}>
                        {day.day}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="week-calendar-body">
              <div
                className="week-calendar-time-gutter"
                style={{height: totalGridHeight}}
                aria-hidden="true">
                {hours.map(({hour, label}, idx) => (
                  <div
                    key={hour}
                    className="week-calendar-hour-label"
                    style={{top: idx * hourHeight}}>
                    {idx > 0 ? label : null}
                  </div>
                ))}
              </div>

              <div
                {...mergeProps(gridProps, navKeyboardProps)}
                ref={gridRef}
                className="week-calendar-grid"
                style={
                  {
                    height: totalGridHeight,
                    '--hour-height': `${hourHeight}px`
                  } as React.CSSProperties
                }>
                {[...state.collection].map((row, dayIndex) => {
                  let date = weekDays[dayIndex];
                  if (!date) {
                    return null;
                  }
                  return (
                    <WeekDayColumn
                      key={row.key}
                      row={row}
                      date={date}
                      dayIndex={dayIndex}
                      isToday={isSameDay(date, todayDate)}
                      isDropTarget={dragTargetDayIndex === dayIndex}
                      currentTime={currentTime}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <div className="week-calendar-footer">
          <div className="week-calendar-selection-info">
            {selectedEvent ? (
              <>
                <span
                  className="week-calendar-selection-dot"
                  data-category={selectedEvent.category}
                  aria-hidden="true"
                />
                <strong>{selectedEvent.title}</strong>
                <span className="week-calendar-selection-time">
                  {shortDayFormatter.format(selectedEvent.start.toDate(timeZone))} ·{' '}
                  {formatDateRange(
                    timeFormatter,
                    selectedEvent.start.toDate(timeZone),
                    selectedEvent.end.toDate(timeZone)
                  )}
                </span>
              </>
            ) : (
              <span className="week-calendar-hint">
                Click an event for details, drag to reschedule, or drag edges to resize.
              </span>
            )}
          </div>
          <span className="week-calendar-hint">
            Arrows navigate · Enter details · Alt+Arrows move · Tab resize
          </span>
        </div>
      </div>
    </WeekCalendarContext.Provider>
  );
}
