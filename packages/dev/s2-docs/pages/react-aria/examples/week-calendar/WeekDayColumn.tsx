import React, {useContext, useMemo, useRef} from 'react';
import {type CalendarDate, type Time} from '@internationalized/date';
import {useGridRow} from 'react-aria/private/grid/useGridRow';
import {type GridNode} from 'react-stately/private/grid/GridCollection';
import {WeekCalendarContext} from './WeekCalendar';
import {WeekEvent} from './WeekEvent';
import {type CalendarWeekEvent, getTimeMinutes, layoutDayEvents} from './utils';

interface WeekDayColumnProps {
  row: GridNode<CalendarWeekEvent>;
  date: CalendarDate;
  dayIndex: number;
  isToday: boolean;
  isDropTarget: boolean;
  currentTime?: Time;
}

export function WeekDayColumn({
  row,
  date,
  dayIndex,
  isToday,
  isDropTarget,
  currentTime
}: WeekDayColumnProps) {
  let {state, timeZone, startHour, endHour, hourHeight, fullDateFormatter} =
    useContext(WeekCalendarContext)!;
  let columnRef = useRef<HTMLDivElement>(null);
  let {rowProps} = useGridRow({node: row}, state, columnRef);

  let cells = [...row.childNodes];
  let positionedMap = useMemo(() => {
    let dayEvents = cells.map(c => c.value!).filter(Boolean);
    let positioned = layoutDayEvents(dayEvents);
    return new Map(positioned.map(p => [p.event.id, p]));
  }, [row]);

  let currentTimeOffset = useMemo(() => {
    if (!isToday || !currentTime) {
      return null;
    }
    let minutes = getTimeMinutes(currentTime);
    if (minutes < startHour * 60 || minutes > endHour * 60) {
      return null;
    }
    return ((minutes - startHour * 60) / 60) * hourHeight;
  }, [isToday, currentTime, startHour, endHour, hourHeight]);

  let formattedDate = fullDateFormatter.format(date.toDate(timeZone));
  let eventCount = cells.length;
  let rowLabel = `${formattedDate}${isToday ? ', Today' : ''}, ${
    eventCount === 0 ? 'no events' : `${eventCount} ${eventCount === 1 ? 'event' : 'events'}`
  }`;

  return (
    <div
      {...rowProps}
      ref={columnRef}
      aria-label={rowLabel}
      aria-current={isToday ? 'date' : undefined}
      className="week-calendar-day-column"
      data-today={isToday || undefined}
      data-drop-target={isDropTarget || undefined}>
      {currentTimeOffset != null && (
        <div
          className="week-calendar-now-line"
          style={{top: currentTimeOffset}}
          aria-hidden="true"
        />
      )}

      {cells.map(cell => {
        let positioned = positionedMap.get(String(cell.key));
        if (!positioned) {
          return null;
        }
        return (
          <WeekEvent
            key={cell.key}
            cell={cell}
            positioned={positioned}
            dayIndex={dayIndex}
            columnRef={columnRef}
          />
        );
      })}
    </div>
  );
}
