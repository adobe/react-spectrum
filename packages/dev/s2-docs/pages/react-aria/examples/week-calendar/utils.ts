import {
  CalendarDate,
  CalendarDateTime,
  DateFormatter,
  Time,
  toCalendarDate,
  toCalendarDateTime
} from '@internationalized/date';

export type WeekEventCategory = 'design' | 'engineering' | 'meeting' | 'launch';

export interface CalendarWeekEvent {
  id: string;
  title: string;
  start: CalendarDateTime;
  end: CalendarDateTime;
  category: WeekEventCategory;
  location?: string;
  notes?: string;
}

export interface PositionedWeekEvent {
  event: CalendarWeekEvent;
  colIndex: number;
  colCount: number;
  startMinutes: number;
  endMinutes: number;
  durationMinutes: number;
}

export const START_HOUR = 8;
export const END_HOUR = 19;
export const HOUR_HEIGHT = 48;
export const SNAP_MINUTES = 15;
export const MIN_DURATION_MINUTES = 30;

export const CATEGORIES: WeekEventCategory[] = ['design', 'engineering', 'meeting', 'launch'];

export const CATEGORY_LABELS: Record<WeekEventCategory, string> = {
  design: 'Design',
  engineering: 'Engineering',
  meeting: 'Meeting',
  launch: 'Launch'
};

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function getTimeMinutes(dt: CalendarDateTime | Time): number {
  return dt.hour * 60 + dt.minute;
}

export function snapMinutes(minutes: number, step = SNAP_MINUTES): number {
  return Math.round(minutes / step) * step;
}

export function getEventDurationMinutes(event: {
  start: CalendarDateTime;
  end: CalendarDateTime;
}): number {
  return Math.max(MIN_DURATION_MINUTES, getTimeMinutes(event.end) - getTimeMinutes(event.start));
}

export function setTimeMinutes(
  date: CalendarDate | CalendarDateTime,
  totalMinutes: number
): CalendarDateTime {
  let clamped = clamp(Math.round(totalMinutes), 0, 23 * 60 + 59);
  let hour = Math.floor(clamped / 60);
  let minute = clamped % 60;
  return toCalendarDateTime(toCalendarDate(date), new Time(hour, minute));
}

export function moveEventBy(
  event: CalendarWeekEvent,
  deltaDays: number,
  deltaMinutes: number,
  startHour = START_HOUR,
  endHour = END_HOUR
): {start: CalendarDateTime; end: CalendarDateTime} {
  let duration = getEventDurationMinutes(event);
  let minStart = startHour * 60;
  let maxStart = Math.max(minStart, endHour * 60 - duration);
  let nextStartMinutes = clamp(
    snapMinutes(getTimeMinutes(event.start) + deltaMinutes),
    minStart,
    maxStart
  );
  let nextDate = toCalendarDate(event.start).add({days: deltaDays});
  let nextStart = setTimeMinutes(nextDate, nextStartMinutes);
  let nextEnd = nextStart.add({minutes: duration});
  return {start: nextStart, end: nextEnd};
}

export function resizeEventEdge(
  event: CalendarWeekEvent,
  edge: 'start' | 'end',
  targetMinutes: number,
  startHour = START_HOUR,
  endHour = END_HOUR,
  minDuration = MIN_DURATION_MINUTES
): {start: CalendarDateTime; end: CalendarDateTime} {
  let startMinutes = getTimeMinutes(event.start);
  let endMinutes = getTimeMinutes(event.end);
  let date = toCalendarDate(event.start);

  if (edge === 'start') {
    let clamped = clamp(snapMinutes(targetMinutes), startHour * 60, endMinutes - minDuration);
    return {
      start: setTimeMinutes(date, clamped),
      end: event.end
    };
  }

  let clamped = clamp(snapMinutes(targetMinutes), startMinutes + minDuration, endHour * 60);
  return {
    start: event.start,
    end: setTimeMinutes(date, clamped)
  };
}

export function formatDuration(minutes: number): string {
  let hours = Math.floor(minutes / 60);
  let mins = minutes % 60;
  if (hours === 0) {
    return `${mins}m`;
  }
  if (mins === 0) {
    return `${hours}h`;
  }
  return `${hours}h ${mins}m`;
}

/**
 * Formats a date or time value consistently across Node SSR and browser ICU implementations
 * by normalizing narrow/thin spaces.
 */
export function formatDateValue(formatter: DateFormatter, date: Date): string {
  return formatter.format(date).replace(/[\u2009\u202f]/g, ' ');
}

/**
 * Formats a date or time range consistently across Node SSR and browser ICU implementations
 * by normalizing narrow/thin spaces.
 */
export function formatDateRange(formatter: DateFormatter, start: Date, end: Date): string {
  return formatter.formatRange(start, end).replace(/[\u2009\u202f]/g, ' ');
}

/**
 * Computes side-by-side column placements for overlapping events within a single day.
 */
export function layoutDayEvents(events: CalendarWeekEvent[]): PositionedWeekEvent[] {
  if (events.length === 0) {
    return [];
  }

  let sorted = [...events].sort((a, b) => {
    let startDiff = getTimeMinutes(a.start) - getTimeMinutes(b.start);
    if (startDiff !== 0) {
      return startDiff;
    }
    let durDiff = getEventDurationMinutes(b) - getEventDurationMinutes(a);
    if (durDiff !== 0) {
      return durDiff;
    }
    return a.id.localeCompare(b.id);
  });

  // Partition into overlapping clusters so non-overlapping events span the full day width.
  let clusters: CalendarWeekEvent[][] = [];
  let currentCluster: CalendarWeekEvent[] = [];
  let clusterEnd = -1;

  for (let event of sorted) {
    let startMin = getTimeMinutes(event.start);
    let endMin = getTimeMinutes(event.end);
    if (currentCluster.length === 0 || startMin < clusterEnd) {
      currentCluster.push(event);
      clusterEnd = Math.max(clusterEnd, endMin);
    } else {
      clusters.push(currentCluster);
      currentCluster = [event];
      clusterEnd = endMin;
    }
  }
  if (currentCluster.length > 0) {
    clusters.push(currentCluster);
  }

  let result: PositionedWeekEvent[] = [];
  for (let cluster of clusters) {
    let columnEnds: number[] = [];
    let assignments: Array<{event: CalendarWeekEvent; colIndex: number}> = [];

    for (let event of cluster) {
      let startMin = getTimeMinutes(event.start);
      let endMin = getTimeMinutes(event.end);
      let colIndex = columnEnds.findIndex(end => end <= startMin);
      if (colIndex === -1) {
        colIndex = columnEnds.length;
        columnEnds.push(endMin);
      } else {
        columnEnds[colIndex] = endMin;
      }
      assignments.push({event, colIndex});
    }

    let colCount = columnEnds.length;
    for (let {event, colIndex} of assignments) {
      let startMinutes = getTimeMinutes(event.start);
      let endMinutes = getTimeMinutes(event.end);
      result.push({
        event,
        colIndex,
        colCount,
        startMinutes,
        endMinutes,
        durationMinutes: Math.max(MIN_DURATION_MINUTES, endMinutes - startMinutes)
      });
    }
  }

  return result;
}
