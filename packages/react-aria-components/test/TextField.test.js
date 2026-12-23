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
import {FieldError} from '../src/FieldError';
import {Input} from '../src/Input';
import {Label} from '../src/Label';
import React from 'react';
import {Text} from '../src/Text';
import {TextArea} from '../src/TextArea';
import {TextField, TextFieldContext} from '../src/TextField';
import userEvent from '@testing-library/user-event';

let TestTextField = props => (
  <TextField defaultValue="test" data-testid="text-field-test" data-foo="bar" {...props}>
    <Label>Test</Label>
    <props.input {...props.inputProps} />
    <Text slot="description">Description</Text>
    <Text slot="errorMessage">Error</Text>
  </TextField>
);

describe('TextField', () => {
  let user;
  beforeAll(() => {
    user = userEvent.setup({delay: null, pointerMap});
  });

  describe.each([
    {name: 'Input', component: Input},
    {name: 'TextArea', component: TextArea}
  ])('$name', ({name, component}) => {
    it('provides slots', () => {
      let {getByRole} = render(<TestTextField input={component} />);

      let input = getByRole('textbox');
      expect(input).toHaveValue('test');
      expect(input).toHaveAttribute('class', `react-aria-${name}`);
      if (name === 'Input') {
        expect(input).toHaveAttribute('type', 'text');
      } else {
        expect(input).not.toHaveAttribute('type');
      }

      expect(input.closest('.react-aria-TextField')).toHaveAttribute('data-foo', 'bar');

      expect(input).toHaveAttribute('aria-labelledby');
      let label = document.getElementById(input.getAttribute('aria-labelledby'));
      expect(label).toHaveAttribute('class', 'react-aria-Label');
      expect(label).toHaveTextContent('Test');

      expect(input).toHaveAttribute('aria-describedby');
      expect(
        input
          .getAttribute('aria-describedby')
          .split(' ')
          .map(id => document.getElementById(id).textContent)
          .join(' ')
      ).toBe('Description Error');
    });

    it('should support slot', () => {
      let {getByRole} = render(
        <TextFieldContext.Provider value={{slots: {test: {'aria-label': 'test'}}}}>
          <TestTextField slot="test" input={component} />
        </TextFieldContext.Provider>
      );

      let textbox = getByRole('textbox');
      expect(textbox.closest('.react-aria-TextField')).toHaveAttribute('slot', 'test');
      expect(textbox).toHaveAttribute('aria-label', 'test');
    });

    it('should support custom render function', () => {
      let Control = component;
      let {getByRole} = render(
        <TextField
          render={({children, ...props}) => (
            <div {...props} data-custom="true">
              <Label>First name</Label>
              {children}
              <Text slot="description">Enter your first name</Text>
            </div>
          )}>
          <Control />
        </TextField>
      );
      let input = getByRole('textbox', {name: 'First name'});
      expect(input).toHaveAccessibleDescription('Enter your first name');
      let field = input.closest('.react-aria-TextField');
      expect(field).toHaveAttribute('data-custom', 'true');
    });

    it('should support hover state', async () => {
      let hoverStartSpy = jest.fn();
      let hoverChangeSpy = jest.fn();
      let hoverEndSpy = jest.fn();
      let {getByRole} = render(
        <TestTextField
          input={component}
          inputProps={{
            className: ({isHovered}) => (isHovered ? 'hover' : ''),
            onHoverStart: hoverStartSpy,
            onHoverChange: hoverChangeSpy,
            onHoverEnd: hoverEndSpy
          }}
        />
      );
      let input = getByRole('textbox');

      expect(input).not.toHaveAttribute('data-hovered');
      expect(input).not.toHaveClass('hover');

      await user.hover(input);
      expect(input).toHaveAttribute('data-hovered', 'true');
      expect(input).toHaveClass('hover');
      expect(hoverStartSpy).toHaveBeenCalledTimes(1);
      expect(hoverChangeSpy).toHaveBeenCalledTimes(1);

      await user.unhover(input);
      expect(input).not.toHaveAttribute('data-hovered');
      expect(input).not.toHaveClass('hover');
      expect(hoverEndSpy).toHaveBeenCalledTimes(1);
      expect(hoverChangeSpy).toHaveBeenCalledTimes(2);
    });

    it('should support focus visible state', async () => {
      let {getByRole} = render(
        <TestTextField
          input={component}
          inputProps={{className: ({isFocusVisible}) => (isFocusVisible ? 'focus' : '')}}
        />
      );
      let input = getByRole('textbox');

      expect(input).not.toHaveAttribute('data-focus-visible');
      expect(input).not.toHaveClass('focus');

      await user.tab();
      expect(document.activeElement).toBe(input);
      expect(input).toHaveAttribute('data-focus-visible', 'true');
      expect(input).toHaveClass('focus');

      await user.tab();
      expect(input).not.toHaveAttribute('data-focus-visible');
      expect(input).not.toHaveClass('focus');
    });

    it('should support read-only state', async () => {
      let {getByRole, rerender} = render(<TestTextField input={component} />);

      let input = getByRole('textbox');

      expect(input.closest('.react-aria-TextField')).not.toHaveAttribute('data-readonly');
      rerender(<TestTextField input={component} isReadOnly />);
      expect(input.closest('.react-aria-TextField')).toHaveAttribute('data-readonly');
    });

    it('should support required state', async () => {
      let {getByRole, rerender} = render(<TestTextField input={component} />);

      let input = getByRole('textbox');

      expect(input.closest('.react-aria-TextField')).not.toHaveAttribute('data-required');
      rerender(<TestTextField input={component} isRequired />);
      expect(input.closest('.react-aria-TextField')).toHaveAttribute('data-required');
    });

    it('should render data- attributes only on the outer element', () => {
      let {getAllByTestId} = render(<TestTextField input={component} />);
      let outerEl = getAllByTestId('text-field-test');
      expect(outerEl).toHaveLength(1);
      expect(outerEl[0]).toHaveClass('react-aria-TextField');
    });

    it('supports validation errors', async () => {
      let Component = component;
      let {getByRole, getByTestId} = render(
        <form data-testid="form">
          <TextField isRequired>
            <Label>Test</Label>
            <Component />
            <FieldError />
          </TextField>
        </form>
      );

      let input = getByRole('textbox');
      expect(input).toHaveAttribute('required');
      expect(input).not.toHaveAttribute('aria-required');
      expect(input).not.toHaveAttribute('aria-describedby');
      expect(input.validity.valid).toBe(false);

      act(() => {
        getByTestId('form').checkValidity();
      });

      expect(input).toHaveAttribute('aria-describedby');
      expect(document.getElementById(input.getAttribute('aria-describedby'))).toHaveTextContent(
        'Constraints not satisfied'
      );
      expect(input.closest('.react-aria-TextField')).toHaveAttribute('data-invalid');
      expect(document.activeElement).toBe(input);

      await user.keyboard('Devon');

      expect(input).toHaveAttribute('aria-describedby');
      expect(input.validity.valid).toBe(true);

      await user.tab();
      expect(input).not.toHaveAttribute('aria-describedby');
      expect(input.closest('.react-aria-TextField')).not.toHaveAttribute('data-invalid');
    });

    it('should not render the field error div if no error is provided and isInvalid is true', async () => {
      let Component = component;
      let {getByRole} = render(
        <form data-testid="form">
          <TextField isRequired isInvalid>
            <Label>Test</Label>
            <Component />
            <FieldError />
          </TextField>
        </form>
      );

      let input = getByRole('textbox');
      expect(input).toHaveAttribute('aria-invalid');
      expect(input).toHaveAttribute('data-invalid');
      expect(input).not.toHaveAttribute('aria-describedby');
    });

    it('supports customizing validation errors', async () => {
      let Component = component;
      let {getByRole, getByTestId} = render(
        <form data-testid="form">
          <TextField isRequired>
            <Label>Test</Label>
            <Component />
            <FieldError>
              {e => (e.validationDetails.valueMissing ? 'Please enter a name' : null)}
            </FieldError>
          </TextField>
        </form>
      );

      let input = getByRole('textbox');
      expect(input).toHaveAttribute('required');
      expect(input).not.toHaveAttribute('aria-required');
      expect(input).not.toHaveAttribute('aria-describedby');
      expect(input.validity.valid).toBe(false);

      act(() => {
        getByTestId('form').checkValidity();
      });

      expect(input).toHaveAttribute('aria-describedby');
      expect(document.getElementById(input.getAttribute('aria-describedby'))).toHaveTextContent(
        'Please enter a name'
      );
      expect(document.activeElement).toBe(input);

      await user.keyboard('Devon');

      expect(input).toHaveAttribute('aria-describedby');
      expect(input.validity.valid).toBe(true);

      await user.tab();
      expect(input).not.toHaveAttribute('aria-describedby');
    });

    it('should render the id attribute only on the input element', async () => {
      let {getAllByTestId, getByRole} = render(<TestTextField id="name" input={component} />);
      let outerEl = getAllByTestId('text-field-test');
      let input = getByRole('textbox');

      expect(outerEl).toHaveLength(1);
      expect(outerEl[0]).not.toHaveAttribute('id');
      expect(input).toHaveAttribute('id', 'name');
    });

    it('should link an id on the input to the label htmlFor', async () => {
      let {getAllByTestId, getByRole, getByText} = render(
        <TextField defaultValue="test" data-testid="text-field-test" data-foo="bar">
          <Label>Test</Label>
          <Input id="name" />
          <Text slot="description">Description</Text>
          <Text slot="errorMessage">Error</Text>
        </TextField>
      );
      let outerEl = getAllByTestId('text-field-test');
      let input = getByRole('textbox');
      let label = getByText('Test');

      expect(outerEl).toHaveLength(1);
      expect(outerEl[0]).not.toHaveAttribute('id');
      expect(input).toHaveAttribute('id', 'name');
      expect(label).toHaveAttribute('for', 'name');
    });

    it('should support form prop', () => {
      let {getByRole} = render(<TestTextField form="test" input={component} />);

      let input = getByRole('textbox');
      expect(input).toHaveAttribute('form', 'test');
    });

    if (parseInt(React.version, 10) >= 19) {
      it('resets to defaultValue when submitting form action', async () => {
        const Component = component;
        function Test() {
          const [value, formAction] = React.useActionState(
            (_, formData) => formData.get('value'),
            'initial'
          );

          return (
            <form action={formAction}>
              <TextField defaultValue={value} name="value">
                <Label>Value</Label>
                <Component data-testid="input" />
              </TextField>
              <input data-testid="submit" type="submit" />
            </form>
          );
        }

        const {getByTestId} = render(<Test />);
        const input = getByTestId('input');
        expect(input).toHaveValue('initial');

        await user.tab();
        await user.keyboard('Devon');

        const button = getByTestId('submit');
        await user.click(button);
        expect(input).toHaveValue('Devon');
      });
    }
  });

  if (React.version.startsWith('19')) {
    it('keeps the label associated while hidden by Activity', () => {
      using warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      let Test = ({mode, count = 0}) => (
        <React.Activity mode={mode}>
          <TextField data-count={count}>
            <Label>Name</Label>
            <Input />
          </TextField>
        </React.Activity>
      );

      let {container, rerender} = render(<Test mode="visible" />);
      let label = container.querySelector('label');
      let input = container.querySelector('input');
      let labelId = label.id;
      expect(labelId).toBeTruthy();
      expect(input).toHaveAttribute('aria-labelledby', labelId);

      rerender(<Test mode="hidden" />);
      expect(label).toHaveAttribute('id', labelId);
      expect(input).toHaveAttribute('aria-labelledby', labelId);

      rerender(<Test mode="hidden" count={1} />);
      expect(label).toHaveAttribute('id', labelId);
      expect(input).toHaveAttribute('aria-labelledby', labelId);
      expect(warn).not.toHaveBeenCalled();

      rerender(<Test mode="visible" />);
      expect(label).toHaveAttribute('id', labelId);
      expect(input).toHaveAttribute('aria-labelledby', labelId);
      expect(warn).not.toHaveBeenCalled();
    });
  }

  it('removes aria-labelledby when the label is removed', () => {
    let Test = ({showLabel}) => (
      <TextField aria-label="Fallback">
        {showLabel && <Label>Name</Label>}
        <Input />
      </TextField>
    );

    let {container, rerender} = render(<Test showLabel />);
    let input = container.querySelector('input');
    let labelId = container.querySelector('label').id;
    expect(input.getAttribute('aria-labelledby')).toContain(labelId);

    rerender(<Test showLabel={false} />);
    expect(container.querySelector('label')).toBeNull();
    expect(input.getAttribute('aria-labelledby') ?? '').not.toContain(labelId);
  });

  if (React.version.startsWith('19')) {
    it('removes aria-labelledby when the label is removed while hidden by Activity', () => {
      let Test = ({mode, showLabel}) => (
        <React.Activity mode={mode}>
          <TextField aria-label="Fallback">
            {showLabel && <Label>Name</Label>}
            <Input />
          </TextField>
        </React.Activity>
      );

      let {container, rerender} = render(<Test mode="visible" showLabel />);
      let input = container.querySelector('input');
      let labelId = container.querySelector('label').id;
      expect(input.getAttribute('aria-labelledby')).toContain(labelId);

      rerender(<Test mode="hidden" showLabel />);
      rerender(<Test mode="hidden" showLabel={false} />);
      rerender(<Test mode="visible" showLabel={false} />);
      expect(container.querySelector('label')).toBeNull();
      expect(input.getAttribute('aria-labelledby') ?? '').not.toContain(labelId);
    });
  }
});
