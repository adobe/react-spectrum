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

import {act, pointerMap, render} from '@react-spectrum/test-utils-internal';
import {
  Checkbox as AriaCheckbox,
  CheckboxButton,
  CheckboxContext,
  CheckboxField,
  CheckboxFieldContext
} from '../src/Checkbox';
import {FieldError} from '../src/FieldError';
import {Form} from '../src/Form';
import React, {forwardRef} from 'react';
import {Text} from '../src/Text';
import userEvent from '@testing-library/user-event';

const CheckboxExample = forwardRef(function CheckboxExample(props, ref) {
  return (
    <CheckboxField {...props} ref={ref}>
      <CheckboxButton
        className={props.buttonClassName}
        onHoverStart={props.onHoverStart}
        onHoverEnd={props.onHoverEnd}
        onHoverChange={props.onHoverChange}>
        {props.children}
      </CheckboxButton>
      {props.description && <Text slot="description">{props.description}</Text>}
      <FieldError />
    </CheckboxField>
  );
});

const CheckboxLegacy = forwardRef(function CheckboxLegacy(props, ref) {
  return <AriaCheckbox {...props} ref={ref} className={props.className || props.buttonClassName} />;
});

describe.each(['Checkbox', 'CheckboxField'])('%s', comp => {
  let user;
  beforeAll(() => {
    user = userEvent.setup({delay: null, pointerMap});
  });

  let Checkbox = comp === 'CheckboxField' ? CheckboxExample : CheckboxLegacy;
  let findRoot = el =>
    comp === 'CheckboxField' ? el.closest('label').parentElement : el.closest('label');

  it('should render a checkbox with default class', () => {
    let {getByRole} = render(<Checkbox>Test</Checkbox>);
    let checkbox = getByRole('checkbox').closest('label');
    expect(findRoot(checkbox)).toHaveAttribute('class', `react-aria-${comp}`);
  });

  it('should render a checkbox with custom class', () => {
    let {getByRole} = render(<Checkbox className="test">Test</Checkbox>);
    let checkbox = getByRole('checkbox').closest('label');
    expect(findRoot(checkbox)).toHaveAttribute('class', 'test');
  });

  it('should support DOM props', () => {
    let {getByRole} = render(<Checkbox data-foo="bar">Test</Checkbox>);
    let checkbox = getByRole('checkbox').closest('label');
    expect(findRoot(checkbox)).toHaveAttribute('data-foo', 'bar');
    expect(getByRole('checkbox')).not.toHaveAttribute('data-foo', 'bar');
  });

  it('should support custom render function', () => {
    let {getByRole} = render(
      <Checkbox
        render={props =>
          comp === 'CheckboxField' ? (
            <div {...props} data-custom="bar" />
          ) : (
            // eslint-disable-next-line jsx-a11y/label-has-associated-control
            <label {...props} data-custom="bar" />
          )
        }>
        Test
      </Checkbox>
    );
    let checkbox = getByRole('checkbox').closest('label');
    expect(findRoot(checkbox)).toHaveAttribute('data-custom', 'bar');
  });

  it('should support slot', () => {
    let Context = comp === 'CheckboxField' ? CheckboxFieldContext : CheckboxContext;
    let {getByRole} = render(
      <Context.Provider value={{slots: {test: {'aria-label': 'test'}}}}>
        <Checkbox slot="test">Test</Checkbox>
      </Context.Provider>
    );

    let checkbox = getByRole('checkbox');
    expect(findRoot(checkbox.closest('label'))).toHaveAttribute('slot', 'test');
    expect(checkbox).toHaveAttribute('aria-label', 'test');
  });

  it('should support hover', async () => {
    let hoverStartSpy = jest.fn();
    let hoverChangeSpy = jest.fn();
    let hoverEndSpy = jest.fn();
    let {getByRole} = render(
      <Checkbox
        buttonClassName={({isHovered}) => (isHovered ? 'hover' : '')}
        onHoverStart={hoverStartSpy}
        onHoverChange={hoverChangeSpy}
        onHoverEnd={hoverEndSpy}>
        Test
      </Checkbox>
    );
    let checkbox = getByRole('checkbox').closest('label');

    expect(checkbox).not.toHaveAttribute('data-hovered');
    expect(checkbox).not.toHaveClass('hover');

    await user.hover(checkbox);
    expect(checkbox).toHaveAttribute('data-hovered', 'true');
    expect(checkbox).toHaveClass('hover');
    expect(hoverStartSpy).toHaveBeenCalledTimes(1);
    expect(hoverChangeSpy).toHaveBeenCalledTimes(1);

    await user.unhover(checkbox);
    expect(checkbox).not.toHaveAttribute('data-hovered');
    expect(checkbox).not.toHaveClass('hover');
    expect(hoverEndSpy).toHaveBeenCalledTimes(1);
    expect(hoverChangeSpy).toHaveBeenCalledTimes(2);
  });

  it('should support focus ring', async () => {
    let {getByRole} = render(
      <Checkbox buttonClassName={({isFocusVisible}) => (isFocusVisible ? 'focus' : '')}>
        Test
      </Checkbox>
    );
    let checkbox = getByRole('checkbox');
    let label = checkbox.closest('label');

    expect(label).not.toHaveAttribute('data-focus-visible');
    expect(label).not.toHaveClass('focus');

    await user.tab();
    expect(document.activeElement).toBe(checkbox);
    expect(label).toHaveAttribute('data-focus-visible', 'true');
    expect(label).toHaveClass('focus');

    await user.tab();
    expect(label).not.toHaveAttribute('data-focus-visible');
    expect(label).not.toHaveClass('focus');
  });

  it('should support focus events', async () => {
    let onBlur = jest.fn();
    let onFocus = jest.fn();
    let onFocusChange = jest.fn();
    let {getByRole, getByText} = render(
      <>
        <Checkbox onFocus={onFocus} onFocusChange={onFocusChange} onBlur={onBlur}>
          Test
        </Checkbox>
        <button>Steal focus</button>
      </>
    );

    let checkbox = getByRole('checkbox');
    let button = getByText('Steal focus');

    await user.tab();
    expect(document.activeElement).toBe(checkbox);
    expect(onBlur).not.toHaveBeenCalled();
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onFocusChange).toHaveBeenCalledTimes(1); // triggered by onFocus
    expect(onFocusChange).toHaveBeenLastCalledWith(true);

    await user.tab();
    expect(document.activeElement).toBe(button);
    expect(onBlur).toHaveBeenCalled();
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onFocusChange).toHaveBeenCalledTimes(2); // triggered by onBlur
    expect(onFocusChange).toHaveBeenLastCalledWith(false);
  });

  it('should support press state', async () => {
    let onPress = jest.fn();
    let onClick = jest.fn();
    let onClickCapture = jest.fn();
    let {getByRole} = render(
      <Checkbox
        buttonClassName={({isPressed}) => (isPressed ? 'pressed' : '')}
        onPress={onPress}
        onClick={onClick}
        onClickCapture={onClickCapture}>
        Test
      </Checkbox>
    );
    let checkbox = getByRole('checkbox').closest('label');

    expect(checkbox).not.toHaveAttribute('data-pressed');
    expect(checkbox).not.toHaveClass('pressed');

    await user.pointer({target: checkbox, keys: '[MouseLeft>]'});
    expect(checkbox).toHaveAttribute('data-pressed', 'true');
    expect(checkbox).toHaveClass('pressed');

    await user.pointer({target: checkbox, keys: '[/MouseLeft]'});
    expect(checkbox).not.toHaveAttribute('data-pressed');
    expect(checkbox).not.toHaveClass('pressed');

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClickCapture).toHaveBeenCalledTimes(1);
  });

  it('should support press state with keyboard', async () => {
    let onPress = jest.fn();
    let onClick = jest.fn();
    let {getByRole} = render(
      <Checkbox
        buttonClassName={({isPressed}) => (isPressed ? 'pressed' : '')}
        onPress={onPress}
        onClick={onClick}>
        Test
      </Checkbox>
    );
    let checkbox = getByRole('checkbox').closest('label');

    expect(checkbox).not.toHaveAttribute('data-pressed');
    expect(checkbox).not.toHaveClass('pressed');

    await user.tab();
    await user.keyboard('[Space>]');
    expect(checkbox).toHaveAttribute('data-pressed', 'true');
    expect(checkbox).toHaveClass('pressed');

    await user.keyboard('[/Space]');
    expect(checkbox).not.toHaveAttribute('data-pressed');
    expect(checkbox).not.toHaveClass('pressed');

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('should support disabled state', () => {
    let {getByRole} = render(
      <Checkbox isDisabled className={({isDisabled}) => (isDisabled ? 'disabled' : '')}>
        Test
      </Checkbox>
    );
    let checkbox = getByRole('checkbox');
    let label = checkbox.closest('label');

    expect(checkbox).toBeDisabled();
    expect(label).toHaveAttribute('data-disabled', 'true');
    expect(findRoot(label)).toHaveAttribute('data-disabled', 'true');
    expect(findRoot(label)).toHaveClass('disabled');
  });

  it('should support selected state', async () => {
    let onChange = jest.fn();
    let {getByRole} = render(
      <Checkbox
        onChange={onChange}
        buttonClassName={({isSelected}) => (isSelected ? 'selected' : '')}>
        Test
      </Checkbox>
    );
    let checkbox = getByRole('checkbox');
    let label = checkbox.closest('label');

    expect(checkbox).not.toBeChecked();
    expect(label).not.toHaveAttribute('data-selected');
    expect(findRoot(label)).not.toHaveAttribute('data-selected');
    expect(label).not.toHaveClass('selected');

    await user.click(checkbox);
    expect(onChange).toHaveBeenLastCalledWith(true);
    expect(checkbox).toBeChecked();
    expect(label).toHaveAttribute('data-selected', 'true');
    expect(findRoot(label)).toHaveAttribute('data-selected', 'true');
    expect(label).toHaveClass('selected');

    await user.click(checkbox);
    expect(onChange).toHaveBeenLastCalledWith(false);
    expect(checkbox).not.toBeChecked();
    expect(label).not.toHaveAttribute('data-selected');
    expect(findRoot(label)).not.toHaveAttribute('data-selected');
    expect(label).not.toHaveClass('selected');
  });

  it('should support indeterminate state', () => {
    let {getByRole} = render(
      <Checkbox
        isIndeterminate
        buttonClassName={({isIndeterminate}) => (isIndeterminate ? 'indeterminate' : '')}>
        Test
      </Checkbox>
    );
    let checkbox = getByRole('checkbox');
    let label = checkbox.closest('label');

    expect(checkbox).toHaveProperty('indeterminate', true);
    expect(label).toHaveAttribute('data-indeterminate');
    expect(findRoot(label)).toHaveAttribute('data-indeterminate');
    expect(label).toHaveClass('indeterminate');
  });

  it('should support read only state', () => {
    let {getByRole} = render(
      <Checkbox isReadOnly buttonClassName={({isReadOnly}) => (isReadOnly ? 'readonly' : '')}>
        Test
      </Checkbox>
    );
    let checkbox = getByRole('checkbox');
    let label = checkbox.closest('label');

    expect(checkbox).toHaveAttribute('aria-readonly', 'true');
    expect(label).toHaveAttribute('data-readonly');
    expect(findRoot(label)).toHaveAttribute('data-readonly');
    expect(label).toHaveClass('readonly');
  });

  it('should support invalid state', () => {
    let {getByRole} = render(
      <Checkbox isInvalid buttonClassName={({isInvalid}) => (isInvalid ? 'invalid' : '')}>
        Test
      </Checkbox>
    );
    let checkbox = getByRole('checkbox');
    let label = checkbox.closest('label');

    expect(checkbox).toHaveAttribute('aria-invalid', 'true');
    expect(label).toHaveAttribute('data-invalid', 'true');
    expect(findRoot(label)).toHaveAttribute('data-invalid', 'true');
    expect(label).toHaveClass('invalid');
  });

  if (comp === 'CheckboxField') {
    it('should support description', () => {
      let {getByRole} = render(<Checkbox description="hello">Test</Checkbox>);
      let checkbox = getByRole('checkbox');
      expect(checkbox).toHaveAttribute('aria-describedby');
      expect(document.getElementById(checkbox.getAttribute('aria-describedby'))).toHaveTextContent(
        'hello'
      );
    });

    it('should update aria-describedby when changing description prop', () => {
      let {getByRole, rerender} = render(<Checkbox>Test</Checkbox>);
      let checkbox = getByRole('checkbox');
      expect(checkbox).not.toHaveAttribute('aria-describedby');

      rerender(<Checkbox description="hello">Test</Checkbox>);
      expect(checkbox).toHaveAttribute('aria-describedby');

      rerender(<Checkbox>Test</Checkbox>);
      expect(checkbox).not.toHaveAttribute('aria-describedby');
    });

    if (React.version.startsWith('19')) {
      it('keeps aria-describedby while hidden by Activity', () => {
        let Test = ({mode}) => (
          <React.Activity mode={mode}>
            <Checkbox description="hello">Test</Checkbox>
          </React.Activity>
        );

        let {getByRole, rerender} = render(<Test mode="visible" />);
        let checkbox = getByRole('checkbox');
        let describedBy = checkbox.getAttribute('aria-describedby');
        expect(describedBy).toBeTruthy();

        rerender(<Test mode="hidden" />);
        expect(checkbox).toHaveAttribute('aria-describedby', describedBy);

        rerender(<Test mode="visible" />);
        expect(checkbox).toHaveAttribute('aria-describedby', describedBy);
      });
    }
  }

  it('should support required state', async () => {
    let {getByRole} = render(
      <Form>
        <Checkbox isRequired buttonClassName={({isRequired}) => (isRequired ? 'required' : '')}>
          Test
        </Checkbox>
      </Form>
    );
    let checkbox = getByRole('checkbox');
    let label = checkbox.closest('label');

    expect(checkbox).toHaveAttribute('required');
    expect(label).toHaveAttribute('data-required', 'true');
    expect(label).toHaveClass('required');
    expect(findRoot(label)).toHaveAttribute('data-required', 'true');

    if (comp === 'CheckboxField') {
      expect(checkbox).not.toHaveAttribute('aria-describedby');
      act(() => checkbox.form.requestSubmit());

      expect(checkbox).toHaveAttribute('aria-describedby');
      expect(document.getElementById(checkbox.getAttribute('aria-describedby'))).toHaveTextContent(
        'Constraints not satisfied'
      );
    }

    await user.click(label);

    expect(checkbox).not.toHaveAttribute('aria-invalid');
    expect(label).not.toHaveAttribute('data-invalid');
    expect(findRoot(label)).not.toHaveAttribute('data-invalid');
    expect(checkbox).not.toHaveAttribute('aria-describedby');
  });

  it.each([
    ['native', false],
    ['aria', true]
  ])(
    'should inherit %s validation from Form without a group',
    async (validationBehavior, isValid) => {
      let {getByRole} = render(
        <Form validationBehavior={validationBehavior}>
          <Checkbox isRequired>Test</Checkbox>
        </Form>
      );

      let checkbox = getByRole('checkbox');
      expect(checkbox.required).toBe(!isValid);
      let validity;
      act(() => {
        validity = checkbox.form.checkValidity();
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(validity).toBe(isValid);
    }
  );

  it('should support render props', async () => {
    let {getByRole} = render(
      <Checkbox>{({isSelected}) => (isSelected ? 'Selected' : 'Not Selected')}</Checkbox>
    );
    let checkbox = getByRole('checkbox').closest('label');

    expect(checkbox).toHaveTextContent('Not Selected');

    await user.click(checkbox);
    expect(checkbox).toHaveTextContent('Selected');
  });

  it('should support refs', () => {
    let ref = React.createRef();
    let {getByRole} = render(<Checkbox ref={ref}>Test</Checkbox>);
    expect(ref.current).toBe(findRoot(getByRole('checkbox')));
  });

  it('should support input ref', () => {
    let inputRef = React.createRef();
    let {getByRole} = render(<Checkbox inputRef={inputRef}>Test</Checkbox>);
    expect(inputRef.current).toBe(getByRole('checkbox'));
  });

  it('should support callback ref', () => {
    let cleanup = jest.fn();
    let onRef = jest.fn(() => cleanup);
    let {getByRole, unmount} = render(<Checkbox inputRef={onRef}>Test</Checkbox>);
    expect(onRef).toHaveBeenCalledWith(getByRole('checkbox'));
    unmount();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('should support and merge input ref on context', () => {
    let inputRef = React.createRef();
    let contextInputRef = React.createRef();
    let Context = comp === 'CheckboxField' ? CheckboxFieldContext : CheckboxContext;
    let {getByRole} = render(
      <Context.Provider value={{inputRef: contextInputRef}}>
        <Checkbox inputRef={inputRef}>Test</Checkbox>
      </Context.Provider>
    );
    expect(inputRef.current).toBe(getByRole('checkbox'));
    expect(contextInputRef.current).toBe(getByRole('checkbox'));
  });

  it('should support form prop', () => {
    let {getByRole} = render(<Checkbox form="test">Test</Checkbox>);
    let checkbox = getByRole('checkbox');
    expect(checkbox).toHaveAttribute('form', 'test');
  });

  it('should not trigger onBlur/onFocus on sequential presses', async () => {
    let onBlur = jest.fn();
    let onFocus = jest.fn();
    let {getByRole} = render(
      <Checkbox onFocus={onFocus} onBlur={onBlur}>
        Test
      </Checkbox>
    );

    let checkbox = getByRole('checkbox');
    let label = checkbox.closest('label');

    await user.click(label);
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onBlur).not.toHaveBeenCalled();

    onFocus.mockClear();

    await user.click(label);

    expect(onBlur).not.toHaveBeenCalled();
    expect(onFocus).not.toHaveBeenCalled();
  });

  it('should support implicit form submission from a focused checkbox on Enter', async () => {
    let onChange = jest.fn();
    let onSubmit = jest.fn(e => e.preventDefault());
    let {getByRole} = render(
      <form onSubmit={onSubmit}>
        <Checkbox onChange={onChange}>Test</Checkbox>
        <button type="submit">Submit</button>
      </form>
    );

    let checkbox = getByRole('checkbox');
    await user.tab();
    expect(checkbox).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onChange).not.toHaveBeenCalled();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
