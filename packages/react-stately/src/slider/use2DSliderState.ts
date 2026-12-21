/*
 * Copyright 2026 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {clamp, snapValueToStep} from '../utils/number';
import {PointerType, ValueBase} from '@react-types/shared';
import React, {useMemo, useRef, useState} from 'react';
import {useControlledState} from '../utils/useControlledState';

// Use the earliest effect possible to sync refs with controlled values.
const useEarlyEffect: typeof React.useLayoutEffect =
  typeof document !== 'undefined' || parseInt(React.version, 10) >= 19
    ? (React['useInsertionEffect'] ?? React.useLayoutEffect)
    : () => {};

export interface Slider2DValue {
  /** The horizontal axis value. */
  x: number;
  /** The vertical axis value. */
  y: number;
}

export interface Slider2DChangeDetails {
  /** The pointer type that triggered the change. */
  pointerType: PointerType;
  /** Whether the shift keyboard modifier was held. */
  shiftKey: boolean;
  /** Whether the ctrl keyboard modifier was held. */
  ctrlKey: boolean;
  /** Whether the meta keyboard modifier was held. */
  metaKey: boolean;
  /** Whether the alt keyboard modifier was held. */
  altKey: boolean;
}

export interface Slider2DProps extends Omit<ValueBase<Slider2DValue>, 'onChange'> {
  /**
   * The minimum value for both axes, or per axis.
   *
   * @default 0
   */
  minValue?: number | Slider2DValue;
  /**
   * The maximum value for both axes, or per axis.
   *
   * @default 100
   */
  maxValue?: number | Slider2DValue;
  /**
   * The step size for both axes, or per axis.
   *
   * @default 1
   */
  step?: number | Slider2DValue;
  /**
   * The page step size for keyboard shortcuts (`Shift+Arrow`, `PageUp`/`PageDown`, `Home`/`End`).
   * Defaults to 1/10 of each axis range snapped to `step`.
   */
  pageSize?: number | Slider2DValue;
  /**
   * The direction of increasing Y values. `'up'` means upward movement increases Y (Cartesian
   * coordinates, vertical `Slider`, `ColorArea`). `'down'` means downward movement increases Y
   * (screen/canvas pixel coordinates).
   *
   * @default 'up'
   */
  yDirection?: 'up' | 'down';
  /** Whether the slider is disabled. */
  isDisabled?: boolean;
  /** Handler that is called when the user starts dragging or begins a keyboard step. */
  onChangeStart?: (value: Slider2DValue, details?: Slider2DChangeDetails) => void;
  /** Handler that is called when the value changes. */
  onChange?: (value: Slider2DValue, details?: Slider2DChangeDetails) => void;
  /** Handler that is called when the user stops dragging or finishes a keyboard step. */
  onChangeEnd?: (value: Slider2DValue, details?: Slider2DChangeDetails) => void;
}

export interface Slider2DStateOptions extends Slider2DProps {
  /** Optional number formatter used by `getFormattedValue`. */
  numberFormatter?: Intl.NumberFormat;
}

export interface Slider2DState {
  /** The current `{x, y}` value of the slider. */
  readonly value: Slider2DValue;
  /** The default `{x, y}` value of the slider. */
  readonly defaultValue: Slider2DValue;
  /** Sets the current `{x, y}` value, clamped and snapped to `step`. */
  setValue(value: Slider2DValue, details?: Slider2DChangeDetails): void;
  /** Sets the horizontal axis value, clamped and snapped to `step.x`. */
  setXValue(value: number, details?: Slider2DChangeDetails): void;
  /** Sets the vertical axis value, clamped and snapped to `step.y`. */
  setYValue(value: number, details?: Slider2DChangeDetails): void;
  /**
   * Sets the `{x, y}` value from normalized `[0, 1]` coordinates relative to the top-left corner,
   * respecting `yDirection`.
   */
  setValueFromPercent(x: number, y: number, details?: Slider2DChangeDetails): void;
  /**
   * Returns the thumb position as `[0, 1]` percentages relative to the top-left corner,
   * respecting `yDirection`.
   */
  getThumbPosition(): Slider2DValue;
  /** Increments the horizontal axis value by `stepSize` (defaults to `step.x`). */
  incrementX(stepSize?: number, details?: Slider2DChangeDetails): void;
  /** Decrements the horizontal axis value by `stepSize` (defaults to `step.x`). */
  decrementX(stepSize?: number, details?: Slider2DChangeDetails): void;
  /** Increments the vertical axis value by `stepSize` (defaults to `step.y`). */
  incrementY(stepSize?: number, details?: Slider2DChangeDetails): void;
  /** Decrements the vertical axis value by `stepSize` (defaults to `step.y`). */
  decrementY(stepSize?: number, details?: Slider2DChangeDetails): void;
  /** The minimum values for each axis. */
  readonly minValue: Slider2DValue;
  /** The maximum values for each axis. */
  readonly maxValue: Slider2DValue;
  /** The step sizes for each axis. */
  readonly step: Slider2DValue;
  /** The page step sizes for each axis. */
  readonly pageSize: Slider2DValue;
  /** The direction of increasing Y values. */
  readonly yDirection: 'up' | 'down';
  /** Whether the slider is disabled. */
  readonly isDisabled: boolean;
  /** Whether the slider is currently being dragged. */
  readonly isDragging: boolean;
  /** Sets whether the slider is currently being dragged. */
  setDragging(isDragging: boolean, details?: Slider2DChangeDetails): void;
  /** Returns the formatted string value for the specified axis. */
  getFormattedValue(axis: 'x' | 'y'): string;
}

