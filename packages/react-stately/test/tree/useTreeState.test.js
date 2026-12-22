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

import {act, fireEvent, pointerMap, render, renderHook} from '@react-spectrum/test-utils-internal';
import {composeStory} from '@storybook/react';
import {Item} from '../../src/collections/Item';
import Meta, {
  KeyboardNavigation as KeyboardNavigationStory
} from '../../stories/tree/useTreeState.stories';
import React from 'react';
import userEvent from '@testing-library/user-event';
import {useTreeState} from '../../src/tree/useTreeState';

const KeyboardNavigation = composeStory(KeyboardNavigationStory, Meta);

describe('useTreeState', () => {
  let user;
  beforeAll(() => {
    user = userEvent.setup({delay: null, pointerMap});
  });
  it('should be keyboard navigable', async () => {
    let {getAllByRole} = render(<KeyboardNavigation />);
    await user.tab();
    let items = getAllByRole('treeitem');
    expect(items.length).toBe(2);
    expect(document.activeElement).toBe(items[0]);

    // at Animals, expand
    // don't bother to check the text, what matters is where we are positionally
    fireEvent.keyDown(document.activeElement, {key: 'Enter'});
    fireEvent.keyUp(document.activeElement, {key: 'Enter'});
    items = getAllByRole('treeitem');
    expect(items.length).toBe(6);
    expect(document.activeElement).toBe(items[0]);

    // move to Aardvark
    fireEvent.keyDown(document.activeElement, {key: 'ArrowDown'});
    fireEvent.keyUp(document.activeElement, {key: 'ArrowDown'});
    expect(document.activeElement).toBe(items[1]);

    fireEvent.keyDown(document.activeElement, {key: 'ArrowDown'});
    fireEvent.keyUp(document.activeElement, {key: 'ArrowDown'});
    // at Bear now, expand again
    fireEvent.keyDown(document.activeElement, {key: 'Enter'});
    fireEvent.keyUp(document.activeElement, {key: 'Enter'});
    items = getAllByRole('treeitem');
    expect(items.length).toBe(8);
    expect(document.activeElement).toBe(items[2]);

    // move to Black Bear
    fireEvent.keyDown(document.activeElement, {key: 'ArrowDown'});
    fireEvent.keyUp(document.activeElement, {key: 'ArrowDown'});
    expect(document.activeElement).toBe(items[3]);
  });

  it('should link the selection of parents and collapsed children when nestedSelectionBehavior is "linked"', () => {
    let {result} = renderHook(() =>
      useTreeState({
        selectionMode: 'multiple',
        nestedSelectionBehavior: 'linked',
        disabledKeys: ['snake'],
        children: [
          <Item key="animals" title="Animals">
            <Item key="aardvark">Aardvark</Item>
            <Item key="bear" title="Bear">
              <Item key="black-bear">Black Bear</Item>
              <Item key="brown-bear">Brown Bear</Item>
            </Item>
            <Item key="snake">Snake</Item>
          </Item>,
          <Item key="fruits">Fruits</Item>
        ]
      })
    );

    act(() => result.current.selectionManager.toggleSelection('animals'));
    expect([...result.current.selectionManager.selectedKeys].sort()).toEqual([
      'aardvark',
      'animals',
      'bear',
      'black-bear',
      'brown-bear'
    ]);
    expect(result.current.selectionManager.isSelectAll).toBe(false);

    act(() => result.current.setExpandedKeys(new Set(['animals', 'bear'])));
    act(() => result.current.selectionManager.toggleSelection('black-bear'));
    act(() => result.current.setExpandedKeys(new Set()));
    expect([...result.current.selectionManager.selectedKeys].sort()).toEqual([
      'aardvark',
      'brown-bear'
    ]);
    expect(result.current.selectionManager.isIndeterminate('animals')).toBe(true);
    expect(result.current.selectionManager.isIndeterminate('fruits')).toBe(false);

    act(() => result.current.selectionManager.toggleSelection('animals'));
    act(() => result.current.selectionManager.toggleSelection('fruits'));
    expect(result.current.selectionManager.isIndeterminate('animals')).toBe(false);
    expect(result.current.selectionManager.isSelectAll).toBe(true);
  });
});
