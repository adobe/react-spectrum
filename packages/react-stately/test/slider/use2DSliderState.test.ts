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

import {actHook as act, renderHook} from '@react-spectrum/test-utils-internal';
import {
  Slider2DChangeDetails,
  Slider2DStateOptions,
  use2DSliderState
} from '../../src/slider/use2DSliderState';

describe('use2DSliderState', () => {
  it('uses sensible defaults when called with no options', () => {
    let {result} = renderHook(() => use2DSliderState());

    expect(result.current.value).toEqual({x: 0, y: 0});
    expect(result.current.defaultValue).toEqual({x: 0, y: 0});
    expect(result.current.minValue).toEqual({x: 0, y: 0});
    expect(result.current.maxValue).toEqual({x: 100, y: 100});
    expect(result.current.step).toEqual({x: 1, y: 1});
    expect(result.current.pageSize).toEqual({x: 10, y: 10});
    expect(result.current.yDirection).toBe('up');
    expect(result.current.isDisabled).toBe(false);
    expect(result.current.isDragging).toBe(false);
    expect(result.current.getThumbPosition()).toEqual({x: 0, y: 1});
    expect(result.current.getFormattedValue('x')).toBe('0');
    expect(result.current.getFormattedValue('y')).toBe('0');
  });

  it('supports scalar and per-axis minValue, maxValue, step, and pageSize', () => {
    let numberFormatter = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1
    });

    let {result} = renderHook(() =>
      use2DSliderState({
        defaultValue: {x: 13, y: -12},
        minValue: {x: 10, y: -50},
        maxValue: {x: 200, y: 50},
        step: {x: 5, y: 10},
        pageSize: {x: 25, y: 4},
        numberFormatter
      })
    );

    expect(result.current.minValue).toEqual({x: 10, y: -50});
    expect(result.current.maxValue).toEqual({x: 200, y: 50});
    expect(result.current.step).toEqual({x: 5, y: 10});
    // pageSize is clamped to at least step
    expect(result.current.pageSize).toEqual({x: 25, y: 10});
    expect(result.current.value).toEqual({x: 15, y: -10});
    expect(result.current.defaultValue).toEqual({x: 15, y: -10});
    expect(result.current.getFormattedValue('x')).toBe('15.0');
    expect(result.current.getFormattedValue('y')).toBe('-10.0');

    act(() => result.current.setXValue(250));
    expect(result.current.value).toEqual({x: 200, y: -10});

    act(() => result.current.setYValue(-100));
    expect(result.current.value).toEqual({x: 200, y: -50});

    // Normalizes -0 to 0
    act(() => result.current.setYValue(-0));
    expect(Object.is(result.current.value.y, 0)).toBe(true);
  });

  it('computes default pageSize per axis snapped to step', () => {
    let {result} = renderHook(() =>
      use2DSliderState({
        minValue: {x: 0, y: 0},
        maxValue: {x: 100, y: 5},
        step: {x: 3, y: 2}
      })
    );

    // X: (100 - 0) / 10 = 10 -> snapped to step 3 -> 9
    expect(result.current.pageSize.x).toBe(9);
    // Y: (5 - 0) / 10 = 0.5 -> snapped to step 2 -> 0 -> clamped to step 2
    expect(result.current.pageSize.y).toBe(2);
  });

  it('handles yDirection "up" and "down" for getThumbPosition and setValueFromPercent', () => {
    let {result: upResult} = renderHook(() =>
      use2DSliderState({
        defaultValue: {x: 25, y: 20},
        minValue: 0,
        maxValue: 100,
        yDirection: 'up'
      })
    );

    // y=20 with yDirection='up' is 80% from top
    expect(upResult.current.getThumbPosition()).toEqual({x: 0.25, y: 0.8});

    act(() => upResult.current.setValueFromPercent(0.5, 0.25));
    expect(upResult.current.value).toEqual({x: 50, y: 75});
    expect(upResult.current.getThumbPosition()).toEqual({x: 0.5, y: 0.25});

    // Clamps out-of-range percentages
    act(() => upResult.current.setValueFromPercent(-0.5, 1.5));
    expect(upResult.current.value).toEqual({x: 0, y: 0});

    let {result: downResult} = renderHook(() =>
      use2DSliderState({
        defaultValue: {x: 25, y: 20},
        minValue: 0,
        maxValue: 100,
        yDirection: 'down'
      })
    );

    // y=20 with yDirection='down' is 20% from top
    expect(downResult.current.getThumbPosition()).toEqual({x: 0.25, y: 0.2});

    act(() => downResult.current.setValueFromPercent(0.5, 0.25));
    expect(downResult.current.value).toEqual({x: 50, y: 25});
    expect(downResult.current.getThumbPosition()).toEqual({x: 0.5, y: 0.25});

    act(() => downResult.current.setValueFromPercent(2, -1));
    expect(downResult.current.value).toEqual({x: 100, y: 0});
  });

  it('handles zero-span and inverted bounds without NaN', () => {
    let {result: upResult} = renderHook(() =>
      use2DSliderState({
        defaultValue: {x: 50, y: 50},
        minValue: {x: 10, y: 20},
        maxValue: {x: 10, y: 10},
        yDirection: 'up'
      })
    );

    expect(upResult.current.value).toEqual({x: 10, y: 20});
    expect(upResult.current.getThumbPosition()).toEqual({x: 0, y: 1});

    act(() => upResult.current.setValueFromPercent(0.5, 0.5));
    expect(upResult.current.value).toEqual({x: 10, y: 20});

    act(() => upResult.current.incrementX());
    act(() => upResult.current.decrementX());
    act(() => upResult.current.incrementY());
    act(() => upResult.current.decrementY());
    expect(upResult.current.value).toEqual({x: 10, y: 20});

    let {result: downResult} = renderHook(() =>
      use2DSliderState({
        minValue: 5,
        maxValue: 5,
        yDirection: 'down'
      })
    );

    expect(downResult.current.value).toEqual({x: 5, y: 5});
    expect(downResult.current.getThumbPosition()).toEqual({x: 0, y: 0});
  });

  it('increments and decrements X and Y with default, custom, and sub-step sizes', () => {
    let {result} = renderHook(() =>
      use2DSliderState({
        defaultValue: {x: 50, y: 50},
        minValue: 0,
        maxValue: 100,
        step: {x: 5, y: 10}
      })
    );

    act(() => result.current.incrementX());
    expect(result.current.value).toEqual({x: 55, y: 50});

    act(() => result.current.decrementX());
    expect(result.current.value).toEqual({x: 50, y: 50});

    act(() => result.current.incrementY());
    expect(result.current.value).toEqual({x: 50, y: 60});

    act(() => result.current.decrementY());
    expect(result.current.value).toEqual({x: 50, y: 50});

    // Step size smaller than axis step is clamped up to axis step
    act(() => result.current.incrementX(1));
    act(() => result.current.decrementY(1));
    expect(result.current.value).toEqual({x: 55, y: 40});

    // Custom larger step size and clamping at bounds
    act(() => result.current.incrementX(60));
    act(() => result.current.incrementY(80));
    expect(result.current.value).toEqual({x: 100, y: 100});

    act(() => result.current.decrementX(200));
    act(() => result.current.decrementY(200));
    expect(result.current.value).toEqual({x: 0, y: 0});
  });

  it('fires onChangeStart, onChange, and onChangeEnd with Slider2DChangeDetails', () => {
    let onChangeStart = jest.fn();
    let onChange = jest.fn();
    let onChangeEnd = jest.fn();
    let dragDetails: Slider2DChangeDetails = {
      pointerType: 'mouse',
      shiftKey: true,
      ctrlKey: false,
      metaKey: false,
      altKey: false
    };
    let keyboardDetails: Slider2DChangeDetails = {
      pointerType: 'keyboard',
      shiftKey: false,
      ctrlKey: false,
      metaKey: true,
      altKey: false
    };

    let {result} = renderHook(() =>
      use2DSliderState({
        defaultValue: {x: 10, y: 20},
        onChangeStart,
        onChange,
        onChangeEnd
      })
    );

    act(() => result.current.setDragging(true, dragDetails));
    expect(result.current.isDragging).toBe(true);
    expect(onChangeStart).toHaveBeenCalledTimes(1);
    expect(onChangeStart).toHaveBeenCalledWith({x: 10, y: 20}, dragDetails);

    // Calling setDragging(true) again while already dragging does not re-fire onChangeStart
    act(() => result.current.setDragging(true, dragDetails));
    expect(onChangeStart).toHaveBeenCalledTimes(1);

    act(() => result.current.setValue({x: 30, y: 40}, dragDetails));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({x: 30, y: 40}, dragDetails);

    // Setting the same snapped value does not fire onChange
    act(() => result.current.setValue({x: 30.2, y: 39.9}, dragDetails));
    expect(onChange).toHaveBeenCalledTimes(1);

    act(() => result.current.setDragging(false, dragDetails));
    expect(result.current.isDragging).toBe(false);
    expect(onChangeEnd).toHaveBeenCalledTimes(1);
    expect(onChangeEnd).toHaveBeenCalledWith({x: 30, y: 40}, dragDetails);

    // Calling setDragging(false) when not dragging does not fire onChangeEnd
    act(() => result.current.setDragging(false, dragDetails));
    expect(onChangeEnd).toHaveBeenCalledTimes(1);

    act(() => result.current.incrementX(5, keyboardDetails));
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith({x: 35, y: 40}, keyboardDetails);
  });

  it('supports controlled values', () => {
    let onChange = jest.fn();
    let {result, rerender} = renderHook((props: Slider2DStateOptions) => use2DSliderState(props), {
      initialProps: {
        value: {x: 20, y: 30},
        step: 5,
        onChange
      }
    });

    expect(result.current.value).toEqual({x: 20, y: 30});

    act(() => result.current.setValue({x: 42, y: 61}));
    expect(onChange).toHaveBeenCalledWith({x: 40, y: 60}, undefined);
    // Still controlled at old prop value until rerendered
    expect(result.current.value).toEqual({x: 20, y: 30});

    rerender({value: {x: 40, y: 60}, step: 5, onChange});
    expect(result.current.value).toEqual({x: 40, y: 60});
  });

  it('does not update value or dragging state when isDisabled is true', () => {
    let onChangeStart = jest.fn();
    let onChange = jest.fn();
    let onChangeEnd = jest.fn();

    let {result} = renderHook(() =>
      use2DSliderState({
        defaultValue: {x: 50, y: 50},
        isDisabled: true,
        onChangeStart,
        onChange,
        onChangeEnd
      })
    );

    expect(result.current.isDisabled).toBe(true);

    act(() => {
      result.current.setDragging(true);
      result.current.setValue({x: 10, y: 20});
      result.current.setXValue(80);
      result.current.setYValue(90);
      result.current.setValueFromPercent(0.1, 0.2);
      result.current.incrementX();
      result.current.decrementX();
      result.current.incrementY();
      result.current.decrementY();
      result.current.setDragging(false);
    });

    expect(result.current.value).toEqual({x: 50, y: 50});
    expect(result.current.isDragging).toBe(false);
    expect(onChangeStart).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(onChangeEnd).not.toHaveBeenCalled();
  });
});
