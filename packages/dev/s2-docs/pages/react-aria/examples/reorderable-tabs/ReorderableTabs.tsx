'use client';
import React, {Fragment, useCallback, useMemo, useRef, type ReactNode} from 'react';
import type {DragPreviewRenderer, Key, Node} from '@react-types/shared';
import {useTab, useTabList, useTabPanel} from 'react-aria/useTabList';
import {
  DragPreview,
  useDraggableCollection,
  useDraggableItem
} from 'react-aria/useDraggableCollection';
import {
  useDropIndicator,
  useDroppableCollection,
  useDroppableItem,
  type DropIndicatorProps,
  type DroppableCollectionReorderEvent
} from 'react-aria/useDroppableCollection';
import {ListKeyboardDelegate} from 'react-aria/ListKeyboardDelegate';
import {ListDropTargetDelegate} from 'react-aria/ListDropTargetDelegate';
import {useLocale} from 'react-aria/I18nProvider';
import {useFocusRing} from 'react-aria/useFocusRing';
import {useHover} from 'react-aria/useHover';
import {useKeyboard} from 'react-aria/useKeyboard';
import {mergeProps} from 'react-aria/mergeProps';
import {announce} from 'react-aria/private/live-announcer/LiveAnnouncer';
import {useListData, type ListData} from 'react-stately/useListData';
import {useTabListState, type TabListState} from 'react-stately/useTabListState';
import {
  useDraggableCollectionState,
  type DraggableCollectionState
} from 'react-stately/useDraggableCollectionState';
import {
  useDroppableCollectionState,
  type DroppableCollectionState
} from 'react-stately/useDroppableCollectionState';
import {Item} from 'react-stately/Item';
import {Button} from 'vanilla-starter/Button';
import {GripVertical, Plus, X} from 'lucide-react';
import './ReorderableTabs.css';

export const TAB_DRAG_TYPE = 'application/x-react-aria-tab';

export interface ReorderableTabItem {
  id: Key;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  badge?: string;
  isModified?: boolean;
  content: ReactNode;
}

export interface TabPanelRenderProps {
  closeTab: () => void;
  canClose: boolean;
  index: number;
  total: number;
}

export interface ReorderableTabsProps<T extends ReorderableTabItem = ReorderableTabItem> {
  'aria-label': string;
  /** Initial tabs managed by `useListData` when `list` is not provided. */
  initialItems?: T[];
  /** Optional external `useListData` store for inspecting or mutating tab order. */
  list?: ListData<T>;
  /** Initial selected tab id. */
  defaultSelectedKey?: Key;
  /** Controlled selected tab id. */
  selectedKey?: Key;
  /** Called when the active tab changes. */
  onSelectionChange?: (key: Key) => void;
  /** Creates a new tab when the user clicks the "+" button next to the tablist. */
  createTab?: (items: T[]) => T;
  /** Allows closing tabs via the panel header button or Delete/Backspace on a focused tab. */
  isClosable?: boolean;
  /** Optional callback fired after a tab is reordered. */
  onReorder?: (movedItem: T, toIndex: number) => void;
  /** Optional callback fired after a tab is closed. */
  onCloseTab?: (item: T) => void;
  /** Optional callback fired after a tab is added. */
  onAddTab?: (item: T) => void;
  /** Custom renderer for the active tab panel. */
  renderPanel?: (item: T, helpers: TabPanelRenderProps) => ReactNode;
  /** Optional leading chrome (e.g. window controls) rendered before the tablist. */
  headerLeading?: ReactNode;
  /** Optional trailing controls rendered next to the add-tab button. */
  headerTrailing?: ReactNode;
  /** Optional footer or status bar rendered below the active tab panel. */
  footer?: ReactNode;
}

