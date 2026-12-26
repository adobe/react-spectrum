/*
 * Copyright 2022 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {chain} from '../utils/chain';
import {
  Collection,
  DOMAttributes,
  FocusableElement,
  Key,
  RefObject,
  Node as RSNode
} from '@react-types/shared';
import {focusSafely} from '../interactions/focusSafely';
import {
  getActiveElement,
  getEventTarget,
  getParentElement,
  isFocusWithin,
  nodeContains
} from '../utils/shadowdom/DOMFunctions';
import {getFocusableTreeWalker} from '../focus/FocusScope';
import {getOwnerDocument} from '../utils/domHelpers';
import {getRowId, listMap} from './utils';
import {getScrollParent} from '../utils/getScrollParent';
import {HTMLAttributes, KeyboardEvent as ReactKeyboardEvent, useRef} from 'react';
import {isFocusVisible} from '../interactions/useFocusVisible';
import type {ListState} from 'react-stately/useListState';
import {mergeProps} from '../utils/mergeProps';
import {scrollIntoViewport} from '../utils/scrollIntoView';
import {SelectableItemStates, useSelectableItem} from '../selection/useSelectableItem';
import type {TreeState} from 'react-stately/useTreeState';
import {useLocale} from '../i18n/I18nProvider';
import {useSlotId} from '../utils/useId';
import {useSyntheticLinkProps} from '../utils/openLink';

export interface AriaGridListItemOptions {
  /**
   * An object representing the list item. Contains all the relevant information that makes up the
   * list row.
   */
  node: RSNode<unknown>;
  /** Whether the list row is contained in a virtual scroller. */
  isVirtualized?: boolean;
  /** Whether selection should occur on press up instead of press down. */
  shouldSelectOnPressUp?: boolean;
  /** Whether this item has children, even if not loaded yet. */
  hasChildItems?: boolean;
  /**
   * Whether the row or its first focusable child element should be focused when the row is
   * focused.
   *
   * @default 'row'
   */
  focusMode?: 'child' | 'row';
  /**
   * Whether the row should support arrow key navigation even when the containing collection uses
   * tab keyboard navigation. Allows users to navigate between rows with arrow keys while
   * focus is on an interactive child element within the row.
   */
  allowsArrowNavigation?: boolean;
}

export interface GridListItemAria extends SelectableItemStates {
  /** Props for the list row element. */
  rowProps: DOMAttributes;
  /** Props for the grid cell element within the list row. */
  gridCellProps: DOMAttributes;
  /** Props for the list item description element, if any. */
  descriptionProps: DOMAttributes;
}

const EXPANSION_KEYS = {
  expand: {
    ltr: 'ArrowRight',
    rtl: 'ArrowLeft'
  },
  collapse: {
    ltr: 'ArrowLeft',
    rtl: 'ArrowRight'
  }
};

/**
 * Provides the behavior and accessibility implementation for a row in a grid list.
 *
 * @param props - Props for the row.
 * @param state - State of the parent list, as returned by `useListState`.
 * @param ref - The ref attached to the row element.
 */
