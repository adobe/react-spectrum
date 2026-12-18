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
  AriaLabelingProps,
  DOMAttributes,
  FocusEvents,
  forwardRefType,
  GlobalDOMAttributes,
  HoverEvents,
  Key,
  LinkDOMProps,
  PressEvents,
  RefObject
} from '@react-types/shared';
import {
  AriaTabListProps,
  AriaTabPanelProps,
  useTab,
  useTabList,
  useTabPanel
} from 'react-aria/useTabList';
import {
  ClassNameOrFunction,
  ContextValue,
  dom,
  DOMRenderProps,
  PossibleLinkDOMRenderProps,
  Provider,
  RenderProps,
  SlotProps,
  StyleProps,
  StyleRenderProps,
  useContextProps,
  useRenderProps,
  useSlottedContext
} from './utils';
import {Collection} from 'react-aria/Collection';
import {CollectionBuilder, createLeafComponent} from 'react-aria/CollectionBuilder';
import {CollectionNode} from 'react-aria/private/collections/BaseCollection';
import {
  CollectionProps,
  CollectionRendererContext,
  DefaultCollectionRenderer,
  usePersistedKeys
} from './Collection';
import {createHideableComponent} from 'react-aria/private/collections/Hidden';
import {filterDOMProps} from 'react-aria/filterDOMProps';
import {Collection as ICollection, Node} from '@react-types/shared';
import {inertValue} from 'react-aria/private/utils/inertValue';
import {mergeProps} from 'react-aria/mergeProps';
import {Orientation} from '@react-types/shared';
import React, {
  createContext,
  ForwardedRef,
  forwardRef,
  JSX,
  useContext,
  useMemo,
  useRef,
  useState
} from 'react';
import {SelectionIndicatorContext} from './SelectionIndicator';
import {SharedElementTransition} from './SharedElementTransition';
import {TabListState, useTabListState} from 'react-stately/useTabListState';
import {tabsIds} from 'react-aria/private/tabs/utils';
import {useEnterAnimation, useExitAnimation} from 'react-aria/private/utils/animation';
import {useFocusRing} from 'react-aria/useFocusRing';
import {useHover} from 'react-aria/useHover';
import {useId} from 'react-aria/useId';
import {useLayoutEffect} from 'react-aria/private/utils/useLayoutEffect';
import {useObjectRef} from 'react-aria/useObjectRef';

export interface TabsProps
  extends
    Omit<AriaTabListProps<any>, 'items' | 'children'>,
    RenderProps<TabsRenderProps>,
    SlotProps,
    GlobalDOMAttributes<HTMLDivElement> {
  /**
   * The CSS [className](https://developer.mozilla.org/en-US/docs/Web/API/Element/className) for the
   * element. A function may be provided to compute the class based on component state.
   *
   * @default 'react-aria-Tabs'
   */
  className?: ClassNameOrFunction<TabsRenderProps>;
}

export interface TabsRenderProps {
  /**
   * The orientation of the tabs.
   *
   * @selector [data-orientation="horizontal | vertical"]
   */
  orientation: Orientation;
}

export interface TabListProps<T>
  extends
    StyleRenderProps<TabListRenderProps>,
    AriaLabelingProps,
    Omit<CollectionProps<T>, 'disabledKeys'>,
    GlobalDOMAttributes<HTMLDivElement> {
  /**
   * The CSS [className](https://developer.mozilla.org/en-US/docs/Web/API/Element/className) for the
   * element. A function may be provided to compute the class based on component state.
   *
   * @default 'react-aria-TabList'
   */
  className?: ClassNameOrFunction<TabListRenderProps>;
}

export interface TabListRenderProps {
  /**
   * The orientation of the tab list.
   *
   * @selector [data-orientation="horizontal | vertical"]
   */
  orientation: Orientation;
  /**
   * State of the tab list.
   */
  state: TabListState<unknown>;
}

export interface TabProps
  extends
    Omit<RenderProps<TabRenderProps>, 'render'>,
    PossibleLinkDOMRenderProps<'div', TabRenderProps>,
    AriaLabelingProps,
    LinkDOMProps,
    HoverEvents,
    FocusEvents,
    PressEvents,
    Omit<GlobalDOMAttributes<HTMLDivElement>, 'onClick'> {
  /**
   * The CSS [className](https://developer.mozilla.org/en-US/docs/Web/API/Element/className) for the
   * element. A function may be provided to compute the class based on component state.
   *
   * @default 'react-aria-Tab'
   */
  className?: ClassNameOrFunction<TabRenderProps>;
  /** The unique id of the tab. */
  id?: Key;
  /** Whether the tab is disabled. */
  isDisabled?: boolean;
}

