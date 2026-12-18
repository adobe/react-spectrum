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

import {Axis, BoundingNode} from '@react-types/shared';
import {getOwnerDocument, getOwnerWindow} from './domHelpers';
import {getParentNode, nodeContains} from './shadowdom/DOMFunctions';
import {isContainingBlock} from './isContainingBlock';
import {isDocument, isElement, isHTMLElement} from './typeHelpers';

/**
 * Returns the composite scale of a bounding node in the physical block axis.
 * https://www.w3.org/TR/css-transforms-1/#transform-rendering.
 */
export function getScaleTop(node: BoundingNode): number {
  return getBoundingScale(node, 'block');
}

/**
 * Returns the composite scale of a bounding node in the physical inline axis.
 * https://www.w3.org/TR/css-transforms-1/#transform-rendering.
 */
export function getScaleLeft(node: BoundingNode): number {
  return getBoundingScale(node, 'inline');
}

/**
 * Returns the visual viewport of a document. This is the visible viewport intersection.
 * https://www.w3.org/TR/css-viewport/#visual-viewport.
 */
export function getVisualViewport(node: BoundingNode): VisualViewport | null {
  let ownerWindow = getOwnerWindow(node);

  return ownerWindow.visualViewport ?? null;
}

/**
 * Returns the styling element of a bounding node. This is typically the node itself.
 * https://www.w3.org/TR/2000/CR-SVG-20001102/styling.html.
 */
export function getStylingElement(node: BoundingNode): Element {
  let ownerDocument = getOwnerDocument(node);

  if (isDocument(node)) {
    return ownerDocument.documentElement;
  } else {
    return node;
  }
}

/**
 * Returns the scrolling element of a bounding node. This is typically the node itself.
 * https://www.w3.org/TR/cssom-view/#dom-document-scrollingelement.
 */
export function getScrollingElement(node: BoundingNode): Element {
  let ownerDocument = getOwnerDocument(node);

  // A node containing the root scrolling element shall assert as its document.
  if (nodeContains(node, ownerDocument.scrollingElement)) node = ownerDocument;

  // Ignore a potentially scrollable body in a quirks mode document for convenience,
  // since its unlikely to occur inside of a React application anyways.
  if (isDocument(node) && isHTMLElement(ownerDocument.scrollingElement)) {
    return ownerDocument.scrollingElement;
  } else if (isDocument(node)) {
    return ownerDocument.documentElement;
  } else {
    return node;
  }
}

/**
 * Returns the flow propagating element of a bounding node. This is typically the node itself.
 * https://www.w3.org/TR/css-writing-modes/#principal-flow.
 */
export function getWritingElement(node: BoundingNode): Element {
  let ownerWindow = getOwnerWindow(node);
  let ownerDocument = getOwnerDocument(node);

  // A node containing the body element shall assert as its document.
  if (nodeContains(node, ownerDocument.body)) node = ownerDocument;

  if (isDocument(node) && ownerDocument.body == null) {
    return ownerDocument.documentElement;
  } else if (!isDocument(node)) {
    return node;
  }

  let bodyStyle = ownerWindow.getComputedStyle(ownerDocument.body);

  if (bodyStyle.display === 'none') {
    return ownerDocument.documentElement;
  } else {
    return ownerDocument.body;
  }
}

/**
 * Returns the overflow propagating element of a bounding node. This is typically the node itself.
 * https://www.w3.org/TR/css-overflow-3/#overflow-propagation.
 */
