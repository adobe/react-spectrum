/*
 * Copyright 2020 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {idsUpdaterMap} from './mergeIds';
import {useCallback, useEffect, useRef, useState} from 'react';
import {useLayoutEffect} from './useLayoutEffect';
import {useSSRSafeId} from '../ssr/SSRProvider';
import {useValueEffect} from './useValueEffect';

export {mergeIds, idsUpdaterMap} from './mergeIds';

// copied from SSRProvider.tsx to reduce exports, if needed again, consider sharing
let canUseDOM = Boolean(
  typeof window !== 'undefined' && window.document && window.document.createElement
);

// This allows us to clean up the idsUpdaterMap when the id is no longer used.
// Map is a strong reference, so unused ids wouldn't be cleaned up otherwise.
// This can happen in suspended components where mount/unmount is not called.
let registry;
if (typeof FinalizationRegistry !== 'undefined') {
  registry = new FinalizationRegistry<string>(heldValue => {
    idsUpdaterMap.delete(heldValue);
  });
}
let registeredIds = new WeakMap<object, string>();

/**
 * If a default is not provided, generate an id.
 *
 * @param defaultId - Default component id.
 */
export function useId(defaultId?: string): string {
  let [value, setValue] = useState(defaultId);
  let nextId = useRef(null);

  let res = useSSRSafeId(value);
  let cleanupRef = useRef(null);

  // These are intentionally disabled the compiler, these functions just read the identity
  // of the ref, not the value inside current.
  // oxlint-disable-next-line react/react-compiler
  let registeredId = registeredIds.get(cleanupRef);
  if (registry && registeredId !== res) {
    if (registeredId != null) {
      // oxlint-disable-next-line react/react-compiler
      registry.unregister(cleanupRef);
    }
    // oxlint-disable-next-line react/react-compiler
    registry.register(cleanupRef, res, cleanupRef);
    // oxlint-disable-next-line react/react-compiler
    registeredIds.set(cleanupRef, res);
  }

  if (canUseDOM) {
    const cacheIdRef = idsUpdaterMap.get(res);
    // oxlint-disable-next-line react/react-compiler
    if (cacheIdRef && !cacheIdRef.includes(nextId)) {
      // oxlint-disable-next-line react/react-compiler
      cacheIdRef.push(nextId);
    } else {
      // oxlint-disable-next-line react/react-compiler
      idsUpdaterMap.set(res, [nextId]);
    }
  }

  useLayoutEffect(() => {
    let r = res;
    return () => {
      // In Suspense, the cleanup function may be not called
      // when it is though, also remove it from the finalization registry.
      if (registry) {
        registry.unregister(cleanupRef);
        registeredIds.delete(cleanupRef);
      }
      idsUpdaterMap.delete(r);
    };
  }, [res]);

  // This cannot cause an infinite loop because the ref is always cleaned up.
  // eslint-disable-next-line
  useEffect(() => {
    let newId = nextId.current;
    if (newId) {
      setValue(newId);
    }

    return () => {
      if (newId) {
        nextId.current = null;
      }
    };
  });

  return res;
}

/**
 * Used to generate an id, and after render, check if that id is rendered so we know
 * if we can use it in places such as labelledby.
 *
 * @param depArray - When to recalculate if the id is in the DOM.
 */
export function useSlotId(depArray: ReadonlyArray<any> = []): string {
  return useSlotIdWithRef(depArray).resolvedId;
}

interface SlotIdWithRef {
  /** The id to render on the slot element, whether or not it is in the DOM yet. */
  id: string;
  /** The id once it is found in the DOM, otherwise undefined. */
  resolvedId: string;
  /** Rechecks the DOM when the slot element mounts after the owner, e.g. inside a tab panel. */
  ref: (element: Element | null) => void;
}

/**
 * Like `useSlotId`, but also returns a ref for the slot element, so that an element that mounts
 * in a later commit than the owner still resolves the id.
 */
export function useSlotIdWithRef(depArray: ReadonlyArray<any> = []): SlotIdWithRef {
  let id = useId();
  let [resolvedId, setResolvedId] = useValueEffect(id);
  let updateId = useCallback(() => {
    setResolvedId(function* () {
      yield id;

      yield document.getElementById(id) ? id : undefined;
    });
    // oxlint-disable-next-line react/react-compiler
  }, [id, setResolvedId]);

  useLayoutEffect(updateId, [id, updateId, ...depArray]);

  let ref = useCallback(
    (element: Element | null) => {
      if (element) {
        updateId();
      }
    },
    [updateId]
  );

  return {id, resolvedId, ref};
}
