'use client';
import React, {type CSSProperties, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useGrid} from 'react-aria/private/grid/useGrid';
import {useGridRow} from 'react-aria/private/grid/useGridRow';
import {useGridCell} from 'react-aria/private/grid/useGridCell';
import {useGridState, type GridState} from 'react-stately/private/grid/useGridState';
import {
  GridCollection,
  type GridNode,
  type GridRow
} from 'react-stately/private/grid/GridCollection';
import {useClipboard, type TextDropItem} from 'react-aria/useClipboard';
import {useInteractOutside} from 'react-aria/useInteractOutside';
import {useKeyboard} from 'react-aria/useKeyboard';
import {useFocusRing} from 'react-aria/useFocusRing';
import {mergeProps} from 'react-aria/mergeProps';
import {announce} from 'react-aria/private/live-announcer/LiveAnnouncer';
import {Button} from 'vanilla-starter/Button';
import {Copy, ClipboardPaste, RotateCcw} from 'lucide-react';
import type {Key} from '@react-types/shared';
import './Spreadsheet.css';

export interface SpreadsheetRowData {
  id: string;
  [key: string]: string | number;
}

export interface SpreadsheetColumn<T extends SpreadsheetRowData = SpreadsheetRowData> {
  key: string;
  label: string;
  letter?: string;
  numeric?: boolean;
  readOnly?: boolean;
  /** Compute a cell's raw value dynamically (marks the column as computed/read-only). */
  getValue?: (row: T, rowIndex: number) => string | number;
  /** Return the formula string shown in the formula bar for this column's cells. */
  getFormula?: (row: T, rowIndex: number) => string;
  /** Format a cell's value for display. */
  format?: (value: string | number) => string;
  /** Parse user input or pasted text before committing. Return `null` to reject invalid input. */
  parse?: (input: string) => string | number | null;
  /** Value assigned when clearing a cell with Delete or Backspace. Omit to disallow clearing. */
  emptyValue?: string | number;
  /** CSS grid column width track (e.g. `minmax(175px, 1.8fr)`). */
  width?: string;
}

export interface ResolvedSpreadsheetColumn<
  T extends SpreadsheetRowData = SpreadsheetRowData
> extends SpreadsheetColumn<T> {
  letter: string;
  computed: boolean;
  readOnly: boolean;
}

export interface SpreadsheetSummaryRow<T extends SpreadsheetRowData = SpreadsheetRowData> {
  id?: string;
  /** Label shown in the row header column (defaults to `'Σ'`). */
  rowHeader?: string;
  /** Return the raw value for a column in the summary row. */
  getValue: (column: ResolvedSpreadsheetColumn<T>, rows: T[]) => string | number;
  /** Return an optional formula string shown in the formula bar for a summary cell. */
  getFormula?: (column: ResolvedSpreadsheetColumn<T>, rows: T[]) => string | undefined;
  /** Format a summary cell's value for display; defaults to the column's `format`. */
  format?: (value: string | number, column: ResolvedSpreadsheetColumn<T>, rows: T[]) => string;
  /** Highlight a specific summary cell (such as the grand total corner cell). */
  isHighlighted?: (column: ResolvedSpreadsheetColumn<T>) => boolean;
}

export interface SpreadsheetCellData {
  rowId: string;
  rowIndex: number;
  colIndex: number;
  colKey: string;
  letter: string;
  refLabel: string;
  numeric: boolean;
  computed: boolean;
  readOnly: boolean;
  isSummary: boolean;
  isHighlighted: boolean;
  rawValue: string;
  displayValue: string;
  formula?: string;
}

export interface SpreadsheetProps<T extends SpreadsheetRowData = SpreadsheetRowData> {
  title?: string;
  badge?: string;
  'aria-label': string;
  columns: SpreadsheetColumn<T>[];
  rows: T[];
  onChange: (rows: T[]) => void;
  onReset?: () => void;
  summaryRow?: SpreadsheetSummaryRow<T>;
  defaultActiveCell?: {rowIndex: number; colIndex: number};
}

