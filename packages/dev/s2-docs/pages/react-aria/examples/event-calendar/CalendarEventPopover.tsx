import React, {useContext} from 'react';
import {Dialog, Heading} from 'react-aria-components/Dialog';
import {Popover} from 'vanilla-starter/Popover';
import {Clock, MapPin} from 'lucide-react';
import {type WeekEventSegment} from './utils';
import {CATEGORY_LABELS, CalendarContext, type CalendarEvent} from './EventCalendar';

interface CalendarEventPopoverProps {
  segment: WeekEventSegment<CalendarEvent>;
}

export function CalendarEventPopover({segment}: CalendarEventPopoverProps) {
  let {timeZone, fullDateFormatter} = useContext(CalendarContext)!;
  let {event, eventStart, eventEnd, totalDays} = segment;
  let formattedDate =
    totalDays > 1
      ? `${fullDateFormatter.format(eventStart.toDate(timeZone))} – ${fullDateFormatter.format(eventEnd.toDate(timeZone))}`
      : fullDateFormatter.format(eventStart.toDate(timeZone));

  let timeRange = event.startTime
    ? event.endTime
      ? `${event.startTime} – ${event.endTime}`
      : event.startTime
    : totalDays > 1
      ? `All day (${totalDays} days)`
      : null;

  return (
    <Popover placement="bottom start" className="event-calendar-popover" offset={0}>
      <Dialog className="event-calendar-dialog">
        <div className="event-calendar-dialog-header">
          <span className="event-calendar-category-pill" data-category={event.category}>
            <span className="event-calendar-event-dot" aria-hidden="true" />
            {CATEGORY_LABELS[event.category]}
          </span>
          <Heading slot="title" className="event-calendar-dialog-title">
            {event.title}
          </Heading>
        </div>

        <div className="event-calendar-dialog-meta">
          <div className="event-calendar-dialog-date">{formattedDate}</div>
          {timeRange && (
            <div className="event-calendar-dialog-meta-row">
              <Clock size={14} aria-hidden="true" />
              <span>{timeRange}</span>
            </div>
          )}
          {event.location && (
            <div className="event-calendar-dialog-meta-row">
              <MapPin size={14} aria-hidden="true" />
              <span>{event.location}</span>
            </div>
          )}
        </div>

        {event.notes && <p className="event-calendar-dialog-notes">{event.notes}</p>}
      </Dialog>
    </Popover>
  );
}
