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

import {ListCollection} from '../../src/list/ListCollection';
import {SelectionManager} from '../../src/selection/SelectionManager';

function createManager(selectedKeys, disabledKeys = new Set()) {
  let nodes = ['first', 'middle', 'last'].map((key, index) => ({
    key,
    index,
    type: 'item',
    parentKey: null,
    props: {},
    hasChildNodes: false,
    childNodes: []
  }));
  let collection = new ListCollection(nodes);
  let state = {
    selectionMode: 'multiple',
    selectionBehavior: 'toggle',
    disallowEmptySelection: false,
    selectedKeys,
    disabledKeys,
    disabledBehavior: 'all',
    isFocused: false,
    focusedKey: null,
    childFocusStrategy: null,
    setSelectionBehavior() {},
    setFocused() {},
    setFocusedKey() {},
    setSelectedKeys() {}
  };
  return new SelectionManager(collection, state);
}

describe('SelectionManager', () => {
  it('returns collection boundaries when all items are selected', () => {
    let manager = createManager('all');

    expect(manager.firstSelectedKey).toBe('first');
    expect(manager.lastSelectedKey).toBe('last');
  });

  it('skips disabled items when all items are selected', () => {
    let manager = createManager('all', new Set(['first', 'last']));

    expect(manager.firstSelectedKey).toBe('middle');
    expect(manager.lastSelectedKey).toBe('middle');
  });

  it('preserves collection order for explicit selections', () => {
    let manager = createManager(new Set(['last', 'first']));

    expect(manager.firstSelectedKey).toBe('first');
    expect(manager.lastSelectedKey).toBe('last');
  });
});
