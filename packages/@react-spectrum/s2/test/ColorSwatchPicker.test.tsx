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

import {ColorSwatch} from '../src/ColorSwatch';
import {ColorSwatchPicker} from '../src/ColorSwatchPicker';
import {render} from '@react-spectrum/test-utils-internal';

describe('ColorSwatchPicker', () => {
  it('applies UNSAFE_className and UNSAFE_style to the listbox', () => {
    let {getByRole} = render(
      <ColorSwatchPicker
        aria-label="Color"
        UNSAFE_className="probe"
        UNSAFE_style={{outline: '3px solid magenta'}}>
        <ColorSwatch color="#f00" />
      </ColorSwatchPicker>
    );
    let picker = getByRole('listbox');
    expect(picker).toHaveClass('probe');
    expect(picker).toHaveStyle({outline: '3px solid magenta'});
  });
});
