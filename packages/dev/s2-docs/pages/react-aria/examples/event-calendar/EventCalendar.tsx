'use client';
import React, {createContext, useContext, useMemo, useRef, useState} from 'react';
import {
  CalendarDate,
  getLocalTimeZone,
  getWeeksInMonth,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
  parseDate
} from '@internationalized/date';
import {useGrid} from 'react-aria/private/grid/useGrid';
import {useGridRow} from 'react-aria/private/grid/useGridRow';
import {GridState, useGridState} from 'react-stately/private/grid/useGridState';
import {
  GridCollection,
  type GridNode,
  type GridRow
} from 'react-stately/private/grid/GridCollection';
import {isTextDropItem} from 'react-aria/useDrop';
import {useDroppableCollection} from 'react-aria/useDroppableCollection';
import {
  DroppableCollectionState,
  useDroppableCollectionState
} from 'react-stately/useDroppableCollectionState';
import {useDateFormatter} from 'react-aria/useDateFormatter';
import {useLocale} from 'react-aria/I18nProvider';
import {mergeProps} from 'react-aria/mergeProps';
import {announce} from 'react-aria/private/live-announcer/LiveAnnouncer';
import {Button} from 'vanilla-starter/Button';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import {GridKeyboardDelegate} from 'react-aria/private/grid/GridKeyboardDelegate';
import {useKeyboard} from 'react-aria/useKeyboard';
import {CalendarDayCell, type CalendarDayData} from './CalendarDayCell';
import './EventCalendar.css';
import {buildWeekLayout, CalendarDropTargetDelegate, getEventRange} from './utils';

export const EVENT_DRAG_TYPE = 'application/x-calendar-event';

export type CalendarEventCategory = 'design' | 'engineering' | 'meeting' | 'launch';

export interface CalendarEvent {
  id: string;
  title: string;
  /** ISO calendar start date (`YYYY-MM-DD`), parsed with `@internationalized/date`. */
  startDate: string;
  /** Optional inclusive ISO end date (`YYYY-MM-DD`) for multi-day events. */
  endDate?: string;
  startTime?: string;
  endTime?: string;
  category: CalendarEventCategory;
  location?: string;
  notes?: string;
}

export interface EventCalendarProps {
  events: CalendarEvent[];
  defaultMonth?: CalendarDate;
  todayDate?: CalendarDate;
  onMoveEvent?: (eventId: string, nextStartDate: CalendarDate) => void;
  'aria-label'?: string;
}

const DEFAULT_MONTH = new CalendarDate(2026, 12, 1);
const DEFAULT_TODAY = new CalendarDate(2026, 12, 9);

const CATEGORIES: CalendarEventCategory[] = ['design', 'engineering', 'meeting', 'launch'];

export const CATEGORY_LABELS: Record<CalendarEventCategory, string> = {
  design: 'Design',
  engineering: 'Engineering',
  meeting: 'Meeting',
  launch: 'Launch'
};

export interface CalendarContextValue {
  state: GridState<CalendarDayData, GridCollection<CalendarDayData>>;
  dropState: DroppableCollectionState;
  timeZone: string;
  shortDateFormatter: Intl.DateTimeFormat;
  fullDateFormatter: Intl.DateTimeFormat;
  draggingEventId: string | null;
  onDraggingEventChange: (eventId: string | null) => void;
  onMoveEvent: (eventId: string, nextStartDate: CalendarDate) => void;
}

export const CalendarContext = createContext<CalendarContextValue | null>(null);