export interface TabRenderProps {
  /**
   * Whether the tab is currently hovered with a mouse.
   *
   * @selector [data-hovered]
   */
  isHovered: boolean;
  /**
   * Whether the tab is currently in a pressed state.
   *
   * @selector [data-pressed]
   */
  isPressed: boolean;
  /**
   * Whether the tab is currently selected.
   *
   * @selector [data-selected]
   */
  isSelected: boolean;
  /**
   * Whether the tab is currently focused.
   *
   * @selector [data-focused]
   */
  isFocused: boolean;
  /**
   * Whether the tab is currently keyboard focused.
   *
   * @selector [data-focus-visible]
   */
  isFocusVisible: boolean;
  /**
   * Whether the tab is disabled.
   *
   * @selector [data-disabled]
   */
  isDisabled: boolean;
}

export interface TabPanelProps
  extends AriaTabPanelProps, RenderProps<TabPanelRenderProps>, GlobalDOMAttributes<HTMLDivElement> {
  /**
   * The CSS [className](https://developer.mozilla.org/en-US/docs/Web/API/Element/className) for the
   * element. A function may be provided to compute the class based on component state.
   *
   * @default 'react-aria-TabPanel'
   */
  className?: ClassNameOrFunction<TabPanelRenderProps>;
  /**
   * Whether to mount the tab panel in the DOM even when it is not currently selected. Inactive tab
   * panels are inert and cannot be interacted with. They must be styled appropriately so this is
   * clear to the user visually.
   *
   * @default false
   */
  shouldForceMount?: boolean;
}

export interface TabPanelRenderProps {
  /**
   * Whether the tab panel is currently focused.
   *
   * @selector [data-focused]
   */
  isFocused: boolean;
  /**
   * Whether the tab panel is currently keyboard focused.
   *
   * @selector [data-focus-visible]
   */
  isFocusVisible: boolean;
  /**
   * Whether the tab panel is currently non-interactive. This occurs when the
   * `shouldForceMount` prop is true, and the corresponding tab is not selected.
   *
   * @selector [data-inert]
   */
  isInert: boolean;
  /**
   * Whether the tab panel is currently entering. Use this to apply animations.
   *
   * @selector [data-entering]
   */
  isEntering: boolean;
  /**
   * Whether the tab panel is currently exiting. Use this to apply animations.
   *
   * @selector [data-exiting]
   */
  isExiting: boolean;
  /**
   * State of the tab list.
   */
  state: TabListState<unknown>;
}

export const TabsContext = createContext<ContextValue<TabsProps, HTMLDivElement>>(null);
export const TabListStateContext = createContext<TabListState<any> | null>(null);

/**
 * Tabs organize content into multiple sections and allow users to navigate between them.
 */
export const Tabs = /*#__PURE__*/ (forwardRef as forwardRefType)(function Tabs(
  props: TabsProps,
  ref: ForwardedRef<HTMLDivElement>
) {
  [props, ref] = useContextProps(props, ref, TabsContext);
  let {children, orientation = 'horizontal'} = props;
  children = useMemo(
    () =>
      typeof children === 'function' ? children({orientation, defaultChildren: null}) : children,
    [children, orientation]
  );

  return (
    <CollectionBuilder content={children}>
      {collection => <TabsInner props={props} collection={collection} tabsRef={ref} />}
    </CollectionBuilder>
  );
});

interface TabsInnerProps {
  props: TabsProps;
  collection: ICollection<Node<any>>;
  tabsRef: ForwardedRef<HTMLDivElement>;
}

