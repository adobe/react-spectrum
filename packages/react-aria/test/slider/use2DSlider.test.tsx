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

import {AriaSlider2DProps, use2DSlider} from '../../src/slider/use2DSlider';
import {
  fireEvent,
  installPointerEvent,
  pointerMap,
  render
} from '@react-spectrum/test-utils-internal';
import {I18nProvider} from '../../src/i18n/I18nProvider';
import React, {useRef} from 'react';
import {Slider2DProps, use2DSliderState} from 'react-stately/use2DSliderState';
import userEvent from '@testing-library/user-event';

interface TestSliderProps extends AriaSlider2DProps, Slider2DProps {
  withTrack?: boolean;
  scale?: number;
}

function Test2DSlider({withTrack = true, scale, ...props}: TestSliderProps) {
  let trackRef = useRef<HTMLDivElement>(null);
  let xInputRef = useRef<HTMLInputElement>(null);
  let yInputRef = useRef<HTMLInputElement>(null);
  let state = use2DSliderState(props);
  let {trackProps, thumbProps, xInputProps, yInputProps} = use2DSlider(
    {
      ...props,
      xInputRef,
      yInputRef,
      trackRef: withTrack ? trackRef : undefined,
      scale
    },
    state
  );

  if (withTrack) {
    return (
      <div {...trackProps} ref={trackRef} data-testid="track">
        <div {...thumbProps} data-testid="thumb" data-dragging={state.isDragging || undefined}>
          <input {...xInputProps} ref={xInputRef} />
          <input {...yInputProps} ref={yInputRef} />
        </div>
      </div>
    );
  }

  return (
    <div {...thumbProps} data-testid="thumb" data-dragging={state.isDragging || undefined}>
      <input {...xInputProps} ref={xInputRef} />
      <input {...yInputProps} ref={yInputRef} />
    </div>
  );
}

const mockRect = () => ({
  x: 0,
  y: 0,
  left: 0,
  top: 0,
  width: 200,
  height: 100,
  right: 200,
  bottom: 100,
  toJSON() {
    return this;
  }
});

