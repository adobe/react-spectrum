'use client';
import {focusWithoutScrolling} from 'react-aria/private/utils/focusWithoutScrolling';
import {isAndroid, isIOS} from 'react-aria/private/utils/platform';
import {mergeProps} from 'react-aria/mergeProps';
import type {ChangeEvent, ComponentPropsWithRef, HTMLAttributes, PointerEvent} from 'react';
import {useFocus} from 'react-aria/useFocus';
import {useFocusRing} from 'react-aria/useFocusRing';
import {useFocusWithin} from 'react-aria/useFocusWithin';
import {useKeyboard} from 'react-aria/useKeyboard';
import {useMove} from 'react-aria/useMove';
import {useRef, useState} from 'react';
import {useVisuallyHidden} from 'react-aria/VisuallyHidden';

export interface Slider2DOptions {
  /** Accessible label for the horizontal axis range input. */
  xLabel: string;
  /** Accessible label for the vertical axis range input. */
  yLabel: string;
  /** Current X coordinate value. */
  xValue: number;
  /** Minimum X coordinate value. */
  minX: number;
  /** Maximum X coordinate value. */
  maxX: number;
  /** Current Y coordinate value. */
  yValue: number;
  /** Minimum Y coordinate value. */
  minY: number;
  /** Maximum Y coordinate value. */
  maxY: number;
  /** Step size for single arrow key presses and range adjustments. */
  step?: number;
  /** Step size for Shift+Arrow and PageUp/PageDown adjustments. */
  pageStep?: number;
  /** Invert the Y axis so upward movement increases Y (e.g. Cartesian graphs). */
  invertY?: boolean;
  /** Optional custom formatter for `aria-valuetext`. */
  getValueText?: (axis: 'x' | 'y', changed: boolean) => string;
  /** Called when a pointer drag begins. */
  onDragStart?: () => void;
  /** Called on pointer move with incremental pixel deltas (Y inverted when `invertY` is true). */
  onDragMove?: (deltaX: number, deltaY: number) => void;
  /** Called when a pointer drag ends. */
  onDragEnd?: () => void;
  /** Called on keyboard arrow or PageUp/PageDown nudges. */
  onStep: (deltaX: number, deltaY: number) => void;
  /** Called when the horizontal `<input type="range">` changes directly or snaps to bounds. */
  onChangeX: (value: number) => void;
  /** Called when the vertical `<input type="range">` changes directly or snaps to bounds. */
  onChangeY: (value: number) => void;
}

export interface Slider2DResult {
  /** Props for the visual draggable/focusable container element. */
  thumbProps: HTMLAttributes<HTMLDivElement>;
  /** Props for the visually hidden horizontal `<input type="range">`. */
  xInputProps: ComponentPropsWithRef<'input'>;
  /** Props for the visually hidden vertical `<input type="range">`. */
  yInputProps: ComponentPropsWithRef<'input'>;
  /** Whether a pointer drag is currently active. */
  isDragging: boolean;
  /** Whether keyboard focus is currently visible on either axis input. */
  isFocusVisible: boolean;
}

/**
 * Provides 2D slider interaction and accessibility using dual visually hidden
 * horizontal and vertical `<input type="range">` elements (mirroring React Aria's
 * `useColorArea` pattern). On desktop, only one axis stays in the Tab order while
 * arrow keys seamlessly switch between axes; on iOS/Android, both inputs remain
 * accessible so mobile screen readers can swipe and adjust each axis independently.
 */
