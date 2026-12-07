'use client';
import {type CSSProperties, useContext, useMemo, useRef} from 'react';
import {useTree, useTreeItem, type AriaTreeProps} from 'react-aria/useTree';
import {useGridListSelectionCheckbox} from 'react-aria/useGridList';
import {
  useTreeState,
  type TreeProps as StatelyTreeProps,
  type TreeState
} from 'react-stately/useTreeState';
import {Item} from 'react-stately/Item';
import {useFocusRing} from 'react-aria/useFocusRing';
import {mergeProps} from 'react-aria/mergeProps';
import type {Key, Node} from '@react-types/shared';
import {DEFAULT_SLOT, Provider} from 'react-aria-components/slots';
import {Button, ButtonContext} from 'react-aria-components/Button';
import {TreeStateContext} from 'react-aria-components/Tree';
import {ChevronRight} from 'lucide-react';
import {Checkbox} from './Checkbox';
import './Checkbox.css';
import './Tree.css';

export {Item as TreeItem};

export type TreeProps<T extends object = object> = StatelyTreeProps<T> & AriaTreeProps<T>;

export function Tree<T extends object>(props: TreeProps<T>) {
  let baseState = useTreeState(props);
  let state = useMemo<TreeState<T>>(() => {
    let collection = Object.assign(Object.create(baseState.collection), {
      getChildren: (key: Key) => baseState.collection.getItem(key)?.childNodes ?? []
    });
    return {...baseState, collection};
  }, [baseState]);
  let ref = useRef<HTMLDivElement>(null);
  /*- begin highlight -*/
  let {gridProps} = useTree(props, state, ref);
  /*- end highlight -*/
  let {focusProps, isFocusVisible} = useFocusRing();
  let selectionMode = state.selectionManager.selectionMode;

  return (
    <div
      {...mergeProps(gridProps, focusProps)}
      ref={ref}
      className="react-aria-Tree"
      data-focus-visible={isFocusVisible || undefined}
      data-selection-mode={selectionMode === 'none' ? undefined : selectionMode}>
      <TreeStateContext.Provider value={state}>
        {[...state.collection.getKeys()].map(key => {
          let node = state.collection.getItem(key);
          return node ? <TreeRow key={key} node={node} /> : null;
        })}
      </TreeStateContext.Provider>
    </div>
  );
}

function TreeRow<T>({node}: {node: Node<T>}) {
  let state = useContext(TreeStateContext)!;
  let ref = useRef<HTMLDivElement>(null);
  let expandButtonRef = useRef<HTMLButtonElement>(null);
  let hasChildItems = node.hasChildNodes;
  /*- begin highlight -*/
  let {rowProps, gridCellProps, expandButtonProps, isSelected, isDisabled, isPressed} = useTreeItem(
    {node, hasChildItems},
    state,
    ref
  );
  let {checkboxProps} = useGridListSelectionCheckbox({key: node.key}, state);
  /*- end highlight -*/
  let {focusProps, isFocusVisible} = useFocusRing();
  let isExpanded = rowProps['aria-expanded'] === true;
  let level = rowProps['aria-level'] || 1;
  let selectionMode = state.selectionManager.selectionMode;

  return (
    <div
      {...mergeProps(rowProps, focusProps)}
      ref={ref}
      className="react-aria-TreeItem"
      style={{'--tree-item-level': level} as CSSProperties}
      data-level={level}
      data-has-child-items={hasChildItems || undefined}
      data-expanded={(hasChildItems && isExpanded) || undefined}
      data-selected={isSelected || undefined}
      data-disabled={isDisabled || undefined}
      data-pressed={isPressed || undefined}
      data-focus-visible={isFocusVisible || undefined}
      data-selection-mode={selectionMode === 'none' ? undefined : selectionMode}>
      <div {...gridCellProps} style={{display: 'contents'}}>
        <Provider
          values={[
            [
              ButtonContext,
              {
                slots: {
                  [DEFAULT_SLOT]: {},
                  chevron: {...expandButtonProps, ref: expandButtonRef}
                }
              }
            ]
          ]}>
          {selectionMode !== 'none' && state.selectionManager.selectionBehavior === 'toggle' && (
            <Checkbox {...checkboxProps} />
          )}
          <Button slot="chevron">
            <ChevronRight />
          </Button>
          {node.rendered}
        </Provider>
      </div>
    </div>
  );
}
