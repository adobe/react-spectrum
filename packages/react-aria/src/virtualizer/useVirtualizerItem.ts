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

import {getParentElement} from '../utils/shadowdom/DOMFunctions';
import {isElementVisible} from '../utils/isElementVisible';
import {Key, RefObject} from '@react-types/shared';
import {LayoutInfo, Size} from 'react-stately/useVirtualizerState';
import {useCallback, useEffect} from 'react';
import {useEffectEvent} from '../utils/useEffectEvent';
import {useLayoutEffect} from '../utils/useLayoutEffect';

interface IVirtualizer {
  updateItemSize(key: Key, size: Size): void;
}

export interface VirtualizerItemOptions {
  layoutInfo: LayoutInfo | null;
  virtualizer: IVirtualizer;
  ref: RefObject<HTMLElement | null>;
  shouldObserveItemSize?: boolean;
  /** A scroll container whose remaining height the item fills when its content is shorter. */
  fillRef?: RefObject<HTMLElement | null>;
}

export function useVirtualizerItem(options: VirtualizerItemOptions): {updateSize: () => void} {
  let {layoutInfo, virtualizer, ref, shouldObserveItemSize, fillRef} = options;
  let key = layoutInfo?.key;
  let y = layoutInfo?.rect.y ?? 0;

  let updateSize = useCallback(() => {
    if (key != null && ref.current) {
      // if the virtualized item is not visible (aka display none on virtualized collection),
      // we want to avoid reporting size 0 otherwise we get into a state where the virtualizer renders 0 items
      // when it is hidden and thus won't remeasure when it is is unhidden
      if (!isElementVisible(ref.current)) {
        return;
      }
      let size = getSize(ref.current);
      if (fillRef?.current) {
        size.height = Math.max(size.height, getDefiniteHeight(fillRef.current, ref.current) - y);
      }
      virtualizer.updateItemSize(key, size);
    }
  }, [virtualizer, key, ref, fillRef, y]);

  let updateSizeEvent = useEffectEvent(updateSize);

  useLayoutEffect(() => {
    if (layoutInfo?.estimatedSize) {
      updateSizeEvent();
    }
  });

  // TODO: Consider using a MutationObserver in addition to ResizeObserver to detect
  // when inner DOM structure changes cause an item's height to change.
  // The current ResizeObserver only observes direct children,
  // so mutations deeper in the tree won't trigger a remeasure, leading to stale cached heights and overlapping items.
  // useResizeObserver observes one element via ref, but the wrapper height is fixed by layout
  // and won't change when content grows. Observe direct children instead, then remeasure the
  // wrapper in updateSize.
  useEffect(() => {
    if (!shouldObserveItemSize) {
      return;
    }

    let el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      return;
    }

    let resizeObserver = new ResizeObserver(entries => {
      if (!entries.length) {
        return;
      }
      updateSizeEvent();
    });

    for (let child of el.children) {
      resizeObserver.observe(child);
    }

    return () => {
      resizeObserver.disconnect();
    };
  }, [shouldObserveItemSize, ref, key]);

  return {updateSize};
}

function getSize(node: HTMLElement): Size {
  // Reset height before measuring so we get the intrinsic size
  let height = node.style.height;
  node.style.height = '';
  let size = new Size(node.scrollWidth, node.scrollHeight);
  node.style.height = height;
  return size;
}

/** Returns the height the container has without its content, e.g. from a fixed height or flex. */
function getDefiniteHeight(container: HTMLElement, item: HTMLElement): number {
  let content = getParentElement(item) as HTMLElement;
  let height = content.style.height;
  content.style.height = '0px';
  let definiteHeight = container.clientHeight;
  content.style.height = height;
  return definiteHeight;
}