// Renders tabs from a collection that has already been built, so that a component that builds the
// collection itself (e.g. Wizard) doesn't build it again.
export function TabsInner({props, tabsRef: ref, collection}: TabsInnerProps): JSX.Element {
  let {orientation = 'horizontal'} = props;
  let state = useTabListState({
    ...props,
    collection,
    children: undefined
  });
  // Register the base id for tabs and panels before children render, so panels can come before the tab list.
  let tabsId = useId();
  tabsIds.set(state, tabsId);
  let {focusProps, isFocused, isFocusVisible} = useFocusRing({within: true});
  let values = useMemo(
    () => ({
      orientation,
      isFocusWithin: isFocused,
      isFocusVisible
    }),
    [orientation, isFocused, isFocusVisible]
  );
  let renderProps = useRenderProps({
    ...props,
    defaultClassName: 'react-aria-Tabs',
    values
  });

  let DOMProps = filterDOMProps(props, {global: true});

  return (
    <dom.div
      {...mergeProps(DOMProps, renderProps, focusProps)}
      ref={ref}
      slot={props.slot || undefined}
      data-focused={isFocused || undefined}
      data-orientation={orientation}
      data-focus-visible={isFocusVisible || undefined}
      data-disabled={state.isDisabled || undefined}>
      <Provider
        values={[
          [TabsContext, props],
          [TabListStateContext, state]
        ]}>
        {renderProps.children}
      </Provider>
    </dom.div>
  );
}

/**
 * A TabList is used within Tabs to group tabs that a user can switch between. The ids of the items
 * within the <TabList> must match up with a corresponding item inside the <TabPanels>.
 */
export const TabList = /*#__PURE__*/ (forwardRef as forwardRefType)(function TabList<T>(
  props: TabListProps<T>,
  ref: ForwardedRef<HTMLDivElement>
): JSX.Element {
  let state = useContext(TabListStateContext);
  return state ? <TabListInner props={props} forwardedRef={ref} /> : <Collection {...props} />;
});

interface TabListInnerProps<T> {
  props: TabListProps<T>;
  forwardedRef: ForwardedRef<HTMLDivElement>;
}

function TabListInner<T>({props, forwardedRef: ref}: TabListInnerProps<T>) {
  let state = useContext(TabListStateContext)!;
  let {CollectionRoot} = useContext(CollectionRendererContext);
  let {
    orientation = 'horizontal',
    keyboardActivation = 'automatic',
    shouldFocusWrap
  } = useSlottedContext(TabsContext)!;
  let objectRef = useObjectRef(ref);

  let {tabListProps} = useTabList(
    {
      ...props,
      orientation,
      keyboardActivation,
      shouldFocusWrap
    },
    state,
    objectRef
  );

  let renderProps = useRenderProps({
    ...props,
    children: null,
    defaultClassName: 'react-aria-TabList',
    values: {
      orientation,
      state
    }
  });

  let DOMProps = filterDOMProps(props, {global: true});
  delete DOMProps.id;

  return (
    <dom.div
      {...mergeProps(DOMProps, renderProps, tabListProps)}
      ref={objectRef}
      data-orientation={orientation || undefined}>
      <SharedElementTransition>
        <CollectionRoot
          collection={state.collection}
          persistedKeys={usePersistedKeys(state.selectionManager.focusedKey)}
        />
      </SharedElementTransition>
    </dom.div>
  );
}

class TabItemNode extends CollectionNode<unknown> {
  static readonly type = 'item';
}

/**
 * A Tab provides a title for an individual item within a TabList.
 */
export const Tab = /*#__PURE__*/ createLeafComponent(
  TabItemNode,
  (props: TabProps, forwardedRef: ForwardedRef<HTMLDivElement>, item: Node<unknown>) => (
    <TabInner props={props} forwardedRef={forwardedRef} item={item} />
  )
);

interface TabInnerProps {
  props: TabProps;
  forwardedRef: ForwardedRef<HTMLDivElement>;
  item: Node<unknown>;
  // Props for the tab element that aren't filtered like the props above, e.g. the focus handlers
  // of a Wizard step.
  elementProps?: DOMAttributes;
}

