'use client';
import React, {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef
} from 'react';
import {CollectionBuilder, createBranchComponent} from 'react-aria/CollectionBuilder';
import {Collection} from 'react-aria/Collection';
import {BaseCollection, ItemNode} from 'react-aria/private/collections/BaseCollection';
import {useMultipleSelectionState} from 'react-stately/useMultipleSelectionState';
import {SelectionManager} from 'react-stately/private/selection/SelectionManager';
import {useSelectableCollection} from 'react-aria/private/selection/useSelectableCollection';
import {useSelectableItem} from 'react-aria/private/selection/useSelectableItem';
import {useCollator} from 'react-aria/useCollator';
import {useLocale} from 'react-aria/I18nProvider';
import {useFocusRing} from 'react-aria/useFocusRing';
import {useHover} from 'react-aria/useHover';
import {useObjectRef} from 'react-aria/useObjectRef';
import {mergeProps} from 'react-aria/mergeProps';
import {ChevronRight} from 'lucide-react';
import type {Key, Node, Selection} from '@react-types/shared';
import {ColumnViewKeyboardDelegate, type ColumnCollection} from './ColumnViewKeyboardDelegate';
import './ColumnView.css';

interface ColumnViewContextValue<T> {
  collection: ColumnViewCollection<T>;
  selectionManager: SelectionManager;
  activePathKeys: Set<Key>;
  treeId: string;
  onAction?: (key: Key) => void;
}

const ColumnViewContext = createContext<ColumnViewContextValue<any> | null>(null);

export interface ColumnViewProps<T extends object> {
  /** Root-level items when rendering a dynamic tree. */
  items?: Iterable<T>;
  /** Static `<ColumnViewItem>` children or a render function when `items` is provided. */
  children: React.ReactNode | ((item: T) => React.ReactNode);
  /** Controlled selected item key(s). */
  selectedKeys?: Selection;
  /** Initial selected item key(s) for uncontrolled usage. */
  defaultSelectedKeys?: Selection;
  /** Called when the selected item changes. */
  onSelectionChange?: (keys: Selection) => void;
  /** Keys of disabled items across the tree. */
  disabledKeys?: Iterable<Key>;
  /** Called when a user performs a primary action (double-click or Enter) on an item. */
  onAction?: (key: Key) => void;
  /** Renders the detail pane in the rightmost column when a leaf node (file) is selected. */
  renderDetail?: (item: Node<T>) => React.ReactNode;
  /** Renders placeholder content when an empty folder is selected. */
  renderEmptyFolder?: (folder: Node<T>) => React.ReactNode;
  /** Accessible label for the tree. */
  'aria-label'?: string;
  /** ID of an element labelling the tree. */
  'aria-labelledby'?: string;
  /** Optional custom class name for the outer container. */
  className?: string;
  /** Optional inline styles for the outer container. */
  style?: React.CSSProperties;
}

/**
 * A horizontally oriented column-view tree (Miller columns), built with
 * `CollectionBuilder`, `BaseCollection`, and `useSelectableCollection`.
 */
export function ColumnView<T extends object>(props: ColumnViewProps<T>) {
  return (
    <CollectionBuilder
      content={<Collection items={props.items}>{props.children}</Collection>}
      createCollection={() => new ColumnViewCollection<T>()}>
      {collection => <ColumnViewInner {...props} collection={collection} />}
    </CollectionBuilder>
  );
}

interface ColumnDescriptor<T> {
  parentNode: Node<T> | null;
  items: Node<T>[];
}

