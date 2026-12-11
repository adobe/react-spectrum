import React, {useContext, useMemo, useRef} from 'react';
import {type CalendarDate} from '@internationalized/date';
import {useGridCell} from 'react-aria/private/grid/useGridCell';
import {type GridNode} from 'react-stately/private/grid/GridCollection';
import {useDroppableItem} from 'react-aria/useDroppableCollection';
import {useFocusRing} from 'react-aria/useFocusRing';
import {mergeProps} from 'react-aria/mergeProps';
import {type DayLaneSlot} from './utils';
import {CalendarEventItem} from './CalendarEventItem';
import {CalendarContext, type CalendarEvent} from './EventCalendar';

export interface CalendarDayData {
  date: CalendarDate;
  isOutsideMonth: boolean;
  isToday: boolean;
  laneSlots: Array<DayLaneSlot<CalendarEvent> | null>;
  eventCount: number;
}

interface CalendarDayCellProps {
  cell: GridNode<CalendarDayData>;
}

export function CalendarDayCell({cell}: CalendarDayCellProps) {
  let {state, dropState, timeZone, fullDateFormatter} = useContext(CalendarContext)!;
  let cellRef = useRef<HTMLDivElement>(null);
  let data = cell.value!;

  let {gridCellProps} = useGridCell({node: cell, focusMode: 'cell'}, state, cellRef);
  let {focusProps, isFocusVisible} = useFocusRing();
  let dropTarget = useMemo(
    () => ({type: 'item' as const, key: cell.key, dropPosition: 'on' as const}),
    [cell.key]
  );
  let {dropProps, isDropTarget} = useDroppableItem({target: dropTarget}, dropState, cellRef);

  let formattedDate = fullDateFormatter.format(data.date.toDate(timeZone));
  let eventCountText =
    data.eventCount === 0
      ? 'no events'
      : `${data.eventCount} ${data.eventCount === 1 ? 'event' : 'events'}`;
  let cellLabel = data.isToday
    ? `${formattedDate}, Today, ${eventCountText}`
    : `${formattedDate}, ${eventCountText}`;

  return (
    <div
      {...mergeProps(gridCellProps, dropProps, focusProps)}
      ref={cellRef}
      aria-label={cellLabel}
      aria-current={data.isToday ? 'date' : undefined}
      className="event-calendar-day"
      data-outside-month={data.isOutsideMonth || undefined}
      data-today={data.isToday || undefined}
      data-drop-target={isDropTarget || undefined}
      data-focus-visible={isFocusVisible || undefined}>
      <div className="event-calendar-day-header">
        <span className="event-calendar-day-number" data-today={data.isToday || undefined}>
          {data.date.day}
        </span>
      </div>

      <div className="event-calendar-events">
        {data.laneSlots.map((slot, lane) => {
          if (!slot) {
            return (
              <div key={`spacer-${lane}`} className="event-calendar-lane" aria-hidden="true" />
            );
          }

          let {segment, isSegmentStart, dayNumber} = slot;

          return (
            <div key={segment.event.id} className="event-calendar-lane">
              {isSegmentStart ? (
                <CalendarEventItem segment={segment} dayNumber={dayNumber} />
              ) : (
                <div className="event-calendar-placeholder-row" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
