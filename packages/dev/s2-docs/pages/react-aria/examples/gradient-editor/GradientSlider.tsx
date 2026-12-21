'use client';
import {announce} from 'react-aria/LiveAnnouncer';
import {clamp} from 'react-stately/clamp';
import {ColorArea} from 'vanilla-starter/ColorArea';
import {ColorField} from 'vanilla-starter/ColorField';
import {ColorPicker} from 'react-aria-components/ColorPicker';
import {ColorSlider} from 'vanilla-starter/ColorSlider';
import {type Color} from 'react-stately/Color';
import {GradientStop, MIN_STOPS, formatStopColor, sortStops} from './GradientEditor';
import {mergeProps} from 'react-aria/mergeProps';
import {Popover} from 'vanilla-starter/Popover';
import React, {useEffect, useRef} from 'react';
import {Slider, SliderThumb, SliderTrack} from 'react-aria-components/Slider';
import {useKeyboard} from 'react-aria/useKeyboard';
import {useLocale} from 'react-aria/I18nProvider';

const DRAG_THRESHOLD = 4;
const TRACK_INSET = 16;

export interface GradientSliderProps {
  /** Gradient stops sorted by position along the horizontal bar. */
  stops: GradientStop[];
  /** ID of the currently selected stop. */
  selectedStopId: string;
  /** ID of the stop whose color picker popover is open, or null. */
  openStopId: string | null;
  /** Optional focus request used after adding or deleting stops. */
  focusStopRequest?: {id: string; seq: number} | null;
  /** Accessible label for the slider group. */
  'aria-label'?: string;
  /** Called when a stop is selected. */
  onSelectStop: (id: string) => void;
  /** Called when stop positions change (0–100). */
  onPositionsChange: (positions: number[]) => void;
  /** Called when a stop's color changes. */
  onColorChange: (id: string, color: Color) => void;
  /** Called when a stop's color picker popover opens or closes. */
  onOpenStopChange: (id: string | null) => void;
  /** Called when double-clicking the gradient bar to insert a new stop. */
  onAddStop: (position: number) => void;
  /** Called when removing a stop via keyboard. */
  onRemoveStop: (id: string) => void;
}

