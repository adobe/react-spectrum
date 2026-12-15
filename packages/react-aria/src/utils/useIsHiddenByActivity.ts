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

import {RefObject} from '@react-types/shared';
import {useLayoutEffect} from './useLayoutEffect';
import {useRef} from 'react';

/**
 * Returns a ref that is `true` after an `<Activity>` hides the component, until the `<Activity>`
 * shows it again. Hiding and showing run the component's layout effect cleanups and effects
 * without necessarily re-rendering it, so this is a ref rather than state.
 */
export function useIsHiddenByActivity(): RefObject<boolean> {
  let isHidden = useRef(false);

  useLayoutEffect(() => {
    isHidden.current = false;
    return () => {
      isHidden.current = true;
    };
  }, []);

  return isHidden;
}
