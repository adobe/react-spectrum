/*
 * Copyright 2023 Adobe. All rights reserved.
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
import {Button} from '../src/Button';
import {createPortal} from 'react-dom';
import {FieldError} from '../src/FieldError';
import {Form, FormContext} from '../src/Form';
import {Input} from '../src/Input';
import {Label} from '../src/Label';
import React from 'react';
import {TextField} from '../src/TextField';
import userEvent from '@testing-library/user-event';

describe('Form', () => {
  let user;
  beforeAll(() => {
    user = userEvent.setup({delay: null, pointerMap});
  });

  it('supports server validation errors', async () => {
    function Test() {
      let [serverErrors, setServerErrors] = React.useState({});
      let onSubmit = e => {
        e.preventDefault();
        setServerErrors({
          name: 'Invalid name.'
        });
      };

      return (
        <Form data-testid="form" onSubmit={onSubmit} validationErrors={serverErrors}>
          <TextField name="name">
            <Label>Name</Label>
            <Input />
            <FieldError />
          </TextField>
          <Button type="submit">Submit</Button>
        </Form>
      );
    }

    let {getByTestId, getByRole} = render(<Test />);

    let form = getByTestId('form');
    expect(form).toHaveClass('react-aria-Form');

    let input = getByRole('textbox');
    expect(input).not.toHaveAttribute('aria-describedby');

    await user.click(getByRole('button'));
    act(() => {
      form.checkValidity();
    });

    expect(input).toHaveAttribute('aria-describedby');
    expect(document.getElementById(input.getAttribute('aria-describedby'))).toHaveTextContent(
      'Invalid name.'
    );
    expect(input.validity.valid).toBe(false);
    expect(document.activeElement).toBe(input);

    // Clicking twice doesn't clear server errors.
    await user.click(getByRole('button'));
    act(() => {
      form.checkValidity();
    });

    expect(input).toHaveAttribute('aria-describedby');
    expect(document.getElementById(input.getAttribute('aria-describedby'))).toHaveTextContent(
      'Invalid name.'
    );
    expect(input.validity.valid).toBe(false);
    expect(document.activeElement).toBe(input);

    await user.clear(input);
    await user.keyboard('Devon');
    await user.tab();

    expect(input).not.toHaveAttribute('aria-describedby');
    expect(input.validity.valid).toBe(true);
  });

  it.each(['native', 'aria'])(
    'shows reused server errors after an intervening update with %s validation',
    async validationBehavior => {
      function Test({errors}) {
        return (
          <Form validationErrors={errors} validationBehavior={validationBehavior}>
            <TextField name="name">
              <Label>Name</Label>
              <Input />
              <FieldError />
            </TextField>
            <Button type="reset">Reset</Button>
          </Form>
        );
      }

      let errors = {name: 'Invalid name.'};
      let {getByRole, queryByText, rerender} = render(<Test errors={errors} />);
      expect(queryByText('Invalid name.')).toBeInTheDocument();

      await user.type(getByRole('textbox'), 'Devon');
      await user.tab();
      expect(queryByText('Invalid name.')).not.toBeInTheDocument();

      rerender(<Test errors={errors} />);
      expect(queryByText('Invalid name.')).not.toBeInTheDocument();

      rerender(<Test errors={{}} />);
      rerender(<Test errors={errors} />);
      expect(queryByText('Invalid name.')).toBeInTheDocument();

      await user.click(getByRole('button', {name: 'Reset'}));
      rerender(<Test errors={errors} />);
      expect(queryByText('Invalid name.')).not.toBeInTheDocument();
    }
  );

  it('should use validationBehavior="native" by default', async () => {
    function Test() {
      return (
        <Form data-testid="form">
          <TextField name="name" isRequired>
            <Label>Name</Label>
            <Input />
            <FieldError />
          </TextField>
          <Button type="submit">Submit</Button>
        </Form>
      );
    }

    let {getByTestId, getByRole} = render(<Test />);

    let form = getByTestId('form');
    expect(form).toHaveClass('react-aria-Form');
    expect(form).not.toHaveAttribute('novalidate');

    let input = getByRole('textbox');
    expect(input).toHaveAttribute('required');
    expect(input).not.toHaveAttribute('aria-required');
  });

  it('supports validationBehavior="aria"', async () => {
    function Test() {
      return (
        <Form data-testid="form" validationBehavior="aria">
          <TextField name="name" isRequired>
            <Label>Name</Label>
            <Input />
            <FieldError />
          </TextField>
          <Button type="submit">Submit</Button>
        </Form>
      );
    }

    let {getByTestId, getByRole} = render(<Test />);

    let form = getByTestId('form');
    expect(form).toHaveClass('react-aria-Form');
    expect(form).toHaveAttribute('novalidate');

    let input = getByRole('textbox');
    expect(input).not.toHaveAttribute('required');
    expect(input).toHaveAttribute('aria-required');
  });

  it('Form element\'s validationBehavior="aria" should override Form\'s default validationBehavior="native"', async () => {
    function Test() {
      return (
        <Form data-testid="form">
          <TextField name="name" isRequired validationBehavior="aria">
            <Label>Name</Label>
            <Input />
            <FieldError />
          </TextField>
          <Button type="submit">Submit</Button>
        </Form>
      );
    }

    let {getByTestId, getByRole} = render(<Test />);

    let form = getByTestId('form');
    expect(form).toHaveClass('react-aria-Form');
    expect(form).not.toHaveAttribute('novalidate');

    let input = getByRole('textbox');
    expect(input).not.toHaveAttribute('required');
    expect(input).toHaveAttribute('aria-required');
  });

  it('Form element\'s validationBehavior="native" should override Form\'s validationBehavior="aria"', async () => {
    function Test() {
      return (
        <Form data-testid="form" validationBehavior="aria">
          <TextField name="name" isRequired validationBehavior="native">
            <Label>Name</Label>
            <Input />
            <FieldError />
          </TextField>
          <Button type="submit">Submit</Button>
        </Form>
      );
    }

    let {getByTestId, getByRole} = render(<Test />);

    let form = getByTestId('form');
    expect(form).toHaveClass('react-aria-Form');
    expect(form).toHaveAttribute('novalidate');

    let input = getByRole('textbox');
    expect(input).toHaveAttribute('required');
    expect(input).not.toHaveAttribute('aria-required');
  });

  it('should support custom render function', () => {
    let {getByTestId} = render(
      <Form data-testid="form" render={props => <form {...props} data-custom="true" />}>
        Test
      </Form>
    );
    let form = getByTestId('form');
    expect(form).toHaveAttribute('data-custom', 'true');
  });

  (parseInt(React.version, 10) >= 19 ? it : it.skip)(
    'shows focus-visible when a form library moves focus to the first invalid field on submit',
    async () => {
      function Test() {
        return (
          <form data-testid="form">
            <Input aria-label="Name" name="name" required />
            <Button type="submit">Submit</Button>
          </form>
        );
      }

      let {getByRole} = render(<Test />);
      let input = getByRole('textbox');
      let button = getByRole('button');

      await user.click(button);
      expect(input).not.toHaveAttribute('data-focus-visible');

      // On submit the form is invalid, so the browser fires an invalid event on
      // the required field. react-hook-form (shouldFocusError) then moves focus
      // to the first invalid field with a plain ref.focus().
      act(() => {
        input.checkValidity();
        input.focus();
      });
      await act(async () => {
        await Promise.resolve();
      });

      expect(document.activeElement).toBe(input);
      expect(input).toHaveAttribute('data-focus-visible');
    }
  );

  it('should not throw when form contains elements without validity property', async () => {
    function Test() {
      return (
        <Form data-testid="form">
          <TextField name="name" isRequired>
            <Label>Name</Label>
            <Input />
            <FieldError />
          </TextField>
          <Button type="submit">Submit</Button>
        </Form>
      );
    }

    let {getByTestId, getByRole} = render(<Test />);
    let form = getByTestId('form');
    let input = getByRole('textbox');

    // Mock form.elements to include an element without validity property (simulates Web Component)
    let originalElements = form.elements;
    let mockElement = {name: 'custom-element'}; // No validity property
    Object.defineProperty(form, 'elements', {
      get: () => ({
        length: originalElements.length + 1,
        [Symbol.iterator]: function* () {
          yield mockElement;
          yield* originalElements;
        },
        0: mockElement,
        ...Array.from(originalElements).reduce((acc, el, i) => ({...acc, [i + 1]: el}), {})
      }),
      configurable: true
    });

    // Should not throw when iterating form.elements with element lacking validity
    await user.click(getByRole('button'));

    expect(document.activeElement).toBe(input);

    // Restore original elements
    Object.defineProperty(form, 'elements', {
      get: () => originalElements,
      configurable: true
    });
  });
  it('should not inherit props from a parent Form', async () => {
    let outerSubmit = jest.fn(e => e.preventDefault());
    let innerSubmit = jest.fn(e => e.preventDefault());
    let {getByTestId, getAllByRole} = render(
      <Form
        id="outer"
        className="outer"
        data-testid="outer"
        onSubmit={e => (e.target === getByTestId('outer') ? outerSubmit(e) : e.preventDefault())}
        validationErrors={{name: 'Outer error.'}}>
        {createPortal(
          <Form data-testid="inner" onSubmit={innerSubmit}>
            <TextField name="name">
              <Label>Name</Label>
              <Input />
              <FieldError />
            </TextField>
            <Button type="submit">Submit</Button>
          </Form>,
          document.body
        )}
      </Form>
    );

    let inner = getByTestId('inner');
    expect(inner).not.toHaveAttribute('id');
    expect(inner).toHaveClass('react-aria-Form');
    expect(inner).not.toHaveClass('outer');

    let input = getAllByRole('textbox')[0];
    expect(input).not.toHaveAttribute('aria-describedby');
    expect(input.validity.valid).toBe(true);

    await user.click(getAllByRole('button')[0]);
    expect(innerSubmit).toHaveBeenCalledTimes(1);
    expect(outerSubmit).not.toHaveBeenCalled();
  });

  it('should merge props from FormContext not provided by a Form', () => {
    let {getByTestId} = render(
      <Form className="outer">
        <FormContext.Provider value={{className: 'context'}}>
          {createPortal(<Form data-testid="inner" />, document.body)}
        </FormContext.Provider>
      </Form>
    );

    expect(getByTestId('inner')).toHaveClass('context');
  });

  (parseInt(React.version, 10) >= 19 ? it : it.skip)(
    'retains server validation errors after a form action when an earlier field unmounts',
    async () => {
      function Test() {
        let [showCompany, setShowCompany] = React.useState(true);
        let [errors, formAction] = React.useActionState(
          () => ({email: 'This email is already registered.'}),
          {}
        );

        return (
          <>
            <Button onPress={() => setShowCompany(false)}>Hide company</Button>
            <Form action={formAction} validationErrors={errors}>
              {showCompany && (
                <TextField name="company">
                  <Label>Company</Label>
                  <Input />
                  <FieldError />
                </TextField>
              )}
              <TextField name="email">
                <Label>Email</Label>
                <Input />
                <FieldError />
              </TextField>
              <Button type="submit">Submit</Button>
              <Button type="reset">Reset</Button>
            </Form>
          </>
        );
      }

      let {getByRole, queryByText} = render(<Test />);

      await user.click(getByRole('button', {name: 'Hide company'}));
      await user.click(getByRole('button', {name: 'Submit'}));

      let emailInput = getByRole('textbox', {name: 'Email'});
      expect(queryByText('This email is already registered.')).toBeInTheDocument();
      expect(emailInput).toHaveAttribute('aria-describedby');
      expect(emailInput.validity.valid).toBe(false);

      // A genuine user reset should still clear the server validation error.
      await user.click(getByRole('button', {name: 'Reset'}));
      expect(queryByText('This email is already registered.')).not.toBeInTheDocument();
      expect(emailInput).not.toHaveAttribute('aria-describedby');
      expect(emailInput.validity.valid).toBe(true);
    }
  );

  (parseInt(React.version, 10) >= 19 ? it : it.skip)(
    'retains server validation errors after a form action when an earlier field changes validationBehavior',
    async () => {
      function Test() {
        let [companyBehavior, setCompanyBehavior] = React.useState('native');
        let [errors, formAction] = React.useActionState(
          () => ({email: 'This email is already registered.'}),
          {}
        );

        return (
          <>
            <Button onPress={() => setCompanyBehavior('aria')}>Switch behavior</Button>
            <Form action={formAction} validationErrors={errors}>
              <TextField name="company" validationBehavior={companyBehavior}>
                <Label>Company</Label>
                <Input />
                <FieldError />
              </TextField>
              <TextField name="email">
                <Label>Email</Label>
                <Input />
                <FieldError />
              </TextField>
              <Button type="submit">Submit</Button>
            </Form>
          </>
        );
      }

      let {getByRole, queryByText} = render(<Test />);

      await user.click(getByRole('button', {name: 'Switch behavior'}));
      await user.click(getByRole('button', {name: 'Submit'}));

      let emailInput = getByRole('textbox', {name: 'Email'});
      expect(queryByText('This email is already registered.')).toBeInTheDocument();
      expect(emailInput).toHaveAttribute('aria-describedby');
      expect(emailInput.validity.valid).toBe(false);
    }
  );

  it('restores form.reset cleanly after multiple fields unmount, including in StrictMode', () => {
    function Test({showCompany, showEmail}) {
      return (
        <React.StrictMode>
          <Form data-testid="form">
            {showCompany && (
              <TextField name="company">
                <Label>Company</Label>
                <Input />
              </TextField>
            )}
            {showEmail && (
              <TextField name="email">
                <Label>Email</Label>
                <Input />
              </TextField>
            )}
          </Form>
        </React.StrictMode>
      );
    }

    let {getByTestId, rerender} = render(<Test showCompany showEmail />);
    let form = getByTestId('form');
    expect(form.reset).not.toBe(HTMLFormElement.prototype.reset);

    // Unmounting both fields at once (FIFO cleanup order) restores prototype inheritance.
    rerender(<Test showCompany={false} showEmail={false} />);
    expect(Object.prototype.hasOwnProperty.call(form, 'reset')).toBe(false);
    expect(form.reset).toBe(HTMLFormElement.prototype.reset);

    // Remounting both, then unmounting only the first field keeps the patch active for the second.
    rerender(<Test showCompany showEmail />);
    let patchedReset = form.reset;
    expect(patchedReset).not.toBe(HTMLFormElement.prototype.reset);

    rerender(<Test showCompany={false} showEmail />);
    expect(form.reset).toBe(patchedReset);

    rerender(<Test showCompany={false} showEmail={false} />);
    expect(Object.prototype.hasOwnProperty.call(form, 'reset')).toBe(false);
    expect(form.reset).toBe(HTMLFormElement.prototype.reset);
  });

  it('restores a pre-existing custom form.reset and preserves wrappers attached after mount', () => {
    function Test({showFields}) {
      return (
        <Form data-testid="form">
          {showFields && (
            <>
              <TextField name="company">
                <Label>Company</Label>
                <Input />
              </TextField>
              <TextField name="email">
                <Label>Email</Label>
                <Input />
              </TextField>
            </>
          )}
        </Form>
      );
    }

    let {getByTestId, rerender} = render(<Test showFields={false} />);
    let form = getByTestId('form');
    let customReset = jest.fn(function () {
      HTMLFormElement.prototype.reset.call(this);
    });
    form.reset = customReset;

    rerender(<Test showFields />);
    act(() => {
      form.reset();
    });
    expect(customReset).toHaveBeenCalledTimes(1);

    rerender(<Test showFields={false} />);
    expect(Object.prototype.hasOwnProperty.call(form, 'reset')).toBe(true);
    expect(form.reset).toBe(customReset);

    // External wrapper attached while fields are mounted should not be overwritten on unmount.
    delete form.reset;
    rerender(<Test showFields />);
    let innerReset = form.reset;
    let outerReset = jest.fn(function () {
      innerReset.call(this);
    });
    form.reset = outerReset;

    let onReset = jest.fn();
    form.addEventListener('reset', onReset);
    rerender(<Test showFields={false} />);
    expect(form.reset).toBe(outerReset);
    act(() => {
      form.reset();
    });
    expect(outerReset).toHaveBeenCalledTimes(1);
    expect(onReset).toHaveBeenCalledTimes(1);
    form.removeEventListener('reset', onReset);
  });

  it('still clears validation errors on user reset if form.reset throws during programmatic reset', async () => {
    function Test({showField}) {
      return (
        <Form data-testid="form" validationErrors={{email: 'Server error.'}}>
          {showField && (
            <TextField name="email">
              <Label>Email</Label>
              <Input />
              <FieldError />
            </TextField>
          )}
          <Button type="reset">Reset</Button>
        </Form>
      );
    }

    let {getByTestId, getByRole, queryByText, rerender} = render(<Test showField={false} />);
    let form = getByTestId('form');
    let shouldThrow = true;
    form.reset = function () {
      if (shouldThrow) {
        shouldThrow = false;
        throw new Error('Reset failed');
      }
      HTMLFormElement.prototype.reset.call(this);
    };

    rerender(<Test showField />);
    expect(queryByText('Server error.')).toBeInTheDocument();

    expect(() => form.reset()).toThrow('Reset failed');

    await user.click(getByRole('button', {name: 'Reset'}));
    expect(queryByText('Server error.')).not.toBeInTheDocument();
  });
});
