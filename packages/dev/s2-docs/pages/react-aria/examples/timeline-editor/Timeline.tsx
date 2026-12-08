'use client';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useGrid} from 'react-aria/private/grid/useGrid';
import {useGridState} from 'react-stately/private/grid/useGridState';
import {GridCollection} from 'react-stately/private/grid/GridCollection';
import {useScrollWheel} from 'react-aria/private/interactions/useScrollWheel';
import {useFocusWithin} from 'react-aria/useFocusWithin';
import {useHover} from 'react-aria/useHover';
import {useCollator} from 'react-aria/useCollator';
import {useLocale} from 'react-aria/I18nProvider';
import type {Key} from '@react-types/shared';
import {Film, Layers, Volume2} from 'lucide-react';
import './TimelineEditor.css';
import { TimelineKeyboardDelegate } from './TimelineKeyboardDelegate';
import { TimelineRuler } from './TimelineRuler';
import { TimelinePlayhead } from './TimelinePlayhead';
import { TimelineTrack } from './TimelineTrack';

export type TrackKind = 'video' | 'overlay' | 'audio';

export interface Track {
  id: string;
  name: string;
  code: string;
  kind: TrackKind;
}

export interface Clip {
  id: string;
  track: string;
  label: string;
  start: number;
  duration: number;
}

export const WAVEFORM_BARS = [
  35, 62, 48, 84, 72, 40, 92, 66, 54, 78, 88, 46, 60, 96, 58, 70, 44, 82, 74, 52, 90, 64, 38, 76,
  86, 50, 68, 94, 56, 42, 80, 62
];

