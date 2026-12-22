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

import {getMaxScrollLeft, getMaxScrollTop} from './getScrollOffset';
import {getOwnerDocument, getOwnerWindow} from './domHelpers';
import {getScrollingElement, getVisualViewport} from './layoutHelpers';
import {getScrollParents} from './getScrollParents';
import {isIOS, isWebKit} from '../utils/platform';
import {nodeContains} from './shadowdom/DOMFunctions';

interface ScrollIntoViewOpts {
  /** The position to align items along the block axis in. */
  block?: ScrollLogicalPosition;
  /** The position to align items along the inline axis in. */
  inline?: ScrollLogicalPosition;
  /** Whether scrolling should be instant or smooth. */
  behavior?: ScrollBehavior;
}

interface ScrollIntoViewportOpts {
  /** The optional containing element of the target to be centered in the viewport. */
  containingElement?: Element | null;
}

interface ScrollPort {
  top: number;
  bottom: number;
  left: number;
  right: number;
  scaleX: number;
  scaleY: number;
}

/**
 * Returns the inner scrollport of `scrollView` in viewport coordinates
 * (padding-box minus borders, scrollbar gutters, and scroll-padding),
 * plus scale factors to convert viewport deltas back to local scroll offsets.
 */
function getScrollPortRect(scrollView: HTMLElement): ScrollPort {
  let ownerWindow = getOwnerWindow(scrollView);
  let ownerDocument = getOwnerDocument(scrollView);
  let viewStyle = ownerWindow.getComputedStyle(scrollView);
  let isRoot = scrollView === getScrollingElement(ownerDocument);

  let padTop = parseFloat(viewStyle.scrollPaddingTop) || 0;
  let padBottom = parseFloat(viewStyle.scrollPaddingBottom) || 0;
  let padLeft = parseFloat(viewStyle.scrollPaddingLeft) || 0;
  let padRight = parseFloat(viewStyle.scrollPaddingRight) || 0;

  if (isRoot) {
    let left = 0;
    let top = 0;
    let right = scrollView.clientWidth;
    let bottom = scrollView.clientHeight;

    // Intersect with visualViewport when zoomed or virtual keyboard is open.
    // Clamping to clientWidth/Height excludes classic scrollbar gutters (incl. Chromium #503187943).
    let vv = getVisualViewport(ownerDocument);
    if (vv) {
      let offsetLeft = Math.max(0, vv.pageLeft - ownerWindow.scrollX);
      let offsetTop = Math.max(0, vv.pageTop - ownerWindow.scrollY);
      left = Math.max(left, offsetLeft);
      top = Math.max(top, offsetTop);
      if (right > 0) {
        right = Math.min(right, offsetLeft + vv.width);
      }
      if (bottom > 0) {
        bottom = Math.min(bottom, offsetTop + vv.height);
      }
    }

    return {
      top: top + padTop,
      bottom: bottom - padBottom,
      left: left + padLeft,
      right: right - padRight,
      scaleX: 1,
      scaleY: 1
    };
  }

  let view = scrollView.getBoundingClientRect();
  let scaleX =
    scrollView.offsetWidth > 0 && view.width > 0 ? view.width / scrollView.offsetWidth : 1;
  let scaleY =
    scrollView.offsetHeight > 0 && view.height > 0 ? view.height / scrollView.offsetHeight : 1;

  let borderTop = (parseFloat(viewStyle.borderTopWidth) || 0) * scaleY;
  let borderBottom = (parseFloat(viewStyle.borderBottomWidth) || 0) * scaleY;
  let borderLeft = (parseFloat(viewStyle.borderLeftWidth) || 0) * scaleX;
  let borderRight = (parseFloat(viewStyle.borderRightWidth) || 0) * scaleX;

  let innerWidth = Math.max(0, view.width - borderLeft - borderRight);
  let innerHeight = Math.max(0, view.height - borderTop - borderBottom);
  let gutterX = Math.max(0, innerWidth - scrollView.clientWidth * scaleX);
  let gutterY = Math.max(0, innerHeight - scrollView.clientHeight * scaleY);

  let bothEdges = /both-edges/.test(viewStyle.scrollbarGutter);
  // https://bugs.webkit.org/show_bug.cgi?id=318043
  if (bothEdges && isWebKit()) {
    gutterX *= 2;
  }

  let gutterLeft = 0;
  let gutterRight = gutterX;
  if (bothEdges) {
    gutterLeft = gutterX / 2;
    gutterRight = gutterX / 2;
  } else if (viewStyle.direction === 'rtl' && !(isIOS() && isWebKit())) {
    gutterLeft = gutterX;
    gutterRight = 0;
  }

  return {
    top: view.top + borderTop + padTop * scaleY,
    bottom: view.bottom - borderBottom - gutterY - padBottom * scaleY,
    left: view.left + borderLeft + gutterLeft + padLeft * scaleX,
    right: view.right - borderRight - gutterRight - padRight * scaleX,
    scaleX,
    scaleY
  };
}

