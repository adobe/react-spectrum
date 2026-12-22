/*
 * Copyright 2024 Adobe. All rights reserved.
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
  CollectionBranchProps,
  CollectionRenderer,
  CollectionRendererContext,
  CollectionRootProps,
  renderAfterDropIndicators
} from './Collection';
import {DropTargetDelegate, ItemDropTarget, Node} from '@react-types/shared';
import {
  Layout,
  LayoutInfo,
  ReusableView,
  useVirtualizerState,
  VirtualizerState
} from 'react-stately/useVirtualizerState';
import React, {createContext, JSX, ReactNode, useContext, useMemo} from 'react';
import {useScrollView} from 'react-aria/private/virtualizer/ScrollView';
import {VirtualizerItem} from 'react-aria/private/virtualizer/VirtualizerItem';

type View = ReusableView<Node<unknown>, ReactNode>;

export interface LayoutOptionsDelegate<O> {
  useLayoutOptions?(): O;
}

interface ILayout<O>
  extends Layout<Node<unknown>, O>, Partial<DropTargetDelegate>, LayoutOptionsDelegate<O> {}

interface LayoutClass<O> {
  new (): ILayout<O>;
}

type ItemClassName = string | ((layoutInfo: LayoutInfo) => string | undefined);

export interface VirtualizerProps<O> {
  /** The child collection to virtualize (e.g. ListBox, GridList, or Table). */
  children: ReactNode;
  /** The layout object that determines the position and size of the visible elements. */
  layout: LayoutClass<O> | ILayout<O>;
  /** Options for the layout. */
  layoutOptions?: O;
  /**
   * Whether to observe each item's size with a ResizeObserver and re-measure when it changes.
   */
  shouldObserveItemSize?: boolean;
  /**
   * The CSS [className](https://developer.mozilla.org/en-US/docs/Web/API/Element/className) for the
   * element that wraps each item. Use it to align content within the wrapper, whose size and
   * position are controlled by the layout. A function may be provided to compute the class based on
   * the item's layout info, e.g. its `type`.
   */
  itemClassName?: ItemClassName;
}

interface VirtualizerOptionsContextValue {
  layout: ILayout<any>;
  layoutOptions?: any;
  shouldObserveItemSize?: boolean;
  itemClassName?: ItemClassName;
}

const VirtualizerContext = createContext<VirtualizerState<any, any> | null>(null);
const VirtualizerOptionsContext = createContext<VirtualizerOptionsContextValue | null>(null);

/**
 * A Virtualizer renders a scrollable collection of data using customizable layouts.
 * It supports very large collections by only rendering visible items to the DOM, reusing
 * them as the user scrolls.
 */
export function Virtualizer<O>(props: VirtualizerProps<O>): JSX.Element {
  let {children, layout: layoutProp, layoutOptions, shouldObserveItemSize, itemClassName} = props;
  let layout = useMemo(
    () => (typeof layoutProp === 'function' ? new layoutProp() : layoutProp),
    [layoutProp]
  );
  let renderer: CollectionRenderer = useMemo(
    () => ({
      isVirtualized: true,
      layoutDelegate: layout,
      dropTargetDelegate: layout.getDropTargetFromPoint
        ? (layout as DropTargetDelegate)
        : undefined,
      CollectionRoot,
      CollectionBranch
    }),
    [layout]
  );

  return (
    <CollectionRendererContext.Provider value={renderer}>
      <VirtualizerOptionsContext.Provider
        value={{layout, layoutOptions, shouldObserveItemSize, itemClassName}}>
        {children}
      </VirtualizerOptionsContext.Provider>
    </CollectionRendererContext.Provider>
  );
}

