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

import {
  DropIndicatorProps as AriaDropIndicatorProps,
  DropIndicatorAria,
  DroppableCollectionOptions,
  DroppableCollectionResult,
  DroppableItemOptions,
  DroppableItemResult,
  useDropIndicator,
  useDroppableCollection,
  useDroppableItem
} from 'react-aria/useDroppableCollection';
import {
  Collection,
  DraggableCollectionProps,
  DroppableCollectionProps,
  Key,
  Node,
  RefObject
} from '@react-types/shared';
import {
  DraggableCollectionOptions,
  DraggableItemProps,
  DraggableItemResult,
  DragPreview,
  useDraggableCollection,
  useDraggableItem
} from 'react-aria/useDraggableCollection';
import {
  DraggableCollectionState,
  DraggableCollectionStateOptions,
  useDraggableCollectionState
} from 'react-stately/useDraggableCollectionState';
import {DragItem, DropTarget, DropTargetDelegate} from '@react-types/shared';
import {
  DroppableCollectionState,
  DroppableCollectionStateOptions,
  useDroppableCollectionState
} from 'react-stately/useDroppableCollectionState';
import {getChildNodes} from 'react-stately/private/collections/getChildNodes';
import {isVirtualDragging} from 'react-aria/private/dnd/DragManager';
import {JSX, useMemo} from 'react';
import {ListDropTargetDelegate} from 'react-aria/ListDropTargetDelegate';

export {DropIndicator, DropIndicatorContext, DragAndDropContext} from './DragAndDrop';
export type {DropIndicatorProps, DropIndicatorRenderProps} from './DragAndDrop';

interface DraggableCollectionStateOpts<T = object> extends Omit<
  DraggableCollectionStateOptions<T>,
  'getItems'
> {}

interface DragHooks<T = object> {
  useDraggableCollectionState?: (
    props: DraggableCollectionStateOpts<T>
  ) => DraggableCollectionState;
  useDraggableCollection?: (
    props: DraggableCollectionOptions,
    state: DraggableCollectionState,
    ref: RefObject<HTMLElement | null>
  ) => void;
  useDraggableItem?: (
    props: DraggableItemProps,
    state: DraggableCollectionState
  ) => DraggableItemResult;
  DragPreview?: typeof DragPreview;
  renderDragPreview?: (
    items: DragItem[]
  ) => JSX.Element | {element: JSX.Element; x: number; y: number};
  isVirtualDragging?: () => boolean;
  pointerDragSource?: 'item' | 'handle';
}

interface DropHooks {
  useDroppableCollectionState?: (
    props: DroppableCollectionStateOptions
  ) => DroppableCollectionState;
  useDroppableCollection?: (
    props: DroppableCollectionOptions,
    state: DroppableCollectionState,
    ref: RefObject<HTMLElement | null>
  ) => DroppableCollectionResult;
  useDroppableItem?: (
    options: DroppableItemOptions,
    state: DroppableCollectionState,
    ref: RefObject<HTMLElement | null>
  ) => DroppableItemResult;
  useDropIndicator?: (
    props: AriaDropIndicatorProps,
    state: DroppableCollectionState,
    ref: RefObject<HTMLElement | null>
  ) => DropIndicatorAria;
  renderDropIndicator?: (target: DropTarget) => JSX.Element;
  dropTargetDelegate?: DropTargetDelegate;
  ListDropTargetDelegate: typeof ListDropTargetDelegate;
}

export type DragAndDropHooks<T = object> = DragHooks<T> & DropHooks;

export interface DragAndDrop<T = object> {
  /** Drag and drop hooks for the collection element. */
  dragAndDropHooks: DragAndDropHooks<T>;
}

