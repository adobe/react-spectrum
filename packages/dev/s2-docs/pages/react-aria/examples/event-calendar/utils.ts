import {CalendarDate, parseDate} from '@internationalized/date';
import type {DropTarget, DropTargetDelegate} from '@react-types/shared';
import type {RefObject} from 'react';

export interface SpanCalendarEvent {
  id: string;
  startDate: string;
  endDate?: string;
  startTime?: string;
}

export interface WeekEventSegment<T extends SpanCalendarEvent> {
  event: T;
  eventStart: CalendarDate;
  eventEnd: CalendarDate;
  /** Column index (0–6) where this event segment begins in the week row. */
  startCol: number;
  /** Column index (0–6) where this event segment ends in the week row. */
  endCol: number;
  /** Number of columns spanned within this week row (1–7). */
  span: number;
  /** Vertical lane index (0-based) shared across all 7 days of the week. */
  lane: number;
  /** True when the event started in an earlier week. */
  continuesBefore: boolean;
  /** True when the event continues into a later week. */
  continuesAfter: boolean;
  /** Total duration in days (1 for single-day events). */
  totalDays: number;
}

export interface DayLaneSlot<T extends SpanCalendarEvent> {
  lane: number;
  segment: WeekEventSegment<T>;
  /** True on the first day of this week segment where the visual spanning bar is rendered. */
  isSegmentStart: boolean;
  /** 1-based day index within the overall event (e.g. Day 2 of 3). */
  dayNumber: number;
}

export interface WeekLayout<T extends SpanCalendarEvent> {
  laneCount: number;
  /** Indexed by day column (0–6), then by lane (0..laneCount - 1). */
  slotsByCol: Array<Array<DayLaneSlot<T> | null>>;
}

export function getEventRange(event: SpanCalendarEvent): {
  start: CalendarDate;
  end: CalendarDate;
} {
  let start = parseDate(event.startDate);
  let end = event.endDate ? parseDate(event.endDate) : start;
  if (end.compare(start) < 0) {
    end = start;
  }
  return {start, end};
}

/**
 * Computes non-overlapping horizontal lanes for all single-day and multi-day events
 * intersecting a 7-day week row starting at `weekStart`.
 */
export function buildWeekLayout<T extends SpanCalendarEvent>(
  weekStart: CalendarDate,
  events: T[]
): WeekLayout<T> {
  let weekEnd = weekStart.add({days: 6});
  let segments: Omit<WeekEventSegment<T>, 'lane'>[] = [];

  for (let event of events) {
    let {start, end} = getEventRange(event);
    if (end.compare(weekStart) < 0 || start.compare(weekEnd) > 0) {
      continue;
    }

    let startCol = Math.max(0, start.compare(weekStart));
    let endCol = Math.min(6, end.compare(weekStart));
    let span = endCol - startCol + 1;
    let totalDays = end.compare(start) + 1;

    segments.push({
      event,
      eventStart: start,
      eventEnd: end,
      startCol,
      endCol,
      span,
      continuesBefore: start.compare(weekStart) < 0,
      continuesAfter: end.compare(weekEnd) > 0,
      totalDays
    });
  }

  // Place multi-day / longer-spanning events in top lanes so spanning bars stay aligned.
  segments.sort((a, b) => {
    if (a.startCol !== b.startCol) {
      return a.startCol - b.startCol;
    }
    if (a.span !== b.span) {
      return b.span - a.span;
    }
    if (a.totalDays !== b.totalDays) {
      return b.totalDays - a.totalDays;
    }
    let timeCmp = (a.event.startTime ?? '').localeCompare(b.event.startTime ?? '');
    if (timeCmp !== 0) {
      return timeCmp;
    }
    return a.event.id.localeCompare(b.event.id);
  });

  // Track occupied columns per lane.
  let occupied: boolean[][] = [];
  let placed: WeekEventSegment<T>[] = [];

  for (let seg of segments) {
    let lane = 0;
    while (lane < occupied.length) {
      let conflict = false;
      for (let col = seg.startCol; col <= seg.endCol; col++) {
        if (occupied[lane][col]) {
          conflict = true;
          break;
        }
      }
      if (!conflict) {
        break;
      }
      lane++;
    }

    if (!occupied[lane]) {
      occupied[lane] = Array(7).fill(false);
    }
    for (let col = seg.startCol; col <= seg.endCol; col++) {
      occupied[lane][col] = true;
    }

    placed.push({...seg, lane});
  }

  let laneCount = occupied.length;
  let slotsByCol: Array<Array<DayLaneSlot<T> | null>> = Array.from({length: 7}, () =>
    Array<DayLaneSlot<T> | null>(laneCount).fill(null)
  );

  for (let segment of placed) {
    for (let col = segment.startCol; col <= segment.endCol; col++) {
      let cellDate = weekStart.add({days: col});
      let dayNumber = cellDate.compare(segment.eventStart) + 1;
      slotsByCol[col][segment.lane] = {
        lane: segment.lane,
        segment,
        isSegmentStart: col === segment.startCol,
        dayNumber
      };
    }
  }

  return {laneCount, slotsByCol};
}

/**
 * Resolves pointer coordinates over the calendar grid to the corresponding day cell
 * drop target (`{type: 'item', key: dateKey, dropPosition: 'on'}`).
 */
export class CalendarDropTargetDelegate implements DropTargetDelegate {
  private ref: RefObject<HTMLElement | null>;

  constructor(ref: RefObject<HTMLElement | null>) {
    this.ref = ref;
  }

  getDropTargetFromPoint(x: number, y: number): DropTarget | null {
    let container = this.ref.current;
    if (!container) {
      return null;
    }

    let containerRect = container.getBoundingClientRect();
    let clientX = containerRect.left + x;
    let clientY = containerRect.top + y;
    let cells = container.querySelectorAll<HTMLElement>('[role="gridcell"][data-key]');

    for (let cell of cells) {
      let rect = cell.getBoundingClientRect();
      if (
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom
      ) {
        let key = cell.getAttribute('data-key');
        if (key) {
          return {type: 'item', key, dropPosition: 'on'};
        }
      }
    }

    return null;
  }
}
