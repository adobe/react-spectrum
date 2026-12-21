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

import {
  AriaLabelingProps,
  DOMAttributes,
  DOMProps,
  MoveEndEvent,
  MoveMoveEvent,
  MoveStartEvent,
  PointerType,
  RefObject
} from '@react-types/shared';
import {focusWithoutScrolling} from '../utils/focusWithoutScrolling';
import {getEventTarget} from '../utils/shadowdom/DOMFunctions';
import intlMessages from '../../intl/slider/*.json';
import {isAndroid, isIOS} from '../utils/platform';
import {mergeProps} from '../utils/mergeProps';
import React, {
  ChangeEvent,
  CSSProperties,
  InputHTMLAttributes,
  useCallback,
  useRef,
  useState
} from 'react';
import {
  Slider2DChangeDetails,
  Slider2DProps,
  Slider2DState,
  Slider2DValue
} from 'react-stately/use2DSliderState';
import {useFocus} from '../interactions/useFocus';
import {useFocusWithin} from '../interactions/useFocusWithin';
import {useFormReset} from '../utils/useFormReset';
import {useGlobalListeners} from '../utils/useGlobalListeners';
import {useKeyboard} from '../interactions/useKeyboard';
import {useLabels} from '../utils/useLabels';
import {useLocale} from '../i18n/I18nProvider';
import {useLocalizedStringFormatter} from '../i18n/useLocalizedStringFormatter';
import {useMove} from '../interactions/useMove';
import {useVisuallyHidden} from '../visually-hidden/VisuallyHidden';

export interface AriaSlider2DProps extends Slider2DProps, DOMProps, AriaLabelingProps {
  /**
   * Accessible label for the horizontal axis range input.
   * Falls back to `aria-label` / `aria-labelledby` if omitted.
   */
  xAriaLabel?: string;
  /**
   * Accessible label for the vertical axis range input.
   * Falls back to `aria-label` / `aria-labelledby` if omitted.
   */
  yAriaLabel?: string;
  /**
   * The name of the horizontal axis input element, used when submitting an HTML form. See
   * [MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/input#htmlattrdefname).
   */
  xName?: string;
  /**
   * The name of the vertical axis input element, used when submitting an HTML form. See
   * [MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/input#htmlattrdefname).
   */
  yName?: string;
  /**
   * The `<form>` element to associate the 2D slider with.
   * The value of this attribute must be the id of a `<form>` in the same document.
   * See [MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input#form).
   */
  form?: string;
  /**
   * The direction of the horizontal axis. Defaults to the current locale direction
   * (`useLocale().direction`). Pass `'ltr'` for geometric or canvas coordinates that should not
   * mirror in RTL locales.
   */
  xDirection?: 'ltr' | 'rtl';
  /**
   * Custom formatter for `aria-valuetext` on each axis input.
   * `isAfterInput` is `true` immediately after a keyboard or direct range input change
   * (typically announce only `axis`), and `false` on initial focus (typically announce both axes).
   */
  getAriaValueText?: (axis: 'x' | 'y', value: Slider2DValue, isAfterInput: boolean) => string;
}

export interface AriaSlider2DOptions extends AriaSlider2DProps {
  /** A ref to the input that represents the horizontal (x) axis. */
  xInputRef: RefObject<HTMLInputElement | null>;
  /** A ref to the input that represents the vertical (y) axis. */
  yInputRef: RefObject<HTMLInputElement | null>;
  /**
   * Optional ref to the track/area container element.
   * When provided, `trackProps` supports click/drag-to-jump and thumb drags scale relative to the
   * track's bounding box. When omitted, thumb drags map CSS pixels directly to value units (divided
   * by `scale`).
   */
  trackRef?: RefObject<Element | null>;
  /**
   * Pixels-per-unit scale factor used for pointer dragging when `trackRef` is omitted
   * (for example, a zoomed canvas).
   *
   * @default 1
   */
  scale?: number;
}

export interface Slider2DAria {
  /** Props for the track/area container element. */
  trackProps: DOMAttributes;
  /** Props for the draggable thumb element. */
  thumbProps: DOMAttributes;
  /** Props for the visually hidden horizontal range input element. */
  xInputProps: InputHTMLAttributes<HTMLInputElement>;
  /** Props for the visually hidden vertical range input element. */
  yInputProps: InputHTMLAttributes<HTMLInputElement>;
}