export function ReorderableTabs<T extends ReorderableTabItem = ReorderableTabItem>(
  props: ReorderableTabsProps<T>
) {
  let {
    'aria-label': ariaLabel,
    initialItems,
    list: externalList,
    defaultSelectedKey,
    selectedKey,
    onSelectionChange,
    createTab,
    isClosable = false,
    onReorder: onReorderProp,
    onCloseTab,
    onAddTab,
    renderPanel,
    headerLeading,
    headerTrailing,
    footer
  } = props;

  let internalList = useListData<T>({
    initialItems: initialItems ?? [],
    getKey: item => item.id
  });
  let list = externalList ?? internalList;

  let state = useTabListState<T>({
    items: list.items,
    selectedKey,
    defaultSelectedKey: defaultSelectedKey ?? list.items[0]?.id,
    onSelectionChange,
    children: item => (
      <Item key={item.id} textValue={item.title}>
        {item.title}
      </Item>
    )
  });

  let tabListRef = useRef<HTMLDivElement>(null);
  let preview = useRef<DragPreviewRenderer | null>(null);
  let {direction} = useLocale();

  let {tabListProps} = useTabList(
    {'aria-label': ariaLabel, orientation: 'horizontal'},
    state,
    tabListRef
  );

  let dragState = useDraggableCollectionState({
    collection: state.collection,
    selectionManager: state.selectionManager,
    preview,
    getAllowedDropOperations: () => ['move'],
    getItems: keys =>
      [...keys].map(key => {
        let node = state.collection.getItem(key);
        let tab = node?.value;
        return {
          'text/plain': node?.textValue ?? '',
          [TAB_DRAG_TYPE]: JSON.stringify({
            id: String(key),
            title: tab?.title ?? node?.textValue ?? '',
            badge: tab?.badge ?? ''
          })
        };
      })
  });
  useDraggableCollection({}, dragState, tabListRef);

  let onReorder = useCallback(
    (e: DroppableCollectionReorderEvent) => {
      let movedKey = [...e.keys][0];
      if (movedKey == null || e.target.key === movedKey) {
        return;
      }

      let oldIndex = list.items.findIndex(item => item.id === movedKey);
      let movedItem = list.getItem(movedKey);
      if (oldIndex === -1 || !movedItem) {
        return;
      }

      let remaining = list.items.filter(item => !e.keys.has(item.id));
      let targetIndex = remaining.findIndex(item => item.id === e.target.key);
      if (targetIndex === -1) {
        return;
      }

      let newIndex = e.target.dropPosition === 'after' ? targetIndex + 1 : targetIndex;
      if (newIndex === oldIndex) {
        return;
      }

      if (e.target.dropPosition === 'before') {
        list.moveBefore(e.target.key, e.keys);
      } else if (e.target.dropPosition === 'after') {
        list.moveAfter(e.target.key, e.keys);
      }

      announce(
        `Moved ${movedItem.title} to position ${newIndex + 1} of ${list.items.length}`,
        'polite'
      );
      onReorderProp?.(movedItem, newIndex);
    },
    [list, onReorderProp]
  );

  let dropState = useDroppableCollectionState({
    collection: state.collection,
    selectionManager: state.selectionManager,
    onReorder
  });

  let keyboardDelegate = useMemo(
    () =>
      new ListKeyboardDelegate({
        collection: state.collection,
        disabledKeys: state.disabledKeys,
        ref: tabListRef,
        orientation: 'horizontal',
        direction
      }),
    [state.collection, state.disabledKeys, direction]
  );

  let dropTargetDelegate = useMemo(
    () =>
      new ListDropTargetDelegate(state.collection, tabListRef, {
        orientation: 'horizontal',
        direction
      }),
    [state.collection, direction]
  );

  let {collectionProps: dropCollectionProps} = useDroppableCollection(
    {
      keyboardDelegate,
      dropTargetDelegate,
      onReorder
    },
    dropState,
    tabListRef
  );

  let closeTabByKey = useCallback(
    (key: Key | null | undefined) => {
      if (!isClosable || key == null || list.items.length <= 1) {
        return;
      }
      let index = list.items.findIndex(item => item.id === key);
      if (index === -1) {
        return;
      }
      let closedItem = list.items[index];
      let nextItem = list.items[index + 1] ?? list.items[index - 1];
      if (state.selectedKey === key && nextItem) {
        state.setSelectedKey(nextItem.id);
      }
      list.remove(key);
      announce(`Closed ${closedItem.title}`, 'polite');
      onCloseTab?.(closedItem);
    },
    [isClosable, list, state, onCloseTab]
  );

  let {keyboardProps} = useKeyboard({
    isDisabled: !isClosable || list.items.length <= 1 || dragState.draggedKey != null,
    shortcuts: {
      Delete: () => {
        closeTabByKey(state.selectionManager.focusedKey);
      },
      Backspace: () => {
        closeTabByKey(state.selectionManager.focusedKey);
      }
    }
  });

  let handleAddTab = () => {
    if (!createTab) {
      return;
    }
    let newTab = createTab(list.items);
    list.append(newTab);
    state.setSelectedKey(newTab.id);
    announce(`Opened ${newTab.title}`, 'polite');
    onAddTab?.(newTab);
  };

  let activeItem = state.selectedItem?.value ?? list.items[0] ?? null;
  let activeIndex = activeItem ? list.items.findIndex(item => item.id === activeItem.id) : -1;
  let canCloseActive = isClosable && list.items.length > 1;

  return (
    <div className="reorderable-tabs">
      <div className="reorderable-tabs-bar">
        {headerLeading && <div className="reorderable-tabs-leading">{headerLeading}</div>}

        <div
          {...mergeProps(tabListProps, dropCollectionProps, keyboardProps)}
          ref={tabListRef}
          className="reorderable-tabs-list">
          {[...state.collection].map(item => (
            <Fragment key={item.key}>
              <TabDropIndicator
                target={{type: 'item', key: item.key, dropPosition: 'before'}}
                dropState={dropState}
              />
              <ReorderableTab
                item={item}
                state={state}
                dragState={dragState}
                dropState={dropState}
              />
              {state.collection.getKeyAfter(item.key) == null && (
                <TabDropIndicator
                  target={{type: 'item', key: item.key, dropPosition: 'after'}}
                  dropState={dropState}
                />
              )}
            </Fragment>
          ))}
        </div>

        {(createTab || headerTrailing) && (
          <div className="reorderable-tabs-actions">
            {createTab && (
              <Button variant="quiet" aria-label="New tab" onPress={handleAddTab}>
                <Plus size={15} aria-hidden="true" />
              </Button>
            )}
            {headerTrailing}
          </div>
        )}
      </div>

      <DragPreview ref={preview}>
        {items => {
          let raw = items[0]?.[TAB_DRAG_TYPE];
          let parsed: {title?: string; badge?: string} | null = null;
          if (raw) {
            try {
              parsed = JSON.parse(raw);
            } catch {
              // Fall back to plain text below.
            }
          }
          let title = parsed?.title || items[0]?.['text/plain'] || 'Tab';
          let badge = parsed?.badge;
          return (
            <div className="reorderable-tabs-preview">
              <GripVertical
                size={13}
                className="reorderable-tabs-preview-grip"
                aria-hidden="true"
              />
              <span className="reorderable-tabs-preview-title">{title}</span>
              {badge && <span className="reorderable-tabs-preview-badge">{badge}</span>}
            </div>
          );
        }}
      </DragPreview>

      {activeItem && (
        <ReorderableTabPanel
          key={activeItem.id}
          state={state}
          item={activeItem}
          index={activeIndex}
          total={list.items.length}
          isClosable={isClosable}
          canClose={canCloseActive}
          onClose={() => closeTabByKey(activeItem.id)}
          renderPanel={renderPanel}
        />
      )}

      {footer}
    </div>
  );
}

