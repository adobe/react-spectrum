import React, { useRef, useState } from 'react';
import { useFocusRing, useMove, useKeyboard, mergeProps } from 'react-aria';
import { useGridCell } from 'react-aria/private/grid/useGridCell';
import { announce } from 'react-aria/private/live-announcer/LiveAnnouncer';
import { type GridNode, GridCollection } from 'react-stately/private/grid/GridCollection';
import type { GridState } from 'react-stately/private/grid/useGridState';
import { Clip, Track, getNeighborBounds, roundTime, clamp, formatTime, WAVEFORM_BARS } from './Timeline';

export interface TimelineClipProps {
  cell: GridNode<Clip>;
  track: Track;
  state: GridState<Clip, GridCollection<Clip>>;
  allClips: Clip[];
  duration: number;
  minClipDuration: number;
  pxPerSecond: number;
  isSelected: boolean;
  onSelectClip: (clipId: string) => void;
  onMoveClip: (clipId: string, start: number) => void;
  onTrimClip: (clipId: string, start: number, duration: number) => void;
}

export function TimelineClip({
  cell, track, state, allClips, duration, minClipDuration, pxPerSecond, isSelected, onSelectClip, onMoveClip, onTrimClip
}: TimelineClipProps) {
  let clip = cell.value!;
  let clipRef = useRef<HTMLDivElement>(null);
  let [isDragging, setDragging] = useState(false);
  let rawStartRef = useRef(clip.start);
  let latestStartRef = useRef(clip.start);

  let { gridCellProps } = useGridCell(
    { node: cell, focusMode: 'cell', shouldSelectOnPressUp: true },
    state,
    clipRef
  );
  let { focusProps, isFocusVisible } = useFocusRing();

  let { moveProps } = useMove({
    onMoveStart() {
      onSelectClip(clip.id);
      rawStartRef.current = clip.start;
      latestStartRef.current = clip.start;
      setDragging(true);
    },
    onMove(e) {
      let { minStart, maxEnd } = getNeighborBounds(allClips, clip, duration);
      let maxStart = Math.max(minStart, roundTime(maxEnd - clip.duration));
      rawStartRef.current += e.deltaX / pxPerSecond;
      let nextStart = clamp(roundTime(rawStartRef.current), minStart, maxStart);
      latestStartRef.current = nextStart;
      onMoveClip(clip.id, nextStart);
    },
    onMoveEnd() {
      setDragging(false);
      let start = latestStartRef.current;
      let end = roundTime(start + clip.duration);
      announce(
        `Moved ${clip.label} to ${formatTime(start, duration)} through ${formatTime(end, duration)}`,
        'polite'
      );
    }
  });

  // Only use pointer handlers from useMove; plain arrows navigate the grid,
  // while Alt+Arrow nudges the focused clip via useKeyboard below.
  let { onKeyDown: _ignoredMoveKeyDown, ...pointerMoveProps } = moveProps;

  let nudgeClip = (delta: number) => {
    let { minStart, maxEnd } = getNeighborBounds(allClips, clip, duration);
    let maxStart = Math.max(minStart, roundTime(maxEnd - clip.duration));
    let nextStart = clamp(roundTime(clip.start + delta), minStart, maxStart);
    if (nextStart !== clip.start) {
      onMoveClip(clip.id, nextStart);
      let end = roundTime(nextStart + clip.duration);
      announce(
        `Moved ${clip.label} to ${formatTime(nextStart, duration)} through ${formatTime(end, duration)}`,
        'polite'
      );
    }
  };

  let { keyboardProps: nudgeKeyboardProps } = useKeyboard({
    allowRepeats: true,
    shortcuts: {
      'Alt+ArrowLeft': e => {
        if (e.target !== clipRef.current) {
          return false;
        }
        nudgeClip(-0.5);
      },
      'Alt+ArrowRight': e => {
        if (e.target !== clipRef.current) {
          return false;
        }
        nudgeClip(0.5);
      },
      'Shift+Alt+ArrowLeft': e => {
        if (e.target !== clipRef.current) {
          return false;
        }
        nudgeClip(-2);
      },
      'Shift+Alt+ArrowRight': e => {
        if (e.target !== clipRef.current) {
          return false;
        }
        nudgeClip(2);
      }
    }
  });

  let width = clip.duration * pxPerSecond;
  let waveCount = Math.max(6, Math.floor((width - 20) / 5));

  return (
    <div
      {...mergeProps(gridCellProps, focusProps, pointerMoveProps, nudgeKeyboardProps, {
        onPointerDown: (e: React.PointerEvent) => {
          if (e.button === 0) {
            onSelectClip(clip.id);
            clipRef.current?.focus({ preventScroll: true });
          }
        }
      })}
      ref={clipRef}
      aria-selected={isSelected}
      aria-label={`${clip.label}, ${track.name} track, ${formatTime(clip.start, duration)} to ${formatTime(clip.start + clip.duration, duration)}`}
      className="timeline-clip"
      data-track={track.kind}
      data-selected={isSelected || undefined}
      data-dragging={isDragging || undefined}
      data-focus-visible={isFocusVisible || undefined}
      style={{
        left: clip.start * pxPerSecond,
        width,
        touchAction: 'none'
      }}>
      <TrimHandle
        edge="start"
        clip={clip}
        allClips={allClips}
        duration={duration}
        minClipDuration={minClipDuration}
        pxPerSecond={pxPerSecond}
        isClipSelected={isSelected}
        onSelectClip={onSelectClip}
        onTrimClip={onTrimClip}
        onReturnFocus={() => clipRef.current?.focus({ preventScroll: true })} />

      <div className="timeline-clip-header">
        <span className="timeline-clip-title">{clip.label}</span>
        {width >= 96 && <span className="timeline-clip-duration">{clip.duration.toFixed(1)}s</span>}
      </div>

      {track.kind === 'video' && <div className="timeline-clip-filmstrip" aria-hidden="true" />}
      {track.kind === 'overlay' && (
        <div className="timeline-clip-overlay-band" aria-hidden="true" />
      )}
      {track.kind === 'audio' && (
        <div className="timeline-clip-waveform" aria-hidden="true">
          {Array.from({ length: waveCount }, (_, i) => (
            <span
              key={i}
              className="timeline-wave-bar"
              style={{ height: `${WAVEFORM_BARS[i % WAVEFORM_BARS.length]}%` }} />
          ))}
        </div>
      )}

      <TrimHandle
        edge="end"
        clip={clip}
        allClips={allClips}
        duration={duration}
        minClipDuration={minClipDuration}
        pxPerSecond={pxPerSecond}
        isClipSelected={isSelected}
        onSelectClip={onSelectClip}
        onTrimClip={onTrimClip}
        onReturnFocus={() => clipRef.current?.focus({ preventScroll: true })} />
    </div>
  );
}