function getScrollArea(element: HTMLElement, rect: DOMRect) {
  let style = getOwnerWindow(element).getComputedStyle(element);
  return {
    top: rect.top - (parseFloat(style.scrollMarginTop) || 0),
    bottom: rect.bottom + (parseFloat(style.scrollMarginBottom) || 0),
    left: rect.left - (parseFloat(style.scrollMarginLeft) || 0),
    right: rect.right + (parseFloat(style.scrollMarginRight) || 0)
  };
}

function getAxisDelta(
  targetStart: number,
  targetEnd: number,
  portStart: number,
  portEnd: number,
  align: ScrollLogicalPosition
): number {
  let isBefore = targetStart < portStart;
  let isAfter = targetEnd > portEnd;

  if (!isBefore && !isAfter) {
    return 0;
  }

  switch (align) {
    case 'start':
      return targetStart - portStart;
    case 'end':
      return targetEnd - portEnd;
    case 'center':
      return (targetStart + targetEnd) / 2 - (portStart + portEnd) / 2;
    case 'nearest': {
      // Matches CSSOM View: if target spans across both edges, don't jump.
      if (isBefore && isAfter) {
        return 0;
      }
      let start = targetStart - portStart;
      let end = targetEnd - portEnd;
      return Math.abs(start) <= Math.abs(end) ? start : end;
    }
  }
}

function clampScroll(value: number, max: number): number {
  return max >= 0 ? Math.max(0, Math.min(value, max)) : Math.min(0, Math.max(value, max));
}

function applyScroll(
  scrollView: HTMLElement,
  left: number,
  top: number,
  behavior?: ScrollBehavior
) {
  if (typeof scrollView.scrollTo === 'function') {
    scrollView.scrollTo({left, top, behavior});
    return;
  }

  scrollView.scrollLeft = left;
  scrollView.scrollTop = top;
}

/**
 * Scrolls `scrollView` so that `element` is visible.
 * Similar to `element.scrollIntoView({block: 'nearest', container: 'nearest'})`,
 * but targets a specific `scrollView` without affecting ancestors above it.
 */
export function scrollIntoView(
  scrollView: HTMLElement,
  element: HTMLElement,
  opts: ScrollIntoViewOpts = {}
): void {
  if (scrollView === element) {
    return;
  }

  let target = element.getBoundingClientRect();
  scrollRectIntoView(scrollView, element, target, opts);
}

export function scrollRectIntoView(
  scrollView: HTMLElement,
  element: HTMLElement,
  target: DOMRect,
  opts: ScrollIntoViewOpts = {}
): void {
  let {block = 'nearest', inline = 'nearest', behavior} = opts;
  let port = getScrollPortRect(scrollView);
  let area = getScrollArea(element, target);

  let deltaY = getAxisDelta(area.top, area.bottom, port.top, port.bottom, block) / port.scaleY;
  let deltaX = getAxisDelta(area.left, area.right, port.left, port.right, inline) / port.scaleX;

  if (deltaX !== 0 || deltaY !== 0) {
    applyScroll(
      scrollView,
      scrollView.scrollLeft + deltaX,
      scrollView.scrollTop + deltaY,
      behavior
    );
  }
}

/**
 * Scrolls the `targetElement` so it is visible in the viewport. Accepts an optional
 * `opts.containingElement` that will be centered in outer scroll containers prior to scrolling
 * the targetElement into view. If scrolling is prevented on the root (e.g. targetElement is in a
 * popover), this will only scroll the scroll parents of the targetElement up to but not including
 * the root itself.
 */
