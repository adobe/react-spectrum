import React, {type CSSProperties, useContext, useRef} from 'react';
import {useDrag, DragPreview, type DragPreviewRenderer} from 'react-aria/useDrag';
import {mergeProps} from 'react-aria/mergeProps';
import {DialogTrigger} from 'react-aria-components/Dialog';
import {Button as RACButton} from 'react-aria-components/Button';
import {GripVertical} from 'lucide-react';
import {type WeekEventSegment} from './utils';
import {CalendarEventPopover} from './CalendarEventPopover';
import {EVENT_DRAG_TYPE, CalendarContext, type CalendarEvent} from './EventCalendar';

interface CalendarEventItemProps {
  segment: WeekEventSegment<CalendarEvent>;
  dayNumber: number;
}

export function CalendarEventItem({segment, dayNumber}: CalendarEventItemProps) {
  let {timeZone, shortDateFormatter, draggingEventId, onDraggingEventChange} =
    useContext(CalendarContext)!;
  let {event, eventStart, eventEnd, span, continuesBefore, continuesAfter, totalDays} = segment;
  let buttonRef = useRef<HTMLButtonElement>(null);
  let dragBtnRef = useRef<HTMLButtonElement>(null);
  let preview = useRef<DragPreviewRenderer | null>(null);

  let {dragProps, dragButtonProps, isDragging} = useDrag({
    hasDragButton: true,
    preview,
    getAllowedDropOperations: () => ['move'],
    getItems: () => [
      {
        [EVENT_DRAG_TYPE]: event.id,
        'text/plain': `${event.title} (${event.startDate})`
      }
    ],
    onDragStart: () => {
      onDraggingEventChange(event.id);
    },
    onDragEnd: () => {
      onDraggingEventChange(null);
    }
  });

  let isMultiDay = totalDays > 1;
  let shortRange = isMultiDay
    ? `${shortDateFormatter.format(eventStart.toDate(timeZone))} – ${shortDateFormatter.format(eventEnd.toDate(timeZone))}`
    : null;
  let ariaLabel = isMultiDay
    ? `${event.title}, day ${dayNumber} of ${totalDays}, ${shortRange}`
    : event.startTime
      ? `${event.title}, ${event.startTime}`
      : event.title;

  return (
    <div
      className="event-calendar-event-row"
      style={{'--span': span} as CSSProperties}
      data-category={event.category}
      data-spanning={span > 1 || undefined}
      data-multi-day={isMultiDay || undefined}
      data-continues-before={continuesBefore || undefined}
      data-continues-after={continuesAfter || undefined}
      data-dragging={isDragging || draggingEventId === event.id || undefined}>
      <DialogTrigger>
        <RACButton
          ref={buttonRef}
          aria-label={ariaLabel}
          className="event-calendar-event"
          data-category={event.category}
          data-dragging={isDragging || draggingEventId === event.id || undefined}
          render={domProps => <button {...mergeProps(domProps, dragProps)} />}>
          <span className="event-calendar-event-dot" aria-hidden="true" />
          {!continuesBefore && event.startTime && (
            <span className="event-calendar-event-time">{event.startTime}</span>
          )}
          <span className="event-calendar-event-title">{event.title}</span>
          {isMultiDay && !continuesAfter && (
            <span className="event-calendar-event-days">{totalDays}d</span>
          )}
        </RACButton>
        <CalendarEventPopover segment={segment} />
      </DialogTrigger>

      <RACButton
        {...dragButtonProps}
        ref={dragBtnRef}
        aria-label={`Drag ${event.title}`}
        className="event-calendar-drag-handle">
        <GripVertical size={12} aria-hidden="true" />
      </RACButton>

      <DragPreview ref={preview}>
        {() => (
          <div className="event-calendar-drag-preview" data-category={event.category}>
            <span className="event-calendar-event-dot" aria-hidden="true" />
            {event.startTime && (
              <span className="event-calendar-event-time">{event.startTime}</span>
            )}
            <span className="event-calendar-event-title">{event.title}</span>
            {isMultiDay && <span className="event-calendar-event-days">{totalDays}d</span>}
          </div>
        )}
      </DragPreview>
    </div>
  );
}