export function roundTime(seconds: number): number {
  return Math.round(seconds * 10) / 10;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function formatTime(seconds: number, totalDuration?: number): string {
  let clamped = totalDuration != null ? clamp(seconds, 0, totalDuration) : Math.max(0, seconds);
  let mins = Math.floor(clamped / 60);
  let secs = Math.floor(clamped % 60);
  let tenths = Math.floor((clamped - Math.floor(clamped) + 1e-6) * 10);
  if (tenths === 10) {
    secs += 1;
    tenths = 0;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function getNeighborBounds(
  clips: Clip[],
  target: Clip,
  totalDuration: number
): {minStart: number; maxEnd: number} {
  let minStart = 0;
  let maxEnd = totalDuration;
  let targetEnd = target.start + target.duration;

  for (let other of clips) {
    if (other.track !== target.track || other.id === target.id) {
      continue;
    }
    let otherEnd = other.start + other.duration;
    if (otherEnd <= target.start + 1e-6) {
      minStart = Math.max(minStart, otherEnd);
    }
    if (other.start >= targetEnd - 1e-6) {
      maxEnd = Math.min(maxEnd, other.start);
    }
  }
  return {minStart: roundTime(minStart), maxEnd: roundTime(maxEnd)};
}

export interface TimelineProps {
  tracks: Track[];
  clips: Clip[];
  duration: number;
  minClipDuration?: number;
  playhead: number;
  pxPerSecond: number;
  minZoom?: number;
  maxZoom?: number;
  selectedClipId: string | null;
  'aria-label'?: string;
  onPlayheadChange: (time: number) => void;
  onZoomChange?: (pxPerSecond: number) => void;
  onSelectClip: (clipId: string | null) => void;
  onMoveClip: (clipId: string, start: number) => void;
  onTrimClip: (clipId: string, start: number, duration: number) => void;
  onScrubStart?: () => void;
  renderTrackIcon?: (track: Track) => React.ReactNode;
}

export function Timeline({
  tracks,
  clips,
  duration,
  minClipDuration = 1,
  playhead,
  pxPerSecond,
  minZoom = 28,
  maxZoom = 110,
  selectedClipId,
  'aria-label': ariaLabel = 'Timeline clips',
  onPlayheadChange,
  onZoomChange,
  onSelectClip,
  onMoveClip,
  onTrimClip,
  onScrubStart,
  renderTrackIcon
}: TimelineProps) {
  let [isScrubbing, setIsScrubbing] = useState(false);
  let [isTimelineFocused, setTimelineFocused] = useState(false);

  let tracksRef = useRef<HTMLDivElement>(null);
  let viewportRef = useRef<HTMLDivElement>(null);
  let playheadRef = useRef<HTMLDivElement>(null);
  let altPressedRef = useRef(false);
  let playheadValueRef = useRef(playhead);
  let zoomValueRef = useRef(pxPerSecond);

  playheadValueRef.current = playhead;
  zoomValueRef.current = pxPerSecond;

  let tracksById = useMemo(() => new Map(tracks.map(track => [track.id, track])), [tracks]);

  let collection = useMemo(() => {
    let clipsByTrack = new Map<string, Clip[]>();
    for (let track of tracks) {
      clipsByTrack.set(track.id, []);
    }
    for (let clip of clips) {
      clipsByTrack.get(clip.track)?.push(clip);
    }

    let maxCols = 1;
    let items = tracks.map((track, rowIndex) => {
      let trackClips = (clipsByTrack.get(track.id) ?? []).sort((a, b) => a.start - b.start);
      maxCols = Math.max(maxCols, trackClips.length);
      return {
        key: track.id,
        type: 'item',
        index: rowIndex,
        textValue: track.name,
        childNodes: trackClips.map((clip, colIndex) => ({
          key: clip.id,
          type: 'cell',
          value: clip,
          level: 1,
          index: colIndex,
          hasChildNodes: false,
          childNodes: [],
          rendered: clip.label,
          textValue: clip.label
        }))
      };
    });

    return new GridCollection<Clip>({
      columnCount: maxCols,
      items
    });
  }, [tracks, clips]);

  // Tracks are rows, not selectable items; clip selection is tracked at the cell level.
  let state = useGridState({
    collection,
    focusMode: 'cell',
    selectionMode: 'none'
  });

  let {direction} = useLocale();
  let collator = useCollator({usage: 'search', sensitivity: 'base'});
  let keyboardDelegate = useMemo(
    () =>
      new TimelineKeyboardDelegate({
        collection: state.collection,
        disabledKeys: state.disabledKeys,
        ref: tracksRef,
        direction,
        collator,
        focusMode: 'cell'
      }),
    [state.collection, state.disabledKeys, direction, collator]
  );

  let {gridProps} = useGrid(
    {
      'aria-label': ariaLabel,
      focusMode: 'cell',
      keyboardNavigationBehavior: 'tab',
      shouldSelectOnPressUp: true,
      keyboardDelegate
    },
    state,
    tracksRef
  );

  // Track whether focus was inside the grid so deleting the focused clip restores focus
  // to the next clip instead of dropping it to document.body.
  let wasGridFocusedRef = useRef(false);
  useEffect(() => {
    if (state.selectionManager.isFocused) {
      wasGridFocusedRef.current = true;
    } else if (
      document.activeElement &&
      document.activeElement !== document.body &&
      !tracksRef.current?.contains(document.activeElement)
    ) {
      wasGridFocusedRef.current = false;
    }
  });

  // Sync grid keyboard focus -> clip selection.
  let prevFocusedKeyRef = useRef<Key | null>(state.selectionManager.focusedKey);
  useEffect(() => {
    let focusedKey = state.selectionManager.focusedKey;
    if (focusedKey !== prevFocusedKeyRef.current) {
      prevFocusedKeyRef.current = focusedKey;
      if (focusedKey != null && state.collection.getItem(focusedKey)?.type === 'cell') {
        onSelectClip(String(focusedKey));
      }
    }
  }, [state.selectionManager.focusedKey, state.collection, onSelectClip]);

  // Sync external clip selection changes (e.g. Delete or Reset) -> grid focused key.
  let prevSelectedClipIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (selectedClipId !== prevSelectedClipIdRef.current) {
      prevSelectedClipIdRef.current = selectedClipId;
      if (selectedClipId !== state.selectionManager.focusedKey) {
        state.selectionManager.setFocusedKey(selectedClipId);
      }
      if (wasGridFocusedRef.current && document.activeElement === document.body) {
        let nextTarget =
          selectedClipId != null
            ? Array.from(tracksRef.current?.querySelectorAll<HTMLElement>('[data-key]') ?? []).find(
                el => el.dataset.key === selectedClipId
              )
            : tracksRef.current;
        nextTarget?.focus({preventScroll: true});
      }
    }
  }, [selectedClipId, state.selectionManager]);

  // Track Alt modifier state so Alt + scroll wheel adjusts zoom.
  useEffect(() => {
    let syncAlt = (e: KeyboardEvent) => {
      altPressedRef.current = e.altKey;
    };
    let onBlur = () => {
      altPressedRef.current = false;
    };
    window.addEventListener('keydown', syncAlt);
    window.addEventListener('keyup', syncAlt);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', syncAlt);
      window.removeEventListener('keyup', syncAlt);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  let {focusWithinProps} = useFocusWithin({
    onFocusWithinChange: setTimelineFocused
  });
  let {hoverProps, isHovered: isTimelineHovered} = useHover({});

  useScrollWheel(
    {
      isDisabled: !isTimelineFocused && !isTimelineHovered,
      onScroll: ({deltaX, deltaY}) => {
        if (altPressedRef.current && onZoomChange) {
          let delta = Math.abs(deltaY) >= Math.abs(deltaX) ? deltaY : deltaX;
          onZoomChange(clamp(Math.round(zoomValueRef.current - delta * 0.15), minZoom, maxZoom));
        } else {
          let delta = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY;
          onScrubStart?.();
          let next = clamp(
            roundTime(playheadValueRef.current + delta / (zoomValueRef.current * 2.5)),
            0,
            duration
          );
          playheadValueRef.current = next;
          onPlayheadChange(next);
        }
      }
    },
    viewportRef
  );

  let majorStep = pxPerSecond >= 76 ? 1 : pxPerSecond <= 34 ? 4 : 2;
  let canvasWidth = duration * pxPerSecond;

  let handleSelectClip = useCallback(
    (clipId: string) => {
      state.selectionManager.setFocusedKey(clipId);
      onSelectClip(clipId);
    },
    [state.selectionManager, onSelectClip]
  );

  return (
    <div {...focusWithinProps} className="timeline-workspace">
      <div className="timeline-sidebar" aria-hidden="true">
        <div className="timeline-sidebar-corner">Tracks</div>
        {tracks.map(track => (
          <div key={track.id} className="timeline-track-header">
            <span className="timeline-track-badge" data-track={track.kind}>
              {renderTrackIcon ? (
                renderTrackIcon(track)
              ) : (
                <>
                  {track.kind === 'video' && <Film size={13} />}
                  {track.kind === 'overlay' && <Layers size={13} />}
                  {track.kind === 'audio' && <Volume2 size={13} />}
                </>
              )}
            </span>
            <span className="timeline-track-meta">
              <span className="timeline-track-name">{track.name}</span>
              <span className="timeline-track-code">{track.code}</span>
            </span>
          </div>
        ))}
      </div>

      <div {...hoverProps} ref={viewportRef} className="timeline-viewport">
        <div className="timeline-canvas" style={{width: canvasWidth}}>
          <TimelineRuler
            duration={duration}
            pxPerSecond={pxPerSecond}
            majorStep={majorStep}
            playheadRef={playheadRef}
            onScrubStart={() => {
              onScrubStart?.();
              setIsScrubbing(true);
            }}
            onScrubEnd={() => setIsScrubbing(false)}
            onSeek={onPlayheadChange}
          />

          <div
            {...gridProps}
            ref={tracksRef}
            className="timeline-tracks"
            style={{'--grid-step': `${majorStep * pxPerSecond}px`} as React.CSSProperties}>
            {[...state.collection].map(row => {
              let track = tracksById.get(String(row.key));
              if (!track) {
                return null;
              }
              return (
                <TimelineTrack
                  key={row.key}
                  row={row}
                  track={track}
                  state={state}
                  allClips={clips}
                  duration={duration}
                  minClipDuration={minClipDuration}
                  pxPerSecond={pxPerSecond}
                  selectedClipId={selectedClipId}
                  onSelectClip={handleSelectClip}
                  onMoveClip={onMoveClip}
                  onTrimClip={onTrimClip}
                />
              );
            })}
          </div>

          <TimelinePlayhead
            playhead={playhead}
            duration={duration}
            pxPerSecond={pxPerSecond}
            isScrubbing={isScrubbing}
            playheadRef={playheadRef}
            onScrubStart={() => {
              onScrubStart?.();
              setIsScrubbing(true);
            }}
            onScrubEnd={() => setIsScrubbing(false)}
            onChange={onPlayheadChange}
          />
        </div>
      </div>
    </div>
  );
}
