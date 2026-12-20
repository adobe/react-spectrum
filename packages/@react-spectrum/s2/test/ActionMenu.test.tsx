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

import {ActionMenu} from '../src/ActionMenu';
import {MenuItem} from '../src/Menu';
import {render} from '@react-spectrum/test-utils-internal';

describe('ActionMenu', () => {
  it('applies UNSAFE_className and UNSAFE_style to the trigger button', () => {
    let {getByRole} = render(
      <ActionMenu UNSAFE_className="probe" UNSAFE_style={{outline: '3px solid magenta'}}>
        <MenuItem>Item</MenuItem>
      </ActionMenu>
    );
    let trigger = getByRole('button');
    expect(trigger).toHaveClass('probe');
    expect(trigger).toHaveStyle({outline: '3px solid magenta'});
  });
});