export function GradientSlider({
  stops,
  selectedStopId,
  openStopId,
  focusStopRequest,
  'aria-label': ariaLabel = 'Gradient color stops',
  onSelectStop,
  onPositionsChange,
  onColorChange,
  onOpenStopChange,
  onAddStop,
  onRemoveStop
}: GradientSliderProps) {
  let {direction} = useLocale();
  let trackRef = useRef<HTMLDivElement>(null);
  let inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  useEffect(() => {
    if (!focusStopRequest) {
      return;
    }
    let input = inputRefs.current.get(focusStopRequest.id);
    if (input) {
      input.focus({preventScroll: true});
    }
  }, [focusStopRequest]);

  let barGradient = buildBarGradientCss(stops, direction);
  let canRemove = stops.length > MIN_STOPS;

  let handleBarDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    let track = trackRef.current;
    if (!track) {
      return;
    }
    let rect = track.getBoundingClientRect();
    if (rect.width <= 0) {
      return;
    }
    let ratio = (e.clientX - rect.left) / rect.width;
    if (direction === 'rtl') {
      ratio = 1 - ratio;
    }
    onAddStop(clamp(Math.round(ratio * 100), 0, 100));
  };

  return (
    <Slider
      className="gradient-slider"
      aria-label={ariaLabel}
      minValue={0}
      maxValue={100}
      step={1}
      formatOptions={{style: 'unit', unit: 'percent'}}
      value={stops.map(s => s.position)}
      onChange={onPositionsChange}>
      <div className="gradient-bar" onDoubleClick={handleBarDoubleClick}>
        <div className="gradient-bar-fill" style={{background: barGradient}} aria-hidden="true" />
        <SliderTrack
          ref={trackRef}
          className="gradient-track"
          // Strip track pointer/mouse/touch down handlers so pressing the bar does not
          // snap the nearest stop; stops are dragged directly and double-clicking adds a stop.
          render={({onMouseDown, onPointerDown, onTouchStart, ...domProps}) => (
            <div {...domProps} />
          )}>
          {stops.map((stop, index) => (
            <GradientStopThumb
              key={stop.id}
              stop={stop}
              index={index}
              totalStops={stops.length}
              isSelected={stop.id === selectedStopId}
              isOpen={stop.id === openStopId}
              canRemove={canRemove}
              registerInput={el => {
                if (el) {
                  inputRefs.current.set(stop.id, el);
                } else {
                  inputRefs.current.delete(stop.id);
                }
              }}
              onSelect={() => onSelectStop(stop.id)}
              onColorChange={color => onColorChange(stop.id, color)}
              onOpenChange={open => onOpenStopChange(open ? stop.id : null)}
              onRemove={() => onRemoveStop(stop.id)}
            />
          ))}
        </SliderTrack>
      </div>
    </Slider>
  );
}
interface GradientStopThumbProps {
  stop: GradientStop;
  index: number;
  totalStops: number;
  isSelected: boolean;
  isOpen: boolean;
  canRemove: boolean;
  registerInput: (el: HTMLInputElement | null) => void;
  onSelect: () => void;
  onColorChange: (color: Color) => void;
  onOpenChange: (open: boolean) => void;
  onRemove: () => void;
}
function GradientStopThumb({
  stop,
  index,
  totalStops,
  isSelected,
  isOpen,
  canRemove,
  registerInput,
  onSelect,
  onColorChange,
  onOpenChange,
  onRemove
}: GradientStopThumbProps) {
  let {locale} = useLocale();
  let thumbRef = useRef<HTMLDivElement>(null);
  let inputRef = useRef<HTMLInputElement>(null);
  let pointerStartRef = useRef<{x: number; y: number; position: number} | null>(null);
  let didDragRef = useRef(false);
  let wasOpenRef = useRef(false);

  useEffect(() => {
    registerInput(inputRef.current);
    return () => registerInput(null);
  }, [registerInput]);

  let {keyboardProps: actionKeyboardProps} = useKeyboard({
    shortcuts: {
      Enter: () => onOpenChange(!isOpen),
      Space: () => onOpenChange(!isOpen),
      Delete: () => {
        if (canRemove) {
          onRemove();
        } else {
          announce(`A gradient requires at least ${MIN_STOPS} stops`, 'polite');
        }
      },
      Backspace: () => {
        if (canRemove) {
          onRemove();
        } else {
          announce(`A gradient requires at least ${MIN_STOPS} stops`, 'polite');
        }
      }
    }
  });

  let colorCss = formatStopColor(stop.color);
  let colorName = stop.color.getColorName(locale);

  return (
    <>
      <SliderThumb
        ref={thumbRef}
        index={index}
        inputRef={inputRef}
        aria-label={`Color stop ${index + 1} of ${totalStops}, ${colorName}`}
        className="gradient-stop"
        onFocus={onSelect}
        render={domProps => (
          <div
            {...mergeProps(domProps, actionKeyboardProps, {
              onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
                if (
                  e.pointerType === 'mouse' &&
                  (e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey)
                ) {
                  return;
                }
                pointerStartRef.current = {x: e.clientX, y: e.clientY, position: stop.position};
                didDragRef.current = false;
                wasOpenRef.current = isOpen;
                onSelect();
              },
              onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
                if (!pointerStartRef.current) {
                  return;
                }
                let dist = Math.hypot(
                  e.clientX - pointerStartRef.current.x,
                  e.clientY - pointerStartRef.current.y
                );
                if (dist >= DRAG_THRESHOLD) {
                  didDragRef.current = true;
                  if (isOpen) {
                    onOpenChange(false);
                  }
                }
              },
              onClick(e: React.MouseEvent<HTMLDivElement>) {
                e.stopPropagation();
                let start = pointerStartRef.current;
                pointerStartRef.current = null;
                let moved =
                  didDragRef.current ||
                  (start != null &&
                    (Math.hypot(e.clientX - start.x, e.clientY - start.y) >= DRAG_THRESHOLD ||
                      start.position !== stop.position));
                didDragRef.current = false;
                if (moved) {
                  return;
                }
                if (wasOpenRef.current) {
                  wasOpenRef.current = false;
                  return;
                }
                onSelect();
                onOpenChange(true);
              },
              onDoubleClick(e: React.MouseEvent<HTMLDivElement>) {
                e.stopPropagation();
              }
            })}
            data-selected={isSelected || undefined}
            data-open={isOpen || undefined}
          />
        )}>
        <span className="gradient-stop-swatch" aria-hidden="true">
          <span className="gradient-stop-color" style={{background: colorCss}} />
        </span>
      </SliderThumb>

      <Popover
        triggerRef={thumbRef}
        isOpen={isOpen}
        onOpenChange={onOpenChange}
        placement="bottom"
        aria-label={`Color for stop ${index + 1} at ${stop.position}%`}
        className="gradient-color-popover">
        <ColorPicker value={stop.color} onChange={onColorChange}>
          <ColorArea colorSpace="hsb" xChannel="saturation" yChannel="brightness" />
          <ColorSlider colorSpace="hsb" channel="hue" label="Hue" />
          <ColorSlider colorSpace="hsb" channel="alpha" label="Alpha" />
          <ColorField label="Hex" />
        </ColorPicker>
      </Popover>
    </>
  );
}

function buildBarGradientCss(stops: GradientStop[], direction: 'ltr' | 'rtl'): string {
  let deg = direction === 'rtl' ? 270 : 90;
  let stopList = sortStops(stops)
    .map(
      stop =>
        `${formatStopColor(stop.color)} calc(${TRACK_INSET}px + (100% - ${TRACK_INSET * 2}px) * ${stop.position / 100})`
    )
    .join(', ');
  return `linear-gradient(${deg}deg, ${stopList})`;
}