export function scrollIntoViewport(
  targetElement: Element | null,
  opts: ScrollIntoViewportOpts = {}
): void {
  let {containingElement} = opts;
  if (!targetElement || !targetElement.isConnected) {
    return;
  }

  let scrollParents = getScrollParents(targetElement, {scrollable: true});
  let target = targetElement as HTMLElement;
  let pendingTargetShiftX = 0;
  let pendingTargetShiftY = 0;
  let pendingContainerShiftX = 0;
  let pendingContainerShiftY = 0;

  for (let parent of scrollParents) {
    let scrollView = parent as HTMLElement;
    let port = getScrollPortRect(scrollView);
    let targetRect = target.getBoundingClientRect();
    let targetArea = getScrollArea(target, targetRect);
    targetArea.top -= pendingTargetShiftY;
    targetArea.bottom -= pendingTargetShiftY;
    targetArea.left -= pendingTargetShiftX;
    targetArea.right -= pendingTargetShiftX;

    let deltaY = getAxisDelta(targetArea.top, targetArea.bottom, port.top, port.bottom, 'nearest');
    let deltaX = getAxisDelta(targetArea.left, targetArea.right, port.left, port.right, 'nearest');
    if (deltaX === 0 && deltaY === 0) {
      continue;
    }

    // Only center `containingElement` in ancestors strictly outside it—and only on axes
    // where `targetElement` is actually out of view.
    let outerContainer =
      containingElement instanceof HTMLElement &&
      containingElement !== scrollView &&
      nodeContains(scrollView, containingElement)
        ? containingElement
        : null;

    let maxTop = getMaxScrollTop(scrollView);
    let maxLeft = getMaxScrollLeft(scrollView);
    let startY = scrollView.scrollTop;
    let startX = scrollView.scrollLeft;
    let nextX: number;
    let nextY: number;

    if (outerContainer) {
      let containerArea = getScrollArea(outerContainer, outerContainer.getBoundingClientRect());
      containerArea.top -= pendingContainerShiftY;
      containerArea.bottom -= pendingContainerShiftY;
      containerArea.left -= pendingContainerShiftX;
      containerArea.right -= pendingContainerShiftX;

      let centerY =
        deltaY !== 0
          ? getAxisDelta(containerArea.top, containerArea.bottom, port.top, port.bottom, 'center') /
            port.scaleY
          : 0;
      let centerX =
        deltaX !== 0
          ? getAxisDelta(containerArea.left, containerArea.right, port.left, port.right, 'center') /
            port.scaleX
          : 0;

      // Predict where target lands after centering containingElement so we issue one scrollTo()
      // (works reliably even with `scroll-behavior: smooth`).
      let centeredY = clampScroll(startY + centerY, maxTop);
      let centeredX = clampScroll(startX + centerX, maxLeft);
      let shiftedY = (centeredY - startY) * port.scaleY;
      let shiftedX = (centeredX - startX) * port.scaleX;

      let adjustY =
        getAxisDelta(
          targetArea.top - shiftedY,
          targetArea.bottom - shiftedY,
          port.top,
          port.bottom,
          'nearest'
        ) / port.scaleY;
      let adjustX =
        getAxisDelta(
          targetArea.left - shiftedX,
          targetArea.right - shiftedX,
          port.left,
          port.right,
          'nearest'
        ) / port.scaleX;

      nextX = clampScroll(centeredX + adjustX, maxLeft);
      nextY = clampScroll(centeredY + adjustY, maxTop);
    } else {
      nextX = clampScroll(startX + deltaX / port.scaleX, maxLeft);
      nextY = clampScroll(startY + deltaY / port.scaleY, maxTop);
    }

    applyScroll(scrollView, nextX, nextY);

    // If scroll-behavior is smooth, scrollTop/scrollLeft won't update synchronously,
    // so carry the pending shift forward to outer scroll parents.
    let remainingX = (nextX - scrollView.scrollLeft) * port.scaleX;
    let remainingY = (nextY - scrollView.scrollTop) * port.scaleY;
    pendingTargetShiftX += remainingX;
    pendingTargetShiftY += remainingY;
    if (outerContainer) {
      pendingContainerShiftX += remainingX;
      pendingContainerShiftY += remainingY;
    }
  }
}