interface TrimHandleProps {
  edge: 'start' | 'end';
  clip: Clip;
  allClips: Clip[];
  duration: number;
  minClipDuration: number;
  pxPerSecond: number;
  isClipSelected: boolean;
  onSelectClip: (clipId: string) => void;
  onTrimClip: (clipId: string, start: number, duration: number) => void;
  onReturnFocus: () => void;
}

function TrimHandle({
  edge, clip, allClips, duration, minClipDuration, pxPerSecond, isClipSelected, onSelectClip, onTrimClip, onReturnFocus
}: TrimHandleProps) {
  let ref = useRef<HTMLDivElement>(null);
  let [isTrimming, setTrimming] = useState(false);
  let rawEdgeRef = useRef(edge === 'start' ? clip.start : clip.start + clip.duration);
  let latestRangeRef = useRef({ start: clip.start, duration: clip.duration });

  let { focusProps, isFocusVisible } = useFocusRing();

  let { minStart, maxEnd } = getNeighborBounds(allClips, clip, duration);
  let clipEnd = roundTime(clip.start + clip.duration);
  let valueMin = edge === 'start' ? minStart : roundTime(clip.start + minClipDuration);
  let valueMax = edge === 'start' ? roundTime(clipEnd - minClipDuration) : maxEnd;
  let valueNow = edge === 'start' ? clip.start : clipEnd;

  let announceTrim = (start: number, nextDuration: number) => {
    let end = roundTime(start + nextDuration);
    announce(
      `Trimmed ${clip.label} to ${formatTime(start, duration)} through ${formatTime(end, duration)}, ${nextDuration.toFixed(1)} seconds`,
      'polite'
    );
  };

  let trimToEdge = (targetValue: number, shouldAnnounce = false) => {
    let clampedValue = clamp(roundTime(targetValue), valueMin, valueMax);
    let nextStart = edge === 'start' ? clampedValue : clip.start;
    let nextDuration = edge === 'start' ? roundTime(clipEnd - clampedValue) : roundTime(clampedValue - clip.start);

    if (nextStart !== clip.start || nextDuration !== clip.duration) {
      latestRangeRef.current = { start: nextStart, duration: nextDuration };
      onTrimClip(clip.id, nextStart, nextDuration);
      if (shouldAnnounce) {
        announceTrim(nextStart, nextDuration);
      }
    }
  };

  let { moveProps } = useMove({
    onMoveStart() {
      onSelectClip(clip.id);
      rawEdgeRef.current = valueNow;
      latestRangeRef.current = { start: clip.start, duration: clip.duration };
      setTrimming(true);
    },
    onMove(e) {
      rawEdgeRef.current += e.deltaX / pxPerSecond;
      trimToEdge(rawEdgeRef.current);
    },
    onMoveEnd() {
      setTrimming(false);
      let { start, duration: nextDuration } = latestRangeRef.current;
      announceTrim(start, nextDuration);
    }
  });

  let { onKeyDown: _ignoredMoveKeyDown, ...pointerMoveProps } = moveProps;

  let { keyboardProps } = useKeyboard({
    allowRepeats: true,
    shortcuts: {
      ArrowLeft: () => trimToEdge(valueNow - 0.5, true),
      ArrowRight: () => trimToEdge(valueNow + 0.5, true),
      'Shift+ArrowLeft': () => trimToEdge(valueNow - 2, true),
      'Shift+ArrowRight': () => trimToEdge(valueNow + 2, true),
      Home: () => trimToEdge(valueMin, true),
      End: () => trimToEdge(valueMax, true),
      Escape: () => onReturnFocus()
    }
  });

  return (
    <div
      {...mergeProps(pointerMoveProps, keyboardProps, focusProps, {
        onFocus: () => onSelectClip(clip.id),
        onPointerDown: (e: React.PointerEvent) => {
          if (e.button === 0) {
            onSelectClip(clip.id);
            ref.current?.focus({ preventScroll: true });
          }
        }
      })}
      ref={ref}
      role="slider"
      tabIndex={isClipSelected ? 0 : -1}
      aria-label={`Trim ${edge} of ${clip.label}`}
      aria-orientation="horizontal"
      aria-valuemin={valueMin}
      aria-valuemax={valueMax}
      aria-valuenow={valueNow}
      aria-valuetext={formatTime(valueNow, duration)}
      className="timeline-trim-handle"
      data-edge={edge}
      data-trimming={isTrimming || undefined}
      data-focus-visible={isFocusVisible || undefined}
      style={{ touchAction: 'none' }} />
  );
}
