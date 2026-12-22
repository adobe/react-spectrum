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

import {act, pointerMap, render} from '@react-spectrum/test-utils-internal';
import {Grid} from '../../stories/grid/example';
import {Item} from 'react-stately/Item';
import React from 'react';
import {Switch} from '@adobe/react-spectrum/Switch';
import userEvent from '@testing-library/user-event';

function renderGrid(props = {}) {
  return render(
    <Grid {...props}>
      <Item textValue="Item 1">
        <Switch aria-label="Switch 1" />
        <Switch aria-label="Switch 2" />
      </Item>
      <Item textValue="Item 2">
        <Switch aria-label="Switch 3" />
        <Switch aria-label="Switch 4" />
        <Switch aria-label="Switch 5" />
      </Item>
      <Item textValue="Item 3">
        <Switch aria-label="Switch 6" />
        <Switch aria-label="Switch 7" />
      </Item>
    </Grid>
  );
}

describe('useGrid', () => {
  let user;

  beforeAll(() => {
    user = userEvent.setup({delay: null, pointerMap});
    jest.useFakeTimers();
  });
  afterEach(() => {
    // run out notifications
    act(() => {
      jest.runAllTimers();
    });
  });
  it('gridFocusMode = row, cellFocusMode = cell', async () => {
    let tree = renderGrid({gridFocusMode: 'row', cellFocusMode: 'cell'});

    await user.tab();
    expect(document.activeElement).toBe(tree.getAllByRole('row')[0]);

    await user.keyboard('[ArrowRight]');
    expect(document.activeElement).toBe(tree.getAllByRole('gridcell')[0]);

    await user.keyboard('[ArrowRight]');
    expect(document.activeElement).toBe(tree.getAllByRole('switch')[0]);

    await user.keyboard('[ArrowRight]');
    expect(document.activeElement).toBe(tree.getAllByRole('switch')[1]);

    await user.keyboard('[ArrowRight]');
    expect(document.activeElement).toBe(tree.getAllByRole('row')[0]);

    await user.keyboard('[ArrowLeft]');
    expect(document.activeElement).toBe(tree.getAllByRole('gridcell')[0]);

    act(() => tree.getAllByRole('switch')[1].focus());

    await user.keyboard('[ArrowLeft]');
    expect(document.activeElement).toBe(tree.getAllByRole('switch')[0]);

    await user.keyboard('[ArrowLeft]');
    expect(document.activeElement).toBe(tree.getAllByRole('gridcell')[0]);

    await user.keyboard('[ArrowLeft]');
    expect(document.activeElement).toBe(tree.getAllByRole('row')[0]);
  });

  it('gridFocusMode = row, cellFocusMode = child', async () => {
    let tree = renderGrid({gridFocusMode: 'row', cellFocusMode: 'child'});

    await user.tab();
    expect(document.activeElement).toBe(tree.getAllByRole('row')[0]);

    await user.keyboard('[ArrowRight]');
    expect(document.activeElement).toBe(tree.getAllByRole('switch')[0]);

    await user.keyboard('[ArrowRight]');
    expect(document.activeElement).toBe(tree.getAllByRole('switch')[1]);

    await user.keyboard('[ArrowRight]');
    expect(document.activeElement).toBe(tree.getAllByRole('row')[0]);

    await user.keyboard('[ArrowLeft]');
    expect(document.activeElement).toBe(tree.getAllByRole('switch')[1]);

    await user.keyboard('[ArrowLeft]');
    expect(document.activeElement).toBe(tree.getAllByRole('switch')[0]);

    await user.keyboard('[ArrowLeft]');
    expect(document.activeElement).toBe(tree.getAllByRole('row')[0]);

    await user.keyboard('[ArrowLeft]');
    expect(document.activeElement).toBe(tree.getAllByRole('switch')[1]);
  });

  it('gridFocusMode = cell, cellFocusMode = child', async () => {
    let tree = renderGrid({gridFocusMode: 'cell', cellFocusMode: 'child'});

    await user.tab();
    expect(document.activeElement).toBe(tree.getAllByRole('switch')[0]);

    await user.keyboard('[ArrowRight]');
    expect(document.activeElement).toBe(tree.getAllByRole('switch')[1]);

    await user.keyboard('[ArrowRight]');
    expect(document.activeElement).toBe(tree.getAllByRole('switch')[0]);

    await user.keyboard('[ArrowLeft]');
    expect(document.activeElement).toBe(tree.getAllByRole('switch')[1]);

    await user.keyboard('[ArrowLeft]');
    expect(document.activeElement).toBe(tree.getAllByRole('switch')[0]);

    await user.keyboard('[ArrowLeft]');
    expect(document.activeElement).toBe(tree.getAllByRole('switch')[1]);
  });

  it('gridFocusMode = cell, cellFocusMode = cell', async () => {
    let tree = renderGrid({gridFocusMode: 'cell', cellFocusMode: 'cell'});

    await user.tab();
    expect(document.activeElement).toBe(tree.getAllByRole('gridcell')[0]);

    await user.keyboard('[ArrowRight]');
    expect(document.activeElement).toBe(tree.getAllByRole('switch')[0]);

    await user.keyboard('[ArrowRight]');
    expect(document.activeElement).toBe(tree.getAllByRole('switch')[1]);

    await user.keyboard('[ArrowRight]');
    expect(document.activeElement).toBe(tree.getAllByRole('gridcell')[0]);

    await user.keyboard('[ArrowLeft]');
    expect(document.activeElement).toBe(tree.getAllByRole('switch')[1]);

    await user.keyboard('[ArrowLeft]');
    expect(document.activeElement).toBe(tree.getAllByRole('switch')[0]);

    await user.keyboard('[ArrowLeft]');
    expect(document.activeElement).toBe(tree.getAllByRole('gridcell')[0]);
  });

  it('should restore focus to the child that was last focused within a cell, not the first child', async () => {
    let tree = renderGrid({gridFocusMode: 'cell', cellFocusMode: 'child'});
    let switches = tree.getAllByRole('switch');
    let cells = tree.getAllByRole('gridcell');

    await user.tab();
    expect(document.activeElement).toBe(switches[0]);

    await user.keyboard('[ArrowRight]');
    expect(document.activeElement).toBe(switches[1]);

    act(() => {
      cells[0].focus();
    });
    act(() => {
      jest.runAllTimers();
    });

    expect(document.activeElement).toBe(switches[1]);
  });

  it('should cycle through matching rows on repeated character typeahead in row focus mode', async () => {
    let tree = renderGrid({gridFocusMode: 'row', cellFocusMode: 'cell'});
    let rows = tree.getAllByRole('row');

    await user.tab();
    expect(document.activeElement).toBe(rows[0]);

    await user.keyboard('i');
    expect(document.activeElement).toBe(rows[1]);

    await user.keyboard('i');
    expect(document.activeElement).toBe(rows[2]);

    await user.keyboard('i');
    expect(document.activeElement).toBe(rows[0]);
  });

  it('should cycle through matching rows on repeated character typeahead in cell focus mode', async () => {
    let tree = renderGrid({gridFocusMode: 'cell', cellFocusMode: 'cell'});
    let cells = tree.getAllByRole('gridcell');

    await user.tab();
    expect(document.activeElement).toBe(cells[0]);

    await user.keyboard('i');
    expect(document.activeElement).toBe(cells[1]);

    await user.keyboard('i');
    expect(document.activeElement).toBe(cells[2]);

    // Wrap around from the last row back to the first row's cell.
    await user.keyboard('i');
    expect(document.activeElement).toBe(cells[0]);
  });
});
