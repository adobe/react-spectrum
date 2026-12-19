import React, {useMemo, useRef} from 'react';
import {mergeProps} from 'react-aria/mergeProps';
import {useMove} from 'react-aria/useMove';
import {useScrollWheel} from 'react-aria/useScrollWheel';
import {clamp, roundTime} from './Timeline';

export interface TimelineRulerProps {
  duration: number;
  playhead: number;
  pxPerSecond: number;
  majorStep: number;
  playheadRef?: React.RefObject<HTMLDivElement | null>;
  isWheelScrubDisabled?: boolean;
  onScrubStart?: () => void;
  onScrubEnd?: () => void;
  onWheelScrubStart?: () => void;
  onSeek: (time: number) => void;
}

export function TimelineRuler({
  duration,
  playhead,
  pxPerSecond,
  majorStep,
  playheadRef,
  isWheelScrubDisabled = false,
  onScrubStart,
  onScrubEnd,
  onWheelScrubStart,
  onSeek
}: TimelineRulerProps) {
  let rulerRef = useRef<HTMLDivElement>(null);
  let rawTimeRef = useRef(0);
  let playheadValueRef = useRef(playhead);
  playheadValueRef.current = playhead;

  useScrollWheel(
    {
      isDisabled: isWheelScrubDisabled,
      onScroll: ({deltaX, deltaY}) => {
        let delta = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY;
        onWheelScrubStart?.();
        let next = clamp(
          roundTime(playheadValueRef.current + delta / (pxPerSecond * 2.5)),
          0,
          duration
        );
        playheadValueRef.current = next;
        onSeek(next);
      }
    },
    rulerRef
  );

  let {moveProps} = useMove({
    onMoveStart() {
      onScrubStart?.();
    },
    onMove(e) {
      if (e.pointerType !== 'keyboard') {
        rawTimeRef.current += e.deltaX / pxPerSecond;
        onSeek(clamp(roundTime(rawTimeRef.current), 0, duration));
      }
    },
    onMoveEnd() {
      onScrubEnd?.();
    }
  });

  let onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!rulerRef.current || e.button !== 0) {
      return;
    }
    let rect = rulerRef.current.getBoundingClientRect();
    let time = clamp(roundTime((e.clientX - rect.left) / pxPerSecond), 0, duration);
    rawTimeRef.current = time;
    onScrubStart?.();
    onSeek(time);
    playheadRef?.current?.focus({preventScroll: true});
  };

  let minorStep = majorStep / 2;
  let ticks = useMemo(() => {
    let result: {time: number; isMajor: boolean}[] = [];
    for (let t = 0; t <= duration + 1e-6; t += minorStep) {
      let rounded = roundTime(t);
      let isMajor = Math.abs(rounded % majorStep) < 1e-4;
      result.push({time: rounded, isMajor});
    }
    return result;
  }, [duration, majorStep, minorStep]);

  return (
    <div
      {...mergeProps({onPointerDown}, moveProps)}
      ref={rulerRef}
      className="timeline-ruler"
      style={{touchAction: 'none'}}
      aria-hidden="true">
      {ticks.map(tick => (
        <div
          key={tick.time}
          className="timeline-tick"
          data-major={tick.isMajor || undefined}
          style={{left: tick.time * pxPerSecond}}>
          {tick.isMajor && <span className="timeline-tick-label">{tick.time}s</span>}
        </div>
      ))}
    </div>
  );
}
