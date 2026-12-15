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

import {RefCallback, useCallback, useRef, useState} from 'react';
import {useId} from './useId';
import {useIsHiddenByActivity} from './useIsHiddenByActivity';
import {useLayoutEffect} from './useLayoutEffect';

export function useSlot(
  initialState: boolean | (() => boolean) = true
): [RefCallback<any>, boolean] {
  // Initial state is typically based on the parent having an aria-label or aria-labelledby.
  // If it does, this value should be false so that we don't update the state and cause a rerender when we go through the layoutEffect
  let [hasSlot, setHasSlot] = useState(initialState);
  let hasRun = useRef(false);
  let slot = useRef<any>(null);
  let isHidden = useIsHiddenByActivity();

  // A callback ref which will run when the slotted element mounts.
  // This should happen before the useLayoutEffect below.
  let ref = useCallback(
    (el: any) => {
      // When an <Activity> is hidden, React detaches refs after running this component's
      // layout effect cleanup. The slotted element still exists, so keep the slot.
      if (!el && isHidden.current) {
        return;
      }
      hasRun.current = true;
      slot.current = el;
      setHasSlot(!!el);
    },
    [isHidden]
  );

  // If the callback hasn't been called, then reset to false.
  // Also reset if the slotted element was removed from the DOM while hidden.
  useLayoutEffect(() => {
    if (!hasRun.current || slot.current?.isConnected === false) {
      slot.current = null;
      setHasSlot(false);
    }
  }, []);

  return [ref, hasSlot];
}

interface SlotAria {
  id: string | undefined;
  ref: RefCallback<any>;
}

export function useSlotId2(initialState: boolean | (() => boolean) = true): SlotAria {
  let id = useId();
  let [ref, hasSlot] = useSlot(initialState);

  return {
    id: hasSlot ? id : undefined,
    ref
  };
}