export function useGridListItem<T>(
  props: AriaGridListItemOptions,
  state: ListState<T> | TreeState<T>,
  ref: RefObject<FocusableElement | null>
): GridListItemAria {
  // Copied from useGridCell + some modifications to make it not so grid specific
  let {node, isVirtualized, focusMode = 'row', allowsArrowNavigation} = props;

  // let stringFormatter = useLocalizedStringFormatter(intlMessages, '@react-aria/gridlist');
  let {direction} = useLocale();
  let {onAction, linkBehavior, keyboardNavigationBehavior, shouldSelectOnPressUp} =
    listMap.get(state)!;
  let descriptionId = useSlotId();

  // We need to track the key of the item at the time it was last focused so that we force
  // focus to go to the item when the DOM node is reused for a different item in a virtualizer.
  let keyWhenFocused = useRef<Key | null>(null);
  let focus = () => {
    if (ref.current === null) {
      return;
    }

    if (focusMode === 'child') {
      // If focus is already on a focusable child within the row, early return so we don't shift focus
      if (
        isFocusWithin(ref.current) &&
        ref.current !== getActiveElement(getOwnerDocument(ref.current))
      ) {
        return;
      }

      let treeWalker = getFocusableTreeWalker(ref.current, {tabbable: true});
      let focusable = treeWalker.firstChild() as FocusableElement;
      if (focusable) {
        focusSafely(focusable);
        scrollIntoViewport(focusable, {containingElement: getScrollParent(focusable)});
        return;
      }
    }

    // Don't shift focus to the row if the active element is a element within the row already
    // (e.g. clicking on a row button)
    if (
      (keyWhenFocused.current != null && node.key !== keyWhenFocused.current) ||
      !isFocusWithin(ref.current)
    ) {
      focusSafely(ref.current);
    }
  };

  let treeGridRowProps: HTMLAttributes<HTMLElement> = {};
  let hasChildRows = props.hasChildItems;
  let hasLink = state.selectionManager.isLink(node.key);
  if (node != null && 'expandedKeys' in state) {
    // TODO: ideally node.hasChildNodes would be a way to tell if a row has child nodes, but the row's contents make it so that value is always
    // true...
    let children = state.collection.getChildren?.(node.key);
    hasChildRows = hasChildRows || [...(children ?? [])].length > 1;

    if (
      onAction == null &&
      !hasLink &&
      state.selectionManager.selectionMode === 'none' &&
      hasChildRows
    ) {
      onAction = () => state.toggleKey(node.key);
    }

    let isExpanded = hasChildRows ? state.expandedKeys.has(node.key) : undefined;
    let setSize = 1;
    let index = node.index;
    if (node.level >= 0 && node?.parentKey != null) {
      let parent = state.collection.getItem(node.parentKey);
      if (parent) {
        // siblings must exist because our original node exists
        let siblings = getSiblingInfo(parent, state.collection);
        setSize = siblings.itemCount;
        if (index > 0 && !siblings.firstChildIsItem) {
          index -= 1; // subtract one for the parent item's content node
        }
      }
    } else {
      setSize = getRootItemCount(state.collection);
    }

    treeGridRowProps = {
      'aria-expanded': isExpanded,
      'aria-level': node.level + 1,
      'aria-posinset': index + 1,
      'aria-setsize': setSize
    };
  }

  let {itemProps, ...itemStates} = useSelectableItem({
    selectionManager: state.selectionManager,
    key: node.key,
    ref,
    isVirtualized,
    shouldSelectOnPressUp: props.shouldSelectOnPressUp || shouldSelectOnPressUp,
    onAction:
      onAction || node.props?.onAction
        ? chain(node.props?.onAction, onAction ? () => onAction(node.key) : undefined)
        : undefined,
    focus,
    linkBehavior
  });

  let onKeyDownCapture = (e: ReactKeyboardEvent) => {
    let activeElement = getActiveElement(getOwnerDocument(ref.current));
    if (
      !nodeContains(e.currentTarget, getEventTarget(e) as Element) ||
      !ref.current ||
      !activeElement
    ) {
      return;
    }

    let walker = getFocusableTreeWalker(ref.current);
    walker.currentNode = activeElement;

    if (
      handleTreeExpansionKeys(
        e,
        state,
        node,
        hasChildRows,
        direction,
        activeElement,
        ref.current,
        allowsArrowNavigation
      )
    ) {
      return;
    }

    switch (e.key) {
      case 'ArrowLeft': {
        if (keyboardNavigationBehavior === 'arrow') {
          // Find the next focusable element within the row.
          let focusable =
            direction === 'rtl'
              ? (walker.nextNode() as FocusableElement)
              : (walker.previousNode() as FocusableElement);

          if (focusable) {
            e.preventDefault();
            e.stopPropagation();
            focusSafely(focusable);
            scrollIntoViewport(focusable, {containingElement: getScrollParent(ref.current)});
          } else {
            // If there is no next focusable child, then return focus back to the row
            e.preventDefault();
            e.stopPropagation();
            if (direction === 'rtl') {
              focusSafely(ref.current);
              scrollIntoViewport(ref.current, {containingElement: getScrollParent(ref.current)});
            } else {
              walker.currentNode = ref.current;
              let lastElement = last(walker);
              // oxlint-disable-next-line max-depth
              if (lastElement) {
                focusSafely(lastElement);
                scrollIntoViewport(lastElement, {containingElement: getScrollParent(ref.current)});
              }
            }
          }
        }
        break;
      }
      case 'ArrowRight': {
        if (keyboardNavigationBehavior === 'arrow') {
          let focusable =
            direction === 'rtl'
              ? (walker.previousNode() as FocusableElement)
              : (walker.nextNode() as FocusableElement);

          if (focusable) {
            e.preventDefault();
            e.stopPropagation();
            focusSafely(focusable);
            scrollIntoViewport(focusable, {containingElement: getScrollParent(ref.current)});
          } else {
            e.preventDefault();
            e.stopPropagation();
            if (direction === 'ltr') {
              focusSafely(ref.current);
              scrollIntoViewport(ref.current, {containingElement: getScrollParent(ref.current)});
            } else {
              walker.currentNode = ref.current;
              let lastElement = last(walker);
              // oxlint-disable-next-line max-depth
              if (lastElement) {
                focusSafely(lastElement);
                scrollIntoViewport(lastElement, {containingElement: getScrollParent(ref.current)});
              }
            }
          }
        }
        break;
      }
      case 'ArrowUp':
      case 'ArrowDown':
        // Prevent this event from reaching row children, e.g. menu buttons. We want arrow keys to navigate
        // to the row above/below instead. We need to re-dispatch the event from a higher parent so it still
        // bubbles and gets handled by useSelectableCollection.
        if (!e.altKey && nodeContains(ref.current, getEventTarget(e) as Element)) {
          e.stopPropagation();
          e.preventDefault();
          getParentElement(ref.current)?.dispatchEvent(
            new KeyboardEvent(e.nativeEvent.type, e.nativeEvent)
          );
        }
        break;
    }
  };

  let onFocus = e => {
    keyWhenFocused.current = node.key;
    if (getEventTarget(e) !== ref.current) {
      // useSelectableItem only handles setting the focused key when
      // the focused element is the row itself. We also want to
      // set the focused key when a child element receives focus.
      // If focus is currently visible (e.g. the user is navigating with the keyboard),
      // then skip this. We want to restore focus to the previously focused row
      // in that case since the list should act like a single tab stop.
      if (!isFocusVisible()) {
        state.selectionManager.setFocusedKey(node.key);
      }
      return;
    }

    // if focus goes back to cell from child, make sure we don't refocus the cell if we are in focusMode=child
    // since that would be a focus trap
    if (
      focusMode === 'child' &&
      e.relatedTarget &&
      nodeContains(ref.current, e.relatedTarget as Element)
    ) {
      return;
    }

    // If the cell itself is focused, wait a frame so that focus finishes propagating
    // up to the tree, and move focus to a focusable child if possible.
    requestAnimationFrame(() => {
      if (
        focusMode === 'child' &&
        getActiveElement(getOwnerDocument(ref.current)) === ref.current
      ) {
        focus();
      }
    });
  };

  let onKeyDown = (e: ReactKeyboardEvent) => {
    let activeElement = getActiveElement(getOwnerDocument(ref.current));
    if (
      !nodeContains(e.currentTarget, getEventTarget(e) as Element) ||
      !ref.current ||
      !activeElement
    ) {
      return;
    }

    if (keyboardNavigationBehavior === 'tab') {
      // Stop propagation for all events that originate from the children of the gridlist item since we don't want to trigger
      // grid level interactions (row navigation/typeselect/etc)
      // exception made for Tab since that needs to propagate to useSelectableCollection to tab out of the gridlist, might be others?
      if (getEventTarget(e) !== ref.current && e.key !== 'Tab') {
        e.stopPropagation();
        return;
      }

      if (
        handleTreeExpansionKeys(
          e,
          state,
          node,
          hasChildRows,
          direction,
          activeElement,
          ref.current,
          allowsArrowNavigation
        )
      ) {
        return;
      }
    }

    switch (e.key) {
      case 'Tab': {
        if (keyboardNavigationBehavior === 'tab') {
          // If there is another focusable element within this item, stop propagation so the tab key
          // is handled by the browser and not by useSelectableCollection (which would take us out of the list).
          let walker = getFocusableTreeWalker(ref.current, {tabbable: true});
          walker.currentNode = activeElement;
          let next = e.shiftKey ? walker.previousNode() : walker.nextNode();

          if (next) {
            e.stopPropagation();
          }
        }
      }
    }
  };

  let syntheticLinkProps = useSyntheticLinkProps(node.props);
  let linkProps = itemStates.hasAction ? syntheticLinkProps : {};
  // TODO: re-add when we get translations and fix this for iOS VO
  // let rowAnnouncement;
  // if (onAction) {
  //   rowAnnouncement = stringFormatter.format('hasActionAnnouncement');
  // } else if (hasLink) {
  //   rowAnnouncement = stringFormatter.format('hasLinkAnnouncement', {
  //     link: node.props.href
  //   });
  // }

  // oxlint-disable-next-line react/refs
  let rowProps: DOMAttributes = mergeProps(itemProps, linkProps, {
    role: 'row',
    onKeyDownCapture:
      keyboardNavigationBehavior === 'arrow' || allowsArrowNavigation
        ? onKeyDownCapture
        : undefined,
    onFocus,
    // 'aria-label': [(node.textValue || undefined), rowAnnouncement].filter(Boolean).join(', '),
    'aria-label': node['aria-label'] || node.textValue || undefined,
    'aria-selected': state.selectionManager.canSelectItem(node.key)
      ? state.selectionManager.isSelected(node.key)
      : undefined,
    'aria-disabled': state.selectionManager.isDisabled(node.key) || undefined,
    'aria-labelledby':
      descriptionId && (node['aria-label'] || node.textValue)
        ? `${getRowId(state, node.key)} ${descriptionId}`
        : undefined,
    id: getRowId(state, node.key)
  });

  if (focusMode === 'child' && allowsArrowNavigation && keyboardNavigationBehavior === 'tab') {
    rowProps.tabIndex = -1;
  }

  // we need to guard against space/enter triggering selection/row link via usePress (from itemProps) so check if propagation
  // is stopped. this also fixes space not working in a textfield in a tree parent row
  let baseOnKeyDown = rowProps.onKeyDown;
  rowProps.onKeyDown = (e: ReactKeyboardEvent<FocusableElement>) => {
    onKeyDown(e as ReactKeyboardEvent);
    if (!e.isPropagationStopped()) {
      baseOnKeyDown?.(e);
    }
  };

  if (isVirtualized) {
    let {collection} = state;
    let nodes = [...collection];
    // TODO: refactor ListCollection to store an absolute index of a node's position?
    rowProps['aria-rowindex'] = nodes.find(node => node.type === 'section')
      ? [...collection.getKeys()]
          .filter(key => collection.getItem(key)?.type !== 'section')
          .findIndex(key => key === node.key) + 1
      : node.index + 1;
  }

  let gridCellProps = {
    role: 'gridcell',
    'aria-colindex': 1
  };

  // TODO: should isExpanded and hasChildRows be a item state that gets returned by the hook?
  // oxlint-disable react/refs
  return {
    rowProps: {...mergeProps(rowProps, treeGridRowProps)},
    gridCellProps,
    descriptionProps: {
      id: descriptionId
    },
    ...itemStates
  };
  // oxlint-enable react/refs
}

