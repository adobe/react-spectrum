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

import {
  act,
  fireEvent,
  pointerMap,
  render,
  waitFor,
  within
} from '@react-spectrum/test-utils-internal';
import {DataTransfer, DragEvent} from './mocks';
import {Draggable} from './examples';
import {DroppableGridExample} from '../../stories/dnd/DroppableGrid';
import {GridCollection, useGridState} from 'react-stately/useGridState';
import {GridKeyboardDelegate} from '../../src/grid/GridKeyboardDelegate';
import {mergeProps} from '../../src/utils/mergeProps';
import React from 'react';
import {useButton} from '../../src/button/useButton';
import {useDrag} from '../../src/dnd/useDrag';
import {useDroppableCollection} from '../../src/dnd/useDroppableCollection';
import {useDroppableCollectionState} from 'react-stately/useDroppableCollectionState';
import {useDroppableItem} from '../../src/dnd/useDroppableItem';
import {useGrid} from '../../src/grid/useGrid';
import {useGridCell} from '../../src/grid/useGridCell';
import {useGridRow} from '../../src/grid/useGridRow';
import userEvent from '@testing-library/user-event';

describe('useDroppableCollection', () => {
  let user;
  beforeAll(() => {
    user = userEvent.setup({delay: null, pointerMap});
  });

  beforeEach(() => {
    jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
      let y = 0;
      let height = 50;
      let el = this;
      if (el.getAttribute('role') === 'gridcell') {
        el = this.closest('[role="row"]');
      }

      if (el.getAttribute('role') === 'row') {
        y = [...el.parentElement.children].filter(c => c === el || c.dataset.key).indexOf(el) * 50;
      }

      if (el.getAttribute('role') === 'grid') {
        height = 150;
      }

      return {
        left: 0,
        right: 100,
        top: y,
        bottom: y + height,
        x: 0,
        y,
        width: 100,
        height
      };
    });

    jest.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function () {
      return this.getBoundingClientRect().top;
    });

    jest.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function () {
      return this.getBoundingClientRect().height;
    });

    jest.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function () {
      if (this.getAttribute('role') === 'grid') {
        return 50 * this.querySelectorAll('[role="gridcell"][data-key]').length;
      }
      return this.getBoundingClientRect().height;
    });

    jest.useFakeTimers();
  });

  afterEach(() => {
    act(() => jest.runAllTimers());
  });

  describe('native drag and drop', () => {
    afterEach(() => {
      // Cancel auto scroll
      fireEvent(document.querySelector('[role="grid"]'), new DragEvent('dragleave', {}));
    });

    it('should perform basic drag and drop', async () => {
      let onDropEnter = jest.fn();
      let onDragExit = jest.fn();
      let onDrop = jest.fn();
      let tree = render(
        <>
          <Draggable />
          <DroppableGridExample onDropEnter={onDropEnter} onDropExit={onDragExit} onDrop={onDrop} />
        </>
      );

      let draggable = tree.getByText('Drag me');
      let grid = tree.getByRole('grid');
      let cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(3);

      let dataTransfer = new DataTransfer();
      fireEvent(draggable, new DragEvent('dragstart', {dataTransfer, clientX: 0, clientY: 0}));
      act(() => jest.runAllTimers());
      expect(draggable).toHaveAttribute('data-dragging', 'true');

      fireEvent(cells[0], new DragEvent('dragenter', {dataTransfer, clientX: 1, clientY: 1}));
      expect(onDropEnter).toHaveBeenCalledTimes(1);
      expect(onDropEnter).toHaveBeenLastCalledWith({
        type: 'dropenter',
        x: 0,
        y: 0,
        target: {type: 'item', key: '1', dropPosition: 'before'}
      });

      let allCells = within(grid).getAllByRole('gridcell', {hidden: true});
      expect(allCells).toHaveLength(4);
      let dropIndicator = within(allCells[0]).getByRole('button', {hidden: true});
      expect(dropIndicator).toHaveAttribute('aria-roledescription', 'drop indicator');

      fireEvent(cells[0], new DragEvent('dragover', {dataTransfer, clientX: 1, clientY: 20}));
      expect(onDragExit).toHaveBeenCalledTimes(1);
      expect(onDragExit).toHaveBeenLastCalledWith({
        type: 'dropexit',
        x: 0,
        y: 0,
        target: {type: 'item', key: '1', dropPosition: 'before'}
      });

      expect(onDropEnter).toHaveBeenCalledTimes(2);
      expect(onDropEnter).toHaveBeenLastCalledWith({
        type: 'dropenter',
        x: 0,
        y: 0,
        target: {type: 'item', key: '1', dropPosition: 'on'}
      });

      allCells = within(grid).getAllByRole('gridcell', {hidden: true});
      expect(allCells).toHaveLength(3);

      fireEvent(cells[0], new DragEvent('dragover', {dataTransfer, clientX: 1, clientY: 55}));
      expect(onDragExit).toHaveBeenCalledTimes(2);
      expect(onDragExit).toHaveBeenLastCalledWith({
        type: 'dropexit',
        x: 0,
        y: 0,
        target: {type: 'item', key: '1', dropPosition: 'on'}
      });

      expect(onDropEnter).toHaveBeenCalledTimes(3);
      expect(onDropEnter).toHaveBeenLastCalledWith({
        type: 'dropenter',
        x: 0,
        y: 0,
        target: {type: 'item', key: '2', dropPosition: 'before'}
      });

      allCells = within(grid).getAllByRole('gridcell', {hidden: true});
      expect(allCells).toHaveLength(4);
      dropIndicator = within(allCells[1]).getByRole('button', {hidden: true});
      expect(dropIndicator).toHaveAttribute('aria-roledescription', 'drop indicator');

      fireEvent(cells[1], new DragEvent('dragover', {dataTransfer, clientX: 1, clientY: 80}));
      expect(onDragExit).toHaveBeenCalledTimes(3);
      expect(onDragExit).toHaveBeenLastCalledWith({
        type: 'dropexit',
        x: 0,
        y: 0,
        target: {type: 'item', key: '2', dropPosition: 'before'}
      });

      expect(onDropEnter).toHaveBeenCalledTimes(4);
      expect(onDropEnter).toHaveBeenLastCalledWith({
        type: 'dropenter',
        x: 0,
        y: 0,
        target: {type: 'item', key: '2', dropPosition: 'after'}
      });

      allCells = within(grid).getAllByRole('gridcell', {hidden: true});
      expect(allCells).toHaveLength(4);
      dropIndicator = within(allCells[2]).getByRole('button', {hidden: true});
      expect(dropIndicator).toHaveAttribute('aria-roledescription', 'drop indicator');

      fireEvent(cells[2], new DragEvent('drop', {dataTransfer, clientX: 2, clientY: 2}));
      act(() => jest.advanceTimersByTime(1));
      expect(onDrop).toHaveBeenCalledTimes(1);
      expect(onDrop).toHaveBeenCalledWith({
        type: 'drop',
        x: 2,
        y: 2,
        target: {type: 'item', key: '2', dropPosition: 'after'},
        dropOperation: 'move',
        items: [
          {
            kind: 'text',
            types: new Set(['text/plain']),
            getText: expect.any(Function)
          }
        ]
      });

      await waitFor(() => expect(within(grid).getAllByRole('gridcell')).toHaveLength(4), {
        interval: 10
      });
      cells = within(grid).getAllByRole('gridcell');
      expect(cells.map(cell => cell.textContent)).toEqual(['One', 'Two', 'hello world', 'Three']);

      expect(await onDrop.mock.calls[0][0].items[0].getText('text/plain')).toBe('hello world');

      act(() => jest.advanceTimersByTime(50));
      expect(document.activeElement).toBe(cells[2]);
      expect(cells[2].parentElement).toHaveAttribute('aria-selected', 'true');
    });

    it('should auto scroll when near the bottom', () => {
      let onDropEnter = jest.fn();
      let onDragExit = jest.fn();
      let onDrop = jest.fn();
      let items = [];
      for (let i = 0; i < 6; i++) {
        items.push({id: '' + i, type: 'item', text: `Item ${i}`});
      }
      let tree = render(
        <>
          <Draggable />
          <DroppableGridExample
            style={{overflowY: 'scroll'}}
            items={items}
            onDropEnter={onDropEnter}
            onDropExit={onDragExit}
            onDrop={onDrop}
          />
        </>
      );

      let draggable = tree.getByText('Drag me');
      let grid = tree.getByRole('grid');
      let cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(6);

      using scrollTop = jest.spyOn(grid, 'scrollTop', 'set');

      let dataTransfer = new DataTransfer();
      fireEvent(draggable, new DragEvent('dragstart', {dataTransfer, clientX: 0, clientY: 0}));
      act(() => jest.advanceTimersByTime(50));
      expect(draggable).toHaveAttribute('data-dragging', 'true');

      fireEvent(cells[0], new DragEvent('dragenter', {dataTransfer, clientX: 30, clientY: 30}));
      act(() => jest.advanceTimersByTime(50));
      expect(scrollTop).not.toHaveBeenCalled();

      fireEvent(cells[2], new DragEvent('dragover', {dataTransfer, clientX: 30, clientY: 100}));
      act(() => jest.advanceTimersByTime(50));
      expect(scrollTop).not.toHaveBeenCalled();

      fireEvent(cells[4], new DragEvent('dragover', {dataTransfer, clientX: 30, clientY: 135}));
      act(() => jest.advanceTimersByTime(50));
      expect(scrollTop).toHaveBeenCalled();
      scrollTop.mockReset();
      act(() => jest.advanceTimersByTime(50));
      expect(scrollTop).toHaveBeenCalled();
      jest.clearAllTimers();

      fireEvent(cells[2], new DragEvent('dragover', {dataTransfer, clientX: 30, clientY: 100}));
      act(() => jest.advanceTimersByTime(50));
      scrollTop.mockReset();

      fireEvent(cells[2], new DragEvent('dragover', {dataTransfer, clientX: 30, clientY: 15}));
      act(() => jest.advanceTimersByTime(50));
      expect(scrollTop).toHaveBeenCalled();
      scrollTop.mockReset();
      jest.clearAllTimers();

      fireEvent(cells[2], new DragEvent('dragover', {dataTransfer, clientX: 30, clientY: 30}));
      act(() => jest.advanceTimersByTime(50));
      expect(scrollTop).not.toHaveBeenCalled();
    });

    it('supports dropping on an item', async () => {
      let onDropEnter = jest.fn();
      let onDragExit = jest.fn();
      let onDrop = jest.fn();
      let tree = render(
        <>
          <Draggable />
          <DroppableGridExample onDropEnter={onDropEnter} onDropExit={onDragExit} onDrop={onDrop} />
        </>
      );

      let draggable = tree.getByText('Drag me');
      let grid = tree.getByRole('grid');
      let cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(3);

      let dataTransfer = new DataTransfer();
      fireEvent(draggable, new DragEvent('dragstart', {dataTransfer, clientX: 0, clientY: 0}));
      act(() => jest.runAllTimers());
      expect(draggable).toHaveAttribute('data-dragging', 'true');

      fireEvent(cells[0], new DragEvent('dragenter', {dataTransfer, clientX: 1, clientY: 20}));
      expect(onDropEnter).toHaveBeenCalledTimes(1);
      expect(onDropEnter).toHaveBeenLastCalledWith({
        type: 'dropenter',
        x: 0,
        y: 0,
        target: {type: 'item', key: '1', dropPosition: 'on'}
      });

      expect(dataTransfer.dropEffect).toBe('copy');

      fireEvent(cells[0], new DragEvent('drop', {dataTransfer, clientX: 2, clientY: 2}));
      act(() => jest.advanceTimersByTime(1));
      expect(onDrop).toHaveBeenCalledTimes(1);
      expect(onDrop).toHaveBeenCalledWith({
        type: 'drop',
        x: 2,
        y: 2,
        target: {type: 'item', key: '1', dropPosition: 'on'},
        dropOperation: 'copy',
        items: [
          {
            kind: 'text',
            types: new Set(['text/plain']),
            getText: expect.any(Function)
          }
        ]
      });

      await waitFor(() => expect(within(grid).getAllByRole('gridcell')).toHaveLength(3), {
        interval: 10
      });
      cells = within(grid).getAllByRole('gridcell');
      expect(cells.map(cell => cell.textContent)).toEqual(['One', 'Two', 'Three']);

      act(() => jest.advanceTimersByTime(50));
      expect(document.activeElement).toBe(cells[0]);
      expect(cells[0].parentElement).not.toHaveAttribute('aria-selected', 'true');
    });
  });

  describe('keyboard', () => {
    let pressKey = async key => {
      await user.keyboard(`[${key}]`);
    };

    afterEach(async () => {
      await user.keyboard('[Escape]');
    });

    it('should perform basic drag and drop', async () => {
      let onDrop = jest.fn();
      let tree = render(
        <>
          <Draggable />
          <DroppableGridExample onDrop={onDrop} />
        </>
      );

      let draggable = tree.getByText('Drag me');
      let grid = tree.getByRole('grid');
      let cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(3);

      await user.tab();
      expect(document.activeElement).toBe(draggable);

      await pressKey('Enter');
      act(() => jest.runAllTimers());

      cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(7);

      expect(document.activeElement).toBe(within(cells[0]).getByRole('button'));

      await pressKey('ArrowDown');
      expect(document.activeElement).toBe(within(cells[1]).getByRole('button'));

      await pressKey('ArrowDown');
      expect(document.activeElement).toBe(within(cells[2]).getByRole('button'));

      await pressKey('ArrowDown');
      expect(document.activeElement).toBe(within(cells[3]).getByRole('button'));

      await pressKey('Enter');
      expect(onDrop).toHaveBeenCalledTimes(1);
      expect(onDrop).toHaveBeenCalledWith({
        type: 'drop',
        x: 50,
        y: 75,
        target: {type: 'item', key: '2', dropPosition: 'before'},
        dropOperation: 'move',
        items: [
          {
            kind: 'text',
            types: new Set(['text/plain']),
            getText: expect.any(Function)
          }
        ]
      });

      await waitFor(() => expect(within(grid).getAllByRole('gridcell')).toHaveLength(4), {
        interval: 10
      });
      cells = within(grid).getAllByRole('gridcell');
      expect(cells.map(cell => cell.textContent)).toEqual(['One', 'hello world', 'Two', 'Three']);

      expect(await onDrop.mock.calls[0][0].items[0].getText('text/plain')).toBe('hello world');

      act(() => jest.advanceTimersByTime(50));
      expect(document.activeElement).toBe(cells[1]);
      expect(cells[1].parentElement).toHaveAttribute('aria-selected', 'true');
    });

    it('should support arrow key navigation', async () => {
      let onDropEnter = jest.fn();
      let onDragExit = jest.fn();
      let tree = render(
        <>
          <Draggable />
          <DroppableGridExample onDropEnter={onDropEnter} onDropExit={onDragExit} />
        </>
      );

      let draggable = tree.getByText('Drag me');
      let grid = tree.getByRole('grid');
      let cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(3);

      await user.tab();
      expect(document.activeElement).toBe(draggable);

      await pressKey('Enter');
      act(() => jest.runAllTimers());

      cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(7);

      let targets = [
        {type: 'root'},
        {type: 'item', key: '1', dropPosition: 'before'},
        {type: 'item', key: '1', dropPosition: 'on'},
        {type: 'item', key: '2', dropPosition: 'before'},
        {type: 'item', key: '3', dropPosition: 'before'},
        {type: 'item', key: '3', dropPosition: 'on'},
        {type: 'item', key: '3', dropPosition: 'after'}
      ];

      for (let i = 0; i < cells.length; i++) {
        if (i > 0) {
          await pressKey('ArrowDown');
        }

        expect(document.activeElement).toBe(within(cells[i]).getByRole('button'));
        if (i > 0) {
          expect(onDragExit).toHaveBeenCalledTimes(i);
          expect(onDragExit).toHaveBeenLastCalledWith({
            type: 'dropexit',
            x: 0,
            y: 0,
            target: targets[i - 1]
          });
        }

        expect(onDropEnter).toHaveBeenCalledTimes(i + 1);
        expect(onDropEnter).toHaveBeenLastCalledWith({
          type: 'dropenter',
          x: 0,
          y: 0,
          target: targets[i]
        });
      }

      await pressKey('ArrowDown');
      expect(document.activeElement).toBe(within(cells[0]).getByRole('button'));
      expect(onDragExit).toHaveBeenCalledTimes(7);
      expect(onDragExit).toHaveBeenLastCalledWith({
        type: 'dropexit',
        x: 0,
        y: 0,
        target: targets[targets.length - 1]
      });

      expect(onDropEnter).toHaveBeenCalledTimes(8);
      expect(onDropEnter).toHaveBeenLastCalledWith({
        type: 'dropenter',
        x: 0,
        y: 0,
        target: {type: 'root'}
      });

      for (let i = cells.length - 1; i >= 0; i--) {
        await pressKey('ArrowUp');

        expect(document.activeElement).toBe(within(cells[i]).getByRole('button'));
        expect(onDragExit).toHaveBeenCalledTimes(7 + cells.length - i);
        expect(onDragExit).toHaveBeenLastCalledWith({
          type: 'dropexit',
          x: 0,
          y: 0,
          target: i === cells.length - 1 ? targets[0] : targets[i + 1]
        });

        expect(onDropEnter).toHaveBeenCalledTimes(cells.length + cells.length - i + 1);
        expect(onDropEnter).toHaveBeenLastCalledWith({
          type: 'dropenter',
          x: 0,
          y: 0,
          target: targets[i]
        });
      }

      await pressKey('ArrowUp');
      expect(document.activeElement).toBe(within(cells[cells.length - 1]).getByRole('button'));
      expect(onDragExit).toHaveBeenCalledTimes(cells.length * 2 + 1);
      expect(onDragExit).toHaveBeenLastCalledWith({
        type: 'dropexit',
        x: 0,
        y: 0,
        target: targets[0]
      });

      expect(onDropEnter).toHaveBeenCalledTimes(cells.length * 2 + 2);
      expect(onDropEnter).toHaveBeenLastCalledWith({
        type: 'dropenter',
        x: 0,
        y: 0,
        target: targets[targets.length - 1]
      });
    });

    it('supports Home and End', async () => {
      let onDropEnter = jest.fn();
      let onDragExit = jest.fn();
      let onDrop = jest.fn();
      let tree = render(
        <>
          <Draggable />
          <DroppableGridExample onDropEnter={onDropEnter} onDropExit={onDragExit} onDrop={onDrop} />
        </>
      );

      let draggable = tree.getByText('Drag me');
      let grid = tree.getByRole('grid');
      let cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(3);

      await user.tab();
      expect(document.activeElement).toBe(draggable);

      await pressKey('Enter');
      act(() => jest.runAllTimers());

      cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(7);

      expect(onDropEnter).toHaveBeenCalledTimes(1);
      expect(onDropEnter).toHaveBeenLastCalledWith({
        type: 'dropenter',
        x: 0,
        y: 0,
        target: {type: 'root'}
      });

      await pressKey('End');
      expect(onDragExit).toHaveBeenCalledTimes(1);
      expect(onDragExit).toHaveBeenLastCalledWith({
        type: 'dropexit',
        x: 0,
        y: 0,
        target: {type: 'root'}
      });

      expect(onDropEnter).toHaveBeenCalledTimes(2);
      expect(onDropEnter).toHaveBeenLastCalledWith({
        type: 'dropenter',
        x: 0,
        y: 0,
        target: {type: 'item', key: '3', dropPosition: 'after'}
      });

      await pressKey('Home');
      expect(onDragExit).toHaveBeenCalledTimes(2);
      expect(onDragExit).toHaveBeenLastCalledWith({
        type: 'dropexit',
        x: 0,
        y: 0,
        target: {type: 'item', key: '3', dropPosition: 'after'}
      });

      expect(onDropEnter).toHaveBeenCalledTimes(3);
      expect(onDropEnter).toHaveBeenLastCalledWith({
        type: 'dropenter',
        x: 0,
        y: 0,
        target: {type: 'root'}
      });
    });

    it('supports PageUp and PageDown', async () => {
      let onDropEnter = jest.fn();
      let onDragExit = jest.fn();
      let onDrop = jest.fn();
      let items = [];
      for (let i = 0; i < 6; i++) {
        items.push({id: '' + i, type: 'item', text: `Item ${i}`});
      }
      let tree = render(
        <>
          <Draggable />
          <DroppableGridExample
            style={{overflow: 'auto'}}
            items={items}
            onDropEnter={onDropEnter}
            onDropExit={onDragExit}
            onDrop={onDrop}
          />
        </>
      );

      let draggable = tree.getByText('Drag me');
      let grid = tree.getByRole('grid');
      let cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(6);

      await user.tab();
      expect(document.activeElement).toBe(draggable);

      await pressKey('Enter');
      act(() => jest.runAllTimers());

      cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(13);

      let pageDownTargets = [
        {type: 'root'},
        {type: 'item', key: '2', dropPosition: 'after'},
        {type: 'item', key: '4', dropPosition: 'after'},
        {type: 'item', key: '5', dropPosition: 'after'}
      ];

      for (let i = 0; i < pageDownTargets.length; i++) {
        if (i > 0) {
          await pressKey('PageDown');

          expect(onDragExit).toHaveBeenCalledTimes(i);
          expect(onDragExit).toHaveBeenLastCalledWith({
            type: 'dropexit',
            x: 0,
            y: 0,
            target: pageDownTargets[i - 1]
          });
        }

        expect(onDropEnter).toHaveBeenCalledTimes(i + 1);
        expect(onDropEnter).toHaveBeenLastCalledWith({
          type: 'dropenter',
          x: 0,
          y: 0,
          target: pageDownTargets[i]
        });
      }

      let pageUpTargets = [
        {type: 'item', key: '3', dropPosition: 'after'},
        {type: 'item', key: '1', dropPosition: 'after'},
        {type: 'item', key: '0', dropPosition: 'after'},
        {type: 'root'}
      ];

      for (let i = 0; i < pageUpTargets.length; i++) {
        await pressKey('PageUp');
        expect(onDragExit).toHaveBeenCalledTimes(pageDownTargets.length + i);
        expect(onDragExit).toHaveBeenLastCalledWith({
          type: 'dropexit',
          x: 0,
          y: 0,
          target: i === 0 ? pageDownTargets[pageDownTargets.length - 1] : pageUpTargets[i - 1]
        });

        expect(onDropEnter).toHaveBeenCalledTimes(pageDownTargets.length + i + 1);
        expect(onDropEnter).toHaveBeenLastCalledWith({
          type: 'dropenter',
          x: 0,
          y: 0,
          target: pageUpTargets[i]
        });
      }
    });

    it('should skip invalid targets with PageUp and PageDown', async () => {
      let onDropEnter = jest.fn();
      let onDragExit = jest.fn();
      let onDrop = jest.fn();
      let items = [];
      for (let i = 0; i < 6; i++) {
        items.push({id: '' + i, type: 'item', text: `Item ${i}`});
      }
      let getDropOperation = target =>
        target.type === 'item' &&
        target.dropPosition === 'on' &&
        target.key !== '4' &&
        target.key !== '1'
          ? 'move'
          : 'cancel';
      let tree = render(
        <>
          <Draggable />
          <DroppableGridExample
            style={{overflow: 'auto'}}
            items={items}
            getDropOperation={getDropOperation}
            onDropEnter={onDropEnter}
            onDropExit={onDragExit}
            onDrop={onDrop}
          />
        </>
      );

      let draggable = tree.getByText('Drag me');
      let grid = tree.getByRole('grid');
      let cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(6);

      await user.tab();
      expect(document.activeElement).toBe(draggable);

      await pressKey('Enter');
      act(() => jest.runAllTimers());

      cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(4);

      let pageDownTargets = [
        {type: 'item', key: '0', dropPosition: 'on'},
        {type: 'item', key: '2', dropPosition: 'on'},
        // skip 4
        {type: 'item', key: '5', dropPosition: 'on'}
      ];

      for (let i = 0; i < pageDownTargets.length; i++) {
        if (i > 0) {
          await pressKey('PageDown');

          expect(onDragExit).toHaveBeenCalledTimes(i);
          expect(onDragExit).toHaveBeenLastCalledWith({
            type: 'dropexit',
            x: 0,
            y: 0,
            target: pageDownTargets[i - 1]
          });
        }

        expect(onDropEnter).toHaveBeenCalledTimes(i + 1);
        expect(onDropEnter).toHaveBeenLastCalledWith({
          type: 'dropenter',
          x: 0,
          y: 0,
          target: pageDownTargets[i]
        });
      }

      let pageUpTargets = [
        {type: 'item', key: '3', dropPosition: 'on'},
        // skip 1
        {type: 'item', key: '0', dropPosition: 'on'}
      ];

      for (let i = 0; i < pageUpTargets.length; i++) {
        await pressKey('PageUp');
        expect(onDragExit).toHaveBeenCalledTimes(pageDownTargets.length + i);
        expect(onDragExit).toHaveBeenLastCalledWith({
          type: 'dropexit',
          x: 0,
          y: 0,
          target: i === 0 ? pageDownTargets[pageDownTargets.length - 1] : pageUpTargets[i - 1]
        });

        expect(onDropEnter).toHaveBeenCalledTimes(pageDownTargets.length + i + 1);
        expect(onDropEnter).toHaveBeenLastCalledWith({
          type: 'dropenter',
          x: 0,
          y: 0,
          target: pageUpTargets[i]
        });
      }
    });

    it('should skip invalid targets at edges with PageUp and PageDown', async () => {
      let onDropEnter = jest.fn();
      let onDragExit = jest.fn();
      let onDrop = jest.fn();
      let items = [];
      for (let i = 0; i < 6; i++) {
        items.push({id: '' + i, type: 'item', text: `Item ${i}`});
      }
      let getDropOperation = target =>
        target.type === 'item' &&
        target.dropPosition === 'on' &&
        target.key !== '0' &&
        target.key !== '5'
          ? 'move'
          : 'cancel';
      let tree = render(
        <>
          <Draggable />
          <DroppableGridExample
            style={{overflow: 'auto'}}
            items={items}
            getDropOperation={getDropOperation}
            onDropEnter={onDropEnter}
            onDropExit={onDragExit}
            onDrop={onDrop}
          />
        </>
      );

      let draggable = tree.getByText('Drag me');
      let grid = tree.getByRole('grid');
      let cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(6);

      await user.tab();
      expect(document.activeElement).toBe(draggable);

      await pressKey('Enter');
      act(() => jest.runAllTimers());

      cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(4);

      let pageDownTargets = [
        {type: 'item', key: '1', dropPosition: 'on'},
        {type: 'item', key: '3', dropPosition: 'on'},
        // skip 5
        {type: 'item', key: '4', dropPosition: 'on'}
      ];

      for (let i = 0; i < pageDownTargets.length; i++) {
        if (i > 0) {
          await pressKey('PageDown');

          expect(onDragExit).toHaveBeenCalledTimes(i);
          expect(onDragExit).toHaveBeenLastCalledWith({
            type: 'dropexit',
            x: 0,
            y: 0,
            target: pageDownTargets[i - 1]
          });
        }

        expect(onDropEnter).toHaveBeenCalledTimes(i + 1);
        expect(onDropEnter).toHaveBeenLastCalledWith({
          type: 'dropenter',
          x: 0,
          y: 0,
          target: pageDownTargets[i]
        });
      }

      let pageUpTargets = [
        {type: 'item', key: '2', dropPosition: 'on'},
        // skip 0
        {type: 'item', key: '1', dropPosition: 'on'}
      ];

      for (let i = 0; i < pageUpTargets.length; i++) {
        await pressKey('PageUp');
        expect(onDragExit).toHaveBeenCalledTimes(pageDownTargets.length + i);
        expect(onDragExit).toHaveBeenLastCalledWith({
          type: 'dropexit',
          x: 0,
          y: 0,
          target: i === 0 ? pageDownTargets[pageDownTargets.length - 1] : pageUpTargets[i - 1]
        });

        expect(onDropEnter).toHaveBeenCalledTimes(pageDownTargets.length + i + 1);
        expect(onDropEnter).toHaveBeenLastCalledWith({
          type: 'dropenter',
          x: 0,
          y: 0,
          target: pageUpTargets[i]
        });
      }
    });

    it('should default to dropping after the last focused item if any', async () => {
      let onDrop = jest.fn();
      let tree = render(
        <>
          <Draggable />
          <DroppableGridExample onDrop={onDrop} />
        </>
      );

      let draggable = tree.getByText('Drag me');
      let grid = tree.getByRole('grid');
      let cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(3);

      await user.tab();
      await user.tab();
      expect(document.activeElement).toBe(cells[0]);

      await pressKey('ArrowDown');
      expect(document.activeElement).toBe(cells[1]);

      await user.tab({shift: true});
      expect(document.activeElement).toBe(draggable);

      await pressKey('Enter');
      act(() => jest.runAllTimers());

      expect(document.activeElement).toHaveAttribute('aria-label', 'Insert between Two and Three');
    });

    it('should default to dropping after the selected items if any', async () => {
      let onDrop = jest.fn();
      let tree = render(
        <>
          <Draggable />
          <DroppableGridExample onDrop={onDrop} />
        </>
      );

      let draggable = tree.getByText('Drag me');
      let grid = tree.getByRole('grid');
      let cells = within(grid).getAllByRole('gridcell');
      let rows = within(grid).getAllByRole('row');
      expect(cells).toHaveLength(3);

      await user.tab();
      await user.tab();
      await pressKey('Space');
      expect(document.activeElement).toBe(cells[0]);
      expect(rows[0]).toHaveAttribute('aria-selected', 'true');

      await pressKey('ArrowDown');
      await pressKey('ArrowDown');
      await pressKey('Space');
      expect(document.activeElement).toBe(cells[2]);
      expect(rows[2]).toHaveAttribute('aria-selected', 'true');

      await pressKey('ArrowUp');
      await pressKey('Space');
      expect(document.activeElement).toBe(cells[1]);
      expect(rows[1]).toHaveAttribute('aria-selected', 'true');

      await user.tab({shift: true});
      expect(document.activeElement).toBe(draggable);

      await pressKey('Enter');
      act(() => jest.runAllTimers());

      expect(document.activeElement).toHaveAttribute('aria-label', 'Insert after Three');
    });

    it('should default to before the selected items if the last focused item is the first selected item', async () => {
      let onDrop = jest.fn();
      let tree = render(
        <>
          <Draggable />
          <DroppableGridExample onDrop={onDrop} />
        </>
      );

      let draggable = tree.getByText('Drag me');
      let grid = tree.getByRole('grid');
      let cells = within(grid).getAllByRole('gridcell');
      let rows = within(grid).getAllByRole('row');
      expect(cells).toHaveLength(3);

      await user.tab();
      await user.tab();
      expect(document.activeElement).toBe(cells[0]);

      await pressKey('ArrowDown');
      await pressKey('ArrowDown');
      await pressKey('ArrowDown');
      await pressKey('Space');
      expect(document.activeElement).toBe(cells[2]);
      expect(rows[2]).toHaveAttribute('aria-selected', 'true');

      await pressKey('ArrowUp');
      await pressKey('Space');
      expect(document.activeElement).toBe(cells[1]);
      expect(rows[1]).toHaveAttribute('aria-selected', 'true');

      await user.tab({shift: true});
      expect(document.activeElement).toBe(draggable);

      await pressKey('Enter');
      act(() => jest.runAllTimers());

      expect(document.activeElement).toHaveAttribute('aria-label', 'Insert between One and Two');
    });

    it('should default to on the first selected item if the last focused item is the first selected item and only dropping on items is allowed', async () => {
      let onDrop = jest.fn();
      let getDropOperation = target => (target.dropPosition !== 'on' ? 'cancel' : 'move');
      let tree = render(
        <>
          <Draggable />
          <DroppableGridExample onDrop={onDrop} getDropOperation={getDropOperation} />
        </>
      );

      let draggable = tree.getByText('Drag me');
      let grid = tree.getByRole('grid');
      let cells = within(grid).getAllByRole('gridcell');
      let rows = within(grid).getAllByRole('row');
      expect(cells).toHaveLength(3);

      await user.tab();
      await user.tab();
      expect(document.activeElement).toBe(cells[0]);

      await pressKey('ArrowDown');
      await pressKey('ArrowDown');
      await pressKey('ArrowDown');
      await pressKey('Space');
      expect(document.activeElement).toBe(cells[2]);
      expect(rows[2]).toHaveAttribute('aria-selected', 'true');

      await pressKey('ArrowUp');
      await pressKey('Space');
      expect(document.activeElement).toBe(cells[1]);
      expect(rows[1]).toHaveAttribute('aria-selected', 'true');

      await user.tab({shift: true});
      expect(document.activeElement).toBe(draggable);

      await pressKey('Enter');
      act(() => jest.runAllTimers());

      expect(document.activeElement).toHaveAttribute('aria-label', 'Drop on Two');
    });

    it('should default to on the last selected item when only dropping on items is allowed', async () => {
      let onDrop = jest.fn();
      let getDropOperation = target => (target.dropPosition !== 'on' ? 'cancel' : 'move');
      let tree = render(
        <>
          <Draggable />
          <DroppableGridExample onDrop={onDrop} getDropOperation={getDropOperation} />
        </>
      );

      let draggable = tree.getByText('Drag me');
      let grid = tree.getByRole('grid');
      let cells = within(grid).getAllByRole('gridcell');
      let rows = within(grid).getAllByRole('row');
      expect(cells).toHaveLength(3);

      await user.tab();
      await user.tab();
      await pressKey('Space');
      expect(document.activeElement).toBe(cells[0]);
      expect(rows[0]).toHaveAttribute('aria-selected', 'true');

      await pressKey('ArrowDown');
      await pressKey('ArrowDown');
      await pressKey('Space');
      expect(document.activeElement).toBe(cells[2]);
      expect(rows[2]).toHaveAttribute('aria-selected', 'true');

      await pressKey('ArrowUp');
      await pressKey('Space');
      expect(document.activeElement).toBe(cells[1]);
      expect(rows[1]).toHaveAttribute('aria-selected', 'true');

      await user.tab({shift: true});
      expect(document.activeElement).toBe(draggable);

      await pressKey('Enter');
      act(() => jest.runAllTimers());

      expect(document.activeElement).toHaveAttribute('aria-label', 'Drop on Three');
    });

    it('should support dropping on cells in a 2D calendar-like grid', async () => {
      function CalendarEventButton({id}) {
        let ref = React.useRef(null);
        let {dragButtonProps} = useDrag({
          hasDragButton: true,
          getAllowedDropOperations: () => ['move'],
          getItems: () => [{'text/plain': id}]
        });
        let {buttonProps} = useButton(dragButtonProps, ref);
        return (
          <button {...buttonProps} ref={ref}>
            Drag {id}
          </button>
        );
      }

      function CalendarCell({cell, state, dropState}) {
        let ref = React.useRef(null);
        let {gridCellProps} = useGridCell({node: cell, focusMode: 'cell'}, state, ref);
        let target = React.useMemo(
          () => ({type: 'item', key: cell.key, dropPosition: 'on'}),
          [cell.key]
        );
        let {dropProps, isDropTarget} = useDroppableItem({target}, dropState, ref);
        return (
          <div
            {...mergeProps(gridCellProps, dropProps)}
            ref={ref}
            data-key={cell.key}
            data-drop-target={isDropTarget || undefined}>
            <span>{cell.textValue}</span>
            {cell.value?.eventId && <CalendarEventButton id={cell.value.eventId} />}
          </div>
        );
      }

      function CalendarRow({row, state, dropState}) {
        let ref = React.useRef(null);
        let {rowProps} = useGridRow({node: row}, state, ref);
        return (
          <div {...rowProps} ref={ref}>
            {[...row.childNodes].map(cell => (
              <CalendarCell key={cell.key} cell={cell} state={state} dropState={dropState} />
            ))}
          </div>
        );
      }

      function CalendarGrid({onItemDrop}) {
        let gridRef = React.useRef(null);
        let collection = React.useMemo(
          () =>
            new GridCollection({
              columnCount: 3,
              items: [0, 1].map(week => ({
                key: `week-${week}`,
                type: 'item',
                index: week,
                textValue: `Week ${week + 1}`,
                childNodes: [0, 1, 2].map(col => {
                  let day = week * 3 + col + 1;
                  return {
                    key: `day-${day}`,
                    type: 'cell',
                    value: {
                      eventId: day === 1 || day === 3 || day === 6 ? `event-${day}` : null
                    },
                    level: 1,
                    index: col,
                    hasChildNodes: false,
                    childNodes: [],
                    rendered: `Day ${day}`,
                    textValue: `Day ${day}`
                  };
                })
              }))
            }),
          []
        );

        let state = useGridState({
          collection,
          focusMode: 'cell',
          selectionMode: 'none'
        });

        let {gridProps} = useGrid(
          {
            focusMode: 'cell',
            keyboardNavigationBehavior: 'tab',
            'aria-label': 'Calendar'
          },
          state,
          gridRef
        );

        let dropState = useDroppableCollectionState({
          collection: state.collection,
          selectionManager: state.selectionManager,
          onItemDrop
        });

        let {collectionProps} = useDroppableCollection(
          {
            keyboardDelegate: new GridKeyboardDelegate({
              collection: state.collection,
              disabledKeys: state.disabledKeys,
              ref: gridRef,
              direction: 'ltr',
              focusMode: 'cell'
            }),
            dropTargetDelegate: {getDropTargetFromPoint: () => null},
            onItemDrop,
            isValidTargetNode: node => node.type === 'cell'
          },
          dropState,
          gridRef
        );

        return (
          <div {...mergeProps(gridProps, collectionProps)} ref={gridRef}>
            {[...state.collection].map(row => (
              <CalendarRow key={row.key} row={row} state={state} dropState={dropState} />
            ))}
          </div>
        );
      }

      let onItemDrop = jest.fn();
      let tree = render(<CalendarGrid onItemDrop={onItemDrop} />);
      let grid = tree.getByRole('grid');
      let cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(6);

      // Start dragging from an event inside Day 1: initial drop target moves to next day (Day 2), not next week (Day 4).
      await user.tab();
      expect(document.activeElement).toBe(cells[0]);
      await user.tab();
      expect(document.activeElement).toBe(tree.getByRole('button', {name: 'Drag event-1'}));

      await pressKey('Enter');
      act(() => jest.runAllTimers());
      expect(document.activeElement).toBe(cells[1]);
      expect(cells[1]).toHaveAttribute('data-drop-target', 'true');

      // ArrowDown moves down a week (Day 2 -> Day 5), ArrowLeft moves left (Day 5 -> Day 4).
      await pressKey('ArrowDown');
      expect(document.activeElement).toBe(cells[4]);
      await pressKey('ArrowLeft');
      expect(document.activeElement).toBe(cells[3]);

      // Home moves to first cell (Day 1) and End moves to last cell (Day 6).
      await pressKey('Home');
      expect(document.activeElement).toBe(cells[0]);
      await pressKey('End');
      expect(document.activeElement).toBe(cells[5]);

      // Drop on Day 6.
      await pressKey('Enter');
      act(() => jest.runAllTimers());
      expect(onItemDrop).toHaveBeenCalledTimes(1);
      expect(onItemDrop).toHaveBeenLastCalledWith(
        expect.objectContaining({
          target: {type: 'item', key: 'day-6', dropPosition: 'on'}
        })
      );

      // Starting drag from end of week 1 (Day 3) crosses into week 2 (Day 4).
      await pressKey('ArrowUp');
      expect(document.activeElement).toBe(cells[2]);
      await user.tab();
      expect(document.activeElement).toBe(tree.getByRole('button', {name: 'Drag event-3'}));

      await pressKey('Enter');
      act(() => jest.runAllTimers());
      expect(document.activeElement).toBe(cells[3]);

      await pressKey('Escape');
      act(() => jest.runAllTimers());
      expect(document.activeElement).toBe(tree.getByRole('button', {name: 'Drag event-3'}));

      // Starting drag from the last cell (Day 6) falls back to Day 6.
      await user.tab({shift: true});
      expect(document.activeElement).toBe(cells[2]);
      await pressKey('ArrowDown');
      expect(document.activeElement).toBe(cells[5]);
      await user.tab();
      expect(document.activeElement).toBe(tree.getByRole('button', {name: 'Drag event-6'}));

      await pressKey('Enter');
      act(() => jest.runAllTimers());
      expect(document.activeElement).toBe(cells[5]);

      await pressKey('Escape');
      act(() => jest.runAllTimers());
    });
  });

  describe('screen reader', () => {
    beforeEach(() => {
      // reset focus visible state
      fireEvent.click(document.body, {detail: 0, pointerType: null});
    });

    afterEach(async () => {
      await user.keyboard('[Escape]');
    });

    it('should perform basic drag and drop', async () => {
      let onDrop = jest.fn();
      let tree = render(
        <>
          <Draggable />
          <DroppableGridExample onDrop={onDrop} />
        </>
      );

      let draggable = tree.getByText('Drag me');
      let grid = tree.getByRole('grid');
      let cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(3);

      await user.tab();
      expect(document.activeElement).toBe(draggable);

      fireEvent.focus(draggable);
      fireEvent.click(draggable);
      act(() => jest.runAllTimers());

      cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(7);

      act(() => within(cells[3]).getByRole('button').focus());
      fireEvent.click(within(cells[3]).getByRole('button'));
      expect(onDrop).toHaveBeenCalledTimes(1);
      expect(onDrop).toHaveBeenCalledWith({
        type: 'drop',
        x: 50,
        y: 75,
        target: {type: 'item', key: '2', dropPosition: 'before'},
        dropOperation: 'move',
        items: [
          {
            kind: 'text',
            types: new Set(['text/plain']),
            getText: expect.any(Function)
          }
        ]
      });

      await waitFor(() => expect(within(grid).getAllByRole('gridcell')).toHaveLength(4), {
        interval: 10
      });
      cells = within(grid).getAllByRole('gridcell');
      expect(cells.map(cell => cell.textContent)).toEqual(['One', 'hello world', 'Two', 'Three']);

      expect(await onDrop.mock.calls[0][0].items[0].getText('text/plain')).toBe('hello world');

      act(() => jest.advanceTimersByTime(50));
      expect(document.activeElement).toBe(cells[1]);
      expect(cells[1].parentElement).toHaveAttribute('aria-selected', 'true');
    });

    it('should add descriptions to each item', () => {
      let tree = render(
        <>
          <Draggable />
          <DroppableGridExample />
        </>
      );

      let draggable = tree.getByText('Drag me');
      let grid = tree.getByRole('grid');
      expect(grid).not.toHaveAttribute('aria-describedby');

      let cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(3);

      fireEvent.focus(draggable);
      fireEvent.click(draggable);
      act(() => jest.runAllTimers());

      cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(7);

      for (let cell of cells) {
        if (!cell.getAttribute('aria-roledescription')) {
          continue;
        }

        expect(cell).toHaveAttribute('aria-describedby');
        expect(document.getElementById(cell.getAttribute('aria-describedby'))).toHaveTextContent(
          'Click to drop.'
        );
      }
    });

    it('should show insertion indicators', () => {
      let tree = render(
        <>
          <Draggable />
          <DroppableGridExample />
        </>
      );

      let draggable = tree.getByText('Drag me');
      let grid = tree.getByRole('grid');
      let cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(3);

      fireEvent.focus(draggable);
      fireEvent.click(draggable);
      act(() => jest.runAllTimers());

      cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(7);

      let dropIndicator = within(cells[0]).getByRole('button', {hidden: true});
      expect(dropIndicator).toHaveAttribute('aria-roledescription', 'drop indicator');
      expect(dropIndicator).toHaveAttribute('aria-label', 'Drop on');
      expect(dropIndicator).toHaveAttribute('id');
      expect(grid).toHaveAttribute('id');
      expect(dropIndicator).toHaveAttribute('aria-labelledby', `${dropIndicator.id} ${grid.id}`);
      expect(dropIndicator).toHaveAttribute('tabIndex', '-1');
      expect(dropIndicator).toHaveAttribute('aria-describedby');
      expect(
        document.getElementById(dropIndicator.getAttribute('aria-describedby'))
      ).toHaveTextContent('Click to drop.');

      dropIndicator = within(cells[1]).getByRole('button', {hidden: true});
      expect(dropIndicator).toHaveAttribute('aria-roledescription', 'drop indicator');
      expect(dropIndicator).toHaveAttribute('aria-label', 'Insert before One');
      expect(dropIndicator).not.toHaveAttribute('aria-labelledby');
      expect(dropIndicator).toHaveAttribute('tabIndex', '-1');
      expect(dropIndicator).toHaveAttribute('aria-describedby');
      expect(
        document.getElementById(dropIndicator.getAttribute('aria-describedby'))
      ).toHaveTextContent('Click to drop.');

      expect(cells[2]).toHaveTextContent('One');

      dropIndicator = within(cells[3]).getByRole('button', {hidden: true});
      expect(dropIndicator).toHaveAttribute('aria-roledescription', 'drop indicator');
      expect(dropIndicator).toHaveAttribute('aria-label', 'Insert between One and Two');
      expect(dropIndicator).not.toHaveAttribute('aria-labelledby');
      expect(dropIndicator).toHaveAttribute('tabIndex', '-1');
      expect(dropIndicator).toHaveAttribute('aria-describedby');
      expect(
        document.getElementById(dropIndicator.getAttribute('aria-describedby'))
      ).toHaveTextContent('Click to drop.');

      dropIndicator = within(cells[4]).getByRole('button', {hidden: true});
      expect(dropIndicator).toHaveAttribute('aria-roledescription', 'drop indicator');
      expect(dropIndicator).toHaveAttribute('aria-label', 'Insert between Two and Three');
      expect(dropIndicator).not.toHaveAttribute('aria-labelledby');
      expect(dropIndicator).toHaveAttribute('tabIndex', '-1');
      expect(dropIndicator).toHaveAttribute('aria-describedby');
      expect(
        document.getElementById(dropIndicator.getAttribute('aria-describedby'))
      ).toHaveTextContent('Click to drop.');

      expect(cells[5]).toHaveTextContent('Three');

      dropIndicator = within(cells[6]).getByRole('button', {hidden: true});
      expect(dropIndicator).toHaveAttribute('aria-roledescription', 'drop indicator');
      expect(dropIndicator).toHaveAttribute('aria-label', 'Insert after Three');
      expect(dropIndicator).not.toHaveAttribute('aria-labelledby');
      expect(dropIndicator).toHaveAttribute('tabIndex', '-1');
      expect(dropIndicator).toHaveAttribute('aria-describedby');
      expect(
        document.getElementById(dropIndicator.getAttribute('aria-describedby'))
      ).toHaveTextContent('Click to drop.');
    });

    it('should hide items that do not accept the drop', () => {
      let tree = render(
        <>
          <Draggable />
          <DroppableGridExample />
        </>
      );

      let draggable = tree.getByText('Drag me');
      let grid = tree.getByRole('grid');
      let cells = within(grid).getAllByRole('gridcell');
      expect(cells).toHaveLength(3);

      fireEvent.focus(draggable);
      fireEvent.click(draggable);
      act(() => jest.runAllTimers());

      cells = within(grid).getAllByRole('gridcell', {hidden: true});
      expect(cells).toHaveLength(8);

      expect(cells[4]).toHaveTextContent('Two');
      expect(cells[4]).toHaveAttribute('aria-hidden', 'true');
    });
  });
});
