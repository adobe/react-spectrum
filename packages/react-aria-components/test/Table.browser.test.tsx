/*
 * Copyright 2026 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {Cell, Column, Row, Table, TableBody, TableHeader, TableLoadMoreItem} from '../src/Table';
import {Collection} from 'react-aria/Collection';
import {describe, expect, it, vi} from 'vitest';
import React from 'react';
import {render} from 'vitest-browser-react';
import {TableLayout} from '../src/TableLayout';
import {Virtualizer} from '../src/Virtualizer';

let columns = Array.from({length: 12}, (_, i) => ({id: `c${i}`, name: `Column ${i}`}));
let rows = Array.from({length: 50}, (_, i) => ({id: i}));

function WideTable({onLoadMore, style}: {onLoadMore: () => void; style?: React.CSSProperties}) {
  return (
    <Table aria-label="Wide table" style={style}>
      <TableHeader columns={columns}>
        {column => (
          <Column id={column.id} isRowHeader={column.id === 'c0'} width={200}>
            {column.name}
          </Column>
        )}
      </TableHeader>
      <TableBody>
        <Collection items={rows}>
          {row => (
            <Row id={row.id} columns={columns}>
              {column => <Cell>{`${column.name}, row ${row.id + 1}`}</Cell>}
            </Row>
          )}
        </Collection>
        <TableLoadMoreItem onLoadMore={onLoadMore} />
      </TableBody>
    </Table>
  );
}

async function scrollRightThenDown(scroller: HTMLElement, onLoadMore: () => void) {
  scroller.scrollLeft = scroller.scrollWidth;
  // Make sure the table is scrolled by more than one container width.
  expect(scroller.scrollLeft).toBeGreaterThan(2 * scroller.clientWidth);
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  expect(onLoadMore).not.toHaveBeenCalled();

  scroller.scrollTop = scroller.scrollHeight;
  await vi.waitFor(() => expect(onLoadMore).toHaveBeenCalled(), {timeout: 2000});
}

describe('Table load more', () => {
  it('fires onLoadMore when a virtualized table is scrolled to the bottom after scrolling far to the right', async () => {
    let onLoadMore = vi.fn();
    let {container} = await render(
      <Virtualizer layout={TableLayout} layoutOptions={{rowHeight: 32, headingHeight: 32}}>
        <WideTable onLoadMore={onLoadMore} style={{width: 400, height: 300, overflow: 'auto'}} />
      </Virtualizer>
    );

    await scrollRightThenDown(container.querySelector('[role=grid]') as HTMLElement, onLoadMore);
  });

  it('fires onLoadMore when a non-virtualized table is scrolled to the bottom after scrolling far to the right', async () => {
    let onLoadMore = vi.fn();
    let {container} = await render(
      <div data-testid="scroller" style={{width: 400, height: 300, overflow: 'auto'}}>
        <WideTable onLoadMore={onLoadMore} style={{width: 2400, tableLayout: 'fixed'}} />
      </div>
    );

    await scrollRightThenDown(
      container.querySelector('[data-testid=scroller]') as HTMLElement,
      onLoadMore
    );
  });
});

function EmptyStateTable({
  items,
  parentStyle,
  style,
  emptyStateStyle = {height: 50},
  layoutOptions = {rowHeight: 32, headingHeight: 32}
}: {
  items: {id: number}[];
  parentStyle?: React.CSSProperties;
  style?: React.CSSProperties;
  emptyStateStyle?: React.CSSProperties;
  layoutOptions?: React.ComponentProps<typeof Virtualizer>['layoutOptions'];
}) {
  return (
    <div style={{width: 300, ...parentStyle}}>
      <Virtualizer layout={TableLayout} layoutOptions={layoutOptions}>
        <Table
          aria-label="Empty state table"
          style={{display: 'block', overflow: 'auto', minHeight: 0, ...style}}>
          <TableHeader>
            <Column isRowHeader>Name</Column>
          </TableHeader>
          <TableBody
            items={items}
            style={{height: '100%'}}
            renderEmptyState={() => <div style={emptyStateStyle}>No rows</div>}>
            {item => (
              <Row>
                <Cell>{`Row ${item.id}`}</Cell>
              </Row>
            )}
          </TableBody>
        </Table>
      </Virtualizer>
    </div>
  );
}

function getTableHeight(container: HTMLElement) {
  return container.querySelector('[role=grid]')!.getBoundingClientRect().height;
}

function getBodyHeight(container: HTMLElement) {
  return container.querySelectorAll('[role=rowgroup]')[1].getBoundingClientRect().height;
}

let column: React.CSSProperties = {display: 'flex', flexDirection: 'column'};

describe('Table empty state', () => {
  describe.each<[string, number, React.CSSProperties, React.CSSProperties]>([
    ['no height', 50, {}, {}],
    ['a max height', 50, {}, {maxHeight: 400}],
    ['a percentage height in a max height parent', 50, {maxHeight: 400}, {height: '100%'}],
    ['a max height flex parent', 50, {...column, maxHeight: 400}, {}],
    ['a fixed height', 268, {}, {height: 300}],
    ['a percentage height in a fixed height parent', 268, {height: 300}, {height: '100%'}],
    ['a flex rule in a fixed height parent', 268, {...column, height: 300}, {flex: 1}],
    ['a min height', 168, {}, {minHeight: 200}]
  ])('in a table with %s', (_, bodyHeight, parentStyle, style) => {
    it('sizes the body when the table mounts empty', async () => {
      let {container} = await render(
        <EmptyStateTable items={[]} parentStyle={parentStyle} style={style} />
      );

      await vi.waitFor(() => expect(getBodyHeight(container)).toBe(bodyHeight));
      expect(getTableHeight(container)).toBe(32 + bodyHeight);
    });

    it('sizes the body when the rows are removed', async () => {
      let {container, rerender} = await render(
        <EmptyStateTable items={rows} parentStyle={parentStyle} style={style} />
      );
      await vi.waitFor(() => expect(getTableHeight(container)).toBeGreaterThan(250));

      await rerender(<EmptyStateTable items={[]} parentStyle={parentStyle} style={style} />);

      await vi.waitFor(() => expect(getBodyHeight(container)).toBe(bodyHeight));
      expect(getTableHeight(container)).toBe(32 + bodyHeight);
    });
  });

  it('fills a fixed height table when the header height is measured', async () => {
    let {container} = await render(
      <EmptyStateTable
        items={[]}
        style={{height: 300}}
        layoutOptions={{estimatedRowHeight: 32, estimatedHeadingHeight: 100}}
      />
    );

    await vi.waitFor(() => {
      let table = container.querySelector('[role=grid]')!.getBoundingClientRect();
      let body = container.querySelectorAll('[role=rowgroup]')[1].getBoundingClientRect();
      expect(body.top).toBeLessThan(table.top + 100);
      expect(body.bottom).toBe(table.bottom);
    });
  });

  it('measures the empty state at the width of the table', async () => {
    let {container} = await render(
      <EmptyStateTable items={[]} emptyStateStyle={{width: '100%', aspectRatio: '2'}} />
    );

    await vi.waitFor(() => expect(getTableHeight(container)).toBe(32 + 150));
  });
});