function handleTreeExpansionKeys<T>(
  e: ReactKeyboardEvent,
  state: ListState<T> | TreeState<T>,
  node: RSNode<unknown>,
  hasChildRows: boolean | undefined,
  direction: string,
  activeElement: Element | null,
  rowRef: FocusableElement | null,
  allowsArrowNavigation: boolean | undefined
): boolean {
  if (!('expandedKeys' in state) || (!allowsArrowNavigation && activeElement !== rowRef)) {
    return false;
  }
  if (
    e.key === EXPANSION_KEYS['expand'][direction] &&
    state.selectionManager.focusedKey === node.key &&
    hasChildRows &&
    !state.expandedKeys.has(node.key)
  ) {
    state.toggleKey(node.key);
    e.stopPropagation();
    return true;
  } else if (
    e.key === EXPANSION_KEYS['collapse'][direction] &&
    state.selectionManager.focusedKey === node.key
  ) {
    // If item is collapsible, collapse it; else move to parent
    if (hasChildRows && state.expandedKeys.has(node.key)) {
      state.toggleKey(node.key);
      e.stopPropagation();
      return true;
    } else if (
      !state.expandedKeys.has(node.key) &&
      node.parentKey &&
      state.collection.getItem(node.parentKey)?.type === 'item'
    ) {
      // Item is a leaf or already collapsed, move focus to parent
      state.selectionManager.setFocusedKey(node.parentKey);
      e.stopPropagation();
      return true;
    }
  }
  return false;
}

