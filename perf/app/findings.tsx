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

import {ariaHideOutside} from 'react-aria/private/overlays/ariaHideOutside';
import {buildHeaderRows} from 'react-stately/private/table/TableCollection';
import {Button, Label, TextArea, TextField} from 'react-aria-components';
import {Node as CollectionNode, Key} from '@react-types/shared';
import {DateFormatter} from '@internationalized/date';
import {GridCollection, GridNode, GridRow} from 'react-stately/private/grid/GridCollection';
import {ListCollection} from 'react-stately/private/list/ListCollection';
import {ListDropTargetDelegate} from 'react-aria/ListDropTargetDelegate';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {useListData} from 'react-stately/useListData';
import {useTreeData} from 'react-stately/useTreeData';

// Benchmark counters intentionally use refs so instrumentation does not add render work.
// oxlint-disable react/react-compiler, rsp-rules/pure-render

interface FindingItem {
  id: string;
  name: string;
}

function Counter({name, value}: {name: string; value: number}) {
  return <output data-bench-counter={name}>{value}</output>;
}

function findingItems(size: number): FindingItem[] {
  return Array.from({length: size}, (_, i) => ({id: `item-${i}`, name: `Item ${i}`}));
}

export function ListMoveFinding({size}: {size: number}) {
  let source = useMemo(() => findingItems(size), [size]);
  let getKeyCalls = useRef(0);
  let list = useListData({
    initialItems: source,
    getKey(item) {
      getKeyCalls.current++;
      return item.id;
    }
  });
  let [result, setResult] = useState('idle');

  let move = (fraction: number) => {
    getKeyCalls.current = 0;
    let count = Math.max(1, Math.floor(size * fraction));
    list.moveBefore(
      `item-${size - 1}`,
      Array.from({length: count}, (_, i) => `item-${i}`)
    );
    setResult(`moved-${count}`);
  };

  return (
    <>
      <Button id="list-move-one" onPress={() => move(1 / size)}>
        Move one
      </Button>
      <Button id="list-move-tenth" onPress={() => move(0.1)}>
        Move ten percent
      </Button>
      <Button id="list-move-half" onPress={() => move(0.5)}>
        Move half
      </Button>
      <output id="finding-result" data-done={result !== 'idle' || undefined}>
        {result}
      </output>
      <output id="finding-size">{list.items.length}</output>
      <Counter name="getKeyCalls" value={getKeyCalls.current} />
    </>
  );
}

export function TreeMutationFinding({size}: {size: number}) {
  let source = useMemo(() => findingItems(size), [size]);
  let tree = useTreeData({initialItems: source});
  let [result, setResult] = useState('idle');
  let count = Math.max(1, Math.floor(size * 0.1));
  let keys = useMemo(() => Array.from({length: count}, (_, i) => `item-${i}`), [count]);

  return (
    <>
      <Button
        id="tree-remove-tenth"
        onPress={() => {
          tree.remove(...keys);
          setResult(`removed-${count}`);
        }}>
        Remove ten percent
      </Button>
      <Button
        id="tree-move-tenth"
        onPress={() => {
          tree.moveBefore(`item-${size - 1}`, keys);
          setResult(`moved-${count}`);
        }}>
        Move ten percent
      </Button>
      <output id="finding-result" data-done={result !== 'idle' || undefined}>
        {result}
      </output>
      <output id="finding-size">{tree.items.length}</output>
    </>
  );
}

function gridRows(size: number): GridRow<unknown>[] {
  return Array.from({length: size}, (_, i) => ({
    type: 'item',
    key: `item-${i}`,
    index: i,
    level: 0,
    value: null,
    rendered: null,
    textValue: `Item ${i}`,
    hasChildNodes: false,
    childNodes: []
  }));
}

export function GridAccessorFinding({size}: {size: number}) {
  let touched = useRef(0);
  let collection = useMemo(() => {
    let value = new GridCollection({columnCount: 0, items: gridRows(size)});
    let rows = value.rows;
    value.rows = new Proxy(rows, {
      get(target, property, receiver) {
        if (property === Symbol.iterator) {
          return function* () {
            for (let row of target) {
              touched.current++;
              yield row;
            }
          };
        }
        return Reflect.get(target, property, receiver);
      }
    });
    return value;
  }, [size]);
  let [result, setResult] = useState('idle');

  let run = () => {
    touched.current = 0;
    let checksum = 0;
    for (let i = 0; i < 100; i++) {
      checksum += collection.size;
      checksum += collection.getFirstKey() == null ? 0 : 1;
      checksum += collection.getLastKey() == null ? 0 : 1;
    }
    setResult(`checked-${checksum}`);
  };

  return (
    <>
      <Button id="grid-accessors" onPress={run}>
        Read collection accessors
      </Button>
      <output id="finding-result" data-done={result !== 'idle' || undefined}>
        {result}
      </output>
      <Counter name="rowIterations" value={touched.current} />
    </>
  );
}

function headerColumns(size: number, reads: {current: number}) {
  let columns: GridNode<unknown>[] = [];
  let map = new Map<Key, GridNode<unknown>>();
  for (let i = 0; i < size; i++) {
    let column: GridNode<unknown> = {
      type: 'column',
      key: `column-${i}`,
      index: i,
      level: 0,
      value: null,
      rendered: null,
      textValue: `Column ${i}`,
      hasChildNodes: false,
      childNodes: [],
      parentKey: null
    };
    Object.defineProperty(column, 'colSpan', {
      configurable: true,
      get() {
        reads.current++;
        return 1;
      },
      set() {}
    });
    columns.push(column);
    map.set(column.key, column);
  }
  return {columns, map};
}

