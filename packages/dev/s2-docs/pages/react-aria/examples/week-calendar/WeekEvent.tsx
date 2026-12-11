import React, {type RefObject, useContext, useRef, useState} from 'react';
import {type CalendarDateTime} from '@internationalized/date';
import {useGridCell} from 'react-aria/private/grid/useGridCell';
import {useFocusRing} from 'react-aria/useFocusRing';
import {useMove} from 'react-aria/useMove';
import {useKeyboard} from 'react-aria/useKeyboard';
import {usePress} from 'react-aria/usePress';
import {mergeProps} from 'react-aria/mergeProps';
import {announce} from 'react-aria/private/live-announcer/LiveAnnouncer';
import {type GridNode} from 'react-stately/private/grid/GridCollection';
import {WeekCalendarContext} from './WeekCalendar';
import {WeekEventPopover} from './WeekEventPopover';
import {
  type CalendarWeekEvent,
  type PositionedWeekEvent,
  MIN_DURATION_MINUTES,
  SNAP_MINUTES,
  clamp,
  formatDateRange,
  formatDateValue,
  getTimeMinutes,
  moveEventBy,
  resizeEventEdge,
  setTimeMinutes
} from './utils';

const DRAG_THRESHOLD_PX = 4;

interface DragPreviewState {
  deltaDays: number;
  start: CalendarDateTime;
  end: CalendarDateTime;
  translateX: number;
  translateY: number;
}

interface WeekEventProps {
  cell: GridNode<CalendarWeekEvent>;
  positioned: PositionedWeekEvent;
  dayIndex: number;
  columnRef: RefObject<HTMLDivElement | null>;
}