function ColumnViewInner<T extends object>({
  collection,
  selectedKeys,
  defaultSelectedKeys,
  onSelectionChange,
  disabledKeys,
  onAction,
  renderDetail,
  renderEmptyFolder,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  className,
  style
}: ColumnViewProps<T> & {collection: ColumnViewCollection<T>}) {
  let treeId = useId();
  let viewportRef = useRef<HTMLDivElement>(null);
  let treeRef = useRef<HTMLDivElement>(null);
  let detailRef = useRef<HTMLElement>(null);

  let selectionState = useMultipleSelectionState({
    selectionMode: 'single',
    selectionBehavior: 'replace',
    disallowEmptySelection: true,
    selectedKeys,
    defaultSelectedKeys,
    onSelectionChange,
    disabledKeys
  });

  let manager = useMemo(
    () => new SelectionManager(collection, selectionState),
    [collection, selectionState]
  );

  let selectedKey = manager.firstSelectedKey;
  let activePath = useMemo(() => collection.getPath(selectedKey), [collection, selectedKey]);
  let activePathKeys = useMemo(() => new Set(activePath.map(node => node.key)), [activePath]);

  let columns = useMemo<ColumnDescriptor<T>[]>(() => {
    let result: ColumnDescriptor<T>[] = [{parentNode: null, items: collection.getSiblings(null)}];
    for (let node of activePath) {
      if (isBranchNode(node)) {
        result.push({parentNode: node, items: collection.getSiblings(node.key)});
      }
    }
    return result;
  }, [collection, activePath]);

  let selectedNode = activePath.length > 0 ? activePath[activePath.length - 1] : null;
  let detailContent =
    selectedNode != null && !isBranchNode(selectedNode)
      ? (selectedNode.props.detail ?? renderDetail?.(selectedNode) ?? null)
      : null;

  // Keep roving tabIndex valid if controlled selection jumps away from a now-closed column.
  let visibleKeys = useMemo(() => {
    let keys = new Set<Key>();
    for (let col of columns) {
      for (let item of col.items) {
        keys.add(item.key);
      }
    }
    return keys;
  }, [columns]);

  useLayoutEffect(() => {
    if (manager.focusedKey != null && !visibleKeys.has(manager.focusedKey)) {
      manager.setFocusedKey(selectedKey ?? collection.getFirstKey());
    }
  }, [manager, visibleKeys, selectedKey, collection]);

  let {direction} = useLocale();
  let collator = useCollator({usage: 'search', sensitivity: 'base'});
  let focusedKeyRef = useRef<Key | null>(null);
  focusedKeyRef.current = manager.focusedKey;

  let keyboardDelegate = useMemo(
    () =>
      new ColumnViewKeyboardDelegate({
        collection,
        disabledKeys: manager.disabledKeys,
        direction,
        collator,
        ref: treeRef,
        getFocusedKey: () => focusedKeyRef.current
      }),
    [collection, manager.disabledKeys, direction, collator]
  );

  let {collectionProps} = useSelectableCollection({
    ref: treeRef,
    scrollRef: viewportRef,
    selectionManager: manager,
    keyboardDelegate,
    disallowEmptySelection: true,
    disallowSelectAll: true,
    escapeKeyBehavior: 'none',
    selectOnFocus: true
  });

  let {isFocusVisible, focusProps} = useFocusRing();

  // Keep the active column and any newly opened child column or detail pane in horizontal view.
  useEffect(() => {
    if (
      detailContent != null &&
      detailRef.current &&
      viewportRef.current?.contains(document.activeElement)
    ) {
      detailRef.current.scrollIntoView({block: 'nearest', inline: 'nearest'});
    }
  }, [detailContent]);

  let contextValue = useMemo<ColumnViewContextValue<T>>(
    () => ({
      collection,
      selectionManager: manager,
      activePathKeys,
      treeId,
      onAction
    }),
    [collection, manager, activePathKeys, treeId, onAction]
  );

  let rootClassName = className ? `column-view ${className}` : 'column-view';

  return (
    <div ref={viewportRef} className={rootClassName} style={style}>
      <ColumnViewContext.Provider value={contextValue}>
        <div
          {...mergeProps(collectionProps, focusProps)}
          ref={treeRef}
          role="tree"
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          aria-orientation="horizontal"
          className="column-view-columns"
          data-focus-visible={isFocusVisible || undefined}>
          {columns.map((column, colIndex) => {
            let groupId = `${treeId}-col-${colIndex}`;
            let isRoot = column.parentNode == null;
            return (
              <div
                key={column.parentNode ? String(column.parentNode.key) : '__root__'}
                id={isRoot ? undefined : groupId}
                role={isRoot ? 'presentation' : 'group'}
                aria-label={column.parentNode ? column.parentNode.textValue : undefined}
                className="column-view-column">
                {column.items.length > 0 ? (
                  column.items.map(node => (
                    <React.Fragment key={node.key}>{node.render?.(node)}</React.Fragment>
                  ))
                ) : (
                  <div className="column-view-empty">
                    {column.parentNode && renderEmptyFolder
                      ? renderEmptyFolder(column.parentNode)
                      : 'Empty folder'}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </ColumnViewContext.Provider>

      {detailContent != null && selectedNode != null && (
        <section
          ref={detailRef}
          className="column-view-detail"
          aria-label={`${selectedNode.textValue} details`}>
          {detailContent}
        </section>
      )}
    </div>
  );
}

export interface ColumnViewItemProps<T = object> {
  /** Unique identifier for the item. Inferred from `item.id` or `item.key` in dynamic collections. */
  id?: Key;
  /** Plain-text label used for typeahead search and accessibility. Defaults to `title` if string. */
  textValue?: string;
  /** Visual row content rendered inside the column (e.g., icon and filename). */
  title?: React.ReactNode;
  /** Optional detail view content shown in the rightmost pane when this leaf item is selected. */
  detail?: React.ReactNode;
  /** Explicitly marks a folder as a branch even when it currently has no child items. */
  hasChildItems?: boolean;
  /** Whether the item is disabled and cannot be focused or selected. */
  isDisabled?: boolean;
  /** Backing data object for dynamic collections. */
  value?: T;
  /** Dynamic child items for nested folders. */
  items?: Iterable<T>;
  /** Nested `<ColumnViewItem>` children or a render function when `items` is provided. */
  children?: React.ReactNode | ((item: T) => React.ReactNode);
  /** Optional custom class name for the row element. */
  className?: string;
}

const ColumnViewItemBase = createBranchComponent(ItemNode, function ColumnViewItem<
  T
>(props: ColumnViewItemProps<T>, ref: React.ForwardedRef<HTMLDivElement>, node: Node<T>) {
  let ctx = useContext(ColumnViewContext)!;
  let itemRef = useObjectRef(ref);
  let isFolder = isBranchNode(node);
  let isExpanded = isFolder && ctx.activePathKeys.has(node.key);
  let siblings = ctx.collection.getSiblings(node.parentKey ?? null);

  let {itemProps, isSelected, isFocused, isPressed, isDisabled} = useSelectableItem({
    selectionManager: ctx.selectionManager,
    key: node.key,
    ref: itemRef,
    isDisabled: props.isDisabled,
    onAction: ctx.onAction ? () => ctx.onAction?.(node.key) : undefined
  });

  let {hoverProps, isHovered} = useHover({isDisabled});
  let {isFocusVisible, focusProps} = useFocusRing();

  let className = props.className ? `column-view-item ${props.className}` : 'column-view-item';

  return (
    <div
      {...mergeProps(itemProps, hoverProps, focusProps)}
      ref={itemRef}
      role="treeitem"
      aria-level={node.level + 1}
      aria-posinset={node.index + 1}
      aria-setsize={siblings.length}
      aria-selected={isSelected}
      aria-expanded={isFolder ? isExpanded : undefined}
      aria-owns={isFolder && isExpanded ? `${ctx.treeId}-col-${node.level + 1}` : undefined}
      aria-disabled={isDisabled || undefined}
      className={className}
      data-selected={isSelected || undefined}
      data-expanded={isExpanded || undefined}
      data-has-child-items={isFolder || undefined}
      data-hovered={isHovered || undefined}
      data-pressed={isPressed || undefined}
      data-focused={isFocused || undefined}
      data-focus-visible={isFocusVisible || undefined}
      data-disabled={isDisabled || undefined}>
      <span className="column-view-item-content">{props.title ?? node.textValue}</span>
      {isFolder && <ChevronRight size={14} aria-hidden="true" className="column-view-chevron" />}
    </div>
  );
});

export function ColumnViewItem<T extends object = object>(props: ColumnViewItemProps<T>) {
  let textValue = props.textValue ?? (typeof props.title === 'string' ? props.title : '');
  return <ColumnViewItemBase {...props} textValue={textValue} />;
}

export class ColumnViewCollection<T> extends BaseCollection<T> implements ColumnCollection<T> {
  getLastRootKey(): Key | null {
    return this.lastKey;
  }

  getSiblings(parentKey: Key | null): Node<T>[] {
    if (parentKey == null) {
      return [...this];
    }
    return [...this.getChildren(parentKey)];
  }

  getPath(key: Key | null): Node<T>[] {
    let path: Node<T>[] = [];
    let current = key != null ? this.getItem(key) : null;
    while (current) {
      path.push(current);
      current = current.parentKey != null ? this.getItem(current.parentKey) : null;
    }
    return path.reverse();
  }
}

function isBranchNode<T>(node: Node<T>): boolean {
  return node.hasChildNodes || Boolean(node.props?.hasChildItems);
}