function last(walker: TreeWalker) {
  let next: FocusableElement | null = null;
  let last: FocusableElement | null = null;
  do {
    last = walker.lastChild() as FocusableElement | null;
    if (last) {
      next = last;
    }
  } while (last);
  return next;
}

interface SiblingInfo {
  itemCount: number;
  firstChildIsItem: boolean;
}

interface CollectionSiblingCache {
  byParent: Map<Key, SiblingInfo>;
  rootItemCount?: number;
}

const siblingCache = new WeakMap<object, CollectionSiblingCache>();

function getCollectionSiblingCache(collection: object): CollectionSiblingCache {
  let cache = siblingCache.get(collection);
  if (!cache) {
    cache = {byParent: new Map()};
    siblingCache.set(collection, cache);
  }
  return cache;
}

function getSiblingInfo<T>(parent: RSNode<T>, collection: Collection<RSNode<T>>): SiblingInfo {
  let cache = getCollectionSiblingCache(collection);
  let cached = cache.byParent.get(parent.key);
  if (cached) {
    return cached;
  }

  // We can't assume that we can use firstChildKey because if a person builds a tree using hooks, they would not have access to that property (using type Node vs CollectionNode)
  // Instead, get all children and start at the first node (rather than just using firstChildKey) and only look at its siblings
  let children = collection.getChildren?.(parent.key);
  let node: RSNode<T> | null = children?.[Symbol.iterator]().next().value ?? null;
  let firstChild = node;
  let itemCount = 0;
  while (node) {
    if (node.type === 'item') {
      itemCount++;
    }
    node = node.nextKey != null ? collection.getItem(node.nextKey) : null;
  }

  let info: SiblingInfo = {
    itemCount,
    firstChildIsItem: firstChild?.type === 'item'
  };
  cache.byParent.set(parent.key, info);
  return info;
}

function getRootItemCount<T>(collection: Collection<RSNode<T>>): number {
  let cache = getCollectionSiblingCache(collection);
  if (cache.rootItemCount == null) {
    let count = 0;
    for (let row of collection) {
      if (row.level === 0 && row.type === 'item') {
        count++;
      }
    }
    cache.rootItemCount = count;
  }
  return cache.rootItemCount;
}