export function use2DSlider(options: Slider2DOptions): Slider2DResult {
  let {
    xLabel,
    yLabel,
    xValue,
    minX,
    maxX,
    yValue,
    minY,
    maxY,
    step = 1,
    pageStep = 10,
    invertY = false,
    getValueText,
    onDragStart,
    onDragMove,
    onDragEnd,
    onStep,
    onChangeX,
    onChangeY
  } = options;

  let xInputRef = useRef<HTMLInputElement>(null);
  let yInputRef = useRef<HTMLInputElement>(null);
  let focusedAxisRef = useRef<'x' | 'y'>('x');
  let [focusedAxis, setFocusedAxis] = useState<'x' | 'y' | null>(null);
  let [changedViaKeyboard, setChangedViaKeyboard] = useState(false);
  let [changedViaInput, setChangedViaInput] = useState(false);
  let [isDragging, setIsDragging] = useState(false);

  let ySign = invertY ? -1 : 1;

  let focusInput = (axis: 'x' | 'y' = focusedAxisRef.current) => {
    let input = axis === 'y' ? yInputRef.current : xInputRef.current;
    if (input) {
      focusWithoutScrolling(input);
    }
  };

  let stepViaKeyboard = (deltaX: number, deltaY: number) => {
    let axis: 'x' | 'y' = Math.abs(deltaY) > Math.abs(deltaX) ? 'y' : 'x';
    focusedAxisRef.current = axis;
    setFocusedAxis(axis);
    setChangedViaKeyboard(true);
    onStep(deltaX, deltaY);
    focusInput(axis);
  };

  let snapToBound = (edge: 'min' | 'max') => {
    let axis = focusedAxisRef.current;
    setFocusedAxis(axis);
    setChangedViaKeyboard(true);
    if (axis === 'y') {
      onChangeY(edge === 'min' ? minY : maxY);
    } else {
      onChangeX(edge === 'min' ? minX : maxX);
    }
    focusInput(axis);
  };

  let {keyboardProps} = useKeyboard({
    shortcuts: {
      PageUp: () => stepViaKeyboard(0, -pageStep * ySign),
      PageDown: () => stepViaKeyboard(0, pageStep * ySign),
      Home: () => snapToBound('min'),
      End: () => snapToBound('max')
    },
    allowRepeats: true
  });

  let {moveProps} = useMove({
    onMoveStart(e) {
      if (e.pointerType !== 'keyboard') {
        setIsDragging(true);
        onDragStart?.();
      }
    },
    onMove(e) {
      if (e.pointerType === 'keyboard') {
        let stepSize = e.shiftKey ? pageStep : step;
        let axis: 'x' | 'y' = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? 'y' : 'x';
        focusedAxisRef.current = axis;
        setFocusedAxis(axis);
        setChangedViaKeyboard(true);
        onStep(e.deltaX * stepSize, e.deltaY * ySign * stepSize);
      } else {
        onDragMove?.(e.deltaX, e.deltaY * ySign);
      }
    },
    onMoveEnd(e) {
      if (e.pointerType !== 'keyboard') {
        setIsDragging(false);
        onDragEnd?.();
      }
      focusInput();
    }
  });

  let {focusWithinProps} = useFocusWithin({
    onFocusWithinChange(isFocusWithin) {
      if (!isFocusWithin) {
        setChangedViaKeyboard(false);
        setChangedViaInput(false);
      }
    }
  });

  let {focusProps: focusRingProps, isFocusVisible} = useFocusRing({within: true});

  let {focusProps: xFocusProps} = useFocus({
    onFocus() {
      focusedAxisRef.current = 'x';
      setFocusedAxis('x');
    }
  });

  let {focusProps: yFocusProps} = useFocus({
    onFocus() {
      focusedAxisRef.current = 'y';
      setFocusedAxis('y');
    }
  });

  let {visuallyHiddenProps} = useVisuallyHidden({
    style: {
      opacity: 0.0001,
      width: '100%',
      height: '100%',
      top: 0,
      left: 0,
      pointerEvents: 'none'
    }
  });

  let isMobile = isIOS() || isAndroid();
  let isAfterInput = changedViaKeyboard || changedViaInput;

  let formatValueText = (axis: 'x' | 'y') => {
    if (getValueText) {
      return getValueText(axis, isAfterInput);
    }
    if (isAfterInput) {
      return axis === 'x' ? `X: ${xValue}` : `Y: ${yValue}`;
    }
    return `X: ${xValue}, Y: ${yValue}`;
  };

  let onChangeXInput = (e: ChangeEvent<HTMLInputElement>) => {
    setChangedViaInput(true);
    onChangeX(Number(e.target.value));
  };

  let onChangeYInput = (e: ChangeEvent<HTMLInputElement>) => {
    setChangedViaInput(true);
    onChangeY(Number(e.target.value));
  };

  let thumbProps: HTMLAttributes<HTMLDivElement> = {
    ...mergeProps(
      {
        onPointerDown(e: PointerEvent<HTMLDivElement>) {
          if (e.pointerType === 'mouse' && (e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey)) {
            return;
          }
          setChangedViaKeyboard(false);
          focusInput();
        }
      },
      focusWithinProps,
      focusRingProps,
      keyboardProps,
      moveProps
    ),
    role: 'presentation',
    style: {touchAction: 'none'}
  };

  let xInputProps: ComponentPropsWithRef<'input'> = {
    ...mergeProps(visuallyHiddenProps, xFocusProps),
    ref: xInputRef,
    type: 'range',
    min: minX,
    max: maxX,
    step,
    value: xValue,
    'aria-roledescription': '2D slider',
    'aria-orientation': 'horizontal',
    'aria-label': xLabel,
    'aria-valuetext': formatValueText('x'),
    tabIndex: isMobile || !focusedAxis || focusedAxis === 'x' ? undefined : -1,
    'aria-hidden':
      isMobile || !focusedAxis || focusedAxis === 'x' || changedViaKeyboard ? undefined : 'true',
    onChange: onChangeXInput
  };

  let yInputProps: ComponentPropsWithRef<'input'> = {
    ...mergeProps(visuallyHiddenProps, yFocusProps),
    ref: yInputRef,
    type: 'range',
    min: minY,
    max: maxY,
    step,
    value: yValue,
    'aria-roledescription': '2D slider',
    'aria-orientation': 'vertical',
    'aria-label': yLabel,
    'aria-valuetext': formatValueText('y'),
    tabIndex: isMobile || focusedAxis === 'y' ? undefined : -1,
    'aria-hidden': isMobile || focusedAxis === 'y' || changedViaKeyboard ? undefined : 'true',
    onChange: onChangeYInput
  };

  return {
    thumbProps,
    xInputProps,
    yInputProps,
    isDragging,
    isFocusVisible
  };
}