function CollectionRoot({
  collection,
  persistedKeys,
  scrollRef,
  renderDropIndicator
}: CollectionRootProps) {
  let {layout, layoutOptions, shouldObserveItemSize, itemClassName} =
    useContext(VirtualizerOptionsContext)!;
  // oxlint-disable-next-line react/hooks
  let layoutOptions2 = layout.useLayoutOptions?.();
  let state = useVirtualizerState({
    allowsWindowScrolling: true,
    layout,
    collection,
    renderView: (type, item) => {
      return item?.render?.(item);
    },
    onVisibleRectChange(rect) {
      let element = scrollRef?.current;
      if (element) {
        // oxlint-disable-next-line react/immutability
        element.scrollLeft = rect.x;
        element.scrollTop = rect.y;
      }
    },
    persistedKeys,
    layoutOptions: useMemo(
      () =>
        layoutOptions && layoutOptions2
          ? {...layoutOptions, ...layoutOptions2}
          : layoutOptions || layoutOptions2,
      [layoutOptions, layoutOptions2]
    )
  });

  let {contentProps} = useScrollView(
    {
      onVisibleRectChange: state.setVisibleRect,
      onSizeChange: state.setSize,
      contentSize: state.contentSize,
      onScrollStart: state.startScrolling,
      onScrollEnd: state.endScrolling,
      allowsWindowScrolling: true
    },
    scrollRef!
  );

  return (
    <div {...contentProps}>
      <VirtualizerContext.Provider value={state}>
        {renderChildren(
          null,
          state.visibleViews,
          renderDropIndicator,
          shouldObserveItemSize,
          itemClassName
        )}
      </VirtualizerContext.Provider>
    </div>
  );
}

function CollectionBranch({parent, renderDropIndicator}: CollectionBranchProps) {
  let virtualizer = useContext(VirtualizerContext);
  let parentView = virtualizer!.virtualizer.getVisibleView(parent.key)!;
  let {shouldObserveItemSize, itemClassName} = useContext(VirtualizerOptionsContext)!;
  return renderChildren(
    parentView,
    Array.from(parentView.children),
    renderDropIndicator,
    shouldObserveItemSize,
    itemClassName
  );
}

function renderChildren(
  parent: View | null,
  children: View[],
  renderDropIndicator?: (target: ItemDropTarget) => ReactNode,
  shouldObserveItemSize?: boolean,
  itemClassName?: ItemClassName
) {
  return children.map(view =>
    renderWrapper(parent, view, renderDropIndicator, shouldObserveItemSize, itemClassName)
  );
}

function renderWrapper(
  parent: View | null,
  reusableView: View,
  renderDropIndicator?: (target: ItemDropTarget) => ReactNode,
  shouldObserveItemSize?: boolean,
  itemClassName?: ItemClassName
): ReactNode {
  let layoutInfo = reusableView.layoutInfo!;
  let rendered = (
    <VirtualizerItem
      key={reusableView.key}
      className={typeof itemClassName === 'function' ? itemClassName(layoutInfo) : itemClassName}
      layoutInfo={layoutInfo}
      virtualizer={reusableView.virtualizer}
      parent={parent?.layoutInfo}
      shouldObserveItemSize={shouldObserveItemSize}>
      {reusableView.rendered}
    </VirtualizerItem>
  );

  let {collection, layout} = reusableView.virtualizer;
  let node = reusableView.content;
  if (node?.type === 'item' && renderDropIndicator && layout.getDropTargetLayoutInfo) {
    rendered = (
      <React.Fragment key={reusableView.key}>
        {renderDropIndicatorWrapper(
          parent,
          reusableView,
          {type: 'item', key: reusableView.content!.key, dropPosition: 'before'},
          renderDropIndicator
        )}
        {rendered}
        {renderAfterDropIndicators(collection, node, target =>
          renderDropIndicatorWrapper(parent, reusableView, target, renderDropIndicator)
        )}
      </React.Fragment>
    );
  }

  return rendered;
}

function renderDropIndicatorWrapper(
  parent: View | null,
  reusableView: View,
  target: ItemDropTarget,
  renderDropIndicator: (target: ItemDropTarget) => ReactNode
) {
  let indicator = renderDropIndicator(target);
  if (indicator) {
    let layoutInfo = reusableView.virtualizer.layout.getDropTargetLayoutInfo!(target);
    indicator = (
      <VirtualizerItem
        layoutInfo={layoutInfo}
        virtualizer={reusableView.virtualizer}
        parent={parent?.layoutInfo}>
        {indicator}
      </VirtualizerItem>
    );
  }

  return indicator;
}
