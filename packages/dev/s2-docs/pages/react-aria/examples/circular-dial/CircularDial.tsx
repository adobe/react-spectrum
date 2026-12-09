'use client';
import './CircularDial.css';
import {clamp, snapValueToStep} from 'react-stately/private/utils/number';
import {focusWithoutScrolling} from 'react-aria/private/utils/focusWithoutScrolling';
import {mergeProps} from 'react-aria/mergeProps';
import React, {ChangeEvent, useCallback, useMemo, useRef, useState} from 'react';
import {useControlledState} from 'react-stately/useControlledState';
import {useFocusRing} from 'react-aria/useFocusRing';
import {useHover} from 'react-aria/useHover';
import {useKeyboard} from 'react-aria/useKeyboard';
import {useLabel} from 'react-aria/useLabel';
import {useMove} from 'react-aria/useMove';
import {useNumberFormatter} from 'react-aria/useNumberFormatter';
import {useScrollWheel} from 'react-aria/private/interactions/useScrollWheel';
import {useVisuallyHidden} from 'react-aria/VisuallyHidden';

const MIN_ANGLE = -135;
const MAX_ANGLE = 135;
const ARC_SPAN = MAX_ANGLE - MIN_ANGLE;
const VIEWBOX_SIZE = 120;
const CENTER = VIEWBOX_SIZE / 2;
const TRACK_RADIUS = 43;
const WHEEL_THRESHOLD = 16;

function snapDialValue(
  value: number,
  min: number,
  max: number,
  step: number,
  isCircular: boolean
): number {
  let range = max - min;
  if (range <= 0 || step <= 0) {
    return min;
  }

  let snapped: number;
  if (isCircular) {
    let wrapped = ((((value - min) % range) + range) % range) + min;
    snapped = snapValueToStep(wrapped, min, max, step);
    if (snapped >= max) {
      snapped = min;
    }
  } else {
    snapped = snapValueToStep(clamp(value, min, max), min, max, step);
  }

  return Object.is(snapped, -0) ? 0 : snapped;
}

function polarToCartesian(cx: number, cy: number, radius: number, angleDeg: number) {
  let rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: Math.round((cx + radius * Math.cos(rad)) * 1000) / 1000,
    y: Math.round((cy + radius * Math.sin(rad)) * 1000) / 1000
  };
}

function describeArc(
  cx: number,
  cy: number,
  radius: number,
  startAngle: number,
  endAngle: number
): string {
  if (Math.abs(endAngle - startAngle) < 0.01) {
    return '';
  }
  let from = Math.min(startAngle, endAngle);
  let to = Math.max(startAngle, endAngle);
  let start = polarToCartesian(cx, cy, radius, from);
  let end = polarToCartesian(cx, cy, radius, to);
  let largeArcFlag = to - from > 180 ? 1 : 0;
  return `M ${start.x.toFixed(3)} ${start.y.toFixed(3)} A ${radius} ${radius} 0 ${largeArcFlag} 1 ${end.x.toFixed(3)} ${end.y.toFixed(3)}`;
}

export interface CircularDialProps {
  /** Visible label displayed beneath the dial. */
  label?: string;
  /** Accessible label when no visible label is provided. */
  'aria-label'?: string;
  /** Controlled numeric value. */
  value?: number;
  /** Initial uncontrolled value (also used when double-clicking to reset). */
  defaultValue?: number;
  /** Called whenever the dial value changes. */
  onChange?: (value: number) => void;
  /** Called when a drag or reset interaction finishes. */
  onChangeEnd?: (value: number) => void;
  /** Minimum value. @default 0. */
  minValue?: number;
  /** Maximum value. @default 100. */
  maxValue?: number;
  /** Step increment. @default 1. */
  step?: number;
  /** Larger step used for PageUp/PageDown and Shift+Arrow. Defaults to 10× step. */
  pageStep?: number;
  /** Continuous 360° wrapping mode (e.g. rotation angle 0°–360°). */
  isCircular?: boolean;
  /** Optional origin value for bipolar active arc fill (e.g. 0 for a -50..+50 pan dial). */
  origin?: number;
  /** Number formatting options passed to useNumberFormatter. */
  formatOptions?: Intl.NumberFormatOptions;
  /** Custom formatter for both the numeric readout and aria-valuetext. */
  formatValue?: (value: number) => string;
  /** Unit suffix appended when formatValue is not provided (e.g. " dB", "°"). */
  unit?: string;
  /** Diameter of the circular dial control in pixels. @default 112. */
  size?: number;
  /** Number of tick marks around the track. Defaults to 11 (bounded) or 12 (circular). */
  ticks?: number;
  /** Disables interaction with the dial. */
  isDisabled?: boolean;
  /** Optional CSS class name for the root element. */
  className?: string;
  /** Optional form input name. */
  name?: string;
}