export function WeekEvent({cell, positioned, dayIndex, columnRef}: WeekEventProps) {
  let {
    state,
    direction,
    timeZone,
    startHour,
    endHour,
    hourHeight,
    fullDateFormatter,
    timeFormatter,
    onMoveEvent,
    onDeleteEvent,
    onDragTargetDayChange
  } = useContext(WeekCalendarContext)!;

  let event = cell.value!;
  let eventRef = useRef<HTMLDivElement>(null);
  let [dragPreview, setDragPreview] = useState<DragPreviewState | null>(null);

  let rawDeltaXRef = useRef(0);
  let rawDeltaYRef = useRef(0);
  let didDragRef = useRef(false);
  let latestDragRef = useRef<DragPreviewState | null>(null);

  let isSelected =
    state.selectionManager.isFocused && state.selectionManager.focusedKey === event.id;
  let [isPopoverOpen, setPopoverOpen] = useState(false);

  let {gridCellProps} = useGridCell(
    {node: cell, focusMode: 'cell', shouldSelectOnPressUp: true},
    state,
    eventRef
  );
  let {focusProps, isFocusVisible} = useFocusRing();

  let announceMoved = (nextStart: CalendarDateTime, nextEnd: CalendarDateTime) => {
    let dayLabel = fullDateFormatter.format(nextStart.toDate(timeZone));
    let timeLabel = formatDateRange(
      timeFormatter,
      nextStart.toDate(timeZone),
      nextEnd.toDate(timeZone)
    );
    announce(`Moved ${event.title} to ${dayLabel}, ${timeLabel}`, 'polite');
  };

  let {moveProps} = useMove({
    onMoveStart() {
      rawDeltaXRef.current = 0;
      rawDeltaYRef.current = 0;
      didDragRef.current = false;
      latestDragRef.current = null;
    },
    onMove(e) {
      if (e.pointerType === 'keyboard') {
        return;
      }

      rawDeltaXRef.current += e.deltaX;
      rawDeltaYRef.current += e.deltaY;

      if (!didDragRef.current) {
        if (Math.hypot(rawDeltaXRef.current, rawDeltaYRef.current) < DRAG_THRESHOLD_PX) {
          return;
        }
        didDragRef.current = true;
        state.selectionManager.setFocusedKey(event.id);
      }

      let colWidth = columnRef.current?.getBoundingClientRect().width || 120;
      let signedDeltaX = direction === 'rtl' ? -rawDeltaXRef.current : rawDeltaXRef.current;
      let deltaDays = clamp(Math.round(signedDeltaX / colWidth), -dayIndex, 6 - dayIndex);
      let deltaMinutes = (rawDeltaYRef.current / hourHeight) * 60;

      let {start, end} = moveEventBy(event, deltaDays, deltaMinutes, startHour, endHour);
      let snappedDeltaMinutes = getTimeMinutes(start) - getTimeMinutes(event.start);
      let translateX = (direction === 'rtl' ? -deltaDays : deltaDays) * colWidth;
      let translateY = (snappedDeltaMinutes / 60) * hourHeight;

      let nextPreview: DragPreviewState = {
        deltaDays,
        start,
        end,
        translateX,
        translateY
      };
      latestDragRef.current = nextPreview;
      setDragPreview(nextPreview);
      onDragTargetDayChange(dayIndex + deltaDays);
    },
    onMoveEnd() {
      let preview = latestDragRef.current;
      latestDragRef.current = null;
      // Wait for onPress (below) to run first.
      requestAnimationFrame(() => (didDragRef.current = false));
      setDragPreview(null);
      onDragTargetDayChange(null);

      if (preview) {
        let changed =
          preview.start.compare(event.start) !== 0 || preview.end.compare(event.end) !== 0;
        if (changed) {
          onMoveEvent(event.id, preview.start, preview.end);
          announceMoved(preview.start, preview.end);
        }
      }
    }
  });

  // Plain arrow keys navigate the grid; Alt+Arrow moves the focused event via useKeyboard below.
  let {onKeyDown: _ignoredMoveKeyDown, ...pointerMoveProps} = moveProps;

  let nudgeEvent = (deltaDays: number, deltaMinutes: number) => {
    let {start, end} = moveEventBy(event, deltaDays, deltaMinutes, startHour, endHour);
    if (start.compare(event.start) !== 0 || end.compare(event.end) !== 0) {
      setPopoverOpen(false);
      onMoveEvent(event.id, start, end);
      announceMoved(start, end);
    }
  };

  let dayStep = direction === 'rtl' ? -1 : 1;

  let {keyboardProps} = useKeyboard({
    allowRepeats: true,
    shortcuts: {
      'Alt+ArrowUp': e => {
        if (e.target !== eventRef.current) {
          return false;
        }
        nudgeEvent(0, -SNAP_MINUTES);
      },
      'Alt+ArrowDown': e => {
        if (e.target !== eventRef.current) {
          return false;
        }
        nudgeEvent(0, SNAP_MINUTES);
      },
      'Shift+Alt+ArrowUp': e => {
        if (e.target !== eventRef.current) {
          return false;
        }
        nudgeEvent(0, -60);
      },
      'Shift+Alt+ArrowDown': e => {
        if (e.target !== eventRef.current) {
          return false;
        }
        nudgeEvent(0, 60);
      },
      'Alt+ArrowLeft': e => {
        if (e.target !== eventRef.current) {
          return false;
        }
        nudgeEvent(-dayStep, 0);
      },
      'Alt+ArrowRight': e => {
        if (e.target !== eventRef.current) {
          return false;
        }
        nudgeEvent(dayStep, 0);
      },
      Delete: e => {
        if (e.target !== eventRef.current || !onDeleteEvent) {
          return false;
        }
        onDeleteEvent(event.id);
      },
      Backspace: e => {
        if (e.target !== eventRef.current || !onDeleteEvent) {
          return false;
        }
        onDeleteEvent(event.id);
      }
    }
  });

  let {pressProps} = usePress({
    onPress() {
      if (!didDragRef.current) {
        state.selectionManager.setFocusedKey(event.id);
        setPopoverOpen(true);
      }
    }
  });

  let displayStart = dragPreview ? dragPreview.start : event.start;
  let displayEnd = dragPreview ? dragPreview.end : event.end;
  let timeRangeText = formatDateRange(
    timeFormatter,
    displayStart.toDate(timeZone),
    displayEnd.toDate(timeZone)
  );
  let dayLabel = fullDateFormatter.format(event.start.toDate(timeZone));

  let top = ((positioned.startMinutes - startHour * 60) / 60) * hourHeight;
  let height = Math.max((positioned.durationMinutes / 60) * hourHeight, 22);
  let isCompact = height < 34;
  let showLocation = Boolean(event.location) && height >= 68;

  let widthPercent = 100 / positioned.colCount;
  let leftPercent = positioned.colIndex * widthPercent;

  return (
    <>
      <div
        {...mergeProps(gridCellProps, focusProps, pressProps, pointerMoveProps, keyboardProps)}
        ref={eventRef}
        aria-expanded={isPopoverOpen}
        aria-haspopup="dialog"
        aria-label={`${event.title}, ${dayLabel}, ${timeRangeText}`}
        className="week-calendar-event"
        data-category={event.category}
        data-selected={isSelected || undefined}
        data-dragging={dragPreview != null || undefined}
        data-compact={isCompact || undefined}
        data-narrow={positioned.colCount > 1 || undefined}
        data-popover-open={isPopoverOpen || undefined}
        data-focus-visible={isFocusVisible || undefined}
        style={{
          top,
          height,
          insetInlineStart: `calc(${leftPercent}% + 2px)`,
          width: `calc(${widthPercent}% - 4px)`,
          transform: dragPreview
            ? `translate3d(${dragPreview.translateX}px, ${dragPreview.translateY}px, 0)`
            : undefined,
          touchAction: 'none'
        }}>
        <ResizeHandle
          edge="start"
          event={event}
          isEventSelected={isSelected}
          onReturnFocus={() => eventRef.current?.focus({preventScroll: true})}
        />

        <div className="week-calendar-event-content">
          <div className="week-calendar-event-title">{event.title}</div>
          <div className="week-calendar-event-time">{timeRangeText}</div>
          {showLocation && <div className="week-calendar-event-location">{event.location}</div>}
        </div>

        <ResizeHandle
          edge="end"
          event={event}
          isEventSelected={isSelected}
          onReturnFocus={() => eventRef.current?.focus({preventScroll: true})}
        />
      </div>

      <WeekEventPopover
        event={event}
        triggerRef={eventRef}
        isOpen={isPopoverOpen}
        onOpenChange={setPopoverOpen}
        onDelete={onDeleteEvent ? () => onDeleteEvent(event.id) : undefined}
      />
    </>
  );
}

