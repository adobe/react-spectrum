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

import {DOMAttributes, FocusableElement, RefObject} from '@react-types/shared';
import {getCellId} from './utils';
import {GridNode} from 'react-stately/private/grid/GridCollection';
import {TableState} from 'react-stately/useTableState';
import {useGridCell, useGridCellWithoutPress} from '../grid/useGridCell';

export interface AriaTableCellProps {
  /**
   * An object representing the table cell. Contains all the relevant information that makes up the
   * row header.
   */
  node: GridNode<unknown>;
  /** Whether the cell is contained in a virtual scroller. */
  isVirtualized?: boolean;
  /** Whether selection should occur on press up instead of press down. */
  shouldSelectOnPressUp?: boolean;
  /**
   * Handler that is called when a user performs an action on the cell.
   * Please use onCellAction at the collection level instead.
   *
   * @deprecated
   */
  onAction?: () => void;
  /**
   * Whether the cell or its first focusable child element should be focused when the cell is
   * focused. Defaults to 'child' in arrow keyboard navigation mode and 'cell' in
   * tab keyboard navigation mode.
   */
  focusMode?: 'child' | 'cell';
  /**
   * Whether the cell should support arrow key navigation even when the containing table uses
   * tab keyboard navigation.Allows users to navigate between rows and cells with arrow keys while
   * focus is on an interactive child element within the cell.
   */
  allowsArrowNavigation?: boolean;
}

export interface TableCellAria {
  /** Props for the table cell element. */
  gridCellProps: DOMAttributes;
  /** Whether the cell is currently in a pressed state. */
  isPressed: boolean;
}

/**
 * Provides the behavior and accessibility implementation for a cell in a table.
 *
 * @param props - Props for the cell.
 * @param state - State of the table, as returned by `useTableState`.
 * @param ref - The ref attached to the cell element.
 */
export function useTableCell<T>(
  props: AriaTableCellProps,
  state: TableState<T>,
  ref: RefObject<FocusableElement | null>
): TableCellAria {
  return applyRowHeaderProps(props, state, useGridCell(props, state, ref));
}

/**
 * A lighter version of `useTableCell` for tables that have no cell selection, no `onCellAction`
 * and no links on cells. Pressing a cell is then handled entirely by its row, so this hook skips
 * the cell level press, long press and selection handling. `isPressed` is always `false`.
 *
 * @private
 */
export function useTableCellWithoutPress<T>(
  props: Omit<AriaTableCellProps, 'onAction'>,
  state: TableState<T>,
  ref: RefObject<FocusableElement | null>
): TableCellAria {
  return applyRowHeaderProps(props, state, useGridCellWithoutPress(props, state, ref));
}

function applyRowHeaderProps<T>(
  props: Omit<AriaTableCellProps, 'onAction'>,
  state: TableState<T>,
  {gridCellProps, isPressed}: TableCellAria
): TableCellAria {
  let columnKey = props.node.column?.key;
  if (columnKey != null && state.collection.rowHeaderColumnKeys.has(columnKey)) {
    // oxlint-disable-next-line react/react-compiler
    gridCellProps.role = 'rowheader';
    // oxlint-disable-next-line react/react-compiler
    gridCellProps.id = getCellId(state, props.node.parentKey!, columnKey);
  }

  return {
    gridCellProps,
    isPressed
  };
}
