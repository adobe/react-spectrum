import React, { useRef } from 'react';
import { useGridRow } from 'react-aria/private/grid/useGridRow';
import { type GridNode, GridCollection } from 'react-stately/private/grid/GridCollection';
import type { GridState } from 'react-stately/private/grid/useGridState';
import { Clip, Track } from './Timeline';
import { TimelineClip } from './TimelineClip';

export interface TimelineTrackProps {
  row: GridNode<Clip>;
  track: Track;
  state: GridState<Clip, GridCollection<Clip>>;
  allClips: Clip[];
  duration: number;
  minClipDuration: number;
  pxPerSecond: number;
  selectedClipId: string | null;
  onSelectClip: (clipId: string) => void;
  onMoveClip: (clipId: string, start: number) => void;
  onTrimClip: (clipId: string, start: number, duration: number) => void;
}

export function TimelineTrack({
  row, track, state, allClips, duration, minClipDuration, pxPerSecond, selectedClipId, onSelectClip, onMoveClip, onTrimClip
}: TimelineTrackProps) {
  let rowRef = useRef<HTMLDivElement>(null);
  let { rowProps } = useGridRow({ node: row }, state, rowRef);

  return (
    <div
      {...rowProps}
      ref={rowRef}
      aria-label={`${track.name} track (${track.code})`}
      className="timeline-lane"
      data-track={track.kind}>
      {[...row.childNodes].map(cell => (
        <TimelineClip
          key={cell.key}
          cell={cell}
          track={track}
          state={state}
          allClips={allClips}
          duration={duration}
          minClipDuration={minClipDuration}
          pxPerSecond={pxPerSecond}
          isSelected={selectedClipId === cell.key}
          onSelectClip={onSelectClip}
          onMoveClip={onMoveClip}
          onTrimClip={onTrimClip} />
      ))}
    </div>
  );
}
