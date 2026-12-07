/*
 * Copyright 2022 Adobe. All rights reserved.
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
  act,
  fireEvent,
  installPointerEvent,
  pointerMap,
  render
} from '@react-spectrum/test-utils-internal';
import {Group} from '../src/Group';
import {I18nProvider} from 'react-aria/I18nProvider';
import {Input} from '../src/Input';
import {Label} from '../src/Label';
import {NumberField} from '../src/NumberField';
import React, {useState} from 'react';
import {
  Slider,
  SliderContext,
  SliderFill,
  SliderOutput,
  SliderThumb,
  SliderTrack
} from '../src/Slider';
import userEvent from '@testing-library/user-event';

let TestSlider = ({sliderProps, thumbProps, trackProps, outputProps, fillProps}) => (
  <Slider {...sliderProps}>
    <Label>Opacity</Label>
    <SliderOutput {...outputProps} />
    <SliderTrack {...trackProps}>
      <SliderFill {...fillProps} />
      <SliderThumb {...thumbProps} />
    </SliderTrack>
  </Slider>
);

let renderSlider = (sliderProps, thumbProps, trackProps, outputProps) =>
  render(<TestSlider {...{sliderProps, thumbProps, trackProps, outputProps}} />);

describe('Slider', () => {
  let user;
  beforeAll(() => {
    user = userEvent.setup({delay: null, pointerMap});
  });

  it('should render a slider with default class', () => {
    let {getByRole} = renderSlider();
    let group = getByRole('group');
    expect(group).toHaveAttribute('class', 'react-aria-Slider');
    expect(group).toHaveAttribute('aria-labelledby');
    expect(document.getElementById(group.getAttribute('aria-labelledby'))).toHaveTextContent(
      'Opacity'
    );
    expect(getByRole('status')).toHaveTextContent('0');
    expect(group.querySelector('.react-aria-SliderTrack')).toBeInTheDocument();
    expect(group.querySelector('.react-aria-SliderThumb')).toBeInTheDocument();
    expect(group.querySelector('.react-aria-SliderFill')).toBeInTheDocument();
  });

  it('should render a slider with custom class', () => {
    let {getByRole} = renderSlider({className: 'test'});
    let group = getByRole('group');
    expect(group).toHaveAttribute('class', 'test');
  });

  it('should support DOM props', () => {
    let {getByRole} = renderSlider(
      {'data-foo': 'bar'},
      {'data-bar': 'foo'},
      {'data-test': 'test'},
      {'data-output': 'output'}
    );
    let group = getByRole('group');
    expect(group).toHaveAttribute('data-foo', 'bar');
    expect(group.querySelector('.react-aria-SliderThumb')).toHaveAttribute('data-bar', 'foo');
    expect(group.querySelector('.react-aria-SliderTrack')).toHaveAttribute('data-test', 'test');
    expect(group.querySelector('.react-aria-SliderOutput')).toHaveAttribute(
      'data-output',
      'output'
    );
  });

  it('should support custom render function', () => {
    let {getByRole} = renderSlider(
      {render: props => <div {...props} data-custom="true" />},
      {render: props => <div {...props} data-custom="true" />},
      {render: props => <div {...props} data-custom="true" />},
      {render: props => <output {...props} data-custom="true" />}
    );
    let group = getByRole('group');
    expect(group).toHaveAttribute('data-custom', 'true');
    expect(group.querySelector('.react-aria-SliderThumb')).toHaveAttribute('data-custom', 'true');
    expect(group.querySelector('.react-aria-SliderTrack')).toHaveAttribute('data-custom', 'true');
    expect(group.querySelector('.react-aria-SliderOutput')).toHaveAttribute('data-custom', 'true');
  });

  it('should support render props', () => {
    let {getByTestId} = render(
      <Slider orientation="vertical">
        {({orientation}) => (
          <div className={`slider-${orientation}`} data-testid="wrapper">
            <Label>Opacity</Label>
            <SliderOutput />
            <SliderTrack>
              <SliderThumb />
            </SliderTrack>
          </div>
        )}
      </Slider>
    );
    expect(getByTestId('wrapper')).toHaveClass('slider-vertical');
  });

  it('should support slot', () => {
    let {getByRole} = render(
      <SliderContext.Provider value={{slots: {test: {'aria-label': 'test'}}}}>
        <TestSlider sliderProps={{slot: 'test'}} />
      </SliderContext.Provider>
    );

    let group = getByRole('group');
    expect(group).toHaveAttribute('slot', 'test');
    expect(group).toHaveAttribute('aria-label', 'test');
  });

  it('should support focus ring', async () => {
    let {getByRole} = renderSlider(
      {},
      {className: ({isFocusVisible}) => `thumb ${isFocusVisible ? 'focus' : ''}`}
    );
    let slider = getByRole('slider');
    let thumb = slider.closest('.thumb');

    expect(thumb).not.toHaveAttribute('data-focus-visible');
    expect(thumb).not.toHaveClass('focus');

    await user.tab();
    expect(document.activeElement).toBe(slider);
    expect(thumb).toHaveAttribute('data-focus-visible', 'true');
    expect(thumb).toHaveClass('focus');

    await user.tab();
    expect(thumb).not.toHaveAttribute('data-focus-visible');
    expect(thumb).not.toHaveClass('focus');
  });

  it('should support dragging state', () => {
    let {getByRole} = renderSlider(
      {},
      {className: ({isDragging}) => `thumb ${isDragging ? 'dragging' : ''}`}
    );
    let thumb = getByRole('slider').closest('.thumb');

    expect(thumb).not.toHaveAttribute('data-dragging');
    expect(thumb).not.toHaveClass('dragging');

    fireEvent.mouseDown(thumb);
    expect(thumb).toHaveAttribute('data-dragging', 'true');
    expect(thumb).toHaveClass('dragging');

    fireEvent.mouseUp(thumb);
    expect(thumb).not.toHaveAttribute('data-dragging');
    expect(thumb).not.toHaveClass('dragging');
  });

  it('should support hover state', async () => {
    let hoverStartTrackSpy = jest.fn();
    let hoverChangeTrackSpy = jest.fn();
    let hoverEndTrackSpy = jest.fn();
    let hoverStartThumbSpy = jest.fn();
    let hoverChangeThumbSpy = jest.fn();
    let hoverEndThumbSpy = jest.fn();
    let {getByRole} = renderSlider(
      {},
      {
        className: ({isHovered}) => `thumb ${isHovered ? 'hovered' : ''}`,
        onHoverStart: hoverStartThumbSpy,
        onHoverChange: hoverChangeThumbSpy,
        onHoverEnd: hoverEndThumbSpy
      },
      {
        className: ({isHovered}) => `track ${isHovered ? 'hovered' : ''}`,
        onHoverStart: hoverStartTrackSpy,
        onHoverChange: hoverChangeTrackSpy,
        onHoverEnd: hoverEndTrackSpy
      }
    );
    let thumb = getByRole('slider').closest('.thumb');
    let track = getByRole('slider').closest('.track');

    expect(thumb).not.toHaveAttribute('data-hovered');
    expect(thumb).not.toHaveClass('hovered');
    expect(track).not.toHaveAttribute('data-hovered');
    expect(track).not.toHaveClass('hovered');

    await user.hover(thumb);
    expect(thumb).toHaveAttribute('data-hovered', 'true');
    expect(thumb).toHaveClass('hovered');
    expect(hoverStartThumbSpy).toHaveBeenCalledTimes(1);
    expect(hoverChangeThumbSpy).toHaveBeenCalledTimes(1);

    await user.unhover(thumb);
    expect(thumb).not.toHaveAttribute('data-hovered');
    expect(thumb).not.toHaveClass('hovered');
    expect(hoverEndThumbSpy).toHaveBeenCalledTimes(1);
    expect(hoverChangeThumbSpy).toHaveBeenCalledTimes(2);

    await user.hover(track);
    expect(track).toHaveAttribute('data-hovered', 'true');
    expect(track).toHaveClass('hovered');
    expect(hoverStartTrackSpy).toHaveBeenCalledTimes(2);
    expect(hoverChangeTrackSpy).toHaveBeenCalledTimes(3);

    await user.unhover(track);
    expect(track).not.toHaveAttribute('data-hovered');
    expect(track).not.toHaveClass('hovered');
    expect(hoverEndTrackSpy).toHaveBeenCalledTimes(2);
    expect(hoverChangeTrackSpy).toHaveBeenCalledTimes(4);
  });

  it('should support disabled state', () => {
    let {getByRole} = renderSlider(
      {isDisabled: true, className: ({isDisabled}) => (isDisabled ? 'disabled' : '')},
      {className: ({isDisabled}) => `thumb ${isDisabled ? 'disabled' : ''}`}
    );
    let group = getByRole('group');
    let slider = getByRole('slider');
    let thumb = slider.closest('.thumb');

    expect(slider).toBeDisabled();
    expect(thumb).toHaveAttribute('data-disabled', 'true');
    expect(thumb).toHaveClass('disabled');

    expect(group).toHaveAttribute('data-disabled', 'true');
    expect(group).toHaveClass('disabled');
  });

  it('should support orientation', () => {
    let {getByRole} = renderSlider({
      orientation: 'vertical',
      className: ({orientation}) => orientation
    });
    let group = getByRole('group');
    let slider = getByRole('slider');

    expect(group).toHaveAttribute('data-orientation', 'vertical');
    expect(group).toHaveClass('vertical');
    expect(slider).toHaveAttribute('aria-orientation', 'vertical');
  });

  it('should support two thumbs', () => {
    let {getByRole, getAllByRole} = render(
      <Slider defaultValue={[30, 60]}>
        <Label>Test</Label>
        <SliderOutput />
        <SliderTrack>
          {({state}) => state.values.map((_, i) => <SliderThumb key={i} index={i} />)}
        </SliderTrack>
      </Slider>
    );

    let sliders = getAllByRole('slider');
    expect(sliders).toHaveLength(2);
    expect(sliders[0]).toHaveValue('30');
    expect(sliders[1]).toHaveValue('60');

    let output = getByRole('status');
    expect(output).toHaveTextContent('30–60');
  });

  it('should support three thumbs', () => {
    let {getByRole, getAllByRole} = render(
      <Slider defaultValue={[30, 60, 80]}>
        <Label>Test</Label>
        <SliderOutput />
        <SliderTrack>
          {({state}) => state.values.map((_, i) => <SliderThumb key={i} index={i} />)}
        </SliderTrack>
      </Slider>
    );

    let sliders = getAllByRole('slider');
    expect(sliders).toHaveLength(3);
    expect(sliders[0]).toHaveValue('30');
    expect(sliders[1]).toHaveValue('60');
    expect(sliders[2]).toHaveValue('80');

    let output = getByRole('status');
    expect(output).toHaveTextContent('30, 60, 80');
  });

  it('should support multiple thumbs (controlled)', async () => {
    function SliderClient() {
      const [value, setValue] = useState([30, 60]);
      return (
        <div>
          <Slider value={value} onChange={setValue}>
            <Label>Test</Label>
            <SliderOutput />
            <SliderTrack>
              {({state}) =>
                state.values.map((_, i) => <SliderThumb key={i} index={i} className="thumb" />)
              }
            </SliderTrack>
          </Slider>
          <button data-testid="reset-button" onClick={() => setValue([0, 100])}>
            reset
          </button>
        </div>
      );
    }

    let {getAllByRole, getByTestId} = render(<SliderClient />);

    let sliders = getAllByRole('slider');

    expect(sliders).toHaveLength(2);
    expect(sliders[0]).toHaveValue('30');
    expect(sliders[1]).toHaveValue('60');

    let resetButton = getByTestId('reset-button');
    await user.click(resetButton);
    expect(sliders[0]).toHaveValue('0');
    expect(sliders[1]).toHaveValue('100');

    await user.tab(); // body (because we've clicked the reset button?)
    await user.tab();
    expect(document.activeElement).toBe(sliders[0]);

    await user.keyboard('{ArrowRight}');
    await user.keyboard('{ArrowRight}');
    await user.keyboard('{ArrowRight}');
    expect(sliders[0]).toHaveValue('3');
    expect(sliders[1]).toHaveValue('100');

    await user.click(resetButton);
    expect(sliders[0]).toHaveValue('0');
    expect(sliders[1]).toHaveValue('100');

    await user.tab(); // body
    await user.tab(); // sliders[0]
    await user.tab();
    expect(document.activeElement).toBe(sliders[1]);

    await user.keyboard('{ArrowLeft}');
    await user.keyboard('{ArrowLeft}');
    await user.keyboard('{ArrowLeft}');
    expect(sliders[0]).toHaveValue('0');
    expect(sliders[1]).toHaveValue('97');
  });

  it('should support repeat keydown events when holding Page Up/Page Down', async () => {
    // Default pageSize for a 0-100 slider is 10.
    let {getByRole} = renderSlider({defaultValue: 20});

    let slider = getByRole('slider');
    await user.tab();
    expect(document.activeElement).toBe(slider);

    await user.keyboard('{PageUp>3/}');
    expect(slider).toHaveValue('50');

    await user.keyboard('{PageDown>3/}');
    expect(slider).toHaveValue('20');
  });

  it('should support clicking on the track to move the thumb', async () => {
    let onChange = jest.fn();
    let {getByRole} = renderSlider({onChange});
    let group = getByRole('group');
    let track = group.querySelector('.react-aria-SliderTrack');

    await user.pointer([{target: track, keys: '[MouseLeft]', coords: {x: 20}}]);
    expect(onChange).toHaveBeenCalled();
  });

  it('should support input ref', () => {
    let inputRef = React.createRef();

    let {getByRole} = render(
      <Slider>
        <Label>Test</Label>
        <SliderOutput />
        <SliderTrack>
          <SliderThumb inputRef={inputRef} />
        </SliderTrack>
      </Slider>
    );

    let group = getByRole('group');
    let thumbInput = group.querySelector('input');
    expect(inputRef.current).toBe(thumbInput);
  });

  it('should support form prop', () => {
    let {getByRole} = renderSlider({}, {form: 'test'});
    let input = getByRole('slider');
    expect(input).toHaveAttribute('form', 'test');
  });

  it('should support horizontal SliderFill', () => {
    let {getByRole} = render(<TestSlider sliderProps={{value: 30}} />);
    let group = getByRole('group');
    let fill = group.querySelector('.react-aria-SliderFill');
    expect(fill).toHaveAttribute('data-orientation', 'horizontal');
    expect(fill).toHaveStyle({
      position: 'absolute',
      left: '0%',
      width: '30%',
      height: '100%'
    });
  });

  it('should support horizontal SliderFill with offset', () => {
    let {getByRole, rerender} = render(
      <TestSlider sliderProps={{value: 30}} fillProps={{offset: 50}} />
    );
    let group = getByRole('group');
    let fill = group.querySelector('.react-aria-SliderFill');
    expect(fill).toHaveAttribute('data-orientation', 'horizontal');
    expect(fill).toHaveStyle({
      position: 'absolute',
      left: '30%',
      width: '20%',
      height: '100%'
    });

    rerender(<TestSlider sliderProps={{value: 80}} fillProps={{offset: 50}} />);
    expect(fill).toHaveStyle({
      position: 'absolute',
      left: '50%',
      width: '30%',
      height: '100%'
    });
  });

  it('should support vertical SliderFill', () => {
    let {getByRole} = render(<TestSlider sliderProps={{value: 30, orientation: 'vertical'}} />);
    let group = getByRole('group');
    let fill = group.querySelector('.react-aria-SliderFill');
    expect(fill).toHaveAttribute('data-orientation', 'vertical');
    expect(fill).toHaveStyle({position: 'absolute', bottom: '0%', height: '30%', width: '100%'});
  });

  it('should support vertical SliderFill with offset', () => {
    let {getByRole, rerender} = render(
      <TestSlider sliderProps={{value: 30, orientation: 'vertical'}} fillProps={{offset: 50}} />
    );
    let group = getByRole('group');
    let fill = group.querySelector('.react-aria-SliderFill');
    expect(fill).toHaveAttribute('data-orientation', 'vertical');
    expect(fill).toHaveStyle({position: 'absolute', bottom: '30%', height: '20%', width: '100%'});

    rerender(
      <TestSlider sliderProps={{value: 80, orientation: 'vertical'}} fillProps={{offset: 50}} />
    );
    expect(fill).toHaveStyle({position: 'absolute', bottom: '50%', height: '30%', width: '100%'});
  });

  describe('direction', () => {
    function renderWithDirection(locale, direction, sliderProps) {
      return render(
        <I18nProvider locale={locale} direction={direction}>
          <TestSlider sliderProps={{value: 30, ...sliderProps}} />
        </I18nProvider>
      );
    }

    function parts(getByRole) {
      let group = getByRole('group');
      return {
        fill: group.querySelector('.react-aria-SliderFill'),
        thumb: group.querySelector('.react-aria-SliderThumb')
      };
    }

    // The fill is anchored with a physical property rather than `insetInlineStart`, because
    // the thumb is positioned with a physical `left` and the two have to agree. A logical
    // property would resolve against the document, which an I18nProvider override does not change.
    it('anchors the fill and the thumb to the same edge in an LTR locale', () => {
      let {fill, thumb} = parts(renderWithDirection('en-US', undefined).getByRole);
      expect(fill).toHaveStyle({left: '0%', width: '30%'});
      expect(fill.style.insetInlineStart).toBe('');
      expect(fill.style.right).toBe('');
      expect(thumb).toHaveStyle({left: '30%'});
    });

    it('anchors the fill and the thumb to the same edge in an RTL locale', () => {
      let {fill, thumb} = parts(renderWithDirection('ar-AE', undefined).getByRole);
      expect(fill).toHaveStyle({right: '0%', width: '30%'});
      expect(fill.style.insetInlineStart).toBe('');
      expect(fill.style.left).toBe('');
      expect(thumb).toHaveStyle({left: '70%'});
    });

    it('follows an ltr override inside an RTL locale', () => {
      let {fill, thumb} = parts(renderWithDirection('ar-AE', 'ltr').getByRole);
      expect(fill).toHaveStyle({left: '0%', width: '30%'});
      expect(fill.style.right).toBe('');
      expect(thumb).toHaveStyle({left: '30%'});
    });

    // The case a boolean could not express: content that reads right to left inside an LTR UI.
    it('follows an rtl override inside an LTR locale', () => {
      let {fill, thumb} = parts(renderWithDirection('en-US', 'rtl').getByRole);
      expect(fill).toHaveStyle({right: '0%', width: '30%'});
      expect(fill.style.left).toBe('');
      expect(thumb).toHaveStyle({left: '70%'});
    });

    it('leaves a vertical fill on the bottom edge whatever the direction', () => {
      let {fill} = parts(renderWithDirection('ar-AE', 'ltr', {orientation: 'vertical'}).getByRole);
      expect(fill).toHaveStyle({bottom: '0%', height: '30%'});
      expect(fill.style.left).toBe('');
      expect(fill.style.right).toBe('');
    });
  });

  it('commits pending NumberField text before a track press starts dragging', async () => {
    let onChangeEnd = jest.fn();
    let {getByRole} = render(
      <Slider defaultValue={30} onChangeEnd={onChangeEnd}>
        <Label>Opacity</Label>
        <SliderTrack>
          <SliderThumb />
        </SliderTrack>
        <NumberField slot="0">
          <Input />
        </NumberField>
      </Slider>
    );

    let input = getByRole('textbox');
    let track = getByRole('group').querySelector('.react-aria-SliderTrack');
    await user.click(input);
    await user.clear(input);
    await user.keyboard('75');
    expect(onChangeEnd).not.toHaveBeenCalled();

    await user.pointer({target: track, keys: '[MouseLeft>]', coords: {x: 20}});
    expect(onChangeEnd).toHaveBeenCalledTimes(1);
    expect(onChangeEnd).toHaveBeenLastCalledWith(75);

    await user.pointer({keys: '[/MouseLeft]', target: track});
    expect(onChangeEnd).toHaveBeenCalledTimes(2);
  });

  describe('with PointerEvent', () => {
    installPointerEvent();

    it('commits pending NumberField text before a range track press starts dragging', async () => {
      let onChangeEnd = jest.fn();
      let errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      function ControlledRange() {
        let [value, setValue] = useState([20, 80]);
        return (
          <Slider value={value} onChange={setValue} onChangeEnd={onChangeEnd}>
            <Label>Price</Label>
            <SliderTrack>
              <SliderThumb index={0} aria-label="Minimum" />
              <SliderThumb index={1} aria-label="Maximum" />
            </SliderTrack>
            <NumberField slot="0" aria-label="Minimum">
              <Input />
            </NumberField>
            <NumberField slot="1" aria-label="Maximum">
              <Input />
            </NumberField>
          </Slider>
        );
      }
      let {getAllByRole, getByRole} = render(<ControlledRange />);

      let sliders = getAllByRole('slider');
      let minInput = getByRole('textbox', {name: 'Minimum Price'});
      let maxInput = getByRole('textbox', {name: 'Maximum Price'});
      let track = getByRole('group').querySelector('.react-aria-SliderTrack');
      jest.spyOn(track, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        right: 100,
        top: 0,
        bottom: 20,
        width: 100,
        height: 20,
        x: 0,
        y: 0,
        toJSON: () => ({})
      });

      await user.click(minInput);
      await user.clear(minInput);
      await user.keyboard('40');
      expect(onChangeEnd).not.toHaveBeenCalled();

      fireEvent.pointerDown(track, {
        button: 0,
        pointerId: 1,
        pointerType: 'mouse',
        clientX: 90,
        clientY: 10
      });
      expect(sliders[0]).toHaveValue('40');
      expect(sliders[1]).toHaveValue('90');
      expect(minInput).toHaveValue('40');
      expect(maxInput).toHaveValue('90');
      expect(onChangeEnd).toHaveBeenCalledTimes(1);
      expect(onChangeEnd).toHaveBeenLastCalledWith([40, 80]);
      fireEvent.pointerUp(window, {pointerId: 1});
      expect(onChangeEnd).toHaveBeenCalledTimes(2);
      expect(onChangeEnd).toHaveBeenLastCalledWith([40, 90]);

      // Mouse and touch track presses without a preceding pointerdown also commit pending text
      await user.click(minInput);
      await user.clear(minInput);
      await user.keyboard('30');
      fireEvent.mouseDown(track, {button: 0, clientX: 70, clientY: 10});
      expect(sliders[0]).toHaveValue('30');
      expect(sliders[1]).toHaveValue('70');
      expect(onChangeEnd).toHaveBeenCalledTimes(3);
      expect(onChangeEnd).toHaveBeenLastCalledWith([30, 90]);
      fireEvent.mouseUp(window);
      expect(onChangeEnd).toHaveBeenCalledTimes(4);
      expect(onChangeEnd).toHaveBeenLastCalledWith([30, 70]);

      await user.click(minInput);
      await user.clear(minInput);
      await user.keyboard('35');
      fireEvent.touchStart(track, {changedTouches: [{identifier: 2, clientX: 85, clientY: 10}]});
      expect(sliders[0]).toHaveValue('35');
      expect(sliders[1]).toHaveValue('85');
      expect(onChangeEnd).toHaveBeenCalledTimes(5);
      expect(onChangeEnd).toHaveBeenLastCalledWith([35, 70]);
      fireEvent.touchEnd(window, {changedTouches: [{identifier: 2, clientX: 85, clientY: 10}]});
      expect(onChangeEnd).toHaveBeenCalledTimes(6);
      expect(onChangeEnd).toHaveBeenLastCalledWith([35, 85]);

      expect(errorSpy).not.toHaveBeenCalled();
      jest.restoreAllMocks();
    });
  });

  it('keeps the composed NumberField ref stable across value updates', async () => {
    let refSpy = jest.fn();
    let {getByRole} = render(
      <Slider defaultValue={30}>
        <Label>Opacity</Label>
        <SliderTrack>
          <SliderThumb />
        </SliderTrack>
        <NumberField slot="0" ref={refSpy}>
          <Input />
        </NumberField>
      </Slider>
    );

    expect(refSpy).toHaveBeenCalledTimes(1);
    let slider = getByRole('slider');
    await user.tab();
    expect(document.activeElement).toBe(slider);
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(slider).toHaveValue('32');
    expect(refSpy).toHaveBeenCalledTimes(1);
  });

  it('should support composing a NumberField inside Slider', async () => {
    let onChange = jest.fn();
    let onChangeEnd = jest.fn();
    let {getByRole} = render(
      <Slider
        defaultValue={0.3}
        maxValue={1}
        step={0.01}
        formatOptions={{style: 'percent'}}
        onChange={onChange}
        onChangeEnd={onChangeEnd}>
        <Label>Opacity</Label>
        <SliderTrack>
          <SliderThumb />
        </SliderTrack>
        <NumberField slot="0">
          <Input />
        </NumberField>
      </Slider>
    );

    let slider = getByRole('slider', {name: 'Opacity'});
    let input = getByRole('textbox', {name: 'Opacity'});
    expect(slider).toHaveValue('0.3');
    expect(input).toHaveValue('30%');

    // Commit via Enter
    await user.click(input);
    await user.clear(input);
    await user.keyboard('75{Enter}');
    expect(slider).toHaveValue('0.75');
    expect(input).toHaveValue('75%');
    expect(onChange).toHaveBeenLastCalledWith(0.75);
    expect(onChangeEnd).toHaveBeenLastCalledWith(0.75);
    expect(onChangeEnd).toHaveBeenCalledTimes(1);

    // Blurring without further changes should not fire onChangeEnd again
    await user.tab();
    expect(onChangeEnd).toHaveBeenCalledTimes(1);

    // Clamp out-of-range value on blur
    await user.click(input);
    await user.clear(input);
    await user.keyboard('150');
    await user.tab();
    expect(slider).toHaveValue('1');
    expect(input).toHaveValue('100%');
    expect(onChange).toHaveBeenLastCalledWith(1);
    expect(onChangeEnd).toHaveBeenLastCalledWith(1);

    // Clearing input and blurring reverts to current slider value without NaN
    onChange.mockClear();
    onChangeEnd.mockClear();
    await user.click(input);
    await user.clear(input);
    await user.tab();
    expect(slider).toHaveValue('1');
    expect(input).toHaveValue('100%');
    expect(onChange).not.toHaveBeenCalled();
    expect(onChangeEnd).not.toHaveBeenCalled();

    // Moving slider thumb updates NumberField
    act(() => {
      slider.focus();
    });
    await user.keyboard('{PageDown}');
    expect(slider).toHaveValue('0.9');
    expect(input).toHaveValue('90%');

    // ArrowUp/ArrowDown in NumberField steps slider value
    await user.click(input);
    await user.keyboard('{ArrowDown}');
    expect(slider).toHaveValue('0.89');
    expect(input).toHaveValue('89%');
  });

  it('should support disabled state, aria-label, and form reset/submit with composed NumberField', async () => {
    let submittedEntries = [];
    let {getByRole, rerender} = render(
      <form
        onSubmit={e => {
          e.preventDefault();
          submittedEntries = Array.from(new FormData(e.currentTarget).entries());
        }}>
        <Slider aria-label="Volume" defaultValue={25}>
          <SliderTrack>
            <SliderThumb name="volume" />
          </SliderTrack>
          <NumberField slot="0">
            <Input />
          </NumberField>
        </Slider>
        <button type="submit">Submit</button>
        <button type="reset">Reset</button>
      </form>
    );

    let slider = getByRole('slider', {name: 'Volume'});
    let input = getByRole('textbox', {name: 'Volume'});
    expect(input).toHaveValue('25');

    await user.click(input);
    await user.clear(input);
    await user.keyboard('60{Enter}');
    expect(slider).toHaveValue('60');

    await user.click(getByRole('button', {name: 'Submit'}));
    expect(submittedEntries).toEqual([['volume', '60']]);

    await user.click(getByRole('button', {name: 'Reset'}));
    expect(slider).toHaveValue('25');
    expect(input).toHaveValue('25');

    await user.tab();
    rerender(
      <Slider aria-label="Volume" defaultValue={25} isDisabled>
        <SliderTrack>
          <SliderThumb name="volume" />
        </SliderTrack>
        <NumberField slot="0">
          <Input />
        </NumberField>
      </Slider>
    );
    expect(getByRole('slider', {name: 'Volume'})).toBeDisabled();
    expect(getByRole('textbox', {name: 'Volume'})).toBeDisabled();
  });

  it('labels the slotted NumberField and leaves an independent NumberField alone', async () => {
    let onChange = jest.fn();
    let {getByRole} = render(
      <>
        <span id="volume-label">Volume</span>
        <Slider aria-labelledby="volume-label" defaultValue={25} onChange={onChange}>
          <SliderTrack>
            <SliderThumb />
          </SliderTrack>
          <NumberField slot="0">
            <Input />
          </NumberField>
          <NumberField aria-label="Example" defaultValue={5}>
            <Input />
          </NumberField>
        </Slider>
      </>
    );

    expect(getByRole('textbox', {name: 'Volume'})).toHaveValue('25');
    let example = getByRole('textbox', {name: 'Example'});
    expect(example).toHaveValue('5');
    await user.click(example);
    await user.clear(example);
    await user.keyboard('9{Enter}');
    expect(example).toHaveValue('9');
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'resets both editable range values (controlled: %s)',
    async isControlled => {
      let onChangeEnd = jest.fn();
      function Example() {
        let [value, setValue] = useState([20, 80]);
        return (
          <form data-testid="form">
            <Slider
              aria-label="Range"
              defaultValue={[20, 80]}
              value={isControlled ? value : undefined}
              onChange={setValue}
              onChangeEnd={onChangeEnd}>
              <SliderTrack>
                <SliderThumb index={0} name="start" aria-label="Minimum" />
                <SliderThumb index={1} name="end" aria-label="Maximum" />
              </SliderTrack>
              <NumberField slot="0" aria-label="Minimum">
                <Input />
              </NumberField>
              <NumberField slot="1" aria-label="Maximum">
                <Input />
              </NumberField>
            </Slider>
            <button type="reset">Reset</button>
          </form>
        );
      }

      let {getByRole, getAllByRole, getByTestId} = render(<Example />);
      let minInput = getByRole('textbox', {name: 'Minimum Range'});
      let maxInput = getByRole('textbox', {name: 'Maximum Range'});
      await user.click(minInput);
      await user.clear(minInput);
      await user.keyboard('40{Enter}');
      await user.click(maxInput);
      await user.clear(maxInput);
      await user.keyboard('60{Enter}');
      onChangeEnd.mockClear();
      await user.click(getByRole('button', {name: 'Reset'}));

      expect(onChangeEnd).not.toHaveBeenCalled();
      expect(getAllByRole('slider').map(input => input.value)).toEqual(['20', '80']);
      expect(minInput).toHaveValue('20');
      expect(maxInput).toHaveValue('80');
      expect(Array.from(new FormData(getByTestId('form')).entries())).toEqual([
        ['start', '20'],
        ['end', '80']
      ]);
    }
  );

  it('keeps the NumberField disabled state in sync with the thumb', () => {
    function Example({isDisabled, isThumbDisabled}) {
      return (
        <Slider aria-label="Volume" isDisabled={isDisabled}>
          <SliderTrack>
            <SliderThumb isDisabled={isThumbDisabled} />
          </SliderTrack>
          <NumberField slot="0">
            <Input />
          </NumberField>
        </Slider>
      );
    }

    let {getByRole, rerender} = render(<Example isThumbDisabled />);
    expect(getByRole('textbox')).toBeDisabled();
    rerender(<Example isDisabled />);
    expect(getByRole('textbox')).toBeDisabled();
    rerender(<Example />);
    expect(getByRole('slider')).toBeEnabled();
    expect(getByRole('textbox')).toBeEnabled();
    rerender(<Example isThumbDisabled />);
    expect(getByRole('textbox')).toBeDisabled();
  });

  it('should support slotted NumberFields and boundary arrow navigation for multi-thumb Sliders', async () => {
    let {getAllByRole, getByRole, getByTestId, rerender} = render(
      <Slider defaultValue={[20, 60]}>
        <Label>Price</Label>
        <SliderTrack>
          <SliderThumb index={0} aria-label="Minimum" />
          <SliderThumb index={1} aria-label="Maximum" />
        </SliderTrack>
        <Group data-testid="range-group">
          <NumberField slot="0" aria-label="Minimum">
            <Input />
          </NumberField>
          <NumberField slot="1" aria-label="Maximum">
            <Input />
          </NumberField>
        </Group>
      </Slider>
    );

    let sliders = getAllByRole('slider');
    let minInput = getByRole('textbox', {name: 'Minimum Price'});
    let maxInput = getByRole('textbox', {name: 'Maximum Price'});
    expect(minInput).toHaveValue('20');
    expect(maxInput).toHaveValue('60');

    // Typing above the upper thumb value clamps to the upper thumb's value
    await user.click(minInput);
    await user.clear(minInput);
    await user.keyboard('80{Enter}');
    expect(sliders[0]).toHaveValue('60');
    expect(minInput).toHaveValue('60');

    // ArrowRight at end of minInput moves focus to start of maxInput (committing edits)
    await user.clear(minInput);
    await user.keyboard('35');
    expect(minInput.selectionStart).toBe(2);
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(maxInput);
    expect(sliders[0]).toHaveValue('35');
    expect(maxInput.selectionStart).toBe(0);

    // ArrowRight inside maxInput moves caret without leaving maxInput
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(maxInput);
    expect(maxInput.selectionStart).toBe(1);

    // ArrowLeft back to start, then ArrowLeft moves focus back to end of minInput
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(maxInput);
    expect(maxInput.selectionStart).toBe(0);
    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(minInput);
    expect(minInput.selectionStart).toBe(2);

    await user.tab();
    await user.tab();
    rerender(
      <Slider defaultValue={[20, 60]} isDisabled>
        <Label>Price</Label>
        <SliderTrack>
          <SliderThumb index={0} aria-label="Minimum" />
          <SliderThumb index={1} aria-label="Maximum" />
        </SliderTrack>
        <Group data-testid="range-group">
          <NumberField slot="0" aria-label="Minimum">
            <Input />
          </NumberField>
          <NumberField slot="1" aria-label="Maximum">
            <Input />
          </NumberField>
        </Group>
      </Slider>
    );
    expect(getByTestId('range-group')).toHaveAttribute('data-disabled', 'true');
  });
});