interface EditingState {
  key: Key;
  draft: string;
  selectAll: boolean;
}

function getColumnLetter(index: number): string {
  let result = '';
  let n = index;
  while (n >= 0) {
    result = String.fromCharCode(65 + (n % 26)) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function Spreadsheet<T extends SpreadsheetRowData = SpreadsheetRowData>({
  title,
  badge,
  'aria-label': ariaLabel,
  columns,
  rows,
  onChange,
  onReset,
  summaryRow,
  defaultActiveCell
}: SpreadsheetProps<T>) {
  let [editing, setEditing] = useState<EditingState | null>(null);
  let [status, setStatus] = useState(
    'Use arrow keys to navigate. Press Enter, F2, or type to edit; ⌘C / ⌘V to copy or paste.'
  );
  let gridRef = useRef<HTMLDivElement>(null);

  let notify = useCallback((message: string) => {
    setStatus(message);
    announce(message, 'polite');
  }, []);

  let resolvedColumns = useMemo<ResolvedSpreadsheetColumn<T>[]>(
    () =>
      columns.map((col, idx) => {
        let computed = Boolean(col.getValue || col.getFormula);
        return {
          ...col,
          letter: col.letter ?? getColumnLetter(idx),
          computed,
          readOnly: Boolean(col.readOnly || computed)
        };
      }),
    [columns]
  );

  let summaryRowId = summaryRow?.id ?? '__summary__';

  let getRawCellValue = useCallback(
    (row: T, rowIndex: number, col: ResolvedSpreadsheetColumn<T>): string => {
      let raw = col.getValue ? col.getValue(row, rowIndex) : (row[col.key] ?? '');
      return String(raw);
    },
    []
  );

  let collection = useMemo(() => {
    let items: GridRow<SpreadsheetCellData>[] = rows.map((row, rowIndex) => ({
      key: row.id,
      type: 'item',
      index: rowIndex,
      textValue:
        resolvedColumns.length > 0 ? getRawCellValue(row, rowIndex, resolvedColumns[0]) : row.id,
      childNodes: resolvedColumns.map((col, colIndex) => {
        let rawVal = col.getValue ? col.getValue(row, rowIndex) : (row[col.key] ?? '');
        let rawValue = String(rawVal);
        let displayValue = col.format ? col.format(rawVal) : rawValue;
        let formula = col.getFormula?.(row, rowIndex);
        return {
          key: `${row.id}:${col.key}`,
          type: 'cell',
          value: {
            rowId: row.id,
            rowIndex,
            colIndex,
            colKey: col.key,
            letter: col.letter,
            refLabel: `${col.letter}${rowIndex + 1}`,
            numeric: Boolean(col.numeric),
            computed: col.computed,
            readOnly: col.readOnly,
            isSummary: false,
            isHighlighted: false,
            rawValue,
            displayValue,
            formula
          },
          level: 1,
          index: colIndex,
          hasChildNodes: false,
          childNodes: [],
          rendered: col.label,
          textValue: displayValue
        };
      })
    }));

    if (summaryRow) {
      let summaryRowIndex = rows.length;
      let summaryCells = resolvedColumns.map((col, colIndex) => {
        let rawVal = summaryRow.getValue(col, rows);
        let rawValue = String(rawVal);
        let displayValue = summaryRow.format
          ? summaryRow.format(rawVal, col, rows)
          : col.format
            ? col.format(rawVal)
            : rawValue;
        let formula = summaryRow.getFormula?.(col, rows);
        return {
          key: `${summaryRowId}:${col.key}`,
          type: 'cell',
          value: {
            rowId: summaryRowId,
            rowIndex: summaryRowIndex,
            colIndex,
            colKey: col.key,
            letter: col.letter,
            refLabel: `${col.letter}${summaryRowIndex + 1}`,
            numeric: Boolean(col.numeric),
            computed: formula !== undefined,
            readOnly: true,
            isSummary: true,
            isHighlighted: Boolean(summaryRow.isHighlighted?.(col)),
            rawValue,
            displayValue,
            formula
          },
          level: 1,
          index: colIndex,
          hasChildNodes: false,
          childNodes: [],
          rendered: col.label,
          textValue: displayValue
        };
      });

      items.push({
        key: summaryRowId,
        type: 'item',
        index: summaryRowIndex,
        textValue: summaryCells[0]?.textValue ?? 'Summary',
        childNodes: summaryCells
      });
    }

    return new GridCollection<SpreadsheetCellData>({
      columnCount: resolvedColumns.length,
      items
    });
  }, [rows, resolvedColumns, summaryRow, summaryRowId, getRawCellValue]);

  let disabledKeys = useMemo(() => (summaryRow ? [summaryRowId] : []), [summaryRow, summaryRowId]);

  let baseState = useGridState({
    collection,
    selectionMode: 'multiple',
    focusMode: 'cell',
    disabledKeys,
    disabledBehavior: 'selection'
  });

  // Disable grid-level keyboard navigation while an inline editor input is active.
  let state = useMemo(
    () => ({
      ...baseState,
      isKeyboardNavigationDisabled: editing !== null
    }),
    [baseState, editing]
  );

  let {gridProps} = useGrid(
    {
      'aria-label': ariaLabel,
      focusMode: 'cell',
      disallowTypeAhead: true
    },
    state,
    gridRef
  );

  let defaultRow = rows[defaultActiveCell?.rowIndex ?? 0];
  let defaultCol =
    resolvedColumns[defaultActiveCell?.colIndex ?? (resolvedColumns.length > 1 ? 1 : 0)];
  let fallbackCellKey: Key = defaultRow && defaultCol ? `${defaultRow.id}:${defaultCol.key}` : '';

  let focusedNode =
    state.selectionManager.focusedKey != null
      ? state.collection.getItem(state.selectionManager.focusedKey)
      : null;
  let activeCellKey: Key = focusedNode?.type === 'cell' ? focusedNode.key : fallbackCellKey;
  let activeCell = state.collection.getItem(activeCellKey)?.value ?? null;

  let selectedRows = useMemo(
    () => rows.filter(row => state.selectionManager.isSelected(row.id)),
    [rows, state.selectionManager]
  );

  let startEditing = useCallback(
    (cell: SpreadsheetCellData, initialDraft?: string) => {
      if (cell.readOnly) {
        notify(
          `${cell.refLabel} is ${cell.computed ? 'a computed formula cell' : 'read-only'} and cannot be edited.`
        );
        return;
      }
      setEditing({
        key: `${cell.rowId}:${cell.colKey}`,
        draft: initialDraft !== undefined ? initialDraft : cell.rawValue,
        selectAll: initialDraft === undefined
      });
    },
    [notify]
  );

  let commitEdit = useCallback(
    (cell: SpreadsheetCellData, draft: string) => {
      if (cell.readOnly || cell.rowIndex >= rows.length) {
        setEditing(null);
        return;
      }
      let col = resolvedColumns[cell.colIndex];
      let parsed = col.parse ? col.parse(draft) : draft;
      if (parsed === null) {
        notify(`Ignored invalid value for ${cell.refLabel}.`);
      } else {
        let next = rows.map((row, idx) =>
          idx === cell.rowIndex ? ({...row, [col.key]: parsed} as T) : row
        );
        onChange(next);
        let formatted = col.format ? col.format(parsed) : String(parsed);
        notify(`Updated ${cell.refLabel} to ${formatted}.`);
      }
      setEditing(null);
    },
    [rows, resolvedColumns, onChange, notify]
  );

  let cancelEdit = useCallback(
    (cell: SpreadsheetCellData) => {
      setEditing(null);
      notify(`Canceled editing ${cell.refLabel}.`);
    },
    [notify]
  );

  let clearCell = useCallback(
    (cell: SpreadsheetCellData) => {
      if (cell.readOnly || cell.rowIndex >= rows.length) {
        notify(
          `${cell.refLabel} is ${cell.computed ? 'a computed formula cell' : 'read-only'} and cannot be cleared.`
        );
        return;
      }
      let col = resolvedColumns[cell.colIndex];
      if (col.emptyValue === undefined) {
        return;
      }
      let emptyValue = col.emptyValue;
      let next = rows.map((row, idx) =>
        idx === cell.rowIndex ? ({...row, [col.key]: emptyValue} as T) : row
      );
      onChange(next);
      let formatted = col.format ? col.format(emptyValue) : String(emptyValue);
      notify(`Cleared ${cell.refLabel} to ${formatted}.`);
    },
    [rows, resolvedColumns, onChange, notify]
  );

  let moveFocusFromCell = useCallback(
    (cell: SpreadsheetCellData, delta: -1 | 1): boolean => {
      let totalRows = rows.length + (summaryRow ? 1 : 0);
      let colCount = resolvedColumns.length;
      let nextLinear = cell.rowIndex * colCount + cell.colIndex + delta;
      if (nextLinear < 0 || nextLinear >= totalRows * colCount) {
        return false;
      }
      let nextRowIndex = Math.floor(nextLinear / colCount);
      let nextColIndex = nextLinear % colCount;
      let nextRowId = nextRowIndex < rows.length ? rows[nextRowIndex].id : summaryRowId;
      let nextKey = `${nextRowId}:${resolvedColumns[nextColIndex].key}`;
      state.selectionManager.setFocused(true);
      state.selectionManager.setFocusedKey(nextKey);
      return true;
    },
    [rows, summaryRow, summaryRowId, resolvedColumns, state.selectionManager]
  );

  let buildCopyPayload = useCallback(
    (cell: SpreadsheetCellData) => {
      if (selectedRows.length > 0 && !cell.isSummary) {
        let tsv = selectedRows
          .map(row => {
            let rowIndex = rows.indexOf(row);
            return resolvedColumns.map(col => getRawCellValue(row, rowIndex, col)).join('\t');
          })
          .join('\n');
        let htmlRows = selectedRows
          .map(row => {
            let rowIndex = rows.indexOf(row);
            return `<tr>${resolvedColumns
              .map(col => `<td>${escapeHtml(getRawCellValue(row, rowIndex, col))}</td>`)
              .join('')}</tr>`;
          })
          .join('');
        let count = selectedRows.length;
        return {
          tsv,
          html: `<table>${htmlRows}</table>`,
          summary: `Copied ${count} selected ${count === 1 ? 'row' : 'rows'} as TSV.`
        };
      }

      return {
        tsv: cell.rawValue,
        html: escapeHtml(cell.rawValue),
        summary: `Copied ${cell.refLabel} (${cell.displayValue}).`
      };
    },
    [rows, selectedRows, resolvedColumns, getRawCellValue]
  );

  let pasteTextAt = useCallback(
    (text: string, startRowIndex: number, startColIndex: number) => {
      let startCol = resolvedColumns[startColIndex];
      if (!startCol) {
        return;
      }
      let startRef = `${startCol.letter}${startRowIndex + 1}`;
      if (startRowIndex >= rows.length) {
        notify(`${startRef} is read-only. Select an editable cell to paste.`);
        return;
      }

      let normalized = text.replace(/\r\n/g, '\n').replace(/\n$/, '');
      if (!normalized) {
        return;
      }
      let matrix = normalized.split('\n').map(line => line.split('\t'));
      let updatedCount = 0;
      let next = rows.map(row => ({...row}));

      for (let r = 0; r < matrix.length; r++) {
        let targetRow = startRowIndex + r;
        if (targetRow >= next.length) {
          break;
        }
        for (let c = 0; c < matrix[r].length; c++) {
          let targetCol = startColIndex + c;
          if (targetCol >= resolvedColumns.length) {
            break;
          }
          let col = resolvedColumns[targetCol];
          if (col.readOnly) {
            continue;
          }
          let rawValue = matrix[r][c].trim();
          let parsed = col.parse ? col.parse(rawValue) : rawValue;
          if (parsed !== null) {
            next[targetRow] = {...next[targetRow], [col.key]: parsed} as T;
            updatedCount++;
          }
        }
      }

      if (updatedCount === 0) {
        notify(
          startCol.readOnly
            ? `${startRef} is read-only. Select an editable cell to paste.`
            : `Clipboard data did not match editable cells at ${startRef}.`
        );
      } else {
        onChange(next);
        notify(
          `Pasted ${updatedCount} ${updatedCount === 1 ? 'cell' : 'cells'} starting at ${startRef}.`
        );
      }
    },
    [rows, resolvedColumns, onChange, notify]
  );

  let handleToolbarCopy = async () => {
    if (!activeCell) {
      return;
    }
    let payload = buildCopyPayload(activeCell);
    try {
      await navigator.clipboard.writeText(payload.tsv);
      notify(payload.summary);
    } catch {
      notify('Focus a cell and press ⌘C / Ctrl+C to copy to the OS clipboard.');
    }
  };

  let handleToolbarPaste = async () => {
    if (!activeCell) {
      return;
    }
    try {
      let text = await navigator.clipboard.readText();
      if (text) {
        pasteTextAt(text, activeCell.rowIndex, activeCell.colIndex);
      } else {
        notify('Clipboard is empty.');
      }
    } catch {
      notify('Focus a cell and press ⌘V / Ctrl+V to paste from the OS clipboard.');
    }
  };

  let handleReset = () => {
    onReset?.();
    setEditing(null);
    state.selectionManager.clearSelection();
    notify('Reset spreadsheet to initial values.');
  };

  let formulaText = activeCell
    ? activeCell.formula
      ? activeCell.formula
      : editing && editing.key === activeCellKey
        ? editing.draft
        : activeCell.rawValue
    : '';

  let gridColumnsStyle = useMemo(
    () =>
      ({
        '--spreadsheet-columns': [
          '38px',
          ...resolvedColumns.map(col => col.width ?? 'minmax(84px, 1fr)')
        ].join(' ')
      }) as CSSProperties,
    [resolvedColumns]
  );

  return (
    <div className="spreadsheet" style={gridColumnsStyle}>
      <div className="spreadsheet-toolbar">
        <div className="spreadsheet-title-group">
          {title && <span className="spreadsheet-title">{title}</span>}
          {badge && <span className="spreadsheet-sheet-pill">{badge}</span>}
        </div>
        <div className="spreadsheet-actions">
          <Button variant="secondary" onPress={handleToolbarCopy}>
            <Copy /> <span>Copy</span>
          </Button>
          <Button variant="secondary" onPress={handleToolbarPaste}>
            <ClipboardPaste /> <span>Paste</span>
          </Button>
          {onReset && (
            <Button variant="quiet" onPress={handleReset}>
              <RotateCcw /> <span>Reset</span>
            </Button>
          )}
        </div>
      </div>

      <div className="spreadsheet-formula-bar">
        <span className="spreadsheet-cell-ref" aria-label="Active cell">
          {activeCell?.refLabel ?? 'B1'}
        </span>
        <span className="spreadsheet-fx" aria-hidden="true">
          fx
        </span>
        <span
          className="spreadsheet-formula-value"
          data-formula={Boolean(activeCell?.formula) || undefined}>
          {formulaText}
        </span>
        <span className="spreadsheet-mode-badge" data-editing={editing !== null || undefined}>
          {editing
            ? 'Editing'
            : activeCell?.formula
              ? 'Formula'
              : activeCell?.readOnly
                ? 'Read-only'
                : 'Editable'}
        </span>
      </div>

      <div className="spreadsheet-scroll">
        <div {...gridProps} ref={gridRef} className="spreadsheet-grid">
          <div className="spreadsheet-col-letters" aria-hidden="true">
            <div className="spreadsheet-corner" />
            {resolvedColumns.map(col => (
              <div
                key={col.key}
                className="spreadsheet-col-letter"
                data-active-col={activeCell?.colKey === col.key || undefined}>
                {col.letter}
              </div>
            ))}
          </div>

          <div role="rowgroup">
            <div role="row" className="spreadsheet-col-titles">
              <div role="columnheader" className="spreadsheet-corner">
                #
              </div>
              {resolvedColumns.map(col => (
                <div
                  key={col.key}
                  role="columnheader"
                  className="spreadsheet-col-title"
                  data-numeric={col.numeric || undefined}
                  data-computed={col.computed || undefined}>
                  {col.label}
                </div>
              ))}
            </div>
          </div>

          <div role="rowgroup">
            {[...state.collection].map(row => {
              let isSummary = Boolean(summaryRow && row.key === summaryRowId);
              return (
                <SpreadsheetRow
                  key={row.key}
                  row={row}
                  rowHeader={isSummary ? (summaryRow?.rowHeader ?? 'Σ') : String(row.index + 1)}
                  isSummary={isSummary}
                  state={state}
                  activeCellKey={activeCellKey}
                  activeRowId={activeCell?.rowId ?? null}
                  editing={editing}
                  onDraftChange={draft => setEditing(prev => (prev ? {...prev, draft} : null))}
                  onStartEditing={startEditing}
                  onCommitEdit={commitEdit}
                  onCancelEdit={cancelEdit}
                  onClearCell={clearCell}
                  onMoveFocus={moveFocusFromCell}
                  buildCopyPayload={buildCopyPayload}
                  onPasteText={pasteTextAt}
                  onNotify={notify}
                />
              );
            })}
          </div>
        </div>
      </div>

      <div className="spreadsheet-status">
        <div className="spreadsheet-status-left">
          {selectedRows.length > 0 && (
            <span className="spreadsheet-selection-pill">
              {selectedRows.length} {selectedRows.length === 1 ? 'row' : 'rows'} selected
              <button
                type="button"
                className="spreadsheet-clear-link"
                onClick={() => {
                  state.selectionManager.clearSelection();
                  notify('Cleared row selection.');
                }}>
                Clear
              </button>
            </span>
          )}
          <span>{status}</span>
        </div>
        <div className="spreadsheet-shortcuts" aria-hidden="true">
          <span className="spreadsheet-shortcut">
            <kbd className="spreadsheet-kbd">Enter</kbd> Edit
          </span>
          <span className="spreadsheet-shortcut">
            <kbd className="spreadsheet-kbd">Space</kbd> Select row
          </span>
          <span className="spreadsheet-shortcut">
            <kbd className="spreadsheet-kbd">⌘C</kbd>
            <kbd className="spreadsheet-kbd">⌘V</kbd> TSV
          </span>
        </div>
      </div>
    </div>
  );
}

export interface SpreadsheetRowProps {
  row: GridNode<SpreadsheetCellData>;
  rowHeader: string;
  isSummary?: boolean;
  state: GridState<SpreadsheetCellData, GridCollection<SpreadsheetCellData>>;
  activeCellKey: Key;
  activeRowId: string | null;
  editing: EditingState | null;
  onDraftChange: (draft: string) => void;
  onStartEditing: (cell: SpreadsheetCellData, initialDraft?: string) => void;
  onCommitEdit: (cell: SpreadsheetCellData, draft: string) => void;
  onCancelEdit: (cell: SpreadsheetCellData) => void;
  onClearCell: (cell: SpreadsheetCellData) => void;
  onMoveFocus: (cell: SpreadsheetCellData, delta: -1 | 1) => boolean;
  buildCopyPayload: (cell: SpreadsheetCellData) => {
    tsv: string;
    html: string;
    summary: string;
  };
  onPasteText: (text: string, rowIndex: number, colIndex: number) => void;
  onNotify: (message: string) => void;
}

export function SpreadsheetRow({
  row,
  rowHeader,
  isSummary = false,
  state,
  activeCellKey,
  activeRowId,
  editing,
  onDraftChange,
  onStartEditing,
  onCommitEdit,
  onCancelEdit,
  onClearCell,
  onMoveFocus,
  buildCopyPayload,
  onPasteText,
  onNotify
}: SpreadsheetRowProps) {
  let rowRef = useRef<HTMLDivElement>(null);
  let {rowProps, isSelected} = useGridRow({node: row}, state, rowRef);

  return (
    <div
      {...rowProps}
      ref={rowRef}
      className={isSummary ? 'spreadsheet-row spreadsheet-total-row' : 'spreadsheet-row'}
      data-selected={isSelected || undefined}>
      <div
        role="rowheader"
        className="spreadsheet-row-number"
        title={isSummary ? undefined : 'Click to select row for TSV copy'}
        data-active-row={activeRowId === row.key || undefined}
        data-selected={isSelected || undefined}>
        {rowHeader}
      </div>
      {[...row.childNodes].map(cell => (
        <SpreadsheetCell
          key={cell.key}
          cell={cell}
          state={state}
          isActive={activeCellKey === cell.key}
          editing={editing?.key === cell.key ? editing : null}
          onDraftChange={onDraftChange}
          onStartEditing={onStartEditing}
          onCommitEdit={onCommitEdit}
          onCancelEdit={onCancelEdit}
          onClearCell={onClearCell}
          onMoveFocus={onMoveFocus}
          buildCopyPayload={buildCopyPayload}
          onPasteText={onPasteText}
          onNotify={onNotify}
        />
      ))}
    </div>
  );
}

export interface SpreadsheetCellProps {
  cell: GridNode<SpreadsheetCellData>;
  state: GridState<SpreadsheetCellData, GridCollection<SpreadsheetCellData>>;
  isActive: boolean;
  editing: EditingState | null;
  onDraftChange: (draft: string) => void;
  onStartEditing: (cell: SpreadsheetCellData, initialDraft?: string) => void;
  onCommitEdit: (cell: SpreadsheetCellData, draft: string) => void;
  onCancelEdit: (cell: SpreadsheetCellData) => void;
  onClearCell: (cell: SpreadsheetCellData) => void;
  onMoveFocus: (cell: SpreadsheetCellData, delta: -1 | 1) => boolean;
  buildCopyPayload: (cell: SpreadsheetCellData) => {
    tsv: string;
    html: string;
    summary: string;
  };
  onPasteText: (text: string, rowIndex: number, colIndex: number) => void;
  onNotify: (message: string) => void;
}

export function SpreadsheetCell({
  cell,
  state,
  isActive,
  editing,
  onDraftChange,
  onStartEditing,
  onCommitEdit,
  onCancelEdit,
  onClearCell,
  onMoveFocus,
  buildCopyPayload,
  onPasteText,
  onNotify
}: SpreadsheetCellProps) {
  let cellRef = useRef<HTMLDivElement>(null);
  let inputRef = useRef<HTMLInputElement>(null);
  let data = cell.value!;
  let isEditing = editing !== null;

  let {gridCellProps} = useGridCell({node: cell, focusMode: 'cell'}, state, cellRef);
  let {isFocused, isFocusVisible, focusProps} = useFocusRing();

  let restoreCellFocus = () => {
    requestAnimationFrame(() => cellRef.current?.focus());
  };

  useEffect(() => {
    if (isEditing && inputRef.current) {
      inputRef.current.focus();
      if (editing.selectAll) {
        inputRef.current.select();
      } else {
        let len = inputRef.current.value.length;
        inputRef.current.setSelectionRange(len, len);
      }
    }
  }, [isEditing, editing?.selectAll]);

  useInteractOutside({
    ref: cellRef,
    isDisabled: !isEditing,
    onInteractOutside: () => {
      if (editing) {
        onCommitEdit(data, editing.draft);
      }
    }
  });

  let {clipboardProps} = useClipboard({
    isDisabled: isEditing,
    getItems: () => {
      let payload = buildCopyPayload(data);
      return [{'text/plain': payload.tsv, 'text/html': payload.html}];
    },
    onCopy: () => {
      onNotify(buildCopyPayload(data).summary);
    },
    async onPaste(items) {
      let textItem = items.find(
        (item): item is TextDropItem => item.kind === 'text' && item.types.has('text/plain')
      );
      if (!textItem) {
        return;
      }
      let text = await textItem.getText('text/plain');
      onPasteText(text, data.rowIndex, data.colIndex);
    }
  });

  let {keyboardProps: cellShortcutProps} = useKeyboard({
    isDisabled: isEditing,
    shortcuts: {
      Enter: () => onStartEditing(data),
      F2: () => onStartEditing(data),
      Delete: () => onClearCell(data),
      Backspace: () => onClearCell(data)
    }
  });

  // Start inline editing when typing a printable character directly on an editable cell.
  let {keyboardProps: quickEditProps} = useKeyboard({
    isDisabled: isEditing || data.readOnly,
    onKeyDown(e) {
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== ' ') {
        e.preventDefault();
        onStartEditing(data, e.key);
      } else {
        e.continuePropagation();
      }
    }
  });

  let {keyboardProps: editorKeyboardProps} = useKeyboard({
    shortcuts: {
      Enter: () => {
        if (editing) {
          onCommitEdit(data, editing.draft);
        }
        restoreCellFocus();
      },
      Escape: () => {
        onCancelEdit(data);
        restoreCellFocus();
      },
      Tab: () => {
        if (editing) {
          onCommitEdit(data, editing.draft);
        }
        if (!onMoveFocus(data, 1)) {
          restoreCellFocus();
        }
      },
      'Shift+Tab': () => {
        if (editing) {
          onCommitEdit(data, editing.draft);
        }
        if (!onMoveFocus(data, -1)) {
          restoreCellFocus();
        }
      }
    }
  });

  let cellPointerProps = {
    onPointerDown(e: React.PointerEvent) {
      // Keep clicking a data cell from toggling row selection; row numbers and Space select rows.
      e.stopPropagation();
    },
    onMouseDown(e: React.MouseEvent) {
      e.stopPropagation();
    },
    onDoubleClick() {
      if (!isEditing) {
        onStartEditing(data);
      }
    }
  };

  return (
    <div
      {...mergeProps(
        gridCellProps,
        focusProps,
        clipboardProps,
        cellShortcutProps,
        quickEditProps,
        cellPointerProps
      )}
      ref={cellRef}
      aria-readonly={data.readOnly || undefined}
      className="spreadsheet-cell"
      data-numeric={data.numeric || undefined}
      data-computed={data.computed || undefined}
      data-readonly={data.readOnly || undefined}
      data-grand-total={data.isHighlighted || undefined}
      data-active={isActive || undefined}
      data-focused={isFocused || undefined}
      data-focus-visible={isFocusVisible || undefined}
      data-editing={isEditing || undefined}>
      {isEditing ? (
        <input
          {...editorKeyboardProps}
          ref={inputRef}
          aria-label={`Edit ${data.refLabel}`}
          className="spreadsheet-editor"
          data-numeric={data.numeric || undefined}
          value={editing.draft}
          onChange={e => onDraftChange(e.target.value)}
        />
      ) : (
        <span className="spreadsheet-cell-text">{data.displayValue}</span>
      )}
    </div>
  );
}