export function CircularDial({
  label,
  'aria-label': ariaLabel,
  value: controlledValue,
  defaultValue,
  onChange,
  onChangeEnd,
  minValue = 0,
  maxValue = 100,
  step = 1,
  pageStep,
  isCircular = false,
  origin,
  formatOptions,
  formatValue,
  unit = '',
  size = 112,
  ticks,
  isDisabled = false,
  className,
  name
}: CircularDialProps) {
  let resolvedDefaultValue = snapDialValue(
    defaultValue ?? origin ?? minValue,
    minValue,
    maxValue,
    step,
    isCircular
  );
  let [value, setValue] = useControlledState(controlledValue, resolvedDefaultValue, onChange);

  let resolvedPageStep = pageStep ?? step * 10;
  let range = maxValue - minValue;
  let dialRef = useRef<HTMLDivElement>(null);
  let inputRef = useRef<HTMLInputElement>(null);
  let pointerPosRef = useRef<{x: number; y: number} | null>(null);
  let wheelAccumulatorRef = useRef(0);
  let dragValueRef = useRef(value);

  let [isDragging, setDragging] = useState(false);

  let snap = useCallback(
    (next: number) => snapDialValue(next, minValue, maxValue, step, isCircular),
    [minValue, maxValue, step, isCircular]
  );

  let updateValue = useCallback(
    (next: number) => {
      let snapped = snap(next);
      dragValueRef.current = snapped;
      setValue(snapped);
      return snapped;
    },
    [snap, setValue]
  );

  let stepBy = useCallback(
    (delta: number) => {
      setValue(prev => {
        let snapped = snap(prev + delta);
        dragValueRef.current = snapped;
        return snapped;
      });
    },
    [snap, setValue]
  );

  let valueToAngle = useCallback(
    (v: number) => {
      if (range <= 0) {
        return isCircular ? 0 : MIN_ANGLE;
      }
      let ratio = (v - minValue) / range;
      if (isCircular) {
        return (((ratio * 360) % 360) + 360) % 360;
      }
      return MIN_ANGLE + clamp(ratio, 0, 1) * ARC_SPAN;
    },
    [minValue, range, isCircular]
  );

  let valueFromPoint = useCallback(
    (x: number, y: number, referenceValue: number, guardDeadZone: boolean) => {
      let rawDeg = (Math.atan2(y, x) * 180) / Math.PI + 90;
      if (isCircular) {
        let circularDeg = ((rawDeg % 360) + 360) % 360;
        return snap(minValue + (circularDeg / 360) * range);
      }

      let signedDeg = ((((rawDeg + 180) % 360) + 360) % 360) - 180;
      let currentRatio = range > 0 ? (referenceValue - minValue) / range : 0;

      if (guardDeadZone) {
        if (Math.abs(signedDeg) > MAX_ANGLE) {
          return currentRatio >= 0.5 ? maxValue : minValue;
        }
        if (currentRatio > 0.75 && signedDeg < -90) {
          return maxValue;
        }
        if (currentRatio < 0.25 && signedDeg > 90) {
          return minValue;
        }
      }

      let clampedDeg = clamp(signedDeg, MIN_ANGLE, MAX_ANGLE);
      let ratio = (clampedDeg - MIN_ANGLE) / ARC_SPAN;
      return snap(minValue + ratio * range);
    },
    [isCircular, minValue, maxValue, range, snap]
  );

  let focusInput = useCallback(() => {
    if (inputRef.current && !isDisabled) {
      focusWithoutScrolling(inputRef.current);
    }
  }, [isDisabled]);

  let {focusProps, isFocused, isFocusVisible} = useFocusRing({within: true});
  let {hoverProps, isHovered} = useHover({isDisabled});

  let {moveProps} = useMove({
    onMoveStart(e) {
      dragValueRef.current = value;
      if (e.pointerType !== 'keyboard') {
        setDragging(true);
      }
    },
    onMove(e) {
      if (e.pointerType === 'keyboard') {
        let delta = e.shiftKey ? resolvedPageStep : step;
        if (e.deltaX > 0 || e.deltaY < 0) {
          stepBy(delta);
        } else if (e.deltaX < 0 || e.deltaY > 0) {
          stepBy(-delta);
        }
        return;
      }

      if (pointerPosRef.current == null) {
        let currentDeg = valueToAngle(dragValueRef.current);
        let fallbackRadius = size * 0.36;
        let pt = polarToCartesian(0, 0, fallbackRadius, currentDeg);
        pointerPosRef.current = {x: pt.x, y: pt.y};
      }

      pointerPosRef.current.x += e.deltaX;
      pointerPosRef.current.y += e.deltaY;

      let {x, y} = pointerPosRef.current;
      if (Math.hypot(x, y) < 6) {
        return;
      }

      updateValue(valueFromPoint(x, y, dragValueRef.current, true));
    },
    onMoveEnd(e) {
      if (e.pointerType !== 'keyboard') {
        setDragging(false);
        pointerPosRef.current = null;
        focusInput();
      }
      onChangeEnd?.(dragValueRef.current);
    }
  });

  let {keyboardProps} = useKeyboard({
    isDisabled,
    allowRepeats: true,
    shortcuts: {
      PageUp: () => {
        stepBy(resolvedPageStep);
      },
      PageDown: () => {
        stepBy(-resolvedPageStep);
      },
      Home: () => {
        updateValue(minValue);
      },
      End: () => {
        updateValue(isCircular ? maxValue - step : maxValue);
      }
    }
  });

  useScrollWheel(
    {
      isDisabled: isDisabled || !isFocused,
      onScroll(e) {
        wheelAccumulatorRef.current += -e.deltaY + e.deltaX;
        if (Math.abs(wheelAccumulatorRef.current) >= WHEEL_THRESHOLD) {
          let direction = Math.sign(wheelAccumulatorRef.current);
          wheelAccumulatorRef.current = 0;
          stepBy(direction * step);
        }
      }
    },
    dialRef
  );

  let onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDisabled) {
      return;
    }
    if (e.pointerType === 'mouse' && (e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey)) {
      return;
    }
    focusInput();

    let rect = e.currentTarget.getBoundingClientRect();
    let x = e.clientX - (rect.left + rect.width / 2);
    let y = e.clientY - (rect.top + rect.height / 2);
    pointerPosRef.current = {x, y};
    dragValueRef.current = value;

    if (Math.hypot(x, y) >= 8) {
      updateValue(valueFromPoint(x, y, value, false));
    }
  };

  let onDoubleClick = () => {
    if (isDisabled) {
      return;
    }
    let resetVal = updateValue(resolvedDefaultValue);
    onChangeEnd?.(resetVal);
    focusInput();
  };

  let {labelProps, fieldProps} = useLabel({
    label,
    'aria-label': ariaLabel
  });

  let {visuallyHiddenProps} = useVisuallyHidden({
    style: {
      opacity: '0.0001',
      width: '100%',
      height: '100%',
      pointerEvents: 'none'
    }
  });

  let numberFormatter = useNumberFormatter(formatOptions);
  let formattedValue = formatValue ? formatValue(value) : `${numberFormatter.format(value)}${unit}`;

  let currentAngle = valueToAngle(value);
  let originAngle = !isCircular && origin !== undefined ? valueToAngle(origin) : MIN_ANGLE;

  let trackPath = isCircular
    ? null
    : describeArc(CENTER, CENTER, TRACK_RADIUS, MIN_ANGLE, MAX_ANGLE);

  let activeArcPath = useMemo(() => {
    if (isCircular) {
      if (currentAngle < 0.5 || currentAngle >= 359.5) {
        return '';
      }
      return describeArc(CENTER, CENTER, TRACK_RADIUS, 0, currentAngle);
    }
    return describeArc(CENTER, CENTER, TRACK_RADIUS, originAngle, currentAngle);
  }, [isCircular, originAngle, currentAngle]);

  let isFullCircularArc = isCircular && currentAngle >= 359.5;

  let tickCount = ticks ?? (isCircular ? 12 : 11);
  let tickMarks = useMemo(() => {
    let items: Array<{
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      isMajor: boolean;
      isActive: boolean;
    }> = [];

    for (let i = 0; i < tickCount; i++) {
      let angle: number;
      let isMajor: boolean;
      if (isCircular) {
        angle = (i / tickCount) * 360;
        isMajor = angle % 90 === 0;
      } else {
        let ratio = tickCount > 1 ? i / (tickCount - 1) : 0;
        angle = MIN_ANGLE + ratio * ARC_SPAN;
        isMajor = i === 0 || i === tickCount - 1 || Math.abs(angle - originAngle) < 0.5;
      }

      let isActive: boolean;
      if (isCircular) {
        isActive = angle <= currentAngle + 0.5 && currentAngle > 0.5;
      } else if (origin !== undefined) {
        let low = Math.min(originAngle, currentAngle) - 0.5;
        let high = Math.max(originAngle, currentAngle) + 0.5;
        isActive = angle >= low && angle <= high;
      } else {
        isActive = angle <= currentAngle + 0.5;
      }

      let inner = isMajor ? 50.5 : 52;
      let outer = isMajor ? 56.5 : 55.5;
      let p1 = polarToCartesian(CENTER, CENTER, inner, angle);
      let p2 = polarToCartesian(CENTER, CENTER, outer, angle);
      items.push({x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, isMajor, isActive});
    }
    return items;
  }, [tickCount, isCircular, origin, originAngle, currentAngle]);

  let interactionProps = isDisabled
    ? {}
    : mergeProps({onPointerDown, onDoubleClick}, moveProps, keyboardProps, hoverProps, focusProps);

  let inputMax = isCircular ? maxValue - step : maxValue;

  return (
    <div
      className={className ? `circular-dial ${className}` : 'circular-dial'}
      data-disabled={isDisabled || undefined}
      data-dragging={isDragging || undefined}
      data-focused={isFocused || undefined}
      data-focus-visible={isFocusVisible || undefined}
      data-hovered={isHovered || undefined}>
      <div
        {...interactionProps}
        ref={dialRef}
        className="circular-dial-control"
        style={{width: size, height: size, touchAction: 'none'}}
        data-disabled={isDisabled || undefined}
        data-dragging={isDragging || undefined}
        data-focused={isFocused || undefined}
        data-focus-visible={isFocusVisible || undefined}
        data-hovered={isHovered || undefined}>
        <svg
          className="circular-dial-svg"
          viewBox={`0 0 ${VIEWBOX_SIZE} ${VIEWBOX_SIZE}`}
          aria-hidden="true">
          <g className="circular-dial-ticks">
            {tickMarks.map((tick, index) => (
              <line
                key={index}
                x1={tick.x1}
                y1={tick.y1}
                x2={tick.x2}
                y2={tick.y2}
                className="circular-dial-tick"
                data-major={tick.isMajor || undefined}
                data-active={tick.isActive || undefined}
              />
            ))}
          </g>

          {isCircular ? (
            <circle cx={CENTER} cy={CENTER} r={TRACK_RADIUS} className="circular-dial-track" />
          ) : (
            trackPath && <path d={trackPath} className="circular-dial-track" />
          )}

          {isFullCircularArc ? (
            <circle cx={CENTER} cy={CENTER} r={TRACK_RADIUS} className="circular-dial-arc" />
          ) : (
            activeArcPath && <path d={activeArcPath} className="circular-dial-arc" />
          )}

          {!isCircular && origin !== undefined && (
            <circle
              cx={polarToCartesian(CENTER, CENTER, TRACK_RADIUS, originAngle).x}
              cy={polarToCartesian(CENTER, CENTER, TRACK_RADIUS, originAngle).y}
              r={2.4}
              className="circular-dial-origin-dot"
            />
          )}
        </svg>

        <div className="circular-dial-knob" aria-hidden="true">
          <div
            className="circular-dial-pointer-rotor"
            style={{transform: `rotate(${currentAngle}deg)`}}>
            <span className="circular-dial-pointer" />
          </div>
        </div>

        <input
          {...fieldProps}
          ref={inputRef}
          type="range"
          min={minValue}
          max={inputMax}
          step={step}
          value={value}
          name={name}
          disabled={isDisabled}
          aria-valuetext={formattedValue}
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            updateValue(parseFloat(e.target.value));
          }}
          style={visuallyHiddenProps.style}
        />
      </div>

      <div className="circular-dial-meta">
        <output htmlFor={fieldProps.id} className="circular-dial-value">
          {formattedValue}
        </output>
        {label && (
          <label {...labelProps} className="circular-dial-label">
            {label}
          </label>
        )}
      </div>
    </div>
  );
}
