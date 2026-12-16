/*
 * Copyright 2020 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {Color, ColorChannel, ColorSpace} from './types';
import {normalizeColor, parseColor} from './Color';
import {use2DSliderState} from '../slider/use2DSliderState';
import {useControlledState} from '../utils/useControlledState';
import {useMemo, useState} from 'react';
import {ValueBase} from '@react-types/shared';

export interface ColorAreaProps extends Omit<ValueBase<string | Color>, 'onChange'> {
  /**
   * The color space that the color area operates in. The `xChannel` and `yChannel` must be in this
   * color space. If not provided, this defaults to the color space of the `color` or `defaultColor`
   * value.
   */
  colorSpace?: ColorSpace;
  /** Color channel for the horizontal axis. */
  xChannel?: ColorChannel;
  /** Color channel for the vertical axis. */
  yChannel?: ColorChannel;
  /** Whether the ColorArea is disabled. */
  isDisabled?: boolean;
  /** Handler that is called when the value changes, as the user drags. */
  onChange?: (value: Color) => void;
  /** Handler that is called when the user stops dragging. */
  onChangeEnd?: (value: Color) => void;
}

export interface ColorAreaState {
  /** The current color value displayed by the color area. */
  readonly value: Color;
  /** The default value of the color area. */
  readonly defaultValue: Color;
  /** Sets the current color value. If a string is passed, it will be parsed to a Color. */
  setValue(value: string | Color): void;

  /** The current value of the horizontal axis channel displayed by the color area. */
  xValue: number;
  /**
   * Sets the value for the horizontal axis channel displayed by the color area, and triggers
   * `onChange`.
   */
  setXValue(value: number): void;

  /** The current value of the vertical axis channel displayed by the color area. */
  yValue: number;
  /**
   * Sets the value for the vertical axis channel displayed by the color area, and triggers
   * `onChange`.
   */
  setYValue(value: number): void;

  /**
   * Sets the x and y channels of the current color value based on a percentage of the width and
   * height of the color area, and triggers `onChange`.
   */
  setColorFromPoint(x: number, y: number): void;
  /**
   * Returns the coordinates of the thumb relative to the upper left corner of the color area as a
   * percentage.
   */
  getThumbPosition(): {x: number; y: number};

  /** Increments the value of the horizontal axis channel by the channel step or page amount. */
  incrementX(stepSize?: number): void;
  /** Decrements the value of the horizontal axis channel by the channel step or page amount. */
  decrementX(stepSize?: number): void;

  /** Increments the value of the vertical axis channel by the channel step or page amount. */
  incrementY(stepSize?: number): void;
  /** Decrements the value of the vertical axis channel by the channel step or page amount. */
  decrementY(stepSize?: number): void;

  /** Whether the color area is currently being dragged. */
  readonly isDragging: boolean;
  /** Sets whether the color area is being dragged. */
  setDragging(value: boolean): void;

  /** Returns the xChannel, yChannel and zChannel names based on the color value. */
  channels: {xChannel: ColorChannel; yChannel: ColorChannel; zChannel: ColorChannel};
  /** The step value of the xChannel, used when incrementing and decrementing. */
  xChannelStep: number;
  /** The step value of the yChannel, used when incrementing and decrementing. */
  yChannelStep: number;
  /** The page step value of the xChannel, used when incrementing and decrementing. */
  xChannelPageStep: number;
  /** The page step value of the yChannel, used when incrementing and decrementing. */
  yChannelPageStep: number;

  /** Returns the color that should be displayed in the color area thumb instead of `value`. */
  getDisplayColor(): Color;
}

const DEFAULT_COLOR = parseColor('#ffffff');
/**
 * Provides state management for a color area component. Color area allows users to adjust two
 * channels of an HSL, HSB or RGB color value against a two-dimensional gradient background.
 */
export function useColorAreaState(props: ColorAreaProps): ColorAreaState {
  let {value, defaultValue, colorSpace, xChannel, yChannel, isDisabled, onChange, onChangeEnd} =
    props;

  if (!value && !defaultValue) {
    defaultValue = DEFAULT_COLOR;
  }
  if (value) {
    value = normalizeColor(value);
  }
  if (defaultValue) {
    defaultValue = normalizeColor(defaultValue);
  }

  // safe to cast value and defaultValue to Color, one of them will always be defined because if neither are, we assign a default
  let [colorValue, setColorState] = useControlledState<Color>(
    value as Color,
    defaultValue as Color,
    onChange
  );
  let [initialValue] = useState(colorValue);
  let color = useMemo(
    () => (colorSpace && colorValue ? colorValue.toFormat(colorSpace) : colorValue),
    [colorValue, colorSpace]
  );
  let defaultColorValue = value !== undefined ? initialValue : (defaultValue as Color);
  let colorSpaceFormat = color.getColorSpace();
  let defaultColor = useMemo(
    () => defaultColorValue.toFormat(colorSpaceFormat),
    [defaultColorValue, colorSpaceFormat]
  );

  let channels = useMemo(
    () => color.getColorSpaceAxes({xChannel, yChannel}),
    [color, xChannel, yChannel]
  );

  let xChannelRange = color.getChannelRange(channels.xChannel);
  let yChannelRange = color.getChannelRange(channels.yChannel);

  let sliderState = use2DSliderState({
    value: {
      x: color.getChannelValue(channels.xChannel),
      y: color.getChannelValue(channels.yChannel)
    },
    defaultValue: {
      x: defaultColor.getChannelValue(channels.xChannel),
      y: defaultColor.getChannelValue(channels.yChannel)
    },
    minValue: {x: xChannelRange.minValue, y: yChannelRange.minValue},
    maxValue: {x: xChannelRange.maxValue, y: yChannelRange.maxValue},
    step: {x: xChannelRange.step, y: yChannelRange.step},
    pageSize: {x: xChannelRange.pageSize, y: yChannelRange.pageSize},
    yDirection: 'up',
    isDisabled,
    onChange(v) {
      let newColor = color
        .withChannelValue(channels.xChannel, v.x)
        .withChannelValue(channels.yChannel, v.y);
      setColorState(newColor);
    },
    onChangeEnd(v) {
      if (onChangeEnd) {
        onChangeEnd(
          color.withChannelValue(channels.xChannel, v.x).withChannelValue(channels.yChannel, v.y)
        );
      }
    }
  });

  return {
    channels,
    xChannelStep: sliderState.step.x,
    yChannelStep: sliderState.step.y,
    xChannelPageStep: sliderState.pageSize.x,
    yChannelPageStep: sliderState.pageSize.y,
    value: color,
    defaultValue: value !== undefined ? initialValue : (defaultValue as Color),
    setValue(value) {
      setColorState(normalizeColor(value));
    },
    xValue: sliderState.value.x,
    setXValue: sliderState.setXValue,
    yValue: sliderState.value.y,
    setYValue: sliderState.setYValue,
    setColorFromPoint: sliderState.setValueFromPercent,
    getThumbPosition: sliderState.getThumbPosition,
    incrementX: sliderState.incrementX,
    incrementY: sliderState.incrementY,
    decrementX: sliderState.decrementX,
    decrementY: sliderState.decrementY,
    setDragging: sliderState.setDragging,
    isDragging: sliderState.isDragging,
    getDisplayColor() {
      return color.withChannelValue('alpha', 1);
    }
  };
}
