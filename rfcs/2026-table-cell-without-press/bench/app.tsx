import {
  Cell,
  Column,
  Row,
  Table,
  TableBody,
  TableHeader,
  TableLayout,
  Virtualizer
} from 'react-aria-components';
import {createRoot, Root} from 'react-dom/client';
import {flushSync} from 'react-dom';
import React, {useState} from 'react';

type Key = string | number;

let setSelectedExternal: ((keys: Set<Key>) => void) | null = null;

function App({rows, cols, virtualized}: {rows: number; cols: number; virtualized: boolean}) {
  let [selectedKeys, setSelectedKeys] = useState<Set<Key>>(new Set());
  setSelectedExternal = setSelectedKeys;
  let columns = Array.from({length: cols}, (_, i) => ({id: 'c' + i, name: 'Column ' + i}));
  let items = Array.from({length: rows}, (_, r) => ({id: 'r' + r, r}));
  let table = (
    <Table
      aria-label="bench"
      selectionMode="multiple"
      style={
        virtualized ? {height: 800, width: 1200, overflow: 'auto', display: 'block'} : undefined
      }
      selectedKeys={selectedKeys}
      onSelectionChange={keys => setSelectedKeys(keys as Set<Key>)}>
      <TableHeader columns={columns}>
        {column => <Column isRowHeader={column.id === 'c0'}>{column.name}</Column>}
      </TableHeader>
      <TableBody items={items}>
        {item => (
          <Row columns={columns}>
            {column => (
              <Cell>
                {item.r}:{column.id}
              </Cell>
            )}
          </Row>
        )}
      </TableBody>
    </Table>
  );
  return virtualized ? (
    <Virtualizer layout={TableLayout} layoutOptions={{rowHeight: 32, headingHeight: 32}}>
      {table}
    </Virtualizer>
  ) : (
    table
  );
}

let root: Root | null = null;
let container = document.getElementById('root')!;

function countHooks(fiber: any): number {
  let n = 0;
  let s = fiber.memoizedState;
  while (s && typeof s === 'object' && 'next' in s) {
    n++;
    s = s.next;
  }
  return n;
}

function hooksUntil(el: Element, stopRole: string): number {
  let fk = Object.keys(el).find(k => k.startsWith('__reactFiber$'))!;
  let f = (el as any)[fk].return;
  let total = 0;
  while (f && !(f.tag === 5 && f.memoizedProps?.role === stopRole)) {
    // FunctionComponent=0, ForwardRef=11, SimpleMemoComponent=15
    if (f.tag === 0 || f.tag === 11 || f.tag === 15) {
      total += countHooks(f);
    }
    f = f.return;
  }
  return total;
}

(window as any).bench = {
  mount(rows: number, cols: number, virtualized = false) {
    let t0 = performance.now();
    flushSync(() => {
      root = createRoot(container);
      root.render(<App rows={rows} cols={cols} virtualized={virtualized} />);
    });
    // force style/layout so the DOM work is included
    void container.offsetHeight;
    return performance.now() - t0;
  },
  unmount() {
    flushSync(() => root?.unmount());
    root = null;
    setSelectedExternal = null;
  },
  select(keys: Key[]) {
    let t0 = performance.now();
    flushSync(() => setSelectedExternal!(new Set(keys)));
    void container.offsetHeight;
    return performance.now() - t0;
  },
  // Hooks (memoizedState list nodes) in all function component fibers that belong to one body
  // cell, i.e. between the cell element and its row element (and the same for one row, up to
  // the row group). Works for both <table> and virtualized <div> DOM.
  hooksPerCell() {
    let cell = container.querySelector('[role="gridcell"]')!;
    return hooksUntil(cell, 'row');
  },
  hooksPerRow() {
    let row = container.querySelector('[role="gridcell"]')!.closest('[role="row"]')!;
    return hooksUntil(row, 'rowgroup');
  },
  // Scroll the virtualized table by px and resolve after the resulting render has been painted.
  scrollStep(px: number) {
    let el = container.querySelector('[role="grid"]') as HTMLElement;
    el.scrollTop += px;
    return new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0)))
    );
  },
  cellCount() {
    return container.querySelectorAll('[role="gridcell"],[role="rowheader"]').length;
  }
};
