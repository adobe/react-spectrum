import React, {useRef} from 'react';
import {useMove, useFocusRing, useKeyboard, mergeProps} from 'react-aria';
import {clamp, roundTime, formatTime} from './Timeline';

export interface TimelinePlayheadProps {
  playhead: number;
  duration: number;
  pxPerSecond: number;
  isScrubbing?: boolean;
  playheadRef?: React.RefObject<HTMLDivElement | null>;
  onScrubStart?: () => void;
  onScrubEnd?: () => void;
  onChange: (time: number) => void;
}

export function TimelinePlayhead({
  playhead,
  duration,
  pxPerSecond,
  isScrubbing,
  playheadRef: externalRef,
  onScrubStart,
  onScrubEnd,
  onChange
}: TimelinePlayheadProps) {
  let internalRef = useRef<HTMLDivElement>(null);
  let ref = externalRef ?? internalRef;
  let rawPlayheadRef = useRef(playhead);

  let {moveProps} = useMove({
    onMoveStart() {
      onScrubStart?.();
      rawPlayheadRef.current = playhead;
    },
    onMove(e) {
      if (e.deltaX === 0) {
        return;
      }
      if (e.pointerType === 'keyboard') {
        let step = e.shiftKey ? 2 : 0.5;
        let next = clamp(roundTime(playhead + e.deltaX * step), 0, duration);
        rawPlayheadRef.current = next;
        onChange(next);
      } else {
        rawPlayheadRef.current += e.deltaX / pxPerSecond;
        onChange(clamp(roundTime(rawPlayheadRef.current), 0, duration));
      }
    },
    onMoveEnd() {
      let clamped = clamp(roundTime(rawPlayheadRef.current), 0, duration);
      rawPlayheadRef.current = clamped;
      onChange(clamped);
      onScrubEnd?.();
    }
  });

  let {focusProps, isFocusVisible} = useFocusRing();
  let {keyboardProps} = useKeyboard({
    shortcuts: {
      Home: () => {
        onScrubStart?.();
        onChange(0);
        onScrubEnd?.();
      },
      End: () => {
        onScrubStart?.();
        onChange(duration);
        onScrubEnd?.();
      }
    }
  });

  return (
    <div className="timeline-playhead" style={{left: playhead * pxPerSecond}}>
      <div
        {...mergeProps(moveProps, focusProps, keyboardProps, {
          onPointerDown: () => {
            ref.current?.focus({preventScroll: true});
          }
        })}
        ref={ref}
        role="slider"
        tabIndex={0}
        aria-label="Playhead"
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={duration}
        aria-valuenow={roundTime(playhead)}
        aria-valuetext={formatTime(playhead, duration)}
        className="timeline-playhead-head"
        data-dragging={isScrubbing || undefined}
        data-focus-visible={isFocusVisible || undefined}
        style={{touchAction: 'none'}}
      />
      <div className="timeline-playhead-line" aria-hidden="true" />
    </div>
  );
}