export function TableHeaderFinding({size}: {size: number}) {
  let reads = useRef(0);
  let input = useMemo(() => headerColumns(size, reads), [size]);
  let [result, setResult] = useState('idle');
  return (
    <>
      <Button
        id="table-headers"
        onPress={() => {
          reads.current = 0;
          let rows = buildHeaderRows(input.map, input.columns);
          setResult(`rows-${rows.length}`);
        }}>
        Build table headers
      </Button>
      <output id="finding-result" data-done={result !== 'idle' || undefined}>
        {result}
      </output>
      <Counter name="colSpanReads" value={reads.current} />
    </>
  );
}

export function AriaHideFinding({size}: {size: number}) {
  let rootRef = useRef<HTMLDivElement>(null);
  let restore = useRef<(() => void) | null>(null);
  let [containsCalls, setContainsCalls] = useState(0);
  let [result, setResult] = useState('idle');
  let targetEvery = Math.max(1, Math.floor(size / Math.max(1, Math.floor(Math.sqrt(size)))));

  useEffect(() => () => restore.current?.(), []);

  let run = () => {
    let root = rootRef.current!;
    let targets = [...root.querySelectorAll('[data-visible-target]')];
    let calls = 0;
    let original = Node.prototype.contains;
    Node.prototype.contains = function (other: Node | null) {
      calls++;
      return original.call(this, other);
    };
    try {
      restore.current = ariaHideOutside(targets, {root});
    } finally {
      Node.prototype.contains = original;
    }
    setContainsCalls(calls);
    setResult(`hidden-${root.querySelectorAll('[aria-hidden="true"]').length}`);
  };

  return (
    <>
      <Button id="aria-hide" onPress={run}>
        Hide outside targets
      </Button>
      <output id="finding-result" data-done={result !== 'idle' || undefined}>
        {result}
      </output>
      <Counter name="containsCalls" value={containsCalls} />
      <div ref={rootRef} className="finding-dom">
        {Array.from({length: size}, (_, i) => (
          <div key={i} data-visible-target={i % targetEvery === 0 || undefined}>
            Node {i}
          </div>
        ))}
      </div>
    </>
  );
}

function listNodes(size: number): CollectionNode<unknown>[] {
  return Array.from({length: size}, (_, i) => ({
    type: 'item',
    key: `item-${i}`,
    index: i,
    level: 0,
    value: null,
    rendered: `Item ${i}`,
    textValue: `Item ${i}`,
    hasChildNodes: false,
    childNodes: []
  }));
}

export function DropLookupFinding({size}: {size: number}) {
  let containerRef = useRef<HTMLDivElement>(null);
  let collectionIterations = useRef(0);
  let nodes = useMemo(() => listNodes(size), [size]);
  let collection = useMemo(() => {
    let iterable = {
      *[Symbol.iterator]() {
        for (let node of nodes) {
          collectionIterations.current++;
          yield node;
        }
      }
    };
    return new ListCollection(iterable);
  }, [nodes]);
  let [rectReads, setRectReads] = useState(0);
  let [result, setResult] = useState('idle');

  let run = () => {
    collectionIterations.current = 0;
    let reads = 0;
    let original = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      reads++;
      return original.call(this);
    };
    let target;
    try {
      let delegate = new ListDropTargetDelegate(collection, containerRef, {});
      for (let i = 0; i < 10; i++) {
        target = delegate.getDropTargetFromPoint(1, 1 + i, () => true);
      }
    } finally {
      Element.prototype.getBoundingClientRect = original;
    }
    setRectReads(reads);
    setResult(target?.type === 'item' ? String(target.key) : (target?.type ?? 'none'));
  };

  return (
    <>
      <Button id="drop-lookup" onPress={run}>
        Find drop targets
      </Button>
      <output id="finding-result" data-done={result !== 'idle' || undefined}>
        {result}
      </output>
      <Counter name="collectionIterations" value={collectionIterations.current} />
      <Counter name="rectReads" value={rectReads} />
      <div ref={containerRef} className="finding-drop-list">
        {nodes.map(node => (
          <div key={node.key} data-key={node.key}>
            Item {node.index}
          </div>
        ))}
      </div>
    </>
  );
}

let intlRun = 0;
export function IntlCacheFinding({size}: {size: number}) {
  let [result, setResult] = useState('idle');
  let run = () => {
    let checksum = 0;
    let runId = intlRun++;
    for (let i = 0; i < size; i++) {
      let locale = `en-US-x-${runId.toString(36)}-${i.toString(36)}`;
      checksum += new DateFormatter(locale, {dateStyle: 'medium'}).format(new Date(0)).length;
    }
    setResult(`formatted-${size}-${checksum}`);
  };
  return (
    <>
      <Button id="intl-cache" onPress={run}>
        Create unique formatters
      </Button>
      <output id="finding-result" data-done={result !== 'idle' || undefined}>
        {result}
      </output>
      <Counter name="formattersCreated" value={result === 'idle' ? 0 : size} />
    </>
  );
}

export function TextAreaFinding({size}: {size: number}) {
  let initial = useMemo(() => 'a'.repeat(size), [size]);
  let [value, setValue] = useState(initial);
  return (
    <>
      <TextField value={value} onChange={setValue}>
        <Label>Large text value</Label>
        <TextArea id="finding-textarea" />
      </TextField>
      <output id="finding-result">length-{value.length}</output>
    </>
  );
}