// Renders a tab for an item in the collection. Wizard also renders its steps with it.
export function TabInner({props, forwardedRef, item, elementProps}: TabInnerProps): JSX.Element {
  let state = useContext(TabListStateContext)!;
  let ref = useObjectRef<any>(forwardedRef);
  let {tabProps, isSelected, isDisabled, isPressed} = useTab({key: item.key, ...props}, state, ref);
  let {focusProps, isFocused, isFocusVisible} = useFocusRing();
  let {hoverProps, isHovered} = useHover({
    isDisabled,
    onHoverStart: props.onHoverStart,
    onHoverEnd: props.onHoverEnd,
    onHoverChange: props.onHoverChange
  });

  let renderProps = useRenderProps<TabRenderProps, any>({
    ...props,
    id: undefined,
    defaultClassName: 'react-aria-Tab',
    values: {
      isSelected,
      isDisabled,
      isFocused,
      isFocusVisible,
      isPressed,
      isHovered
    }
  });

  let ElementType = item.props.href ? dom.a : dom.div;
  let DOMProps = filterDOMProps(props as any, {
    global: true,
    propNames: new Set(['aria-current'])
  });
  delete DOMProps.id;
  delete DOMProps.onClick;

  // useTab labels the tab with the props of its item. Wizard steps change those labels to include
  // whether the step is completed, so the props passed here take precedence.
  let labelProps = {'aria-label': props['aria-label'], 'aria-labelledby': props['aria-labelledby']};

  return (
    <ElementType
      {...mergeProps(
        DOMProps,
        renderProps,
        tabProps,
        labelProps,
        focusProps,
        hoverProps,
        elementProps
      )}
      ref={ref}
      data-selected={isSelected || undefined}
      data-disabled={isDisabled || undefined}
      data-focused={isFocused || undefined}
      data-focus-visible={isFocusVisible || undefined}
      data-pressed={isPressed || undefined}
      data-hovered={isHovered || undefined}>
      <SelectionIndicatorContext.Provider value={{isSelected}}>
        {renderProps.children}
      </SelectionIndicatorContext.Provider>
    </ElementType>
  );
}

export interface TabPanelsProps<T>
  extends
    Omit<CollectionProps<T>, 'disabledKeys'>,
    StyleProps,
    DOMRenderProps<'div', undefined>,
    GlobalDOMAttributes<HTMLDivElement> {
  /**
   * The CSS [className](https://developer.mozilla.org/en-US/docs/Web/API/Element/className) for the
   * element.
   *
   * @default 'react-aria-TabPanels'
   */
  className?: string;
}

/**
 * Groups multiple `<TabPanel>` elements, and provides CSS variables for animated transitions.
 */
export const TabPanels = /*#__PURE__*/ createHideableComponent(function TabPanels<T>(
  props: TabPanelsProps<T>,
  forwardedRef: ForwardedRef<HTMLDivElement>
) {
  let state = useContext(TabListStateContext)!;
  let ref = useObjectRef(forwardedRef);

  let selectedKeyRef = useRef(state.selectedKey);
  let prevSize = useRef<DOMRect | null>(null);
  let hasTransition = useRef<boolean | null>(null);
  useLayoutEffect(() => {
    let el = ref.current;
    if (!el) {
      return;
    }

    if (hasTransition.current == null) {
      hasTransition.current = /width|height|block-size|inline-size|all/.test(
        window.getComputedStyle(el).transition
      );
    }

    let raf: number | undefined;
    if (
      hasTransition.current &&
      selectedKeyRef.current != null &&
      selectedKeyRef.current !== state.selectedKey
    ) {
      // Wait until the next frame to measure, so that content which renders in a follow-up update
      // (e.g. the TabList and TabPanel of a nested Tabs) is included. This runs before paint.
      raf = requestAnimationFrame(() => {
        // Measure auto size.
        el.style.setProperty('--tab-panel-width', 'auto');
        el.style.setProperty('--tab-panel-height', 'auto');
        let {width, height} = el.getBoundingClientRect();

        if (
          prevSize.current &&
          (prevSize.current.width !== width || prevSize.current.height !== height)
        ) {
          // Revert to previous size.
          el.style.setProperty('--tab-panel-width', prevSize.current.width + 'px');
          el.style.setProperty('--tab-panel-height', prevSize.current.height + 'px');

          // Force style re-calculation to trigger animations.
          window.getComputedStyle(el).height;

          // Animate to current pixel size.
          el.style.setProperty('--tab-panel-width', width + 'px');
          el.style.setProperty('--tab-panel-height', height + 'px');

          // When animations complete, revert back to auto size.
          Promise.all(el.getAnimations().map(a => a.finished))
            .then(() => {
              el.style.setProperty('--tab-panel-width', 'auto');
              el.style.setProperty('--tab-panel-height', 'auto');
            })
            .catch(() => {});
        }
      });
    }

    selectedKeyRef.current = state.selectedKey;
    return () => {
      if (raf != null) {
        cancelAnimationFrame(raf);
      }
    };
  }, [ref, state.selectedKey]);

  // Store previous size before DOM updates occur.
  // This breaks the rules of hooks because there is no effect that runs _before_ DOM updates.
  if (
    state.selectedKey != null &&
    // eslint-disable-next-line rsp-rules/pure-render
    state.selectedKey !== selectedKeyRef.current &&
    ref.current &&
    // eslint-disable-next-line rsp-rules/pure-render
    hasTransition.current
  ) {
    // eslint-disable-next-line rsp-rules/pure-render
    prevSize.current = ref.current.getBoundingClientRect();
  }

  let DOMProps = filterDOMProps(props, {labelable: true, global: true});
  delete DOMProps.id;

  // Define the size variables on every TabPanels so that a nested TabPanels does not inherit
  // the pixel values of an outer TabPanels while it is animating.
  let style = {
    '--tab-panel-width': 'auto',
    '--tab-panel-height': 'auto',
    ...props.style
  };

  return (
    <dom.div
      render={props.render}
      {...DOMProps}
      ref={ref}
      style={style}
      className={props.className || 'react-aria-TabPanels'}>
      <Collection {...props} />
    </dom.div>
  );
});

