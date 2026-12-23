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

import React from 'react';
import {renderHook} from '@react-spectrum/test-utils-internal';
import {useIsHiddenByActivity} from '../../src/utils/useIsHiddenByActivity';

// React.Activity is not available in React 18.
const describeOrSkip = parseInt(React.version, 10) < 19 ? describe.skip : describe;

describeOrSkip('useIsHiddenByActivity', () => {
  it('is true while an Activity hides the component', () => {
    let mode = 'visible';
    let wrapper = ({children}) => <React.Activity mode={mode}>{children}</React.Activity>;
    let {result, rerender} = renderHook(() => useIsHiddenByActivity(), {wrapper});
    let isHidden = result.current;
    expect(isHidden.current).toBe(false);

    mode = 'hidden';
    rerender();
    expect(isHidden.current).toBe(true);

    mode = 'visible';
    rerender();
    expect(isHidden.current).toBe(false);
  });
});