const DEFAULT_MIN_VALUE = 0;
const DEFAULT_MAX_VALUE = 100;
const DEFAULT_STEP_VALUE = 1;

function snapAxis(value: number, min: number, max: number, step: number): number {
  if (min >= max) {
    return min;
  }
  let snapped = snapValueToStep(value, min, max, step);
  return snapped === 0 ? 0 : snapped;
}

/**
 * Provides state management for a 2D slider component that manipulates an `{x, y}` coordinate pair
 * across independent horizontal and vertical ranges.
 */
export function use2DSliderState(props: Slider2DStateOptions = {}): Slider2DState {
  let {isDisabled = false, yDirection = 'up', onChangeStart, onChange, onChangeEnd} = props;

  let minX =
    typeof props.minValue === 'number' ? props.minValue : (props.minValue?.x ?? DEFAULT_MIN_VALUE);
  let minY =
    typeof props.minValue === 'number' ? props.minValue : (props.minValue?.y ?? DEFAULT_MIN_VALUE);
  let maxX =
    typeof props.maxValue === 'number' ? props.maxValue : (props.maxValue?.x ?? DEFAULT_MAX_VALUE);
  let maxY =
    typeof props.maxValue === 'number' ? props.maxValue : (props.maxValue?.y ?? DEFAULT_MAX_VALUE);
  let stepX = typeof props.step === 'number' ? props.step : (props.step?.x ?? DEFAULT_STEP_VALUE);
  let stepY = typeof props.step === 'number' ? props.step : (props.step?.y ?? DEFAULT_STEP_VALUE);

  let pageSizeXProp = typeof props.pageSize === 'number' ? props.pageSize : props.pageSize?.x;
  let pageSizeYProp = typeof props.pageSize === 'number' ? props.pageSize : props.pageSize?.y;

  let pageSizeX = useMemo(() => {
    if (pageSizeXProp != null) {
      return Math.max(pageSizeXProp, stepX);
    }
    let calc = (maxX - minX) / 10;
    calc = snapValueToStep(calc, 0, calc + stepX, stepX);
    return Math.max(calc, stepX);
  }, [pageSizeXProp, stepX, maxX, minX]);

  let pageSizeY = useMemo(() => {
    if (pageSizeYProp != null) {
      return Math.max(pageSizeYProp, stepY);
    }
    let calc = (maxY - minY) / 10;
    calc = snapValueToStep(calc, 0, calc + stepY, stepY);
    return Math.max(calc, stepY);
  }, [pageSizeYProp, stepY, maxY, minY]);

  let valueX = props.value?.x;
  let valueY = props.value?.y;
  let controlledValue = useMemo(
    () =>
      valueX != null && valueY != null
        ? {
            x: snapAxis(valueX, minX, maxX, stepX),
            y: snapAxis(valueY, minY, maxY, stepY)
          }
        : undefined,
    [valueX, valueY, minX, maxX, stepX, minY, maxY, stepY]
  );

  let defaultValueX = props.defaultValue?.x;
  let defaultValueY = props.defaultValue?.y;
  let defaultValue = useMemo(
    () => ({
      x: snapAxis(defaultValueX ?? minX, minX, maxX, stepX),
      y: snapAxis(defaultValueY ?? minY, minY, maxY, stepY)
    }),
    [defaultValueX, defaultValueY, minX, maxX, stepX, minY, maxY, stepY]
  );

  let [value, setValueState] = useControlledState<Slider2DValue>(
    controlledValue,
    defaultValue,
    onChange
  );
  let [initialValue] = useState(value);
  let valueRef = useRef(value);
  useEarlyEffect(() => {
    valueRef.current = value;
  });

  let [isDragging, setDraggingState] = useState(false);
  let isDraggingRef = useRef(false);

  let defaultFormatter = useMemo(
    () => (props.numberFormatter ? null : new Intl.NumberFormat()),
    [props.numberFormatter]
  );
  let formatter = props.numberFormatter ?? defaultFormatter!;

  let minValueObj = useMemo(() => ({x: minX, y: minY}), [minX, minY]);
  let maxValueObj = useMemo(() => ({x: maxX, y: maxY}), [maxX, maxY]);
  let stepObj = useMemo(() => ({x: stepX, y: stepY}), [stepX, stepY]);
  let pageSizeObj = useMemo(() => ({x: pageSizeX, y: pageSizeY}), [pageSizeX, pageSizeY]);

  function setValue(next: Slider2DValue, details?: Slider2DChangeDetails) {
    if (isDisabled) {
      return;
    }
    let newX = snapAxis(next.x, minX, maxX, stepX);
    let newY = snapAxis(next.y, minY, maxY, stepY);
    if (newX === valueRef.current.x && newY === valueRef.current.y) {
      return;
    }
    let newValue = {x: newX, y: newY};
    valueRef.current = newValue;
    setValueState(newValue, details);
  }

  function setXValue(x: number, details?: Slider2DChangeDetails) {
    setValue({x, y: valueRef.current.y}, details);
  }

  function setYValue(y: number, details?: Slider2DChangeDetails) {
    setValue({x: valueRef.current.x, y}, details);
  }

  function setValueFromPercent(x: number, y: number, details?: Slider2DChangeDetails) {
    let clampedX = clamp(x, 0, 1);
    let clampedY = clamp(y, 0, 1);
    let newX = minX + clampedX * (maxX - minX);
    let newY = minY + (yDirection === 'up' ? 1 - clampedY : clampedY) * (maxY - minY);
    setValue({x: newX, y: newY}, details);
  }

  function getThumbPosition(): Slider2DValue {
    let x = maxX === minX ? 0 : (value.x - minX) / (maxX - minX);
    let yPercent = maxY === minY ? 0 : (value.y - minY) / (maxY - minY);
    let y = yDirection === 'up' ? 1 - yPercent : yPercent;
    return {x, y};
  }

  function incrementX(stepSize: number = stepX, details?: Slider2DChangeDetails) {
    let s = Math.max(stepSize, stepX);
    setXValue(
      valueRef.current.x + s > maxX ? maxX : snapAxis(valueRef.current.x + s, minX, maxX, stepX),
      details
    );
  }

  function decrementX(stepSize: number = stepX, details?: Slider2DChangeDetails) {
    let s = Math.max(stepSize, stepX);
    setXValue(snapAxis(valueRef.current.x - s, minX, maxX, stepX), details);
  }

  function incrementY(stepSize: number = stepY, details?: Slider2DChangeDetails) {
    let s = Math.max(stepSize, stepY);
    setYValue(
      valueRef.current.y + s > maxY ? maxY : snapAxis(valueRef.current.y + s, minY, maxY, stepY),
      details
    );
  }

  function decrementY(stepSize: number = stepY, details?: Slider2DChangeDetails) {
    let s = Math.max(stepSize, stepY);
    setYValue(snapAxis(valueRef.current.y - s, minY, maxY, stepY), details);
  }

  function setDragging(dragging: boolean, details?: Slider2DChangeDetails) {
    if (isDisabled) {
      return;
    }
    let wasDragging = isDraggingRef.current;
    isDraggingRef.current = dragging;
    setDraggingState(dragging);

    if (onChangeStart && dragging && !wasDragging) {
      onChangeStart(valueRef.current, details);
    }

    if (onChangeEnd && !dragging && wasDragging) {
      onChangeEnd(valueRef.current, details);
    }
  }

  function getFormattedValue(axis: 'x' | 'y'): string {
    return formatter.format(axis === 'x' ? value.x : value.y);
  }

  return {
    value,
    defaultValue: props.defaultValue !== undefined ? defaultValue : initialValue,
    setValue,
    setXValue,
    setYValue,
    setValueFromPercent,
    getThumbPosition,
    incrementX,
    decrementX,
    incrementY,
    decrementY,
    minValue: minValueObj,
    maxValue: maxValueObj,
    step: stepObj,
    pageSize: pageSizeObj,
    yDirection,
    isDisabled,
    isDragging,
    setDragging,
    getFormattedValue
  };
}