interface ReorderableTabProps<T extends ReorderableTabItem> {
  item: Node<T>;
  state: TabListState<T>;
  dragState: DraggableCollectionState;
  dropState: DroppableCollectionState;
}

function ReorderableTab<T extends ReorderableTabItem>({
  item,
  state,
  dragState,
  dropState
}: ReorderableTabProps<T>) {
  let ref = useRef<HTMLDivElement>(null);
  let {tabProps, isSelected, isDisabled, isPressed} = useTab(
    {key: item.key, shouldSelectOnPressUp: true},
    state,
    ref
  );
  let {dragProps} = useDraggableItem({key: item.key}, dragState);
  let {dropProps} = useDroppableItem(
    {target: {type: 'item', key: item.key, dropPosition: 'on'}},
    dropState,
    ref
  );
  let {focusProps, isFocusVisible} = useFocusRing();
  let {hoverProps, isHovered} = useHover({isDisabled});
  let isDragging = dragState.isDragging(item.key);
  let tab = item.value;

  return (
    <div
      {...mergeProps(tabProps, dragProps, dropProps, focusProps, hoverProps)}
      ref={ref}
      className="reorderable-tab"
      data-selected={isSelected || undefined}
      data-disabled={isDisabled || undefined}
      data-pressed={isPressed || undefined}
      data-hovered={isHovered || undefined}
      data-focus-visible={isFocusVisible || undefined}
      data-dragging={isDragging || undefined}>
      <GripVertical size={12} className="reorderable-tab-grip" aria-hidden="true" />
      {tab?.icon && (
        <span className="reorderable-tab-icon" aria-hidden="true">
          {tab.icon}
        </span>
      )}
      <span className="reorderable-tab-title">{tab?.title ?? item.rendered}</span>
      {tab?.isModified && (
        <span className="reorderable-tab-modified" aria-label="Unsaved changes" />
      )}
    </div>
  );
}