export function getOverflowingElement(node: BoundingNode): Element {
  let ownerWindow = getOwnerWindow(node);
  let ownerDocument = getOwnerDocument(node);

  // A node containing the root element shall assert as its document.
  if (nodeContains(node, ownerDocument.documentElement)) node = ownerDocument;

  if (isDocument(node) && ownerDocument.body == null) {
    return ownerDocument.documentElement;
  } else if (!isDocument(node)) {
    return node;
  }

  let rootStyle = ownerWindow.getComputedStyle(ownerDocument.documentElement);
  let bodyStyle = ownerWindow.getComputedStyle(ownerDocument.body);

  // JSDOM may not provide a computed style, so we fallback to visible overflow.
  let {overflow = '', overflowX = '', overflowY = ''} = rootStyle;
  let [shorthandX, shorthandY = shorthandX] = overflow.split(' ');

  let isRootVisibleBlock = /(^$|visible)/.test(shorthandY + overflowY);
  let isRootVisibleInline = /(^$|visible)/.test(shorthandX + overflowX);
  let isBodyHidden = /(none)/.test(rootStyle.display + bodyStyle.display);

  if (!isRootVisibleBlock || !isRootVisibleInline || isBodyHidden) {
    return ownerDocument.documentElement;
  } else {
    return ownerDocument.body;
  }
}

/**
 * Returns the containing block of a bounding node. This is typically the offset parent.
 * https://www.w3.org/TR/css-display-4/#containing-block.
 */
export function getContainingElement(node: BoundingNode): Element | null {
  let ownerWindow = getOwnerWindow(node);
  let ownerDocument = getOwnerDocument(node);

  // A node containing the body element shall return the initial containing block.
  if (!isElement(node) || nodeContains(node, ownerDocument.body)) {
    return ownerDocument.documentElement;
  }

  // A top layer element is positioned relative to the initial containing block
  // regardless of its ancestors, so it has no offset parent.
  try {
    if (node.matches(':popover-open, :modal')) return null;
  } catch {
    /** <noop> */
  }

  // The offsetParent of an element in most cases equals the containing block.
  // https://w3c.github.io/csswg-drafts/cssom-view/#dom-htmlelement-offsetparent
  let offsetParent = isHTMLElement(node) ? node.offsetParent : null;

  // The offsetParent algorithm terminates at the document body, even if the
  // body is not a containing block — fall through to the root element then.
  if (offsetParent === ownerDocument.body) {
    let style = ownerWindow.getComputedStyle(offsetParent);

    if (style.position === 'static' && !isContainingBlock(offsetParent, node)) {
      offsetParent = ownerDocument.documentElement;
    }
  }

  // TODO(later): handle table elements?
  // TODO(later): handle anchor positioning?

  // The offsetParent is null for 'position: fixed', among a few other cases.
  // Fixed positioned elements are still positioned relative to their
  // containing block, which is not always the viewport — walk the flat tree.
  // Also walk below a known offsetParent, as it is retargeted past shadow trees.
  let currentNode: Node | null = node;

  while ((currentNode = getParentNode(currentNode)) != null && currentNode !== offsetParent) {
    if (isElement(currentNode) && isContainingBlock(currentNode, node)) {
      return currentNode;
    }
  }

  return offsetParent;
}

function getBoundingScale(node: BoundingNode, axis: Axis): number {
  let size = new DOMRect();

  let ownerWindow = getOwnerWindow(node);
  let stylingElement = getStylingElement(node);

  let style = ownerWindow.getComputedStyle(stylingElement);
  let rect = stylingElement.getBoundingClientRect();

  // Prefer standardized offset values when available, since engines don't agree
  // on whether or not to include scrollbar gutters in the computed size.
  if (isHTMLElement(stylingElement)) {
    size.height = stylingElement.offsetHeight;
    size.width = stylingElement.offsetWidth;
  } else if (style.boxSizing === 'content-box') {
    size.height = parseFloat(style.height) || 0;
    size.height += parseFloat(style.paddingTop) || 0;
    size.height += parseFloat(style.paddingBottom) || 0;
    size.height += parseFloat(style.borderTopWidth) || 0;
    size.height += parseFloat(style.borderBottomWidth) || 0;
    size.width = parseFloat(style.width) || 0;
    size.width += parseFloat(style.paddingLeft) || 0;
    size.width += parseFloat(style.paddingRight) || 0;
    size.width += parseFloat(style.borderLeftWidth) || 0;
    size.width += parseFloat(style.borderRightWidth) || 0;
  }

  switch (axis) {
    case 'block':
      return size.height > 0 && rect.height > 0 ? rect.height / size.height : 1;
    case 'inline':
      return size.width > 0 && rect.width > 0 ? rect.width / size.width : 1;
  }
}