/**
 * A TabPanel provides the content for a tab.
 */
export const TabPanel = /*#__PURE__*/ createHideableComponent(function TabPanel(
  props: TabPanelProps,
  forwardedRef: ForwardedRef<HTMLDivElement>
) {
  const state = useContext(TabListStateContext)!;
  let ref = useObjectRef<HTMLDivElement>(forwardedRef);

  // Track if the tab panel was initially selected on mount (after extra render to populate the collection).
  // In this case, we don't want to trigger animations.
  let isSelected = state.selectedKey === props.id;
  let [isInitiallySelected, setInitiallySelected] = useState<boolean | null>(
    state.selectedKey != null ? isSelected : null
  );
  if (isInitiallySelected == null && state.selectedKey != null) {
    setInitiallySelected(isSelected);
  } else if (!isSelected && isInitiallySelected) {
    setInitiallySelected(false);
  }

  let isExiting = useExitAnimation(ref, isSelected);
  if (!isSelected && !props.shouldForceMount && !isExiting) {
    return null;
  }

  return (
    <TabPanelInner
      {...props}
      tabPanelRef={ref}
      isInitiallySelected={isInitiallySelected || false}
      isExiting={isExiting}
    />
  );
});

function TabPanelInner(
  props: TabPanelProps & {
    tabPanelRef: RefObject<HTMLDivElement | null>;
    isInitiallySelected: boolean;
    isExiting: boolean;
  }
) {
  let state = useContext(TabListStateContext)!;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  let {id, tabPanelRef: ref, isInitiallySelected, isExiting, ...otherProps} = props;
  let {tabPanelProps} = useTabPanel(props, state, ref);
  let {focusProps, isFocused, isFocusVisible} = useFocusRing();

  let isSelected = state.selectedKey === props.id;
  let isEntering = useEnterAnimation(ref) && !isInitiallySelected;
  let renderProps = useRenderProps({
    ...props,
    defaultClassName: 'react-aria-TabPanel',
    values: {
      isFocused,
      isFocusVisible,
      // @ts-ignore - compatibility with React < 19
      isInert: inertValue(!isSelected),
      isEntering,
      isExiting,
      state
    }
  });

  let DOMProps = filterDOMProps(otherProps, {global: true});
  delete DOMProps.id;

  let domProps = isSelected
    ? mergeProps(DOMProps, tabPanelProps, focusProps, renderProps)
    : mergeProps(DOMProps, renderProps);

  return (
    <dom.div
      {...domProps}
      ref={ref}
      data-focused={isFocused || undefined}
      data-focus-visible={isFocusVisible || undefined}
      // @ts-ignore
      inert={inertValue(!isSelected || props.inert)}
      data-inert={!isSelected ? 'true' : undefined}
      data-entering={isEntering || undefined}
      data-exiting={isExiting || undefined}>
      <Provider
        values={[
          [TabsContext, null],
          [TabListStateContext, null]
        ]}>
        <CollectionRendererContext.Provider value={DefaultCollectionRenderer}>
          {renderProps.children}
        </CollectionRendererContext.Provider>
      </Provider>
    </dom.div>
  );
}