interface TabDropIndicatorProps extends DropIndicatorProps {
  dropState: DroppableCollectionState;
}

function TabDropIndicator({dropState, ...props}: TabDropIndicatorProps) {
  let ref = useRef<HTMLDivElement>(null);
  let {dropIndicatorProps, isHidden, isDropTarget} = useDropIndicator(props, dropState, ref);

  if (isHidden) {
    return null;
  }

  return (
    <div
      {...dropIndicatorProps}
      role="tab"
      ref={ref}
      className="reorderable-tab-drop-indicator"
      data-drop-target={isDropTarget || undefined}
    />
  );
}

interface ReorderableTabPanelProps<T extends ReorderableTabItem> {
  state: TabListState<T>;
  item: T;
  index: number;
  total: number;
  isClosable: boolean;
  canClose: boolean;
  onClose: () => void;
  renderPanel?: (item: T, helpers: TabPanelRenderProps) => ReactNode;
}

function ReorderableTabPanel<T extends ReorderableTabItem>({
  state,
  item,
  index,
  total,
  isClosable,
  canClose,
  onClose,
  renderPanel
}: ReorderableTabPanelProps<T>) {
  let ref = useRef<HTMLDivElement>(null);
  let {tabPanelProps} = useTabPanel({}, state, ref);
  let {focusProps, isFocusVisible} = useFocusRing();

  return (
    <div
      {...mergeProps(tabPanelProps, focusProps)}
      ref={ref}
      className="reorderable-tab-panel"
      data-focus-visible={isFocusVisible || undefined}>
      {renderPanel ? (
        renderPanel(item, {closeTab: onClose, canClose, index, total})
      ) : (
        <>
          <div className="reorderable-tab-panel-header">
            <div className="reorderable-tab-panel-meta">
              {item.icon && (
                <span className="reorderable-tab-panel-icon" aria-hidden="true">
                  {item.icon}
                </span>
              )}
              <span className="reorderable-tab-panel-path">{item.subtitle ?? item.title}</span>
              {item.badge && <span className="reorderable-tab-panel-badge">{item.badge}</span>}
              <span className="reorderable-tab-panel-position">
                Tab {index + 1} of {total}
              </span>
            </div>
            {isClosable && (
              <Button variant="quiet" isDisabled={!canClose} onPress={onClose}>
                <X size={14} aria-hidden="true" />
                <span>Close tab</span>
              </Button>
            )}
          </div>
          <div className="reorderable-tab-panel-body">{item.content}</div>
        </>
      )}
    </div>
  );
}
