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

import {addEvent} from '../utils/domHelpers';
import {getEventTarget, getPropagationTargets, nodeContains} from '../utils/shadowdom/DOMFunctions';
import {RefObject} from '@react-types/shared';
import {useEffect} from 'react';

// This behavior moved from useOverlayTrigger to useOverlayPosition.
// For backward compatibility, where useOverlayTrigger handled hiding the popover on close,
// it sets a close function here mapped from the trigger element. This way we can avoid
// forcing users to pass an onClose function to useOverlayPosition which could be considered
// a breaking change.
export const onCloseMap: WeakMap<Element, () => void> = new WeakMap();

interface CloseOnScrollOptions {
  triggerRef: RefObject<Element | null>;
  isOpen?: boolean;
  onClose?: (() => void) | null;
}

/** @private */
export function useCloseOnScroll(opts: CloseOnScrollOptions): void {
  let {triggerRef, isOpen, onClose} = opts;

  useEffect(() => {
    if (!isOpen || onClose === null) {
      return;
    }

    // Capture the trigger's position so we only close if it moved. Scroll anchoring scrolls without moving it.
    // https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Scroll_anchoring/Overview
    let initialRect = triggerRef.current?.getBoundingClientRect();

    let onScroll = (e: Event) => {
      // Ignore if scrolling an scrollable region outside the trigger's tree.
      let target = getEventTarget(e);
      // window is not a Node and doesn't have contain, but window contains everything
      if (
        !triggerRef.current ||
        (target instanceof Node && !nodeContains(target, triggerRef.current))
      ) {
        return;
      }

      // Ignore scroll events on any input, textarea, or contenteditable trigger as the cursor position
      // can cause it to scroll, such as in a combobox or token field. Clicking the dropdown button places
      // focus on the input, and if the text inside the input extends beyond the 'end', then it will scroll
      // so the cursor is visible at the end.
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target === triggerRef.current && target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }

      let rect = triggerRef.current.getBoundingClientRect();
      if (
        initialRect &&
        Math.abs(rect.top - initialRect.top) < 1 &&
        Math.abs(rect.left - initialRect.left) < 1
      ) {
        return;
      }

      let onCloseHandler = onClose || onCloseMap.get(triggerRef.current);
      if (onCloseHandler) {
        onCloseHandler();
      }
    };

    return addEvent(getPropagationTargets(triggerRef.current), 'scroll', onScroll, true);
  }, [isOpen, onClose, triggerRef]);
}