/**
 * Provides the behavior and accessibility implementation for a 2D slider component using dual
 * visually hidden horizontal and vertical `<input type="range">` elements. On desktop, only one
 * axis remains in the Tab order while arrow keys seamlessly switch between axes; on iOS and
 * Android, both inputs remain accessible so mobile screen readers can adjust each axis
 * independently.
 */
export function use2DSlider(props: AriaSlider2DOptions, state: Slider2DState): Slider2DAria {
  let {
    xInputRef,
    yInputRef,
    trackRef,
    scale = 1,
    xAriaLabel,
    yAriaLabel,
    'aria-label': ariaLabel,
    xName,
    yName,
    form,
    xDirection,
    getAriaValueText
  } = props;

  let isDisabled = props.isDisabled || state.isDisabled;
  let stringFormatter = useLocalizedStringFormatter(intlMessages, '@react-aria/slider');
  let {addGlobalListener, removeGlobalListener} = useGlobalListeners();
  let {direction: localeDirection} = useLocale();
  let direction = xDirection ?? localeDirection;

  let focusedInputRef = useRef<'x' | 'y'>('x');
  let [focusedInput, setFocusedInput] = useState<'x' | 'y' | null>(null);

  let focusInput = useCallback(
    (axis: 'x' | 'y' = focusedInputRef.current) => {
      let input = axis === 'y' ? yInputRef.current : xInputRef.current;
      if (input) {
        focusWithoutScrolling(input);
      }
    },
    [xInputRef, yInputRef]
  );

  useFormReset(xInputRef, state.defaultValue, state.setValue);

  let [valueChangedViaKeyboard, setValueChangedViaKeyboard] = useState(false);
  let [valueChangedViaInputChangeEvent, setValueChangedViaInputChangeEvent] = useState(false);

  let currentPosition = useRef<Slider2DValue | null>(null);

  let getDetails = (
    e: {
      pointerType?: string;
      shiftKey?: boolean;
      ctrlKey?: boolean;
      metaKey?: boolean;
      altKey?: boolean;
    },
    fallbackPointerType: PointerType = 'mouse'
  ): Slider2DChangeDetails => ({
    pointerType: (e.pointerType || fallbackPointerType) as PointerType,
    shiftKey: Boolean(e.shiftKey),
    ctrlKey: Boolean(e.ctrlKey),
    metaKey: Boolean(e.metaKey),
    altKey: Boolean(e.altKey)
  });

  let keyboardUpdate = (
    e: {shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean},
    cb: (details: Slider2DChangeDetails) => void,
    axis: 'x' | 'y'
  ) => {
    let details = getDetails(e, 'keyboard');
    state.setDragging(true, details);
    setValueChangedViaKeyboard(true);
    cb(details);
    state.setDragging(false, details);
    focusedInputRef.current = axis;
    focusInput(axis);
    setFocusedInput(axis);
  };

  let {keyboardProps} = useKeyboard({
    shortcuts: {
      PageUp: e =>
        keyboardUpdate(
          e,
          details => {
            if (state.yDirection === 'up') {
              state.incrementY(state.pageSize.y, details);
            } else {
              state.decrementY(state.pageSize.y, details);
            }
          },
          'y'
        ),
      PageDown: e =>
        keyboardUpdate(
          e,
          details => {
            if (state.yDirection === 'up') {
              state.decrementY(state.pageSize.y, details);
            } else {
              state.incrementY(state.pageSize.y, details);
            }
          },
          'y'
        ),
      Home: e =>
        keyboardUpdate(
          e,
          details => {
            if (direction === 'rtl') {
              state.incrementX(state.pageSize.x, details);
            } else {
              state.decrementX(state.pageSize.x, details);
            }
          },
          'x'
        ),
      End: e =>
        keyboardUpdate(
          e,
          details => {
            if (direction === 'rtl') {
              state.decrementX(state.pageSize.x, details);
            } else {
              state.incrementX(state.pageSize.x, details);
            }
          },
          'x'
        )
    },
    allowRepeats: true
  });

  let isOnTrack = useRef(false);

  let moveHandler = {
    onMoveStart(e: MoveStartEvent) {
      currentPosition.current = null;
      state.setDragging(true, getDetails(e));
    },
    onMove(e: MoveMoveEvent) {
      let {deltaX, deltaY, pointerType, shiftKey} = e;
      let details = getDetails(e);
      let valueChanged = deltaX !== 0 || deltaY !== 0;
      if (pointerType === 'keyboard') {
        let deltaXValue =
          shiftKey && state.pageSize.x > state.step.x ? state.pageSize.x : state.step.x;
        let deltaYValue =
          shiftKey && state.pageSize.y > state.step.y ? state.pageSize.y : state.step.y;

        if ((deltaX > 0 && direction === 'ltr') || (deltaX < 0 && direction === 'rtl')) {
          state.incrementX(deltaXValue, details);
        } else if ((deltaX < 0 && direction === 'ltr') || (deltaX > 0 && direction === 'rtl')) {
          state.decrementX(deltaXValue, details);
        } else if (
          (deltaY < 0 && state.yDirection === 'up') ||
          (deltaY > 0 && state.yDirection === 'down')
        ) {
          state.incrementY(deltaYValue, details);
        } else if (
          (deltaY > 0 && state.yDirection === 'up') ||
          (deltaY < 0 && state.yDirection === 'down')
        ) {
          state.decrementY(deltaYValue, details);
        }

        setValueChangedViaKeyboard(valueChanged);
        let axis: 'x' | 'y' = valueChanged && Math.abs(deltaY) > Math.abs(deltaX) ? 'y' : 'x';
        focusedInputRef.current = axis;
        setFocusedInput(axis);
      } else if (trackRef) {
        let {width, height} = trackRef.current?.getBoundingClientRect() || {width: 0, height: 0};
        if (currentPosition.current == null) {
          currentPosition.current = state.getThumbPosition();
        }
        if (width > 0) {
          currentPosition.current.x += ((direction === 'rtl' ? -1 : 1) * deltaX) / width;
        }
        if (height > 0) {
          currentPosition.current.y += deltaY / height;
        }
        state.setValueFromPercent(currentPosition.current.x, currentPosition.current.y, details);
      } else {
        let safeScale = scale > 0 ? scale : 1;
        if (currentPosition.current == null) {
          currentPosition.current = {x: state.value.x, y: state.value.y};
        }
        let xSign = direction === 'rtl' ? -1 : 1;
        let ySign = state.yDirection === 'up' ? -1 : 1;
        currentPosition.current.x += (xSign * deltaX) / safeScale;
        currentPosition.current.y += (ySign * deltaY) / safeScale;
        state.setValue({x: currentPosition.current.x, y: currentPosition.current.y}, details);
      }
    },
    onMoveEnd(e: MoveEndEvent) {
      isOnTrack.current = false;
      state.setDragging(false, getDetails(e));
      focusInput();
    }
  };
  let {moveProps: movePropsThumb} = useMove(moveHandler);

  let {focusWithinProps} = useFocusWithin({
    onFocusWithinChange(focusWithin: boolean) {
      if (!focusWithin) {
        setValueChangedViaKeyboard(false);
        setValueChangedViaInputChangeEvent(false);
      }
    }
  });

  let currentPointer = useRef<number | null | undefined>(undefined);
  let {moveProps: movePropsTrack} = useMove({
    onMoveStart(e) {
      if (isOnTrack.current) {
        moveHandler.onMoveStart(e);
      }
    },
    onMove(e) {
      if (isOnTrack.current) {
        moveHandler.onMove(e);
      }
    },
    onMoveEnd(e) {
      if (isOnTrack.current) {
        moveHandler.onMoveEnd(e);
      }
    }
  });

  let onThumbDown = (id: number | null | undefined, details: Slider2DChangeDetails) => {
    if (!state.isDragging) {
      currentPointer.current = id;
      setValueChangedViaKeyboard(false);
      focusInput();
      state.setDragging(true, details);
      if (typeof PointerEvent !== 'undefined') {
        addGlobalListener(window, 'pointerup', onThumbUp, false);
      } else {
        addGlobalListener(window, 'mouseup', onThumbUp, false);
        addGlobalListener(window, 'touchend', onThumbUp, false);
      }
    }
  };

  let onThumbUp = (e: any) => {
    let id = e.pointerId ?? e.changedTouches?.[0].identifier;
    if (id === currentPointer.current) {
      setValueChangedViaKeyboard(false);
      focusInput();
      state.setDragging(false, getDetails(e, e.changedTouches ? 'touch' : 'mouse'));
      currentPointer.current = undefined;
      isOnTrack.current = false;

      if (typeof PointerEvent !== 'undefined') {
        removeGlobalListener(window, 'pointerup', onThumbUp, false);
      } else {
        removeGlobalListener(window, 'mouseup', onThumbUp, false);
        removeGlobalListener(window, 'touchend', onThumbUp, false);
      }
    }
  };

  let onTrackDown = (
    track: Element,
    id: number | null | undefined,
    clientX: number,
    clientY: number,
    details: Slider2DChangeDetails
  ) => {
    let rect = track.getBoundingClientRect();
    let {width, height} = rect;
    if (width === 0 || height === 0) {
      return;
    }
    let x = (clientX - rect.left) / width;
    let y = (clientY - rect.top) / height;
    if (direction === 'rtl') {
      x = 1 - x;
    }
    if (
      x >= 0 &&
      x <= 1 &&
      y >= 0 &&
      y <= 1 &&
      !state.isDragging &&
      currentPointer.current === undefined
    ) {
      isOnTrack.current = true;
      setValueChangedViaKeyboard(false);
      currentPointer.current = id;

      focusInput();
      state.setDragging(true, details);
      state.setValueFromPercent(x, y, details);

      if (typeof PointerEvent !== 'undefined') {
        addGlobalListener(window, 'pointerup', onTrackUp, false);
      } else {
        addGlobalListener(window, 'mouseup', onTrackUp, false);
        addGlobalListener(window, 'touchend', onTrackUp, false);
      }
    }
  };

  let onTrackUp = (e: any) => {
    let id = e.pointerId ?? e.changedTouches?.[0].identifier;
    if (isOnTrack.current && id === currentPointer.current) {
      isOnTrack.current = false;
      setValueChangedViaKeyboard(false);
      currentPointer.current = undefined;
      state.setDragging(false, getDetails(e, e.changedTouches ? 'touch' : 'mouse'));
      focusInput();

      if (typeof PointerEvent !== 'undefined') {
        removeGlobalListener(window, 'pointerup', onTrackUp, false);
      } else {
        removeGlobalListener(window, 'mouseup', onTrackUp, false);
        removeGlobalListener(window, 'touchend', onTrackUp, false);
      }
    }
  };

  let trackInteractions =
    isDisabled || !trackRef
      ? {}
      : mergeProps(
          // oxlint-disable-next-line react/react-compiler
          {
            ...(typeof PointerEvent !== 'undefined'
              ? {
                  onPointerDown: (e: React.PointerEvent) => {
                    if (
                      e.pointerType === 'mouse' &&
                      (e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey)
                    ) {
                      return;
                    }
                    onTrackDown(
                      e.currentTarget,
                      e.pointerId,
                      e.clientX,
                      e.clientY,
                      getDetails(e, 'mouse')
                    );
                  }
                }
              : {
                  onMouseDown: (e: React.MouseEvent) => {
                    if (e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey) {
                      return;
                    }
                    onTrackDown(
                      e.currentTarget,
                      undefined,
                      e.clientX,
                      e.clientY,
                      getDetails(e, 'mouse')
                    );
                  },
                  onTouchStart: (e: React.TouchEvent) => {
                    onTrackDown(
                      e.currentTarget,
                      e.changedTouches[0].identifier,
                      e.changedTouches[0].clientX,
                      e.changedTouches[0].clientY,
                      getDetails(e, 'touch')
                    );
                  }
                })
          },
          movePropsTrack
        );

  let thumbInteractions = isDisabled
    ? {}
    : mergeProps(
        // oxlint-disable-next-line react/react-compiler
        {
          ...(typeof PointerEvent !== 'undefined'
            ? {
                onPointerDown: (e: React.PointerEvent) => {
                  if (
                    e.pointerType === 'mouse' &&
                    (e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey)
                  ) {
                    return;
                  }
                  onThumbDown(e.pointerId, getDetails(e, 'mouse'));
                }
              }
            : {
                onMouseDown: (e: React.MouseEvent) => {
                  if (e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey) {
                    return;
                  }
                  onThumbDown(undefined, getDetails(e, 'mouse'));
                },
                onTouchStart: (e: React.TouchEvent) => {
                  onThumbDown(e.changedTouches[0].identifier, getDetails(e, 'touch'));
                }
              })
        },
        focusWithinProps,
        keyboardProps,
        movePropsThumb
      );

  let {focusProps: xInputFocusProps} = useFocus({
    onFocus: () => {
      focusedInputRef.current = 'x';
      setFocusedInput('x');
    }
  });

  let {focusProps: yInputFocusProps} = useFocus({
    onFocus: () => {
      focusedInputRef.current = 'y';
      setFocusedInput('y');
    }
  });

  let onChange = (e: ChangeEvent<HTMLInputElement>) => {
    let target = getEventTarget(e);
    setValueChangedViaInputChangeEvent(true);
    let details: Slider2DChangeDetails = {
      pointerType: 'virtual',
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false
    };
    if (target === xInputRef.current) {
      state.setXValue(parseFloat(target.value), details);
    } else if (target === yInputRef.current) {
      state.setYValue(parseFloat(target.value), details);
    }
  };

  let isMobile = isIOS() || isAndroid();
  let isAfterInput = valueChangedViaInputChangeEvent || valueChangedViaKeyboard;

  let getValueText = (axis: 'x' | 'y') => {
    if (getAriaValueText) {
      return getAriaValueText(axis, state.value, isAfterInput);
    }
    if (isAfterInput) {
      return state.getFormattedValue(axis);
    }
    let primary = state.getFormattedValue(axis);
    let secondary = state.getFormattedValue(axis === 'x' ? 'y' : 'x');
    return `${primary}, ${secondary}`;
  };

  let xInputLabellingProps = useLabels({
    ...props,
    id: undefined,
    'aria-label': xAriaLabel ?? ariaLabel
  });

  let yInputLabellingProps = useLabels({
    ...props,
    id: undefined,
    'aria-label': yAriaLabel ?? ariaLabel
  });

  let trackLabellingProps = useLabels(props);

  let ariaRoleDescription = stringFormatter.format('twoDimensionalSlider');

  let {visuallyHiddenProps} = useVisuallyHidden({
    style: {
      opacity: '0.0001',
      width: '100%',
      height: '100%',
      top: 0,
      left: 0,
      pointerEvents: 'none'
    }
  });

  let trackStyle: CSSProperties | undefined;
  let thumbStyle: CSSProperties = {touchAction: 'none'};

  if (trackRef) {
    let {x, y} = state.getThumbPosition();
    if (direction === 'rtl') {
      x = 1 - x;
    }
    trackStyle = {
      position: 'relative',
      touchAction: 'none'
    };
    thumbStyle = {
      position: 'absolute',
      left: `${x * 100}%`,
      top: `${y * 100}%`,
      transform: 'translate(-50%, -50%)',
      touchAction: 'none'
    };
  }

  return {
    trackProps: {
      ...trackLabellingProps,
      ...trackInteractions,
      ...(trackStyle ? {style: trackStyle} : {}),
      role: 'group'
    },
    thumbProps: {
      ...thumbInteractions,
      style: thumbStyle,
      role: 'presentation'
    },
    xInputProps: {
      ...xInputLabellingProps,
      ...visuallyHiddenProps,
      ...xInputFocusProps,
      type: 'range',
      min: state.minValue.x,
      max: state.maxValue.x,
      step: state.step.x,
      'aria-roledescription': ariaRoleDescription,
      'aria-valuetext': getValueText('x'),
      'aria-orientation': 'horizontal',
      'aria-describedby': props['aria-describedby'],
      'aria-details': props['aria-details'],
      disabled: isDisabled,
      value: state.value.x,
      name: xName,
      form,
      tabIndex: isMobile || !focusedInput || focusedInput === 'x' ? undefined : -1,
      /*
        So that only a single "2D slider" control shows up when listing form elements for screen readers,
        add aria-hidden="true" to the unfocused control when the value has not changed via the keyboard,
        but remove aria-hidden to reveal the input for each axis when the value has changed with the keyboard.
      */
      'aria-hidden':
        isMobile || !focusedInput || focusedInput === 'x' || valueChangedViaKeyboard
          ? undefined
          : 'true',
      onChange
    },
    yInputProps: {
      ...yInputLabellingProps,
      ...visuallyHiddenProps,
      ...yInputFocusProps,
      type: 'range',
      min: state.minValue.y,
      max: state.maxValue.y,
      step: state.step.y,
      'aria-roledescription': ariaRoleDescription,
      'aria-valuetext': getValueText('y'),
      'aria-orientation': 'vertical',
      'aria-describedby': props['aria-describedby'],
      'aria-details': props['aria-details'],
      disabled: isDisabled,
      value: state.value.y,
      name: yName,
      form,
      tabIndex: isMobile || focusedInput === 'y' ? undefined : -1,
      /*
        So that only a single "2D slider" control shows up when listing form elements for screen readers,
        add aria-hidden="true" to the unfocused input when the value has not changed via the keyboard,
        but remove aria-hidden to reveal the input for each axis when the value has changed with the keyboard.
      */
      'aria-hidden':
        isMobile || focusedInput === 'y' || valueChangedViaKeyboard ? undefined : 'true',
      onChange
    }
  };
}