export interface DragAndDropOptions<T = object>
  extends Omit<DraggableCollectionProps, 'preview' | 'getItems'>, DroppableCollectionProps {
  /**
   * A function that returns the items being dragged. If not specified, we assume that the
   * collection is not draggable.
   *
   * @default () => []
   */
  getItems?: (keys: Set<Key>, items: T[]) => DragItem[];
  /**
   * A function that renders a drag preview, which is shown under the user's cursor while dragging.
   * By default, a copy of the dragged element is rendered.
   */
  renderDragPreview?: (
    items: DragItem[]
  ) => JSX.Element | {element: JSX.Element; x: number; y: number};
  /**
   * A function that renders a drop indicator element between two items in a collection.
   * This should render a `<DropIndicator>` element. If this function is not provided, a
   * default DropIndicator is provided.
   */
  renderDropIndicator?: (target: DropTarget) => JSX.Element;
  /**
   * A custom delegate object that provides drop targets for pointer coordinates within the
   * collection.
   */
  dropTargetDelegate?: DropTargetDelegate;
  /** Whether the drag and drop events should be disabled. */
  isDisabled?: boolean;
  /**
   * Controls where mouse and touch dragging can start. `'item'` allows dragging from anywhere on
   * an item. `'handle'` restricts dragging to the drag handle, enabling interactive content such
   * as text fields within draggable items. Keyboard and screen reader dragging are unaffected.
   *
   * @default 'item'
   */
  pointerDragSource?: 'item' | 'handle';
}

/**
 * Provides the hooks required to enable drag and drop behavior for a drag and drop compatible
 * collection component.
 */
export function useDragAndDrop<T = object>(options: DragAndDropOptions<T>): DragAndDrop<T> {
  let dragAndDropHooks = useMemo(() => {
    let {
      onDrop,
      onInsert,
      onItemDrop,
      onReorder,
      onMove,
      onRootDrop,
      getItems,
      renderDragPreview,
      renderDropIndicator,
      dropTargetDelegate,
      pointerDragSource = 'item'
    } = options;

    let isDraggable = !!getItems;
    let isDroppable = !!(onDrop || onInsert || onItemDrop || onReorder || onMove || onRootDrop);

    let hooks = {} as DragAndDropHooks;
    if (isDraggable) {
      hooks.useDraggableCollectionState = function useDraggableCollectionStateOverride(
        props: DraggableCollectionStateOpts
      ) {
        // oxlint-disable-next-line react/react-compiler
        return useDraggableCollectionState({
          ...props,
          ...options
        } as DraggableCollectionStateOptions);
      };
      // oxlint-disable-next-line react/react-compiler
      hooks.useDraggableCollection = useDraggableCollection;
      // oxlint-disable-next-line react/react-compiler
      hooks.useDraggableItem = useDraggableItem;
      hooks.DragPreview = DragPreview;
      hooks.renderDragPreview = renderDragPreview;
      hooks.isVirtualDragging = isVirtualDragging;
      hooks.pointerDragSource = pointerDragSource;
    }

    if (isDroppable) {
      hooks.useDroppableCollectionState = function useDroppableCollectionStateOverride(
        props: DroppableCollectionStateOptions
      ) {
        // oxlint-disable-next-line react/react-compiler
        return useDroppableCollectionState({...props, ...options});
      };
      // oxlint-disable-next-line react/react-compiler
      hooks.useDroppableItem = useDroppableItem;
      hooks.useDroppableCollection = function useDroppableCollectionOverride(
        props: DroppableCollectionOptions,
        state: DroppableCollectionState,
        ref: RefObject<HTMLElement | null>
      ) {
        // oxlint-disable-next-line react/react-compiler
        return useDroppableCollection({...props, ...options}, state, ref);
      };
      // oxlint-disable-next-line react/react-compiler
      hooks.useDropIndicator = useDropIndicator;
      hooks.renderDropIndicator = renderDropIndicator;
      hooks.dropTargetDelegate = dropTargetDelegate;
      hooks.ListDropTargetDelegate = ListDropTargetDelegate;
    }

    return hooks;
  }, [options]);

  return {
    dragAndDropHooks
  };
}

export function flattenSections<T>(collection: Collection<Node<T>>) {
  return {
    [Symbol.iterator]: () => flattenSectionsInner(collection, collection)
  };
}

function* flattenSectionsInner<T>(nodes: Iterable<Node<T>>, collection: Collection<Node<T>>) {
  for (let node of nodes) {
    if (node.type === 'section') {
      yield* flattenSectionsInner(getChildNodes(node, collection), collection);
    } else {
      yield node;
    }
  }
}