export function EventCalendar({
  events,
  defaultMonth = DEFAULT_MONTH,
  todayDate = DEFAULT_TODAY,
  onMoveEvent,
  'aria-label': ariaLabel = 'Event calendar'
}: EventCalendarProps) {
  let {locale, direction} = useLocale();
  let timeZone = getLocalTimeZone();

  let [visibleMonth, setVisibleMonth] = useState<CalendarDate>(() => startOfMonth(defaultMonth));
  let [draggingEventId, setDraggingEventId] = useState<string | null>(null);
  let gridRef = useRef<HTMLDivElement>(null);

  let monthFormatter = useDateFormatter({month: 'long', year: 'numeric', timeZone});
  let weekdayShortFormatter = useDateFormatter({weekday: 'short', timeZone});
  let weekdayLongFormatter = useDateFormatter({weekday: 'long', timeZone});
  let shortDateFormatter = useDateFormatter({month: 'short', day: 'numeric', timeZone});
  let fullDateFormatter = useDateFormatter({
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone
  });

  let eventsById = useMemo(() => {
    let map = new Map<string, CalendarEvent>();
    for (let event of events) {
      map.set(event.id, event);
    }
    return map;
  }, [events]);

  let monthStart = useMemo(() => startOfMonth(visibleMonth), [visibleMonth]);
  let gridStart = useMemo(() => startOfWeek(monthStart, locale), [monthStart, locale]);
  let weeksInMonth = useMemo(() => getWeeksInMonth(visibleMonth, locale), [visibleMonth, locale]);

  let weekdayColumns = useMemo(
    () =>
      Array.from({length: 7}, (_, i) => {
        let day = gridStart.add({days: i});
        let nativeDate = day.toDate(timeZone);
        return {
          key: `weekday-${i}`,
          short: weekdayShortFormatter.format(nativeDate),
          long: weekdayLongFormatter.format(nativeDate)
        };
      }),
    [gridStart, timeZone, weekdayShortFormatter, weekdayLongFormatter]
  );

  let collection = useMemo(() => {
    let gridRows: GridRow<CalendarDayData>[] = [];

    for (let week = 0; week < weeksInMonth; week++) {
      let weekStart = gridStart.add({days: week * 7});
      let weekLayout = buildWeekLayout(weekStart, events);
      let childNodes: GridNode<CalendarDayData>[] = [];

      for (let dayIndex = 0; dayIndex < 7; dayIndex++) {
        let date = weekStart.add({days: dayIndex});
        let dateKey = date.toString();
        let laneSlots = weekLayout.slotsByCol[dayIndex];
        let eventCount = laneSlots.filter(Boolean).length;
        let label = fullDateFormatter.format(date.toDate(timeZone));
        let dayData: CalendarDayData = {
          date,
          isOutsideMonth: !isSameMonth(date, visibleMonth),
          isToday: isSameDay(date, todayDate),
          laneSlots,
          eventCount
        };

        childNodes.push({
          key: dateKey,
          type: 'cell',
          value: dayData,
          level: 1,
          index: dayIndex,
          hasChildNodes: false,
          childNodes: [],
          rendered: String(date.day),
          textValue: label
        });
      }

      gridRows.push({
        key: `week-${week}`,
        type: 'item',
        index: week,
        textValue: `Week ${week + 1}`,
        childNodes
      });
    }

    return new GridCollection<CalendarDayData>({
      columnCount: 7,
      items: gridRows
    });
  }, [weeksInMonth, gridStart, events, fullDateFormatter, timeZone, visibleMonth, todayDate]);

  let state = useGridState({
    collection,
    focusMode: 'cell',
    selectionMode: 'none'
  });

  let monthTitle = monthFormatter.format(monthStart.toDate(timeZone));

  let {gridProps} = useGrid(
    {
      focusMode: 'cell',
      keyboardNavigationBehavior: 'tab',
      disallowTypeAhead: true,
      'aria-label': `${ariaLabel}, ${monthTitle}`
    },
    state,
    gridRef
  );

  let handleMoveEvent = (eventId: string, nextStartDate: CalendarDate) => {
    let event = eventsById.get(eventId);
    if (!event) {
      return;
    }
    let {start, end} = getEventRange(event);
    if (isSameDay(start, nextStartDate)) {
      return;
    }
    let durationDays = end.compare(start);
    let nextEndDate = nextStartDate.add({days: durationDays});
    onMoveEvent?.(eventId, nextStartDate);
    if (!collection.getItem(nextStartDate.toString())) {
      setVisibleMonth(startOfMonth(nextStartDate));
    }
    let rangeText =
      durationDays > 0
        ? `${fullDateFormatter.format(nextStartDate.toDate(timeZone))} through ${fullDateFormatter.format(nextEndDate.toDate(timeZone))}`
        : fullDateFormatter.format(nextStartDate.toDate(timeZone));
    announce(`Moved ${event.title} to ${rangeText}`, 'polite');
  };

  let handleItemDrop = async (e: {
    target: {key: React.Key};
    items: Parameters<typeof isTextDropItem>[0][];
  }) => {
    let item = e.items.find(
      dropItem => isTextDropItem(dropItem) && dropItem.types.has(EVENT_DRAG_TYPE)
    );
    if (!item || !isTextDropItem(item)) {
      return;
    }
    let eventId = await item.getText(EVENT_DRAG_TYPE);
    handleMoveEvent(eventId, parseDate(String(e.target.key)));
  };

  let dropState = useDroppableCollectionState({
    collection: state.collection,
    selectionManager: state.selectionManager,
    acceptedDragTypes: [EVENT_DRAG_TYPE],
    onItemDrop: handleItemDrop
  });

  let {collectionProps: dropCollectionProps} = useDroppableCollection(
    {
      keyboardDelegate: new GridKeyboardDelegate({
        collection: state.collection,
        disabledKeys: state.disabledKeys,
        ref: gridRef,
        direction,
        focusMode: 'cell'
      }),
      dropTargetDelegate: new CalendarDropTargetDelegate(gridRef),
      acceptedDragTypes: [EVENT_DRAG_TYPE],
      onItemDrop: handleItemDrop,
      isValidTargetNode: node => node.type === 'cell'
    },
    dropState,
    gridRef
  );

  let goToPreviousMonth = () => setVisibleMonth(prev => prev.subtract({months: 1}));
  let goToNextMonth = () => setVisibleMonth(prev => prev.add({months: 1}));
  let goToToday = () => setVisibleMonth(startOfMonth(todayDate));

  let contextValue = {
    state,
    dropState,
    timeZone,
    shortDateFormatter,
    fullDateFormatter,
    draggingEventId,
    onDraggingEventChange: setDraggingEventId,
    onMoveEvent: handleMoveEvent
  };

  let {keyboardProps} = useKeyboard({
    shortcuts: {
      PageUp: goToPreviousMonth,
      PageDown: goToNextMonth
    }
  });

  return (
    <CalendarContext.Provider value={contextValue}>
      <div className="event-calendar">
        <div className="event-calendar-header">
          <h2 className="event-calendar-month-title" aria-live="polite">
            {monthTitle}
          </h2>

          <div className="event-calendar-controls">
            <div className="event-calendar-legend" aria-label="Event categories">
              {CATEGORIES.map(category => (
                <span
                  key={category}
                  className="event-calendar-legend-item"
                  data-category={category}>
                  <span className="event-calendar-legend-dot" aria-hidden="true" />
                  {CATEGORY_LABELS[category]}
                </span>
              ))}
            </div>

            <div className="event-calendar-nav" role="group" aria-label="Month navigation">
              <Button variant="secondary" aria-label="Previous month" onPress={goToPreviousMonth}>
                <ChevronLeft size={16} />
              </Button>
              <Button variant="secondary" onPress={goToToday}>
                Today
              </Button>
              <Button variant="secondary" aria-label="Next month" onPress={goToNextMonth}>
                <ChevronRight size={16} />
              </Button>
            </div>
          </div>
        </div>

        <div className="event-calendar-scroll">
          <div
            {...mergeProps(gridProps, dropCollectionProps, keyboardProps)}
            ref={gridRef}
            className="event-calendar-grid">
            <div role="rowgroup">
              <div role="row" className="event-calendar-weekdays">
                {weekdayColumns.map(col => (
                  <div
                    key={col.key}
                    role="columnheader"
                    aria-label={col.long}
                    className="event-calendar-weekday">
                    {col.short}
                  </div>
                ))}
              </div>
            </div>

            <div role="rowgroup" className="event-calendar-weeks">
              {[...state.collection].map(row => (
                <CalendarWeekRow key={row.key} row={row} />
              ))}
            </div>
          </div>
        </div>

        <div className="event-calendar-footer">
          <span className="event-calendar-hint">
            Drag events between days, or tab to a drag handle and press Enter for 2D keyboard drag
            and drop.
          </span>
        </div>
      </div>
    </CalendarContext.Provider>
  );
}

interface CalendarWeekRowProps {
  row: GridNode<CalendarDayData>;
}

function CalendarWeekRow({row}: CalendarWeekRowProps) {
  let {state} = useContext(CalendarContext)!;
  let rowRef = useRef<HTMLDivElement>(null);
  let {rowProps} = useGridRow({node: row}, state, rowRef);

  return (
    <div {...rowProps} ref={rowRef} className="event-calendar-week">
      {[...row.childNodes].map(cell => (
        <CalendarDayCell key={cell.key} cell={cell} />
      ))}
    </div>
  );
}
