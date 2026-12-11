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

import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {Button} from '../src/Button';
import {Group} from '../src/Group';
import {Input} from '../src/Input';
import {NumberField} from '../src/NumberField';
import React, {useState} from 'react';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

// The example from https://github.com/adobe/react-spectrum/issues/10044
function DisableOnChange() {
  let [value, setValue] = useState(25);
  let [disabled, setDisabled] = useState(false);

  let onChange = (val: number) => {
    if (disabled) {
      return;
    }
    setValue(val);
    setDisabled(true);
  };

  return (
    <NumberField
      aria-label="Cookies to buy"
      value={value}
      onChange={onChange}
      isDisabled={disabled}>
      <Group>
        <Input />
        <Button slot="decrement">-</Button>
        <Button slot="increment">+</Button>
      </Group>
    </NumberField>
  );
}

describe('NumberField disabled by its own onChange', () => {
  // The field blurs while React commits the render that disabled it, so useNumberField's blur
  // handler calls flushSync inside that commit and React logs an error. #11023 removes that
  // flushSync. Until then, ignore only that message so these tests check the value.
  let consoleError = console.error;
  beforeEach(() => {
    console.error = (message: unknown, ...args: unknown[]) => {
      if (
        typeof message === 'string' &&
        message.startsWith('flushSync was called from inside a lifecycle method')
      ) {
        return;
      }
      consoleError.call(console, message, ...args);
    };
  });

  afterEach(() => {
    console.error = consoleError;
  });

  it('keeps the value from the increment button', async () => {
    let {getByRole} = await render(<DisableOnChange />);
    await userEvent.click(getByRole('button', {name: /Increase/}));
    await expect.element(getByRole('textbox')).toBeDisabled();
    await expect.element(getByRole('textbox')).toHaveValue('26');
  });

  it('keeps the value from ArrowUp', async () => {
    let {getByRole} = await render(<DisableOnChange />);
    await userEvent.click(getByRole('textbox'));
    await userEvent.keyboard('{ArrowUp}');
    await expect.element(getByRole('textbox')).toBeDisabled();
    await expect.element(getByRole('textbox')).toHaveValue('26');
  });

  it('keeps a typed value committed with Enter', async () => {
    let {getByRole} = await render(<DisableOnChange />);
    await userEvent.fill(getByRole('textbox'), '30');
    await userEvent.keyboard('{Enter}');
    await expect.element(getByRole('textbox')).toBeDisabled();
    await expect.element(getByRole('textbox')).toHaveValue('30');
  });
});
