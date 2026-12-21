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

import {AriaLabelingProps, DOMAttributes, DOMProps, RefObject} from '@react-types/shared';
import {ColorAreaProps, ColorAreaState} from 'react-stately/useColorAreaState';
import {InputHTMLAttributes, useCallback, useMemo} from 'react';
import intlMessages from '../../intl/color/*.json';
import {isAndroid, isIOS} from '../utils/platform';
import {Slider2DState, Slider2DValue} from 'react-stately/use2DSliderState';
import {use2DSlider} from '../slider/use2DSlider';
import {useColorAreaGradient} from './useColorAreaGradient';
import {useLocale} from '../i18n/I18nProvider';
import {useLocalizedStringFormatter} from '../i18n/useLocalizedStringFormatter';

export interface AriaColorAreaProps extends ColorAreaProps, DOMProps, AriaLabelingProps {
  /**
   * The name of the x channel input element, used when submitting an HTML form. See
   * [MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/input#htmlattrdefname).
   */
  xName?: string;
  /**
   * The name of the y channel input element, used when submitting an HTML form. See
   * [MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Element/input#htmlattrdefname).
   */
  yName?: string;
  /**
   * The `<form>` element to associate the ColorArea with.
   * The value of this attribute must be the id of a `<form>` in the same document.
   * See [MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input#form).
   */
  form?: string;
}

export interface ColorAreaAria {
  /** Props for the color area container element. */
  colorAreaProps: DOMAttributes;
  /** Props for the thumb element. */
  thumbProps: DOMAttributes;
  /** Props for the visually hidden horizontal range input element. */
  xInputProps: InputHTMLAttributes<HTMLInputElement>;
  /** Props for the visually hidden vertical range input element. */
  yInputProps: InputHTMLAttributes<HTMLInputElement>;
}

export interface AriaColorAreaOptions extends AriaColorAreaProps {
  /** A ref to the input that represents the x axis of the color area. */
  inputXRef: RefObject<HTMLInputElement | null>;
  /** A ref to the input that represents the y axis of the color area. */
  inputYRef: RefObject<HTMLInputElement | null>;
  /** A ref to the color area containing element. */
  containerRef: RefObject<Element | null>;
}

/**
 * Provides the behavior and accessibility implementation for a color area component. Color area
 * allows users to adjust two channels of an RGB, HSL or HSB color value against a two-dimensional
 * gradient background.
 */
export function useColorArea(props: AriaColorAreaOptions, state: ColorAreaState): ColorAreaAria {
  let {
    isDisabled,
    inputXRef,
    inputYRef,
    containerRef,
    'aria-label': ariaLabel,
    xName,
    yName,
    form
  } = props;
  let stringFormatter = useLocalizedStringFormatter(intlMessages, '@react-aria/color');
  let {direction, locale} = useLocale();
  let {xChannel, yChannel, zChannel} = state.channels;
  let xRange = state.value.getChannelRange(xChannel);
  let yRange = state.value.getChannelRange(yChannel);
  let colorSpace = state.value.getColorSpace();
  let defaultColor = useMemo(
    () => state.defaultValue.toFormat(colorSpace),
    [state.defaultValue, colorSpace]
  );

  let sliderState: Slider2DState = {
    value: {x: state.xValue, y: state.yValue},
    defaultValue: {
      x: defaultColor.getChannelValue(xChannel),
      y: defaultColor.getChannelValue(yChannel)
    },
    setValue({x, y}) {
      state.setValue(state.value.withChannelValue(xChannel, x).withChannelValue(yChannel, y));
    },
    setXValue: state.setXValue,
    setYValue: state.setYValue,
    setValueFromPercent: state.setColorFromPoint,
    getThumbPosition: state.getThumbPosition,
    incrementX: state.incrementX,
    decrementX: state.decrementX,
    incrementY: state.incrementY,
    decrementY: state.decrementY,
    minValue: {x: xRange.minValue, y: yRange.minValue},
    maxValue: {x: xRange.maxValue, y: yRange.maxValue},
    step: {x: state.xChannelStep, y: state.yChannelStep},
    pageSize: {x: state.xChannelPageStep, y: state.yChannelPageStep},
    yDirection: 'up',
    isDisabled: Boolean(isDisabled),
    isDragging: state.isDragging,
    setDragging: state.setDragging,
    getFormattedValue(axis) {
      return state.value.formatChannelValue(axis === 'x' ? xChannel : yChannel, locale);
    }
  };

  let value = state.getDisplayColor();
  let getAriaValueText = useCallback(
    (axis: 'x' | 'y', _val: Slider2DValue, isAfterInput: boolean) => {
      let channel = axis === 'x' ? xChannel : yChannel;
      return `${
        isAfterInput
          ? stringFormatter.format('colorNameAndValue', {
              name: value.getChannelName(channel, locale),
              value: value.formatChannelValue(channel, locale)
            })
          : [
              stringFormatter.format('colorNameAndValue', {
                name: value.getChannelName(channel, locale),
                value: value.formatChannelValue(channel, locale)
              }),
              stringFormatter.format('colorNameAndValue', {
                name: value.getChannelName(channel === yChannel ? xChannel : yChannel, locale),
                value: value.formatChannelValue(channel === yChannel ? xChannel : yChannel, locale)
              }),
              stringFormatter.format('colorNameAndValue', {
                name: value.getChannelName(zChannel, locale),
                value: value.formatChannelValue(zChannel, locale)
              })
            ].join(', ')
      }, ${value.getColorName(locale)}`;
    },
    [locale, value, stringFormatter, xChannel, yChannel, zChannel]
  );

  let isMobile = isIOS() || isAndroid();
  let colorPickerLabel = stringFormatter.format('colorPicker');
  let inputAriaLabel = ariaLabel
    ? stringFormatter.format('colorInputLabel', {
        label: ariaLabel,
        channelLabel: colorPickerLabel
      })
    : colorPickerLabel;
  let trackAriaLabel = ariaLabel
    ? `${ariaLabel}, ${colorPickerLabel}`
    : !props['aria-labelledby'] && isMobile
      ? colorPickerLabel
      : undefined;

  let {trackProps, thumbProps, xInputProps, yInputProps} = use2DSlider(
    {
      id: props.id,
      isDisabled,
      'aria-label': trackAriaLabel,
      'aria-labelledby': props['aria-labelledby'],
      'aria-describedby': props['aria-describedby'],
      'aria-details': props['aria-details'],
      xAriaLabel: inputAriaLabel,
      yAriaLabel: inputAriaLabel,
      xName,
      yName,
      form,
      xInputRef: inputXRef,
      yInputRef: inputYRef,
      trackRef: containerRef,
      getAriaValueText
    },
    sliderState
  );

  let {colorAreaStyleProps, thumbStyleProps} = useColorAreaGradient({
    direction,
    state,
    xChannel,
    yChannel,
    zChannel
  });

  return {
    colorAreaProps: {
      ...trackProps,
      style: {
        ...trackProps.style,
        ...colorAreaStyleProps.style
      }
    },
    thumbProps: {
      ...thumbProps,
      style: {
        ...thumbProps.style,
        ...thumbStyleProps.style
      }
    },
    xInputProps,
    yInputProps
  };
}
