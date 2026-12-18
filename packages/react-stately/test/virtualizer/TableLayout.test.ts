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

import {Key} from '@react-types/shared';
import {Rect} from '../../src/virtualizer/Rect';
import {Size} from '../../src/virtualizer/Size';
import {TableLayout} from '../../src/layout/TableLayout';

const WIDTH = 400;

function createTableCollection(rowCount: number) {
  let node = (type: string, key: Key, index: number, parentKey: Key | null) => ({
    type,
    key,
    index,
    parentKey,
    level: 0,
    hasChildNodes: false,
    childNodes: [],
    props: {}
  });

  let column = node('column', 'column', 0, 'headerrow');
  let headerRow = node('headerrow', 'headerrow', 0, 'head');
  let head = node('tableheader', 'head', 0, null);
  let body = node('tablebody', 'body', 1, null);
  let rows = Array.from({length: rowCount}, (_, i) => node('item', `row-${i}`, i, 'body'));
  let cells = rows.map(row => node('cell', `cell-${row.index}`, 0, row.key));

  let children = new Map<Key, any[]>([
    ['head', [headerRow]],
    ['headerrow', [column]],
    ['body', rows],
    ...rows.map((row, i) => [row.key, [cells[i]]] as [Key, any[]])
  ]);
  let nodes = new Map<Key, any>(
    [head, headerRow, column, body, ...rows, ...cells].map(n => [n.key, n])
  );

  return {
    size: rowCount,
    columns: [column],
    headerRows: [headerRow],
    rowHeaderColumnKeys: new Set<Key>(['column']),
    head,
    body,
    getItem: (key: Key) => nodes.get(key) ?? null,
    getChildren: (key: Key) => children.get(key) ?? [],
    getKeys: () => nodes.keys(),
    [Symbol.iterator]: () => [head, body][Symbol.iterator]()
  } as any;
}

describe('TableLayout', () => {
  it('includes a row that is only visible at the bottom edge of the rect', () => {
    let rowCount = 30;
    let measuredRowHeight = 90;
    let collection = createTableCollection(rowCount);
    let layout = new TableLayout<any>();
    let layoutOptions = {
      estimatedRowHeight: 48,
      headingHeight: 32,
      columnWidths: new Map<Key, number>([['column', WIDTH]])
    };

    (layout as any).virtualizer = {
      collection,
      visibleRect: new Rect(0, 0, WIDTH, 5000),
      size: new Size(WIDTH, 5000),
      contentSize: new Size(WIDTH, 5000),
      persistedKeys: new Set(),
      isPersistedKey: () => false
    };

    layout.update({layoutOptions, sizeChanged: true});
    for (let i = 0; i < rowCount; i++) {
      layout.updateItemSize(`cell-${i}`, new Size(WIDTH, measuredRowHeight));
      layout.updateItemSize(`row-${i}`, new Size(WIDTH, measuredRowHeight));
    }
    layout.update({layoutOptions, itemSizeChanged: true});

    // Rows are 90px tall below a 32px header, so row 17 spans 1562-1652.
    expect(layout.getLayoutInfo('row-17')!.rect.y).toBe(1562);

    // The rect ends at 1573, 11px into row 17.
    let keys = layout.getVisibleLayoutInfos(new Rect(0, 1045, WIDTH, 528)).map(info => info.key);
    expect(keys).toContain('row-16');
    expect(keys).toContain('row-17');
  });
});