describe('use2DSlider', () => {
  let user: ReturnType<typeof userEvent.setup>;

  beforeAll(() => {
    user = userEvent.setup({delay: null, pointerMap});
  });

  installPointerEvent();

  it('sets expected ARIA, form, and single-tab-stop attributes', () => {
    let {getAllByRole, getByTestId} = render(
      <Test2DSlider
        aria-label="Position"
        xAriaLabel="Horizontal position"
        yAriaLabel="Vertical position"
        xName="posX"
        yName="posY"
        form="my-form"
        defaultValue={{x: 20, y: 80}}
        minValue={{x: 0, y: -50}}
        maxValue={{x: 100, y: 150}}
        step={{x: 2, y: 5}}
      />
    );

    let track = getByTestId('track');
    expect(track).toHaveAttribute('role', 'group');
    expect(track).toHaveAttribute('aria-label', 'Position');

    let [xInput, yInput] = getAllByRole('slider', {hidden: true});
    expect(xInput).toHaveAttribute('type', 'range');
    expect(xInput).toHaveAttribute('aria-roledescription', '2D slider');
    expect(xInput).toHaveAttribute('aria-orientation', 'horizontal');
    expect(xInput).toHaveAttribute('aria-label', 'Horizontal position');
    expect(xInput).toHaveAttribute('aria-valuetext', '20, 80');
    expect(xInput).toHaveAttribute('min', '0');
    expect(xInput).toHaveAttribute('max', '100');
    expect(xInput).toHaveAttribute('step', '2');
    expect(xInput).toHaveAttribute('name', 'posX');
    expect(xInput).toHaveAttribute('form', 'my-form');
    expect(xInput).not.toHaveAttribute('tabindex');
    expect(xInput).not.toHaveAttribute('aria-hidden');

    expect(yInput).toHaveAttribute('type', 'range');
    expect(yInput).toHaveAttribute('aria-roledescription', '2D slider');
    expect(yInput).toHaveAttribute('aria-orientation', 'vertical');
    expect(yInput).toHaveAttribute('aria-label', 'Vertical position');
    expect(yInput).toHaveAttribute('aria-valuetext', '80, 20');
    expect(yInput).toHaveAttribute('min', '-50');
    expect(yInput).toHaveAttribute('max', '150');
    expect(yInput).toHaveAttribute('step', '5');
    expect(yInput).toHaveAttribute('name', 'posY');
    expect(yInput).toHaveAttribute('form', 'my-form');
    expect(yInput).toHaveAttribute('tabindex', '-1');
    expect(yInput).toHaveAttribute('aria-hidden', 'true');
  });

  it('supports keyboard navigation, axis switching, and yDirection="down"', async () => {
    let onChangeStart = jest.fn();
    let onChange = jest.fn();
    let onChangeEnd = jest.fn();
    let {getAllByRole} = render(
      <>
        <Test2DSlider
          aria-label="Canvas object"
          defaultValue={{x: 50, y: 50}}
          step={1}
          pageSize={10}
          yDirection="down"
          onChangeStart={onChangeStart}
          onChange={onChange}
          onChangeEnd={onChangeEnd}
          getAriaValueText={(axis, value, isAfterInput) =>
            isAfterInput
              ? axis === 'x'
                ? `X: ${value.x}`
                : `Y: ${value.y}`
              : `X: ${value.x}, Y: ${value.y}`
          }
        />
        <button>After</button>
      </>
    );

    let keyboardDetails = {
      pointerType: 'keyboard',
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false
    };
    let [xInput, yInput] = getAllByRole('slider', {hidden: true});
    await user.tab();
    expect(document.activeElement).toBe(xInput);
    expect(xInput).toHaveAttribute('aria-valuetext', 'X: 50, Y: 50');

    // ArrowDown increases Y when yDirection="down" and switches focus to Y input
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(yInput);
    expect(onChangeStart).toHaveBeenLastCalledWith({x: 50, y: 50}, keyboardDetails);
    expect(onChange).toHaveBeenLastCalledWith({x: 50, y: 51}, keyboardDetails);
    expect(onChangeEnd).toHaveBeenLastCalledWith({x: 50, y: 51}, keyboardDetails);
    expect(yInput).toHaveAttribute('aria-valuetext', 'Y: 51');
    expect(xInput).toHaveAttribute('tabindex', '-1');
    expect(xInput).not.toHaveAttribute('aria-hidden');

    // PageUp decreases Y when yDirection="down"
    await user.keyboard('{PageUp}');
    expect(onChange).toHaveBeenLastCalledWith({x: 50, y: 41}, keyboardDetails);

    // Home / End page-step X and switch focus back to X input
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(xInput);
    expect(onChange).toHaveBeenLastCalledWith({x: 40, y: 41}, keyboardDetails);
    expect(xInput).toHaveAttribute('aria-valuetext', 'X: 40');

    await user.keyboard('{End}');
    expect(onChange).toHaveBeenLastCalledWith({x: 50, y: 41}, keyboardDetails);

    // Shift+ArrowRight page-steps X
    await user.keyboard('{Shift>}{ArrowRight}{/Shift}');
    expect(onChange).toHaveBeenLastCalledWith({x: 60, y: 41}, {...keyboardDetails, shiftKey: true});

    // Tabbing out resets isAfterInput so both axes are announced again
    await user.tab();
    expect(xInput).toHaveAttribute('aria-valuetext', 'X: 60, Y: 41');
  });

  it('respects xDirection="ltr" override in RTL locales', async () => {
    let onChange = jest.fn();
    let {getAllByRole} = render(
      <I18nProvider locale="ar-AE">
        <Test2DSlider
          aria-label="Geometric point"
          defaultValue={{x: 50, y: 50}}
          xDirection="ltr"
          onChange={onChange}
        />
      </I18nProvider>
    );

    let [xInput] = getAllByRole('slider', {hidden: true});
    await user.tab();
    expect(document.activeElement).toBe(xInput);

    await user.keyboard('{ArrowRight}');
    expect(onChange).toHaveBeenLastCalledWith(
      {x: 51, y: 50},
      expect.objectContaining({pointerType: 'keyboard'})
    );
  });

  it('supports clicking and dragging on the track when trackRef is provided', () => {
    let callOrder: string[] = [];
    let onChangeStart = jest.fn(() => callOrder.push('start'));
    let onChange = jest.fn(() => callOrder.push('change'));
    let onChangeEnd = jest.fn(() => callOrder.push('end'));
    let {getByTestId, getAllByRole} = render(
      <Test2DSlider
        aria-label="Color plane"
        defaultValue={{x: 0, y: 0}}
        onChangeStart={onChangeStart}
        onChange={onChange}
        onChangeEnd={onChangeEnd}
      />
    );

    let track = getByTestId('track');
    let thumb = getByTestId('thumb');
    let [xInput] = getAllByRole('slider', {hidden: true});
    track.getBoundingClientRect = mockRect;

    // Initial thumb style positioned at bottom-left (x=0%, y=100%)
    expect(thumb.style.left).toBe('0%');
    expect(thumb.style.top).toBe('100%');

    // Click at (100, 25) on 200x100 track => x=50, y=75 (yDirection="up")
    fireEvent.pointerDown(track, {
      button: 0,
      pointerId: 1,
      clientX: 100,
      clientY: 25,
      pageX: 100,
      pageY: 25
    });
    expect(document.activeElement).toBe(xInput);
    expect(callOrder).toEqual(['start', 'change']);
    expect(onChangeStart).toHaveBeenCalledWith(
      {x: 0, y: 0},
      {pointerType: 'mouse', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false}
    );
    expect(onChange).toHaveBeenLastCalledWith(
      {x: 50, y: 75},
      {pointerType: 'mouse', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false}
    );
    expect(onChangeEnd).not.toHaveBeenCalled();

    // Drag +40px right (+20%), +25px down (-25% Y) with shiftKey => x=70, y=50
    fireEvent.pointerMove(track, {
      button: 0,
      pointerId: 1,
      shiftKey: true,
      clientX: 140,
      clientY: 50,
      pageX: 140,
      pageY: 50
    });
    expect(onChange).toHaveBeenLastCalledWith(
      {x: 70, y: 50},
      {pointerType: 'mouse', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false}
    );

    fireEvent.pointerUp(track, {
      button: 0,
      pointerId: 1,
      clientX: 140,
      clientY: 50,
      pageX: 140,
      pageY: 50
    });
    expect(onChangeStart).toHaveBeenCalledTimes(1);
    expect(onChangeEnd).toHaveBeenCalledTimes(1);
    expect(onChangeEnd).toHaveBeenLastCalledWith(
      {x: 70, y: 50},
      {pointerType: 'mouse', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false}
    );
    expect(thumb.style.left).toBe('70%');
    expect(thumb.style.top).toBe('50%');
  });

  it('supports direct-pixel dragging with scale and modifier keys when trackRef is omitted', () => {
    let onChangeStart = jest.fn();
    let onChange = jest.fn();
    let onChangeEnd = jest.fn();
    let {getByTestId} = render(
      <Test2DSlider
        withTrack={false}
        aria-label="Draggable object"
        defaultValue={{x: 100, y: 100}}
        minValue={0}
        maxValue={500}
        yDirection="down"
        scale={0.5}
        onChangeStart={onChangeStart}
        onChange={onChange}
        onChangeEnd={onChangeEnd}
      />
    );

    let thumb = getByTestId('thumb');
    expect(thumb.style.position).toBe('');
    expect(thumb.style.touchAction).toBe('none');

    fireEvent.pointerDown(thumb, {button: 0, pointerId: 1, shiftKey: true, pageX: 10, pageY: 20});
    expect(thumb).toHaveAttribute('data-dragging', 'true');
    expect(onChangeStart).toHaveBeenCalledTimes(1);
    expect(onChangeStart).toHaveBeenCalledWith(
      {x: 100, y: 100},
      {pointerType: 'mouse', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false}
    );

    // +15px / 0.5 = +30 X, +10px / 0.5 = +20 Y (yDirection="down") with shiftKey
    fireEvent.pointerMove(thumb, {button: 0, pointerId: 1, shiftKey: true, pageX: 25, pageY: 30});
    expect(onChange).toHaveBeenLastCalledWith(
      {x: 130, y: 120},
      {pointerType: 'mouse', shiftKey: true, ctrlKey: false, metaKey: false, altKey: false}
    );

    fireEvent.pointerUp(thumb, {button: 0, pointerId: 1, pageX: 25, pageY: 30});
    expect(thumb).not.toHaveAttribute('data-dragging');
    expect(onChangeEnd).toHaveBeenCalledTimes(1);
    expect(onChangeEnd).toHaveBeenLastCalledWith(
      {x: 130, y: 120},
      {pointerType: 'mouse', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false}
    );
  });

  it('handles direct range input change events and form reset', () => {
    let onChange = jest.fn();
    let {getAllByRole, getByTestId} = render(
      <form data-testid="form">
        <Test2DSlider aria-label="Slider" defaultValue={{x: 10, y: 20}} onChange={onChange} />
      </form>
    );

    let [xInput, yInput] = getAllByRole('slider', {hidden: true});
    fireEvent.change(xInput, {target: {value: '45'}});
    expect(onChange).toHaveBeenLastCalledWith(
      {x: 45, y: 20},
      {pointerType: 'virtual', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false}
    );
    expect(xInput).toHaveAttribute('aria-valuetext', '45');

    fireEvent.change(yInput, {target: {value: '85'}});
    expect(onChange).toHaveBeenLastCalledWith(
      {x: 45, y: 85},
      {pointerType: 'virtual', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false}
    );
    expect(yInput).toHaveAttribute('aria-valuetext', '85');

    fireEvent.reset(getByTestId('form'));
    expect(xInput).toHaveValue('10');
    expect(yInput).toHaveValue('20');
  });

  it('prevents pointer and keyboard interactions when disabled', () => {
    let onChange = jest.fn();
    let onChangeEnd = jest.fn();
    let {getByTestId, getAllByRole} = render(
      <Test2DSlider
        aria-label="Disabled slider"
        defaultValue={{x: 50, y: 50}}
        isDisabled
        onChange={onChange}
        onChangeEnd={onChangeEnd}
      />
    );

    let track = getByTestId('track');
    let thumb = getByTestId('thumb');
    let [xInput, yInput] = getAllByRole('slider', {hidden: true});
    track.getBoundingClientRect = mockRect;

    expect(xInput).toBeDisabled();
    expect(yInput).toBeDisabled();

    fireEvent.pointerDown(track, {
      button: 0,
      pointerId: 1,
      clientX: 100,
      clientY: 25,
      pageX: 100,
      pageY: 25
    });
    fireEvent.pointerMove(track, {
      button: 0,
      pointerId: 1,
      clientX: 140,
      clientY: 50,
      pageX: 140,
      pageY: 50
    });
    fireEvent.pointerUp(track, {
      button: 0,
      pointerId: 1,
      clientX: 140,
      clientY: 50,
      pageX: 140,
      pageY: 50
    });
    fireEvent.keyDown(thumb, {key: 'ArrowRight'});
    fireEvent.keyDown(thumb, {key: 'PageUp'});

    expect(onChange).not.toHaveBeenCalled();
    expect(onChangeEnd).not.toHaveBeenCalled();
  });
});
