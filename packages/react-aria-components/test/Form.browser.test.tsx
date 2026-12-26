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

import {Button} from '../src/Button';
import {expect, it} from 'vitest';
import {FieldError} from '../src/FieldError';
import {Form} from '../src/Form';
import {Input} from '../src/Input';
import {isFirefox} from 'react-aria/private/utils/platform';
import {Label} from '../src/Label';
import {page, userEvent} from 'vitest/browser';
import React from 'react';
import {render} from 'vitest-browser-react';
import {TextField} from '../src/TextField';

it.skipIf(isFirefox())(
  'shows the focus ring on the first invalid field when submitting with the mouse',
  async () => {
    await render(
      <Form>
        <TextField name="name" isRequired>
          <Label>Name</Label>
          <Input />
          <FieldError />
        </TextField>
        <Button type="submit">Submit</Button>
      </Form>
    );

    await userEvent.click(page.getByRole('button', {name: 'Submit'}));

    let input = page.getByRole('textbox', {name: 'Name'});
    await expect.element(input).toHaveFocus();
    await expect.element(input).toHaveAttribute('data-focus-visible', 'true');
  }
);

it('retains server validation errors after a form action when an earlier field unmounts', async () => {
  function Test() {
    let [showCompany, setShowCompany] = React.useState(true);
    let [errors, formAction] = React.useActionState<Record<string, string>>(
      async () => ({email: 'This email is already registered.'}),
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

  await render(<Test />);

  await userEvent.click(page.getByRole('button', {name: 'Hide company'}));
  await userEvent.click(page.getByRole('button', {name: 'Submit'}));

  let email = page.getByRole('textbox', {name: 'Email'});
  await expect.element(page.getByText('This email is already registered.')).toBeVisible();
  await expect.element(email).toHaveAttribute('aria-invalid', 'true');

  // A genuine user reset should still clear the server validation error.
  await userEvent.click(page.getByRole('button', {name: 'Reset'}));
  await expect.element(page.getByText('This email is already registered.')).not.toBeInTheDocument();
  await expect.element(email).not.toHaveAttribute('aria-invalid');
});

it('does not throw or overwrite form.reset when a form contains a control named reset', async () => {
  let formRef = React.createRef<HTMLFormElement>();
  function Test({showEmail}: {showEmail: boolean}) {
    return (
      <Form ref={formRef} validationErrors={{email: 'Server error.'}}>
        <input name="reset" type="hidden" value="keep" />
        {showEmail && (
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

  let {rerender} = await render(<Test showEmail />);
  expect(formRef.current?.reset).toBeInstanceOf(HTMLInputElement);
  await expect.element(page.getByText('Server error.')).toBeVisible();

  await userEvent.click(page.getByRole('button', {name: 'Reset'}));
  await expect.element(page.getByText('Server error.')).not.toBeInTheDocument();

  await rerender(<Test showEmail={false} />);
  expect(formRef.current?.reset).toBeInstanceOf(HTMLInputElement);
});
