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

import {expect, it} from 'vitest';
import {Input} from '../src/Input';
import {Label} from '../src/Label';
import React from 'react';
import {render} from 'vitest-browser-react';
import {TextField} from '../src/TextField';
import {userEvent} from 'vitest/browser';

it('focuses the input when clicking a label supplied by a custom TextField root', async () => {
  let {getByRole, getByText} = await render(
    <TextField
      render={({children, ...props}) => (
        <div {...props}>
          <Label>First name</Label>
          {children}
        </div>
      )}>
      <Input />
    </TextField>
  );

  await userEvent.click(getByText('First name'));
  let input = getByRole('textbox', {name: 'First name'});
  await expect.element(input).toHaveFocus();
  await userEvent.keyboard('Ada');
  await expect.element(input).toHaveValue('Ada');
});
