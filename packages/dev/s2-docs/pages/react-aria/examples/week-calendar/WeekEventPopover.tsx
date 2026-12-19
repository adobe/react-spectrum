import React, {type RefObject, useContext} from 'react';
import {Dialog, Heading} from 'react-aria-components/Dialog';
import {Popover} from 'vanilla-starter/Popover';
import {Button} from 'vanilla-starter/Button';
import {Clock, MapPin, Trash2} from 'lucide-react';
import {WeekCalendarContext} from './WeekCalendar';
import {
  CATEGORY_LABELS,
  type CalendarWeekEvent,
  formatDateRange,
  formatDuration,
  getEventDurationMinutes
} from './utils';

interface WeekEventPopoverProps {
  event: CalendarWeekEvent;
  triggerRef: RefObject<HTMLDivElement | null>;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onDelete?: () => void;
}

export function WeekEventPopover({
  event,
  triggerRef,
  isOpen,
  onOpenChange,
  onDelete
}: WeekEventPopoverProps) {
  let {timeZone, fullDateFormatter, timeFormatter} = useContext(WeekCalendarContext)!;

  let formattedDate = fullDateFormatter.format(event.start.toDate(timeZone));
  let formattedRange = formatDateRange(
    timeFormatter,
    event.start.toDate(timeZone),
    event.end.toDate(timeZone)
  );
  let duration = formatDuration(getEventDurationMinutes(event));

  return (
    <Popover
      triggerRef={triggerRef}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      placement="right top"
      offset={0}
      className="week-calendar-popover">
      <Dialog className="week-calendar-dialog">
        <div className="week-calendar-dialog-header">
          <div className="week-calendar-dialog-header-row">
            <span className="week-calendar-category-pill" data-category={event.category}>
              <span className="week-calendar-event-dot" aria-hidden="true" />
              {CATEGORY_LABELS[event.category]}
            </span>
            {onDelete && (
              <Button
                variant="quiet"
                aria-label={`Delete ${event.title}`}
                onPress={() => {
                  onOpenChange(false);
                  onDelete();
                }}>
                <Trash2 size={14} aria-hidden="true" />
              </Button>
            )}
          </div>
          <Heading slot="title" className="week-calendar-dialog-title">
            {event.title}
          </Heading>
        </div>

        <div className="week-calendar-dialog-meta">
          <div className="week-calendar-dialog-date">{formattedDate}</div>
          <div className="week-calendar-dialog-meta-row">
            <Clock size={14} aria-hidden="true" />
            <span>
              {formattedRange} ({duration})
            </span>
          </div>
          {event.location && (
            <div className="week-calendar-dialog-meta-row">
              <MapPin size={14} aria-hidden="true" />
              <span>{event.location}</span>
            </div>
          )}
        </div>

        {event.notes && <p className="week-calendar-dialog-notes">{event.notes}</p>}
      </Dialog>
    </Popover>
  );
}