interface ResizeHandleProps {
  edge: 'start' | 'end';
  event: CalendarWeekEvent;
  isEventSelected: boolean;
  onReturnFocus: () => void;
}

function ResizeHandle({edge, event, isEventSelected, onReturnFocus}: ResizeHandleProps) {
  let {state, timeZone, startHour, endHour, hourHeight, timeFormatter, onResizeEvent} =
    useContext(WeekCalendarContext)!;

  let ref = useRef<HTMLDivElement>(null);
  let [isResizing, setResizing] = useState(false);

  let startMinutes = getTimeMinutes(event.start);
  let endMinutes = getTimeMinutes(event.end);
  let valueMin = edge === 'start' ? startHour * 60 : startMinutes + MIN_DURATION_MINUTES;
  let valueMax = edge === 'start' ? endMinutes - MIN_DURATION_MINUTES : endHour * 60;
  let valueNow = edge === 'start' ? startMinutes : endMinutes;

  let rawEdgeMinutesRef = useRef(valueNow);
  let {focusProps, isFocusVisible} = useFocusRing();

  let resizeTo = (targetMinutes: number) => {
    let {start, end} = resizeEventEdge(
      event,
      edge,
      targetMinutes,
      startHour,
      endHour,
      MIN_DURATION_MINUTES
    );
    if (start.compare(event.start) !== 0 || end.compare(event.end) !== 0) {
      onResizeEvent(event.id, start, end);
    }
  };

  let {moveProps} = useMove({
    onMoveStart() {
      state.selectionManager.setFocusedKey(event.id);
      rawEdgeMinutesRef.current = valueNow;
      setResizing(true);
    },
    onMove(e) {
      if (e.pointerType === 'keyboard') {
        return;
      }
      rawEdgeMinutesRef.current += (e.deltaY / hourHeight) * 60;
      resizeTo(rawEdgeMinutesRef.current);
    },
    onMoveEnd() {
      setResizing(false);
    }
  });

  let {onKeyDown: _ignoredMoveKeyDown, ...pointerMoveProps} = moveProps;

  let {keyboardProps} = useKeyboard({
    allowRepeats: true,
    shortcuts: {
      ArrowUp: () => resizeTo(valueNow - SNAP_MINUTES),
      ArrowDown: () => resizeTo(valueNow + SNAP_MINUTES),
      'Shift+ArrowUp': () => resizeTo(valueNow - 60),
      'Shift+ArrowDown': () => resizeTo(valueNow + 60),
      Home: () => resizeTo(valueMin),
      End: () => resizeTo(valueMax),
      Escape: () => onReturnFocus()
    }
  });

  let valueText = formatDateValue(
    timeFormatter,
    setTimeMinutes(event.start, valueNow).toDate(timeZone)
  );

  return (
    <div
      {...mergeProps(pointerMoveProps, keyboardProps, focusProps)}
      ref={ref}
      role="slider"
      tabIndex={isEventSelected ? 0 : -1}
      aria-label={`Resize ${edge === 'start' ? 'start' : 'end'} time of ${event.title}`}
      aria-orientation="vertical"
      aria-valuemin={valueMin}
      aria-valuemax={valueMax}
      aria-valuenow={valueNow}
      aria-valuetext={valueText}
      className="week-calendar-resize-handle"
      data-edge={edge}
      data-resizing={isResizing || undefined}
      data-focus-visible={isFocusVisible || undefined}
      style={{touchAction: 'none'}}
    />
  );
}
