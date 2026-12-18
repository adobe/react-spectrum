/*
 * Copyright 2022 Adobe. All rights reserved.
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
  mockClickDefault,
  pointerMap,
  render,
  setupIntersectionObserverMock,
  within
} from '@react-spectrum/test-utils-internal';
import {Checkbox as AriaCheckbox, CheckboxButton, CheckboxField} from '../src/Checkbox';
import {Button} from '../src/Button';
import {Collection} from 'react-aria/Collection';
import {ComboBox} from '../src/ComboBox';
import {DataTransfer, DragEvent} from 'react-aria/test/dnd/mocks';
import {Dialog, DialogTrigger} from '../src/Dialog';
import {DropIndicator, useDragAndDrop} from '../src/useDragAndDrop';
import {getFocusableTreeWalker} from 'react-aria/private/focus/FocusScope';
import {GridLayout, ListLayout, Size} from 'react-stately/useVirtualizerState';
import {
  GridList,
  GridListContext,
  GridListHeader,
  GridListItem,
  GridListSection
} from '../src/GridList';
import {GridListLoadMoreItem} from '../src/GridList';
import {I18nProvider} from 'react-aria/I18nProvider';
import {Input} from '../src/Input';
import {installPointerEvent, User} from '@react-aria/test-utils';
import {Label} from '../src/Label';
import {ListBox, ListBoxItem} from '../src/ListBox';
import {Modal} from '../src/Modal';
import {Popover} from '../src/Popover';
import React from 'react';
import {RouterProvider} from 'react-aria/private/utils/openLink';
import {Tag, TagGroup, TagList} from '../src/TagGroup';
import {Toolbar} from '../src/Toolbar';
import userEvent from '@testing-library/user-event';
import {Virtualizer} from '../src/Virtualizer';

let Checkbox = ({comp}) =>
  comp === 'CheckboxField' ? (
    <CheckboxField slot="selection">
      <CheckboxButton />
    </CheckboxField>
  ) : (
    <AriaCheckbox slot="selection" />
  );

let TestGridList = ({listBoxProps, itemProps}) => (
  <GridList aria-label="Test" {...listBoxProps}>
    <GridListItem {...itemProps} id="cat" textValue="Cat">
      <Checkbox slot="selection" comp={itemProps?.checkboxComponent} /> Cat
    </GridListItem>
    <GridListItem {...itemProps} id="dog" textValue="Dog">
      <Checkbox slot="selection" comp={itemProps?.checkboxComponent} /> Dog
    </GridListItem>
    <GridListItem {...itemProps} id="kangaroo" textValue="Kangaroo">
      <Checkbox slot="selection" comp={itemProps?.checkboxComponent} /> Kangaroo
    </GridListItem>
  </GridList>
);

let TestGridListSections = ({listBoxProps, itemProps}) => (
  <GridList aria-label="Test" {...listBoxProps}>
    <GridListSection>
      <GridListHeader>Favorite Animal</GridListHeader>
      <GridListItem {...itemProps} id="cat" textValue="Cat">
        <Checkbox slot="selection" /> Cat
      </GridListItem>
      <GridListItem {...itemProps} id="dog" textValue="Dog">
        <Checkbox slot="selection" /> Dog
      </GridListItem>
      <GridListItem {...itemProps} id="kangaroo" textValue="Kangaroo">
        <Checkbox slot="selection" /> Kangaroo
      </GridListItem>
    </GridListSection>
    <GridListSection aria-label="Favorite Ice Cream">
      <GridListItem {...itemProps} id="vanilla" textValue="Vanilla">
        <Checkbox slot="selection" />
        Vanilla
      </GridListItem>
      <GridListItem {...itemProps} id="chocolate" textValue="Chocolate">
        <Checkbox slot="selection" />
        Chocolate
      </GridListItem>
      <GridListItem {...itemProps} id="strawberry" textValue="Strawberry">
        <Checkbox slot="selection" />
        Strawberry
      </GridListItem>
    </GridListSection>
  </GridList>
);

let DraggableGridList = ({orientation, disabledKeys, ...props}) => {
  let {dragAndDropHooks} = useDragAndDrop({
    getItems: keys => [...keys].map(key => ({'text/plain': key})),
    ...props
  });

  return (
    <GridList
      aria-label="Test"
      orientation={orientation}
      disabledKeys={disabledKeys}
      dragAndDropHooks={dragAndDropHooks}>
      <GridListItem id="cat" textValue="Cat">
        <Button slot="drag">≡</Button>
        <Checkbox slot="selection" /> Cat
      </GridListItem>
      <GridListItem id="dog" textValue="Dog">
        <Button slot="drag">≡</Button>
        <Checkbox slot="selection" /> Dog
      </GridListItem>
      <GridListItem id="kangaroo" textValue="Kangaroo">
        <Button slot="drag">≡</Button>
        <Checkbox slot="selection" /> Kangaroo
      </GridListItem>
    </GridList>
  );
};

let renderGridList = (listBoxProps, itemProps) =>
  render(<TestGridList {...{listBoxProps, itemProps}} />);

describe('GridList', () => {
  let user;
  let testUtilUser = new User();
  let onSelectionChange = jest.fn();

  beforeAll(() => {
    user = userEvent.setup({delay: null, pointerMap});
    jest.useFakeTimers();
  });

  afterEach(() => {
    act(() => {
      jest.runAllTimers();
    });
    jest.clearAllMocks();
  });

  it('should render with default classes', () => {
    let {getByRole} = renderGridList();
    let gridListTester = testUtilUser.createTester('GridList', {root: getByRole('grid')});

    expect(gridListTester.getGridlist()).toHaveAttribute('class', 'react-aria-GridList');

    for (let row of gridListTester.getRows()) {
      expect(row).toHaveAttribute('class', 'react-aria-GridListItem');
    }
  });

  it('should render with custom classes', () => {
    let {getByRole, getAllByRole} = renderGridList({className: 'gridlist'}, {className: 'item'});
    let grid = getByRole('grid');
    expect(grid).toHaveAttribute('class', 'gridlist');

    for (let row of getAllByRole('row')) {
      expect(row).toHaveAttribute('class', 'item');
    }
  });

  it('should support DOM props', () => {
    let {getByRole, getAllByRole} = renderGridList({'data-foo': 'bar'}, {'data-bar': 'foo'});
    let grid = getByRole('grid');
    expect(grid).toHaveAttribute('data-foo', 'bar');

    for (let row of getAllByRole('row')) {
      expect(row).toHaveAttribute('data-bar', 'foo');
    }
  });

  it('should support slot', () => {
    let {getByRole} = render(
      <GridListContext.Provider value={{slots: {test: {'aria-label': 'test'}}}}>
        <TestGridList listBoxProps={{slot: 'test', 'aria-label': undefined}} />
      </GridListContext.Provider>
    );

    let grid = getByRole('grid');
    expect(grid).toHaveAttribute('slot', 'test');
    expect(grid).toHaveAttribute('aria-label', 'test');
  });

  it('should support refs', () => {
    let listBoxRef = React.createRef();
    let itemRef = React.createRef();
    render(
      <GridList aria-label="Test" ref={listBoxRef}>
        <GridListItem ref={itemRef}>Cat</GridListItem>
      </GridList>
    );
    expect(listBoxRef.current).toBeInstanceOf(HTMLElement);
    expect(itemRef.current).toBeInstanceOf(HTMLElement);
  });

  it('should support custom render function', () => {
    let {getAllByRole, getByRole} = renderGridList(
      {render: props => <div {...props} data-custom="true" />},
      {render: props => <div {...props} data-custom="true" />}
    );
    let grid = getByRole('grid');
    expect(grid).toHaveAttribute('data-custom', 'true');

    for (let row of getAllByRole('row')) {
      expect(row).toHaveAttribute('data-custom', 'true');
    }
  });

  it('should support autoFocus', () => {
    let {getByRole} = renderGridList({autoFocus: true});
    let gridList = getByRole('grid');

    expect(document.activeElement).toBe(gridList);
  });

  describe('autoFocus with selectOnFocus (selectionBehavior="replace")', () => {
    it.each`
      autoFocus  | index
      ${'first'} | ${0}
      ${'last'}  | ${2}
    `(
      'selects the autofocused row when selectOnFocus with autoFocus=$autoFocus',
      ({autoFocus, index}) => {
        let {getAllByRole} = renderGridList({
          selectionMode: 'single',
          selectionBehavior: 'replace',
          autoFocus
        });
        let rows = getAllByRole('row');
        expect(document.activeElement).toBe(rows[index]);
        expect(rows[index]).toHaveAttribute('aria-selected', 'true');
      }
    );

    it('does not select the autofocused row when selectionMode="none"', () => {
      let {getAllByRole} = renderGridList({
        selectionMode: 'none',
        selectionBehavior: 'replace',
        autoFocus: 'first'
      });
      let rows = getAllByRole('row');
      expect(document.activeElement).toBe(rows[0]);
      expect(rows[0]).not.toHaveAttribute('aria-selected');
    });

    it('does not change an existing "all" selection when autofocusing', () => {
      let {getAllByRole} = renderGridList({
        selectionMode: 'multiple',
        selectionBehavior: 'replace',
        defaultSelectedKeys: 'all',
        autoFocus: 'first'
      });
      let rows = getAllByRole('row');
      expect(document.activeElement).toBe(rows[0]);
      for (let row of rows) {
        expect(row).toHaveAttribute('aria-selected', 'true');
      }
    });
  });

  it('should support hover', async () => {
    let onHoverStart = jest.fn();
    let onHoverChange = jest.fn();
    let onHoverEnd = jest.fn();
    let {getAllByRole} = renderGridList(
      {selectionMode: 'multiple'},
      {
        className: ({isHovered}) => (isHovered ? 'hover' : ''),
        onHoverStart,
        onHoverChange,
        onHoverEnd
      }
    );
    let row = getAllByRole('row')[0];

    expect(row).not.toHaveAttribute('data-hovered');
    expect(row).not.toHaveClass('hover');

    await user.hover(row);
    expect(row).toHaveAttribute('data-hovered', 'true');
    expect(row).toHaveClass('hover');
    expect(onHoverStart).toHaveBeenCalledTimes(1);
    expect(onHoverChange).toHaveBeenCalledTimes(1);

    await user.unhover(row);
    expect(row).not.toHaveAttribute('data-hovered');
    expect(row).not.toHaveClass('hover');
    expect(onHoverEnd).toHaveBeenCalledTimes(1);
    expect(onHoverChange).toHaveBeenCalledTimes(2);
  });

  it('should show hover state on draggable rows even when not selectable/actionable', async () => {
    let {getAllByRole} = render(<DraggableGridList selectionMode="none" />);
    let row = getAllByRole('row')[0];
    expect(row).not.toHaveAttribute('data-hovered');
    await user.hover(row);
    expect(row).toHaveAttribute('data-hovered', 'true');
    await user.unhover(row);
    expect(row).not.toHaveAttribute('data-hovered');
  });

  it('should not show hover state when item is not interactive', async () => {
    let onHoverStart = jest.fn();
    let onHoverChange = jest.fn();
    let onHoverEnd = jest.fn();
    let {getAllByRole} = renderGridList(
      {},
      {
        className: ({isHovered}) => (isHovered ? 'hover' : ''),
        onHoverStart,
        onHoverChange,
        onHoverEnd
      }
    );
    let row = getAllByRole('row')[0];

    expect(row).not.toHaveAttribute('data-hovered');
    expect(row).not.toHaveClass('hover');
    expect(onHoverStart).not.toHaveBeenCalled();
    expect(onHoverChange).not.toHaveBeenCalled();
    expect(onHoverEnd).not.toHaveBeenCalled();

    await user.hover(row);
    expect(row).not.toHaveAttribute('data-hovered');
    expect(row).not.toHaveClass('hover');
    expect(onHoverStart).not.toHaveBeenCalled();
    expect(onHoverChange).not.toHaveBeenCalled();
    expect(onHoverEnd).not.toHaveBeenCalled();
  });

  it('should support focus ring', async () => {
    let {getAllByRole} = renderGridList(
      {selectionMode: 'multiple'},
      {className: ({isFocusVisible}) => (isFocusVisible ? 'focus' : '')}
    );
    let row = getAllByRole('row')[0];

    expect(row).not.toHaveAttribute('data-focus-visible');
    expect(row).not.toHaveClass('focus');

    await user.tab();
    expect(document.activeElement).toBe(row);
    expect(row).toHaveAttribute('data-focus-visible', 'true');
    expect(row).toHaveClass('focus');

    await user.tab();
    expect(row).not.toHaveAttribute('data-focus-visible');
    expect(row).not.toHaveClass('focus');
  });

  it('should support press state', async () => {
    let {getAllByRole} = renderGridList(
      {selectionMode: 'multiple'},
      {className: ({isPressed}) => (isPressed ? 'pressed' : '')}
    );
    let row = getAllByRole('row')[0];

    expect(row).not.toHaveAttribute('data-pressed');
    expect(row).not.toHaveClass('pressed');

    await user.pointer({target: row, keys: '[MouseLeft>]'});
    expect(row).toHaveAttribute('data-pressed', 'true');
    expect(row).toHaveClass('pressed');

    await user.pointer({target: row, keys: '[/MouseLeft]'});
    expect(row).not.toHaveAttribute('data-pressed');
    expect(row).not.toHaveClass('pressed');
  });

  it('should not show press state when not interactive', async () => {
    let {getAllByRole} = renderGridList(
      {},
      {className: ({isPressed}) => (isPressed ? 'pressed' : '')}
    );
    let row = getAllByRole('row')[0];

    expect(row).not.toHaveAttribute('data-pressed');
    expect(row).not.toHaveClass('pressed');

    await user.pointer({target: row, keys: '[MouseLeft>]'});
    expect(row).not.toHaveAttribute('data-pressed');
    expect(row).not.toHaveClass('pressed');

    await user.pointer({target: row, keys: '[/MouseLeft]'});
    expect(row).not.toHaveAttribute('data-pressed');
    expect(row).not.toHaveClass('pressed');
  });

  it.each(['Checkbox', 'CheckboxField'])('should support selection state with %s', async comp => {
    let {getByRole} = renderGridList(
      {selectionMode: 'multiple'},
      {checkboxComponent: comp, className: ({isSelected}) => (isSelected ? 'selected' : '')}
    );
    let gridListTester = testUtilUser.createTester('GridList', {root: getByRole('grid')});

    let row = gridListTester.getRows()[0];
    expect(row).not.toHaveAttribute('aria-selected', 'true');
    expect(row).not.toHaveClass('selected');
    expect(within(row).getByRole('checkbox')).not.toBeChecked();

    await gridListTester.toggleRowSelection({row: 0});
    expect(row).toHaveAttribute('aria-selected', 'true');
    expect(row).toHaveClass('selected');
    expect(within(row).getByRole('checkbox')).toBeChecked();

    await gridListTester.toggleRowSelection({row: 0});
    expect(row).not.toHaveAttribute('aria-selected', 'true');
    expect(row).not.toHaveClass('selected');
    expect(within(row).getByRole('checkbox')).not.toBeChecked();
  });

  it('should prevent Esc from clearing selection if escapeKeyBehavior is "none"', async () => {
    let {getByRole} = renderGridList({selectionMode: 'multiple', escapeKeyBehavior: 'none'});
    let gridListTester = testUtilUser.createTester('GridList', {root: getByRole('grid')});

    let row = gridListTester.getRows()[0];
    expect(within(row).getByRole('checkbox')).not.toBeChecked();

    await gridListTester.toggleRowSelection({row: 0});
    expect(gridListTester.getSelectedRows()).toHaveLength(1);

    await gridListTester.toggleRowSelection({row: 1});
    expect(gridListTester.getSelectedRows()).toHaveLength(2);

    await user.keyboard('{Escape}');
    expect(gridListTester.getSelectedRows()).toHaveLength(2);
  });

  it('should not handle Escape when the selection cannot be emptied', async () => {
    let keys = [];
    let {getByRole} = render(
      <div role="presentation" onKeyDown={e => keys.push(e.key)}>
        <TestGridList
          listBoxProps={{
            selectionMode: 'single',
            disallowEmptySelection: true,
            defaultSelectedKeys: ['cat']
          }}
        />
      </div>
    );
    let gridListTester = testUtilUser.createTester('GridList', {root: getByRole('grid')});

    await user.tab();
    await user.keyboard('{Escape}');
    expect(gridListTester.getSelectedRows()).toHaveLength(1);
    expect(keys).toContain('Escape');
  });

  it('should support disabled state', async () => {
    let {getAllByRole, getByRole} = renderGridList(
      {selectionMode: 'multiple', disabledKeys: ['cat']},
      {className: ({isDisabled}) => (isDisabled ? 'disabled' : '')}
    );
    let row = getAllByRole('row')[0];

    expect(row).toHaveAttribute('aria-disabled', 'true');
    expect(row).toHaveClass('disabled');

    expect(within(row).getByRole('checkbox')).toBeDisabled();

    let gridListTester = testUtilUser.createTester('GridList', {root: getByRole('grid')});
    await expect(gridListTester.toggleRowSelection({row: 0})).rejects.toThrow();
    await expect(gridListTester.triggerRowAction({row: 0})).rejects.toThrow();
  });

  it('should support isDisabled prop on items', async () => {
    let {getByRole} = render(
      <GridList aria-label="Test">
        <GridListItem id="cat">Cat</GridListItem>
        <GridListItem id="dog" textValue="Dog" isDisabled>
          Dog <Button aria-label="Info">ⓘ</Button>
        </GridListItem>
        <GridListItem id="kangaroo">Kangaroo</GridListItem>
      </GridList>
    );

    let gridListTester = testUtilUser.createTester('GridList', {root: getByRole('grid')});
    let rows = gridListTester.getRows();
    expect(rows[1]).toHaveAttribute('aria-disabled', 'true');
    expect(within(rows[1]).getByRole('button')).toBeDisabled();

    await user.tab();
    expect(document.activeElement).toBe(rows[0]);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(rows[2]);
  });

  it('should support onAction on items', async () => {
    let onAction = jest.fn();
    let {getAllByRole} = render(
      <GridList aria-label="Test">
        <GridListItem id="cat" onAction={onAction}>
          Cat
        </GridListItem>
        <GridListItem id="dog">Dog</GridListItem>
        <GridListItem id="kangaroo">Kangaroo</GridListItem>
      </GridList>
    );
    let items = getAllByRole('row');
    await user.click(items[0]);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('should support onAction on list and list items', async () => {
    let onAction = jest.fn();
    let itemAction = jest.fn();
    let {getAllByRole} = render(
      <GridList aria-label="Test" onAction={onAction}>
        <GridListItem id="cat" onAction={itemAction}>
          Cat
        </GridListItem>
        <GridListItem id="dog">Dog</GridListItem>
        <GridListItem id="kangaroo">Kangaroo</GridListItem>
      </GridList>
    );
    let items = getAllByRole('row');
    await user.click(items[0]);
    expect(onAction).toHaveBeenCalledWith('cat');
    expect(itemAction).toHaveBeenCalledTimes(1);
  });

  describe('items arriving after an empty list', () => {
    function Example({items}) {
      return (
        <>
          <GridList aria-label="Async list" items={items} renderEmptyState={() => 'No results'}>
            {item => <GridListItem id={item.id}>{item.name}</GridListItem>}
          </GridList>
          <button>After</button>
        </>
      );
    }

    let items = [
      {id: 'one', name: 'One'},
      {id: 'two', name: 'Two'}
    ];

    it('should navigate to the new rows while the list is focused', async () => {
      let {getByRole, getAllByRole, rerender} = render(<Example items={[]} />);
      await user.tab();
      expect(getByRole('grid')).toHaveFocus();

      rerender(<Example items={items} />);
      await user.keyboard('{ArrowDown}');
      expect(getAllByRole('row')[0]).toHaveFocus();
    });

    it('should leave focus outside the list when items arrive after tabbing away', async () => {
      let {getByRole, rerender} = render(<Example items={[]} />);
      await user.tab();
      expect(getByRole('grid')).toHaveFocus();
      await user.tab();
      expect(getByRole('button', {name: 'After'})).toHaveFocus();

      rerender(<Example items={items} />);
      expect(getByRole('button', {name: 'After'})).toHaveFocus();
      await user.keyboard('{ArrowDown}');
      expect(getByRole('button', {name: 'After'})).toHaveFocus();
    });
  });

  it('should support empty state', () => {
    render(
      <GridList aria-label="Test" renderEmptyState={() => 'No results'}>
        {[]}
      </GridList>
    );
    // JSDOM seems to pretend to be WebKit so uses role="group" instead of role="grid".
    let gridList = document.querySelector('.react-aria-GridList');
    expect(gridList).toHaveAttribute('data-empty', 'true');
  });

  it.each([false, true])('should tab through interactive empty state (shift=%s)', async shift => {
    let {getByRole} = render(
      <>
        <button>Before</button>
        <GridList
          aria-label="Test"
          renderEmptyState={() => (
            <div>
              <a href="/#">No results</a>
              <a href="/#">Another link</a>
            </div>
          )}>
          {[]}
        </GridList>
        <button>After</button>
      </>
    );

    await user.click(getByRole('button', {name: shift ? 'After' : 'Before'}));
    for (let name of shift ? ['Another link', 'No results'] : ['No results', 'Another link']) {
      await user.tab({shift});
      expect(getByRole('link', {name})).toHaveFocus();
    }
    await user.tab({shift});
    expect(getByRole('button', {name: shift ? 'Before' : 'After'})).toHaveFocus();
  });

  it('should allow text selection in an empty state input', async () => {
    let {getByRole} = render(
      <GridList
        aria-label="Test"
        selectionMode="multiple"
        renderEmptyState={() => <input aria-label="Search" defaultValue="hello" />}>
        {[]}
      </GridList>
    );

    let input = getByRole('textbox');
    await user.click(input);
    await user.keyboard('{Control>}a{/Control}x');
    expect(input).toHaveValue('x');
  });

  it('should support dynamic collections', () => {
    let items = [
      {id: 'cat', name: 'Cat'},
      {id: 'dog', name: 'Dog'}
    ];

    let {getByRole} = render(
      <GridList aria-label="Test" items={items}>
        {item => <GridListItem id={item.id}>{item.name}</GridListItem>}
      </GridList>
    );

    let gridList = getByRole('grid');
    expect(
      within(gridList)
        .getAllByRole('row')
        .map(r => r.textContent)
    ).toEqual(['Cat', 'Dog']);
  });

  it('should support onScroll', () => {
    let onScroll = jest.fn();
    let {getByRole} = renderGridList({onScroll});
    let grid = getByRole('grid');
    fireEvent.scroll(grid);
    expect(onScroll).toHaveBeenCalled();
  });

  it('should support grid layout', async () => {
    let buttonRef = React.createRef();
    let {getAllByRole} = render(
      <GridList aria-label="Test" layout="grid">
        <GridListItem id="cat">Cat</GridListItem>
        <GridListItem id="dog" textValue="Dog">
          Dog{' '}
          <Button aria-label="Info" ref={buttonRef}>
            ⓘ
          </Button>
        </GridListItem>
        <GridListItem id="kangaroo">Kangaroo</GridListItem>
      </GridList>
    );

    let items = getAllByRole('row');

    await user.tab();
    expect(document.activeElement).toBe(items[0]);

    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(items[1]);

    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(items[2]);

    await user.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(items[1]);

    await user.tab();
    expect(document.activeElement).toBe(buttonRef.current);

    await user.tab();
    expect(document.activeElement).toBe(document.body);
  });

  it('should support horizontal orientation', async () => {
    let {getAllByRole} = render(
      <GridList aria-label="Test" orientation="horizontal">
        <GridListItem id="cat">Cat</GridListItem>
        <GridListItem id="dog">Dog</GridListItem>
        <GridListItem id="kangaroo">Kangaroo</GridListItem>
      </GridList>
    );

    let items = getAllByRole('row');

    await user.tab();
    expect(document.activeElement).toBe(items[0]);

    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(items[1]);

    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(items[2]);

    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(items[1]);

    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(items[0]);
  });

  it('should support horizontal orientation with grid layout', async () => {
    let buttonRef = React.createRef();
    let {getAllByRole} = render(
      <GridList aria-label="Test" orientation="horizontal" layout="grid">
        <GridListItem id="cat">Cat</GridListItem>
        <GridListItem id="dog" textValue="Dog">
          Dog{' '}
          <Button aria-label="Info" ref={buttonRef}>
            ⓘ
          </Button>
        </GridListItem>
        <GridListItem id="kangaroo">Kangaroo</GridListItem>
      </GridList>
    );

    let items = getAllByRole('row');

    await user.tab();
    expect(document.activeElement).toBe(items[0]);

    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(items[1]);

    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(items[2]);

    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(items[1]);

    await user.tab();
    expect(document.activeElement).toBe(buttonRef.current);

    await user.tab();
    expect(document.activeElement).toBe(document.body);
  });

  it('should support selectionMode="replace" with checkboxes', async () => {
    let {getAllByRole} = renderGridList({selectionMode: 'multiple', selectionBehavior: 'replace'});
    let items = getAllByRole('row');

    await user.click(items[0]);
    await user.click(items[1]);

    expect(items[0]).toHaveAttribute('aria-selected', 'false');
    expect(items[1]).toHaveAttribute('aria-selected', 'true');
    expect(items[2]).toHaveAttribute('aria-selected', 'false');

    await user.click(within(items[2]).getByRole('checkbox'));

    expect(items[0]).toHaveAttribute('aria-selected', 'false');
    expect(items[1]).toHaveAttribute('aria-selected', 'true');
    expect(items[2]).toHaveAttribute('aria-selected', 'true');
  });

  it('should support sections', () => {
    let {getAllByRole} = render(<TestGridListSections />);

    let groups = getAllByRole('rowgroup');
    expect(groups).toHaveLength(2);

    expect(groups[0]).toHaveClass('react-aria-GridListSection');
    expect(groups[1]).toHaveClass('react-aria-GridListSection');

    expect(groups[0]).toHaveAttribute('aria-labelledby');
    expect(document.getElementById(groups[0].getAttribute('aria-labelledby'))).toHaveTextContent(
      'Favorite Animal'
    );
    expect(groups[1].getAttribute('aria-label')).toEqual('Favorite Ice Cream');
  });

  it('should update collection when moving item to a different section', () => {
    let {getAllByRole, rerender} = render(
      <GridList aria-label="Test">
        <GridListSection id="veggies">
          <GridListHeader>Veggies</GridListHeader>
          <GridListItem key="lettuce" id="lettuce">
            Lettuce
          </GridListItem>
          <GridListItem key="tomato" id="tomato">
            Tomato
          </GridListItem>
          <GridListItem key="onion" id="onion">
            Onion
          </GridListItem>
        </GridListSection>
        <GridListSection id="meats">
          <GridListHeader>Meats</GridListHeader>
          <GridListItem key="ham" id="ham">
            Ham
          </GridListItem>
          <GridListItem key="tuna" id="tuna">
            Tuna
          </GridListItem>
          <GridListItem key="tofu" id="tofu">
            Tofu
          </GridListItem>
        </GridListSection>
      </GridList>
    );

    let sections = getAllByRole('rowgroup');
    let items = within(sections[0]).getAllByRole('gridcell');
    expect(items).toHaveLength(3);
    items = within(sections[1]).getAllByRole('gridcell');
    expect(items).toHaveLength(3);

    rerender(
      <GridList aria-label="Test">
        <GridListSection id="veggies">
          <GridListHeader>Veggies</GridListHeader>
          <GridListItem key="lettuce" id="lettuce">
            Lettuce
          </GridListItem>
          <GridListItem key="tomato" id="tomato">
            Tomato
          </GridListItem>
          <GridListItem key="onion" id="onion">
            Onion
          </GridListItem>
          <GridListItem key="ham" id="ham">
            Ham
          </GridListItem>
        </GridListSection>
        <GridListSection id="meats">
          <GridListHeader>Meats</GridListHeader>
          <GridListItem key="tuna" id="tuna">
            Tuna
          </GridListItem>
          <GridListItem key="tofu" id="tofu">
            Tofu
          </GridListItem>
        </GridListSection>
      </GridList>
    );

    sections = getAllByRole('rowgroup');
    items = within(sections[0]).getAllByRole('gridcell');
    expect(items).toHaveLength(4);
    items = within(sections[1]).getAllByRole('gridcell');
    expect(items).toHaveLength(2);
  });

  describe('selectionBehavior="replace"', () => {
    // Required for proper touch detection
    installPointerEvent();
    let GridListNoCheckboxes = ({listBoxProps, itemProps}) => (
      <GridList aria-label="Test" {...listBoxProps}>
        <GridListItem {...itemProps} id="cat" textValue="Cat">
          Cat
        </GridListItem>
        <GridListItem {...itemProps} id="dog" textValue="Dog">
          Dog
        </GridListItem>
        <GridListItem {...itemProps} id="kangaroo" textValue="Kangaroo">
          Kangaroo
        </GridListItem>
      </GridList>
    );

    describe.each(['mouse', 'keyboard', 'touch'])('%s', type => {
      it('should perform selection with single selection', async () => {
        let {getByRole} = render(
          <GridListNoCheckboxes
            listBoxProps={{
              selectionMode: 'single',
              selectionBehavior: 'replace',
              onSelectionChange
            }}
          />
        );
        let gridListTester = testUtilUser.createTester('GridList', {
          user,
          root: getByRole('grid'),
          interactionType: type
        });
        let rows = gridListTester.getRows();

        for (let row of gridListTester.getRows()) {
          let checkbox = within(row).queryByRole('checkbox');
          expect(checkbox).toBeNull();
          expect(row).toHaveAttribute('aria-selected', 'false');
          expect(row).not.toHaveAttribute('data-selected');
          expect(row).toHaveAttribute('data-selection-mode', 'single');
        }

        let row2 = rows[2];
        expect(onSelectionChange).toHaveBeenCalledTimes(0);
        await gridListTester.toggleRowSelection({row: 'Kangaroo', selectionBehavior: 'replace'});
        expect(row2).toHaveAttribute('aria-selected', 'true');
        expect(row2).toHaveAttribute('data-selected', 'true');
        if (type === 'keyboard') {
          // Called twice because initial focus will select the first keyboard focused row
          expect(onSelectionChange).toHaveBeenCalledTimes(2);
        } else {
          expect(onSelectionChange).toHaveBeenCalledTimes(1);
        }
        expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(new Set(['kangaroo']));
        expect(gridListTester.getSelectedRows()).toHaveLength(1);
        expect(gridListTester.getSelectedRows()[0]).toBe(row2);

        let row1 = rows[1];
        await gridListTester.toggleRowSelection({row: row1, selectionBehavior: 'replace'});
        expect(row1).toHaveAttribute('aria-selected', 'true');
        expect(row1).toHaveAttribute('data-selected', 'true');
        expect(row2).toHaveAttribute('aria-selected', 'false');
        expect(row2).not.toHaveAttribute('data-selected');
        if (type === 'keyboard') {
          expect(onSelectionChange).toHaveBeenCalledTimes(3);
        } else {
          expect(onSelectionChange).toHaveBeenCalledTimes(2);
        }
        expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(new Set(['dog']));
        expect(gridListTester.getSelectedRows()).toHaveLength(1);
        expect(gridListTester.getSelectedRows()[0]).toBe(row1);

        await gridListTester.toggleRowSelection({row: row1, selectionBehavior: 'replace'});
        expect(row1).toHaveAttribute('aria-selected', 'false');
        expect(row1).not.toHaveAttribute('data-selected');
        expect(row2).toHaveAttribute('aria-selected', 'false');
        expect(row2).not.toHaveAttribute('data-selected');
        if (type === 'keyboard') {
          expect(onSelectionChange).toHaveBeenCalledTimes(4);
        } else {
          expect(onSelectionChange).toHaveBeenCalledTimes(3);
        }
        expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(new Set([]));
        expect(gridListTester.getSelectedRows()).toHaveLength(0);
      });

      it('should perform toggle selection in highlight mode when using modifier keys', async () => {
        let {getByRole} = render(
          <GridListNoCheckboxes
            listBoxProps={{
              selectionMode: 'multiple',
              selectionBehavior: 'replace',
              onSelectionChange
            }}
          />
        );
        let gridListTester = testUtilUser.createTester('GridList', {
          user,
          root: getByRole('grid'),
          interactionType: type
        });
        let rows = gridListTester.getRows();

        for (let row of gridListTester.getRows()) {
          let checkbox = within(row).queryByRole('checkbox');
          expect(checkbox).toBeNull();
          expect(row).toHaveAttribute('aria-selected', 'false');
          expect(row).not.toHaveAttribute('data-selected');
          expect(row).toHaveAttribute('data-selection-mode', 'multiple');
        }

        let row2 = rows[2];
        await gridListTester.toggleRowSelection({row: 'Kangaroo', selectionBehavior: 'replace'});
        expect(row2).toHaveAttribute('aria-selected', 'true');
        expect(row2).toHaveAttribute('data-selected', 'true');
        if (type === 'keyboard') {
          // Called twice because initial focus will select the first keyboard focused row, meaning we have two items selected
          expect(onSelectionChange).toHaveBeenCalledTimes(2);
          expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(
            new Set(['cat', 'kangaroo'])
          );
          expect(gridListTester.getSelectedRows()).toHaveLength(2);
          expect(gridListTester.getSelectedRows()[1]).toBe(row2);
        } else {
          expect(onSelectionChange).toHaveBeenCalledTimes(1);
          expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(new Set(['kangaroo']));
          expect(gridListTester.getSelectedRows()).toHaveLength(1);
          expect(gridListTester.getSelectedRows()[0]).toBe(row2);
        }

        let row1 = rows[1];
        await gridListTester.toggleRowSelection({row: row1, selectionBehavior: 'replace'});
        expect(row1).toHaveAttribute('aria-selected', 'true');
        expect(row1).toHaveAttribute('data-selected', 'true');
        expect(row2).toHaveAttribute('aria-selected', 'true');
        expect(row2).toHaveAttribute('data-selected', 'true');
        if (type === 'keyboard') {
          expect(onSelectionChange).toHaveBeenCalledTimes(3);
          expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(
            new Set(['cat', 'dog', 'kangaroo'])
          );
          expect(gridListTester.getSelectedRows()).toHaveLength(3);
          expect(gridListTester.getSelectedRows()[1]).toBe(row1);
          expect(gridListTester.getSelectedRows()[2]).toBe(row2);
        } else {
          expect(onSelectionChange).toHaveBeenCalledTimes(2);
          expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(
            new Set(['dog', 'kangaroo'])
          );
          expect(gridListTester.getSelectedRows()).toHaveLength(2);
          expect(gridListTester.getSelectedRows()[0]).toBe(row1);
          expect(gridListTester.getSelectedRows()[1]).toBe(row2);
        }

        // With modifier key, you should be able to deselect on press of the same row
        await gridListTester.toggleRowSelection({row: row1, selectionBehavior: 'replace'});
        expect(row1).toHaveAttribute('aria-selected', 'false');
        expect(row1).not.toHaveAttribute('data-selected');
        expect(row2).toHaveAttribute('aria-selected', 'true');
        expect(row2).toHaveAttribute('data-selected', 'true');
        if (type === 'keyboard') {
          expect(onSelectionChange).toHaveBeenCalledTimes(4);
          expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(
            new Set(['cat', 'kangaroo'])
          );
          expect(gridListTester.getSelectedRows()).toHaveLength(2);
          expect(gridListTester.getSelectedRows()[1]).toBe(row2);
        } else {
          expect(onSelectionChange).toHaveBeenCalledTimes(3);
          expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(new Set(['kangaroo']));
          expect(gridListTester.getSelectedRows()).toHaveLength(1);
          expect(gridListTester.getSelectedRows()[0]).toBe(row2);
        }
      });

      it('should perform replace selection in highlight mode when not using modifier keys', async () => {
        let {getByRole} = render(
          <GridListNoCheckboxes
            listBoxProps={{
              selectionMode: 'multiple',
              selectionBehavior: 'replace',
              onSelectionChange
            }}
          />
        );
        let gridListTester = testUtilUser.createTester('GridList', {
          user,
          root: getByRole('grid'),
          interactionType: type
        });
        let rows = gridListTester.getRows();

        for (let row of gridListTester.getRows()) {
          let checkbox = within(row).queryByRole('checkbox');
          expect(checkbox).toBeNull();
          expect(row).toHaveAttribute('aria-selected', 'false');
          expect(row).not.toHaveAttribute('data-selected');
          expect(row).toHaveAttribute('data-selection-mode', 'multiple');
        }

        let row2 = rows[2];
        await gridListTester.toggleRowSelection({row: 'Kangaroo'});
        expect(row2).toHaveAttribute('aria-selected', 'true');
        expect(row2).toHaveAttribute('data-selected', 'true');
        if (type === 'keyboard') {
          // Called multiple times since selection changes on option focus as we arrow down to the target option
          expect(onSelectionChange).toHaveBeenCalledTimes(3);
        } else {
          expect(onSelectionChange).toHaveBeenCalledTimes(1);
        }
        expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(new Set(['kangaroo']));
        expect(gridListTester.getSelectedRows()).toHaveLength(1);
        expect(gridListTester.getSelectedRows()[0]).toBe(row2);

        let row1 = rows[1];
        await gridListTester.toggleRowSelection({row: row1});
        if (type !== 'touch') {
          expect(row1).toHaveAttribute('aria-selected', 'true');
          expect(row1).toHaveAttribute('data-selected', 'true');
          expect(row2).toHaveAttribute('aria-selected', 'false');
          expect(row2).not.toHaveAttribute('data-selected');
          if (type === 'keyboard') {
            expect(onSelectionChange).toHaveBeenCalledTimes(4);
          } else {
            expect(onSelectionChange).toHaveBeenCalledTimes(2);
          }
          expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(new Set(['dog']));
          expect(gridListTester.getSelectedRows()).toHaveLength(1);
          expect(gridListTester.getSelectedRows()[0]).toBe(row1);

          // pressing without modifier keys won't deselect the row
          await gridListTester.toggleRowSelection({row: row1});
          expect(row1).toHaveAttribute('aria-selected', 'true');
          expect(row1).toHaveAttribute('data-selected', 'true');
          if (type === 'keyboard') {
            expect(onSelectionChange).toHaveBeenCalledTimes(4);
          } else {
            expect(onSelectionChange).toHaveBeenCalledTimes(2);
          }
          expect(gridListTester.getSelectedRows()).toHaveLength(1);
        } else {
          // touch always behaves as toggle
          expect(row1).toHaveAttribute('aria-selected', 'true');
          expect(row1).toHaveAttribute('data-selected', 'true');
          expect(row2).toHaveAttribute('aria-selected', 'true');
          expect(row2).toHaveAttribute('data-selected', 'true');
          expect(onSelectionChange).toHaveBeenCalledTimes(2);
          expect(new Set(onSelectionChange.mock.calls[1][0])).toEqual(new Set(['dog', 'kangaroo']));
          expect(gridListTester.getSelectedRows()).toHaveLength(2);
          expect(gridListTester.getSelectedRows()[0]).toBe(row1);

          await gridListTester.toggleRowSelection({row: row1});
          expect(row1).toHaveAttribute('aria-selected', 'false');
          expect(row1).not.toHaveAttribute('data-selected');
          expect(onSelectionChange).toHaveBeenCalledTimes(3);
          expect(new Set(onSelectionChange.mock.calls[2][0])).toEqual(new Set(['kangaroo']));
          expect(gridListTester.getSelectedRows()).toHaveLength(1);
          expect(gridListTester.getSelectedRows()[0]).toBe(row2);
        }
      });
    });
  });

  it('should support virtualizer', async () => {
    let items = [];
    for (let i = 0; i < 50; i++) {
      items.push({id: i, name: 'Item ' + i});
    }

    jest.spyOn(window.HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => 100);
    jest.spyOn(window.HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => 100);

    let {getByRole, getAllByRole} = render(
      <Virtualizer layout={ListLayout} layoutOptions={{rowHeight: 25}}>
        <GridList aria-label="Test" items={items}>
          {item => <GridListItem>{item.name}</GridListItem>}
        </GridList>
      </Virtualizer>
    );

    let rows = getAllByRole('row');
    expect(rows).toHaveLength(7);
    expect(rows.map(r => r.textContent)).toEqual([
      'Item 0',
      'Item 1',
      'Item 2',
      'Item 3',
      'Item 4',
      'Item 5',
      'Item 6'
    ]);
    for (let row of rows) {
      expect(row).toHaveAttribute('aria-rowindex');
    }

    let grid = getByRole('grid');
    grid.scrollTop = 200;
    fireEvent.scroll(grid);

    rows = getAllByRole('row');
    expect(rows).toHaveLength(8);
    expect(rows.map(r => r.textContent)).toEqual([
      'Item 7',
      'Item 8',
      'Item 9',
      'Item 10',
      'Item 11',
      'Item 12',
      'Item 13',
      'Item 14'
    ]);

    await user.tab();
    await user.keyboard('{End}');

    rows = getAllByRole('row');
    expect(rows).toHaveLength(9);
    expect(rows.map(r => r.textContent)).toEqual([
      'Item 7',
      'Item 8',
      'Item 9',
      'Item 10',
      'Item 11',
      'Item 12',
      'Item 13',
      'Item 14',
      'Item 49'
    ]);
  });

  describe('virtualized grid layout with sections', () => {
    let sections = [];
    for (let s = 0; s < 2; s++) {
      let items = [];
      for (let i = 0; i < 6; i++) {
        let id = s * 6 + i;
        items.push({id, name: `Item ${id}`});
      }
      sections.push({id: `section-${s}`, name: `Section ${s}`, children: items});
    }

    let renderSectionedGrid = () =>
      render(
        <Virtualizer
          layout={GridLayout}
          layoutOptions={{
            minItemSize: new Size(100, 100),
            maxItemSize: new Size(100, 100),
            minSpace: new Size(10, 10),
            // Use fixed sizes so items are not measured, since jsdom has no layout.
            preserveAspectRatio: true,
            headingSize: 20
          }}>
          <GridList layout="grid" aria-label="Test" items={sections}>
            {section => (
              <GridListSection>
                <GridListHeader>{section.name}</GridListHeader>
                <Collection items={section.children}>
                  {item => <GridListItem>{item.name}</GridListItem>}
                </Collection>
              </GridListSection>
            )}
          </GridList>
        </Virtualizer>
      );

    it('should render section headers as rows and virtualize offscreen sections', () => {
      let clientWidth = jest
        .spyOn(window.HTMLElement.prototype, 'clientWidth', 'get')
        .mockImplementation(() => 330);
      let clientHeight = jest
        .spyOn(window.HTMLElement.prototype, 'clientHeight', 'get')
        .mockImplementation(() => 200);

      let {getByRole, getAllByRole} = renderSectionedGrid();

      let groups = getAllByRole('rowgroup');
      expect(groups).toHaveLength(2);

      // With a 330x200 viewport and 100px items, section 1 (header + 2 rows of 3 items)
      // is fully visible. Section 2 begins below the overscanned rect, so only its
      // header is added (headers of visible sections are always included).
      let rows = getAllByRole('row');
      expect(rows.map(r => r.textContent)).toEqual([
        'Section 0',
        'Item 0',
        'Item 1',
        'Item 2',
        'Item 3',
        'Item 4',
        'Item 5',
        'Section 1'
      ]);

      // Items in the second section appear after scrolling, and the first
      // section is virtualized out.
      let grid = getByRole('grid');
      grid.scrollTop = 300;
      fireEvent.scroll(grid);

      rows = getAllByRole('row');
      expect(rows.map(r => r.textContent)).toEqual([
        'Section 1',
        'Item 6',
        'Item 7',
        'Item 8',
        'Item 9',
        'Item 10',
        'Item 11'
      ]);

      clientWidth.mockRestore();
      clientHeight.mockRestore();
    });

    it('should support keyboard navigation across section boundaries', async () => {
      let clientWidth = jest
        .spyOn(window.HTMLElement.prototype, 'clientWidth', 'get')
        .mockImplementation(() => 330);
      let clientHeight = jest
        .spyOn(window.HTMLElement.prototype, 'clientHeight', 'get')
        .mockImplementation(() => 200);

      renderSectionedGrid();

      await user.tab();
      expect(document.activeElement).toHaveTextContent('Item 0');

      // Down within the first section.
      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toHaveTextContent('Item 3');

      // Down across the section boundary keeps the same column,
      // skipping the section header.
      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toHaveTextContent('Item 6');

      await user.keyboard('{ArrowRight}');
      expect(document.activeElement).toHaveTextContent('Item 7');

      // Back up across the section boundary.
      await user.keyboard('{ArrowUp}');
      expect(document.activeElement).toHaveTextContent('Item 4');

      // Jump to the last item, which is outside the visible rect.
      await user.keyboard('{End}');
      expect(document.activeElement).toHaveTextContent('Item 11');

      clientWidth.mockRestore();
      clientHeight.mockRestore();
    });
  });

  it('should support rendering a TagGroup inside a GridListItem', async () => {
    let buttonRef = React.createRef();
    let {getAllByRole} = render(
      <GridList aria-label="Test">
        <GridListItem data-test-id="grid-list" id="tags" textValue="tags">
          <TagGroup aria-label="Tag group">
            <TagList>
              <Tag id="1">Tag 1</Tag>
              <Tag id="2">Tag 2</Tag>
              <Tag id="3">Tag 3</Tag>
            </TagList>
          </TagGroup>
        </GridListItem>
        <GridListItem id="dog" textValue="Dog">
          Dog{' '}
          <Button aria-label="Info" ref={buttonRef}>
            ⓘ
          </Button>
        </GridListItem>
        <GridListItem id="kangaroo">Kangaroo</GridListItem>
      </GridList>
    );

    let items = getAllByRole('grid')[0].children;
    let tags = within(items[0]).getAllByRole('row');

    await user.tab();
    expect(document.activeElement).toBe(items[0]);

    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(tags[0]);

    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(tags[1]);

    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(items[1]);

    await user.tab();
    expect(document.body).toHaveFocus();
  });

  it('should support rendering a TagGroup with tabbing navigation inside a GridListItem', async () => {
    let buttonRef = React.createRef();
    let onRemove = jest.fn();
    let {getAllByRole} = render(
      <GridList aria-label="Test" keyboardNavigationBehavior="tab">
        <GridListItem data-test-id="grid-list" id="tags" textValue="tags">
          <TagGroup aria-label="Tag group" onRemove={onRemove}>
            <TagList>
              <Tag id="1" textValue="Tag 1">
                Tag 1<Button slot="remove">X</Button>
              </Tag>
              <Tag id="2" textValue="Tag 2">
                Tag 2<Button slot="remove">X</Button>
              </Tag>
              <Tag id="3" textValue="Tag 3">
                Tag 3<Button slot="remove">X</Button>
              </Tag>
            </TagList>
          </TagGroup>
        </GridListItem>
        <GridListItem id="dog" textValue="Dog">
          Dog{' '}
          <Button aria-label="Info" ref={buttonRef}>
            ⓘ
          </Button>
        </GridListItem>
        <GridListItem id="kangaroo">Kangaroo</GridListItem>
      </GridList>
    );

    let items = getAllByRole('grid')[0].children;
    let tags = within(items[0]).getAllByRole('row');

    await user.tab();
    expect(document.activeElement).toBe(items[0]);

    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(items[0]);

    await user.tab();
    expect(document.activeElement).toBe(tags[0]);

    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(tags[1]);

    await user.tab();
    expect(document.activeElement).toBe(within(tags[1]).getByRole('button'));

    await user.keyboard(' ');
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenLastCalledWith(new Set(['2']));

    await user.tab({shift: true});
    expect(document.activeElement).toBe(tags[1]);

    // For some reason "await user.tab({shift: true});"" doesn't seem to follow the correct behavior when coercing focus to the collection before
    // letting the browser handle the tab event so we simulate this
    fireEvent.keyDown(document.activeElement, {key: 'Tab', shiftKey: true});
    let walker = getFocusableTreeWalker(document.body, {tabbable: true});
    walker.currentNode = document.activeElement;
    act(() => {
      walker.previousNode().focus();
    });
    fireEvent.keyUp(document.activeElement, {key: 'Tab', shiftKey: true});
    expect(document.activeElement).toBe(items[0]);
  });

  it('should not propagate the checkbox context from selection into other cells', async () => {
    let tree = render(
      <GridList aria-label="Test" selectionMode="multiple">
        <GridListItem id="dialog" textValue="dialog">
          <DialogTrigger>
            <Button>Open</Button>
            <Modal>
              <Dialog>
                <Checkbox>
                  <Label>Agree</Label>
                </Checkbox>
              </Dialog>
            </Modal>
          </DialogTrigger>
        </GridListItem>
        <GridListItem id="dog" textValue="Dog">
          Dog
        </GridListItem>
        <GridListItem id="kangaroo">Kangaroo</GridListItem>
      </GridList>
    );

    await user.click(tree.getByRole('button'));
    let checkbox = tree.getByRole('checkbox');
    expect(checkbox).toBeInTheDocument();
  });

  it('should support nested collections with colliding keys', async () => {
    let {container} = render(
      <GridList aria-label="CardView" keyboardNavigationBehavior="Tab">
        <GridListItem id="1" textValue="Card">
          <GridList aria-label="Previews">
            <GridListItem id="1">Paco de Lucia</GridListItem>
          </GridList>
        </GridListItem>
      </GridList>
    );

    let itemMap = new Map();
    let items = container.querySelectorAll('[data-key]');

    for (let item of items) {
      if (item instanceof HTMLElement) {
        let key = item.dataset.collection + ':' + item.dataset.key;
        expect(itemMap.has(key)).toBe(false);
        itemMap.set(key, item);
      }
    }
  });

  describe('drag and drop', () => {
    it('should support drag button slot', () => {
      let {getAllByRole} = render(<DraggableGridList />);
      let button = getAllByRole('button')[0];
      expect(button).toHaveAttribute('aria-label', 'Drag Cat');
    });

    it('should start after the last item when all items are selected', async () => {
      function SelectAllGridList() {
        let {dragAndDropHooks} = useDragAndDrop({
          getItems: keys => [...keys].map(key => ({'text/plain': key})),
          onReorder: () => {}
        });
        return (
          <GridList
            aria-label="Test"
            selectionMode="multiple"
            defaultSelectedKeys="all"
            dragAndDropHooks={dragAndDropHooks}>
            <GridListItem id="cat" textValue="Cat">
              <Button slot="drag">≡</Button>
              Cat
            </GridListItem>
            <GridListItem id="dog" textValue="Dog">
              <Button slot="drag">≡</Button>
              Dog
            </GridListItem>
            <GridListItem id="kangaroo" textValue="Kangaroo">
              <Button slot="drag">≡</Button>
              Kangaroo
            </GridListItem>
          </GridList>
        );
      }

      let {getAllByRole} = render(<SelectAllGridList />);
      let rows = getAllByRole('row');
      act(() => rows[2].focus());
      await user.keyboard('{ArrowRight}{Enter}');
      act(() => jest.runAllTimers());

      expect(document.activeElement).toHaveAttribute('aria-label', 'Insert after Kangaroo');
      await user.keyboard('{Escape}');
    });

    describe('pointerDragSource', () => {
      describe('after touch selection', () => {
        installPointerEvent();

        it.each([
          ['item', 'touch'],
          ['item', 'mouse'],
          ['handle', 'touch'],
          ['handle', 'mouse']
        ])(
          'should drag from the %s with %s after long pressing to select',
          async (pointerDragSource, pointerType) => {
            let onDragStart = jest.fn();
            let onDragEnd = jest.fn();
            let onAction = jest.fn();
            function SelectableGridList() {
              let {dragAndDropHooks} = useDragAndDrop({
                pointerDragSource,
                getItems: keys => [...keys].map(key => ({'text/plain': key})),
                onDragStart,
                onDragEnd
              });
              return (
                <GridList
                  aria-label="Test"
                  selectionMode="multiple"
                  onAction={onAction}
                  dragAndDropHooks={dragAndDropHooks}>
                  <GridListItem id="cat" textValue="Cat">
                    <Button slot="drag">≡</Button>
                    Cat
                  </GridListItem>
                </GridList>
              );
            }

            let {getByRole} = render(<SelectableGridList />);
            let row = getByRole('row');
            await user.pointer({target: row, keys: '[TouchA>]'});
            act(() => jest.advanceTimersByTime(800));
            expect(row).toHaveAttribute('aria-selected', 'true');

            let dataTransfer = new DataTransfer();
            if (pointerDragSource === 'item') {
              for (let target of [row, within(row).getByRole('gridcell')]) {
                let event = new DragEvent('dragstart', {dataTransfer, clientX: 0, clientY: 0});
                fireEvent(target, event);
                expect(event.defaultPrevented).toBe(true);
                expect(onDragStart).not.toHaveBeenCalled();
              }
            }
            await user.pointer({target: row, keys: '[/TouchA]'});

            let source = pointerDragSource === 'handle' ? within(row).getByRole('button') : row;
            let pointer = pointerType === 'touch' ? 'TouchA' : 'MouseLeft';
            await user.pointer({target: source, keys: `[${pointer}>]`});
            fireEvent(source, new DragEvent('dragstart', {dataTransfer, clientX: 0, clientY: 0}));
            act(() => jest.runAllTimers());
            expect(onDragStart).toHaveBeenCalledTimes(1);
            expect(onDragStart).toHaveBeenCalledWith(
              expect.objectContaining({keys: new Set(['cat'])})
            );
            expect(row).toHaveAttribute('data-dragging', 'true');
            expect(row).toHaveAttribute('aria-selected', 'true');

            fireEvent(source, new DragEvent('dragend', {dataTransfer, clientX: 0, clientY: 0}));
            await user.pointer({target: source, keys: `[/${pointer}]`});
            act(() => jest.runAllTimers());
            expect(onDragEnd).toHaveBeenCalledTimes(1);
            expect(row).not.toHaveAttribute('data-dragging');
            expect(onAction).not.toHaveBeenCalled();
          }
        );

        it.each(['none', 'handle'])(
          'should prevent native dragging of item content on touch when long press selects (dnd: %s)',
          async mode => {
            function SelectableGridList() {
              let {dragAndDropHooks} = useDragAndDrop({
                pointerDragSource: 'handle',
                getItems: keys => [...keys].map(key => ({'text/plain': key}))
              });
              return (
                <GridList
                  aria-label="Test"
                  selectionMode="multiple"
                  onAction={() => {}}
                  dragAndDropHooks={mode === 'handle' ? dragAndDropHooks : undefined}>
                  <GridListItem id="cat" textValue="Cat">
                    {mode === 'handle' && <Button slot="drag">≡</Button>}
                    <img alt="Cat" />
                  </GridListItem>
                </GridList>
              );
            }

            let {getByRole} = render(<SelectableGridList />);
            let img = getByRole('img');
            await user.pointer({target: img, keys: '[TouchA>]'});
            let event = new DragEvent('dragstart', {
              dataTransfer: new DataTransfer(),
              clientX: 0,
              clientY: 0
            });
            fireEvent(img, event);
            expect(event.defaultPrevented).toBe(true);
            await user.pointer({target: img, keys: '[/TouchA]'});
          }
        );
      });

      it('should allow dragging from anywhere on the item by default', () => {
        let onDragStart = jest.fn();
        let {getAllByRole} = render(<DraggableGridList onDragStart={onDragStart} />);
        let row = getAllByRole('row')[0];
        let button = within(row).getAllByRole('button')[0];
        expect(button).toHaveAttribute('aria-label', 'Drag Cat');
        expect(row).toHaveAttribute('draggable', 'true');
        expect(button).not.toHaveAttribute('draggable');
        expect(button).toHaveStyle({pointerEvents: 'none'});

        let dataTransfer = new DataTransfer();
        fireEvent(row, new DragEvent('dragstart', {dataTransfer, clientX: 0, clientY: 0}));
        act(() => jest.runAllTimers());
        expect(onDragStart).toHaveBeenCalledTimes(1);
      });

      it('should only allow pointer dragging from the drag button when set to "handle"', () => {
        let onDragStart = jest.fn();
        let {getAllByRole} = render(
          <DraggableGridList pointerDragSource="handle" onDragStart={onDragStart} />
        );
        let row = getAllByRole('row')[0];
        let button = within(row).getAllByRole('button')[0];
        expect(button).toHaveAttribute('aria-label', 'Drag Cat');
        expect(row).not.toHaveAttribute('draggable');
        expect(button).toHaveAttribute('draggable', 'true');
        expect(button).not.toHaveStyle({pointerEvents: 'none'});

        for (let pointerType of ['mouse', 'touch']) {
          let content = within(row).getByText('Cat');
          let dataTransfer = new DataTransfer();
          fireEvent.pointerDown(content, {pointerType, button: 0, pointerId: 1});
          fireEvent(content, new DragEvent('dragstart', {dataTransfer, clientX: 0, clientY: 0}));
          act(() => jest.runAllTimers());
          expect(onDragStart).not.toHaveBeenCalled();
          expect(row).not.toHaveAttribute('data-dragging');
        }

        let dataTransfer = new DataTransfer();
        fireEvent.pointerDown(button, {pointerType: 'mouse', button: 0, pointerId: 1});
        fireEvent(button, new DragEvent('dragstart', {dataTransfer, clientX: 0, clientY: 0}));
        act(() => jest.runAllTimers());
        expect(onDragStart).toHaveBeenCalledTimes(1);
        expect(onDragStart).toHaveBeenCalledWith(expect.objectContaining({keys: new Set(['cat'])}));
        expect(row).toHaveAttribute('data-dragging', 'true');
        expect(dataTransfer._dragImage.node).toBe(row);

        fireEvent(button, new DragEvent('dragend', {dataTransfer, clientX: 0, clientY: 0}));
        act(() => jest.runAllTimers());
        expect(row).not.toHaveAttribute('data-dragging');
      });

      it('should position custom drag previews relative to the item when set to "handle"', () => {
        // Place the handle at the item's far edge (e.g. RTL) so item and handle offsets differ.
        jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
          if (this.getAttribute('role') === 'row') {
            return {x: 100, y: 50, width: 300, height: 40, top: 50, left: 100};
          }
          if (this.getAttribute('slot') === 'drag') {
            return {x: 380, y: 60, width: 20, height: 20, top: 60, left: 380};
          }
          return {x: 0, y: 0, width: 300, height: 40, top: 0, left: 0};
        });

        try {
          let {getAllByRole} = render(
            <DraggableGridList
              pointerDragSource="handle"
              renderDragPreview={() => <div>Drag preview</div>}
            />
          );
          let row = getAllByRole('row')[0];
          let button = within(row).getAllByRole('button')[0];

          let dataTransfer = new DataTransfer();
          fireEvent(button, new DragEvent('dragstart', {dataTransfer, clientX: 390, clientY: 70}));
          expect(dataTransfer._dragImage.node.textContent).toBe('Drag preview');
          expect(dataTransfer._dragImage.x).toBe(290);
          expect(dataTransfer._dragImage.y).toBe(20);

          fireEvent(button, new DragEvent('dragend', {dataTransfer, clientX: 390, clientY: 70}));
          act(() => jest.runAllTimers());
        } finally {
          jest.restoreAllMocks();
        }
      });

      it('should ignore native drag events from item content when set to "handle"', () => {
        let onDragStart = jest.fn();
        let onDragEnd = jest.fn();
        let {getAllByRole} = render(
          <DraggableGridList
            pointerDragSource="handle"
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
          />
        );
        let row = getAllByRole('row')[0];
        let content = within(row).getByText('Cat');
        let dataTransfer = new DataTransfer();
        let event = new DragEvent('dragstart', {dataTransfer, clientX: 0, clientY: 0});
        fireEvent(content, event);
        fireEvent(content, new DragEvent('drag', {dataTransfer, clientX: 1, clientY: 1}));
        fireEvent(content, new DragEvent('dragend', {dataTransfer, clientX: 1, clientY: 1}));
        act(() => jest.runAllTimers());
        expect(event.defaultPrevented).toBe(false);
        expect(dataTransfer._dragImage).toBeUndefined();
        expect(onDragStart).not.toHaveBeenCalled();
        expect(onDragEnd).not.toHaveBeenCalled();
      });

      it.each([
        ['item', 'false'],
        ['handle', 'true']
      ])(
        'should select on mouse down only when pointerDragSource is "handle" (%s)',
        async (pointerDragSource, selectedOnPressStart) => {
          function SelectableGridList() {
            let {dragAndDropHooks} = useDragAndDrop({
              pointerDragSource,
              getItems: keys => [...keys].map(key => ({'text/plain': key}))
            });
            return (
              <GridList
                aria-label="Test"
                selectionMode="multiple"
                dragAndDropHooks={dragAndDropHooks}>
                <GridListItem id="cat" textValue="Cat">
                  <Button slot="drag">≡</Button>
                  Cat
                </GridListItem>
              </GridList>
            );
          }

          let {getByRole, getByText} = render(<SelectableGridList />);
          let row = getByRole('row');
          await user.pointer({target: getByText('Cat'), keys: '[MouseLeft>]'});
          expect(row).toHaveAttribute('aria-selected', selectedOnPressStart);
          await user.pointer({target: getByText('Cat'), keys: '[/MouseLeft]'});
          expect(row).toHaveAttribute('aria-selected', 'true');
        }
      );

      it('should support keyboard dragging via the drag button when set to "handle"', async () => {
        let onDragStart = jest.fn();
        let {getAllByRole} = render(
          <DraggableGridList pointerDragSource="handle" onDragStart={onDragStart} />
        );
        let button = within(getAllByRole('row')[0]).getAllByRole('button')[0];
        act(() => button.focus());
        await user.keyboard('{Enter}');
        act(() => jest.runAllTimers());
        expect(onDragStart).toHaveBeenCalledTimes(1);
        await user.keyboard('{Escape}');
        act(() => jest.runAllTimers());
      });
    });

    it('should render drop indicators', async () => {
      let onReorder = jest.fn();
      let {getAllByRole} = render(
        <DraggableGridList
          onReorder={onReorder}
          renderDropIndicator={target => <DropIndicator target={target}>Test</DropIndicator>}
        />
      );
      await user.tab();
      await user.keyboard('{ArrowRight}');
      await user.keyboard('{Enter}');
      act(() => jest.runAllTimers());

      let rows = getAllByRole('row');
      expect(rows).toHaveLength(5);
      expect(rows[0]).toHaveAttribute('class', 'react-aria-DropIndicator');
      expect(rows[0]).not.toHaveAttribute('data-drop-target', 'true');
      expect(rows[0]).toHaveTextContent('Test');
      expect(within(rows[0]).getByRole('button')).toHaveAttribute(
        'aria-label',
        'Insert before Cat'
      );
      expect(rows[2]).toHaveAttribute('class', 'react-aria-DropIndicator');
      expect(rows[2]).toHaveAttribute('data-drop-target');
      expect(within(rows[2]).getByRole('button')).toHaveAttribute(
        'aria-label',
        'Insert between Cat and Dog'
      );
      expect(rows[3]).toHaveAttribute('class', 'react-aria-DropIndicator');
      expect(rows[3]).not.toHaveAttribute('data-drop-target');
      expect(within(rows[3]).getByRole('button')).toHaveAttribute(
        'aria-label',
        'Insert between Dog and Kangaroo'
      );
      expect(rows[4]).toHaveAttribute('class', 'react-aria-DropIndicator');
      expect(rows[4]).not.toHaveAttribute('data-drop-target');
      expect(within(rows[4]).getByRole('button')).toHaveAttribute(
        'aria-label',
        'Insert after Kangaroo'
      );

      await user.keyboard('{ArrowDown}');

      expect(document.activeElement).toHaveAttribute(
        'aria-label',
        'Insert between Dog and Kangaroo'
      );
      expect(rows[0]).not.toHaveAttribute('data-drop-target', 'true');
      expect(rows[2]).not.toHaveAttribute('data-drop-target', 'true');
      expect(rows[3]).toHaveAttribute('data-drop-target', 'true');

      await user.keyboard('{Enter}');
      act(() => jest.runAllTimers());

      expect(onReorder).toHaveBeenCalledTimes(1);
    });

    it('should not skip drop positions before/after a disabled item', async () => {
      let onReorder = jest.fn();
      render(<DraggableGridList disabledKeys={['dog']} onReorder={onReorder} />);
      await user.tab();
      await user.keyboard('{ArrowRight}');
      await user.keyboard('{Enter}');
      act(() => jest.runAllTimers());
      expect(document.activeElement).toHaveAttribute('aria-label', 'Insert between Cat and Dog');
      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toHaveAttribute(
        'aria-label',
        'Insert between Dog and Kangaroo'
      );
      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toHaveAttribute('aria-label', 'Insert after Kangaroo');
      await user.keyboard('{Escape}');
      act(() => jest.runAllTimers());
    });

    it('should support dropping on rows', async () => {
      let onItemDrop = jest.fn();
      let {getAllByRole} = render(
        <>
          <DraggableGridList />
          <DraggableGridList onItemDrop={onItemDrop} />
        </>
      );

      await user.tab();
      await user.keyboard('{ArrowRight}');
      await user.keyboard('{Enter}');
      act(() => jest.runAllTimers());

      let grids = getAllByRole('grid');
      let rows = within(grids[1]).getAllByRole('row');
      expect(rows).toHaveLength(3);
      expect(within(rows[0]).getByRole('button')).toHaveAttribute('aria-label', 'Drop on Cat');
      expect(rows[0].nextElementSibling).toHaveAttribute('data-drop-target', 'true');
      expect(within(rows[1]).getByRole('button')).toHaveAttribute('aria-label', 'Drop on Dog');
      expect(rows[1].nextElementSibling).not.toHaveAttribute('data-drop-target');
      expect(within(rows[2]).getByRole('button')).toHaveAttribute('aria-label', 'Drop on Kangaroo');
      expect(rows[2].nextElementSibling).not.toHaveAttribute('data-drop-target');

      expect(document.activeElement).toBe(within(rows[0]).getByRole('button'));

      await user.keyboard('{Enter}');
      act(() => jest.runAllTimers());

      expect(onItemDrop).toHaveBeenCalledTimes(1);
    });

    it('should support dropping on the root', async () => {
      let onRootDrop = jest.fn();
      let {getAllByRole} = render(
        <>
          <DraggableGridList />
          <DraggableGridList onRootDrop={onRootDrop} />
        </>
      );

      await user.tab();
      await user.keyboard('{ArrowRight}');
      await user.keyboard('{Enter}');
      act(() => jest.runAllTimers());

      let grids = getAllByRole('grid');
      let rows = within(grids[1]).getAllByRole('row');
      expect(rows).toHaveLength(1);
      expect(within(rows[0]).getByRole('button')).toHaveAttribute('aria-label', 'Drop on');
      expect(document.activeElement).toBe(within(rows[0]).getByRole('button'));
      expect(grids[1]).toHaveAttribute('data-drop-target', 'true');

      await user.keyboard('{Enter}');
      act(() => jest.runAllTimers());

      expect(onRootDrop).toHaveBeenCalledTimes(1);
    });

    it('should support dropping with horizontal arrow keys when orientation is horizontal', async () => {
      let onReorder = jest.fn();
      let {getAllByRole} = render(
        <DraggableGridList
          orientation="horizontal"
          onReorder={onReorder}
          renderDropIndicator={target => <DropIndicator target={target}>Test</DropIndicator>}
        />
      );

      await user.tab();
      await user.keyboard('{ArrowRight}');
      await user.keyboard('{Enter}');
      act(() => jest.runAllTimers());

      let rows = getAllByRole('row');
      expect(rows[2]).toHaveAttribute('data-drop-target');
      expect(within(rows[2]).getByRole('button')).toHaveAttribute(
        'aria-label',
        'Insert between Cat and Dog'
      );

      await user.keyboard('{ArrowRight}');
      expect(rows[3]).toHaveAttribute('data-drop-target', 'true');
      expect(document.activeElement).toHaveAttribute(
        'aria-label',
        'Insert between Dog and Kangaroo'
      );

      await user.keyboard('{ArrowLeft}');
      expect(rows[2]).toHaveAttribute('data-drop-target', 'true');

      await user.keyboard('{Enter}');
      act(() => jest.runAllTimers());

      expect(onReorder).toHaveBeenCalledTimes(1);
    });

    it('should support drag and drop with sections', async () => {
      let onReorder = jest.fn();
      let onMove = jest.fn();
      let SectionedDraggableGridList = () => {
        let {dragAndDropHooks} = useDragAndDrop({
          getItems: keys => [...keys].map(key => ({'text/plain': key})),
          onReorder,
          onMove,
          renderDropIndicator: target => <DropIndicator target={target} />
        });

        return (
          <GridList aria-label="Test" dragAndDropHooks={dragAndDropHooks}>
            <GridListSection id="animals">
              <GridListHeader>Animals</GridListHeader>
              <GridListItem id="cat" textValue="Cat">
                <Button slot="drag">≡</Button> Cat
              </GridListItem>
              <GridListItem id="dog" textValue="Dog">
                <Button slot="drag">≡</Button> Dog
              </GridListItem>
            </GridListSection>
            <GridListSection id="ice-cream">
              <GridListHeader>Ice Cream</GridListHeader>
              <GridListItem id="vanilla" textValue="Vanilla">
                <Button slot="drag">≡</Button> Vanilla
              </GridListItem>
              <GridListItem id="chocolate" textValue="Chocolate">
                <Button slot="drag">≡</Button> Chocolate
              </GridListItem>
            </GridListSection>
          </GridList>
        );
      };

      let {getByRole, getAllByRole} = render(<SectionedDraggableGridList />);

      let rects = {
        cat: {x: 0, y: 20, top: 20, left: 0, bottom: 50, right: 100, width: 100, height: 30},
        dog: {x: 0, y: 50, top: 50, left: 0, bottom: 80, right: 100, width: 100, height: 30},
        vanilla: {x: 0, y: 100, top: 100, left: 0, bottom: 130, right: 100, width: 100, height: 30},
        chocolate: {
          x: 0,
          y: 130,
          top: 130,
          left: 0,
          bottom: 160,
          right: 100,
          width: 100,
          height: 30
        }
      };

      let spy = jest
        .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        .mockImplementation(function () {
          if (this.getAttribute('role') === 'grid') {
            return {x: 0, y: 0, top: 0, left: 0, bottom: 200, right: 100, width: 100, height: 200};
          }
          return (
            rects[this.getAttribute('data-key')] || {
              x: 0,
              y: 0,
              top: 0,
              left: 0,
              bottom: 0,
              right: 0,
              width: 0,
              height: 0
            }
          );
        });

      try {
        let grid = getByRole('grid');
        let rows = getAllByRole('row').filter(r => r.hasAttribute('data-key'));
        let dataTransfer = new DataTransfer();

        // Reorder within the same section
        fireEvent(rows[1], new DragEvent('dragstart', {dataTransfer, clientX: 10, clientY: 60}));
        act(() => jest.runAllTimers());

        fireEvent(grid, new DragEvent('dragenter', {dataTransfer, clientX: 50, clientY: 22}));
        fireEvent(grid, new DragEvent('dragover', {dataTransfer, clientX: 50, clientY: 22}));

        expect(grid).not.toHaveAttribute('data-drop-target', 'true');
        let activeIndicator = grid.querySelector('.react-aria-DropIndicator[data-drop-target]');
        expect(activeIndicator).not.toBeNull();

        await act(async () => {
          fireEvent(grid, new DragEvent('drop', {dataTransfer, clientX: 50, clientY: 22}));
        });
        act(() => jest.runAllTimers());

        expect(onReorder).toHaveBeenCalledTimes(1);
        expect(onReorder).toHaveBeenCalledWith(
          expect.objectContaining({
            keys: new Set(['dog']),
            target: {
              type: 'item',
              key: 'cat',
              dropPosition: 'before'
            }
          })
        );

        // Move across sections
        dataTransfer = new DataTransfer();
        fireEvent(rows[0], new DragEvent('dragstart', {dataTransfer, clientX: 10, clientY: 30}));
        act(() => jest.runAllTimers());

        fireEvent(grid, new DragEvent('dragenter', {dataTransfer, clientX: 50, clientY: 102}));
        fireEvent(grid, new DragEvent('dragover', {dataTransfer, clientX: 50, clientY: 102}));

        expect(grid).not.toHaveAttribute('data-drop-target', 'true');
        activeIndicator = grid.querySelector('.react-aria-DropIndicator[data-drop-target]');
        expect(activeIndicator).not.toBeNull();

        await act(async () => {
          fireEvent(grid, new DragEvent('drop', {dataTransfer, clientX: 50, clientY: 102}));
        });
        act(() => jest.runAllTimers());

        expect(onMove).toHaveBeenCalledWith(
          expect.objectContaining({
            keys: new Set(['cat']),
            target: {
              type: 'item',
              key: 'vanilla',
              dropPosition: 'before'
            }
          })
        );
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('links', function () {
    describe.each(['mouse', 'keyboard'])('%s', type => {
      let trigger = async (item, key = 'Enter') => {
        if (type === 'mouse') {
          await user.click(item);
        } else {
          fireEvent.keyDown(item, {key});
          fireEvent.keyUp(item, {key});
        }
      };

      it('should support links with selectionMode="none"', async function () {
        let {getAllByRole} = render(
          <GridList aria-label="listview">
            <GridListItem href="https://google.com">One</GridListItem>
            <GridListItem href="https://adobe.com">Two</GridListItem>
          </GridList>
        );

        let items = getAllByRole('row');
        for (let item of items) {
          expect(item.tagName).not.toBe('A');
          expect(item).toHaveAttribute('data-href');
        }

        let onClick = mockClickDefault();
        if (type === 'keyboard') {
          await user.tab();
        }
        await trigger(items[0]);
        expect(onClick).toHaveBeenCalledTimes(1);
        expect(onClick.mock.calls[0][0].target).toBeInstanceOf(HTMLAnchorElement);
        expect(onClick.mock.calls[0][0].target.href).toBe('https://google.com/');
      });

      it.each(['single', 'multiple'])(
        'should support links with selectionBehavior="toggle" selectionMode="%s"',
        async function (selectionMode) {
          let {getAllByRole} = render(
            <GridList aria-label="listview" selectionMode={selectionMode}>
              <GridListItem href="https://google.com" textValue="one">
                <Checkbox slot="selection" /> One
              </GridListItem>
              <GridListItem href="https://adobe.com" textValue="two">
                <Checkbox slot="selection" /> Two
              </GridListItem>
            </GridList>
          );

          let items = getAllByRole('row');
          for (let item of items) {
            expect(item.tagName).not.toBe('A');
            expect(item).toHaveAttribute('data-href');
          }

          let onClick = mockClickDefault();
          if (type === 'keyboard') {
            await user.tab();
          }
          await trigger(items[0]);
          expect(onClick).toHaveBeenCalledTimes(1);
          expect(onClick.mock.calls[0][0].target).toBeInstanceOf(HTMLAnchorElement);
          expect(onClick.mock.calls[0][0].target.href).toBe('https://google.com/');

          await user.click(within(items[0]).getByRole('checkbox'));
          expect(items[0]).toHaveAttribute('aria-selected', 'true');

          if (type === 'keyboard') {
            await user.keyboard('{ArrowDown}');
          }
          await trigger(items[1], ' ');
          expect(onClick).toHaveBeenCalledTimes(1);
          expect(items[1]).toHaveAttribute('aria-selected', 'true');
        }
      );

      it.each(['single', 'multiple'])(
        'should support links with selectionBehavior="replace" selectionMode="%s"',
        async function (selectionMode) {
          let {getAllByRole} = render(
            <GridList
              aria-label="listview"
              selectionMode={selectionMode}
              selectionBehavior="replace">
              <GridListItem href="https://google.com">One</GridListItem>
              <GridListItem href="https://adobe.com">Two</GridListItem>
            </GridList>
          );

          let items = getAllByRole('row');
          for (let item of items) {
            expect(item.tagName).not.toBe('A');
            expect(item).toHaveAttribute('data-href');
          }

          let onClick = mockClickDefault();
          if (type === 'mouse') {
            await user.click(items[0]);
          } else {
            await user.tab();
            await user.keyboard(' ');
            if (selectionMode === 'single') {
              // single selection with replace will follow focus
              await user.keyboard(' ');
            }
          }
          expect(onClick).not.toHaveBeenCalled();
          expect(items[0]).toHaveAttribute('aria-selected', 'true');

          if (type === 'mouse') {
            await user.dblClick(items[0], {pointerType: 'mouse'});
          } else {
            await user.keyboard('{Enter}');
          }
          expect(onClick).toHaveBeenCalledTimes(1);
          expect(onClick.mock.calls[0][0].target).toBeInstanceOf(HTMLAnchorElement);
          expect(onClick.mock.calls[0][0].target.href).toBe('https://google.com/');
        }
      );

      it('should work with RouterProvider', async () => {
        let navigate = jest.fn();
        let useHref = href => '/base' + href;
        let {getAllByRole} = render(
          <RouterProvider navigate={navigate} useHref={useHref}>
            <GridList aria-label="listview">
              <GridListItem href="/foo" routerOptions={{foo: 'bar'}}>
                One
              </GridListItem>
            </GridList>
          </RouterProvider>
        );

        let items = getAllByRole('row');
        expect(items[0]).toHaveAttribute('data-href', '/base/foo');

        if (type === 'keyboard') {
          await user.tab();
        }
        await trigger(items[0]);
        expect(navigate).toHaveBeenCalledWith('/foo', {foo: 'bar'});
      });
    });
  });

  describe('shouldSelectOnPressUp', () => {
    it('should select an item on pressing down when shouldSelectOnPressUp is not provided', async () => {
      let onSelectionChange = jest.fn();
      let {getAllByRole} = renderGridList({selectionMode: 'single', onSelectionChange});
      let items = getAllByRole('row');

      await user.pointer({target: items[0], keys: '[MouseLeft>]'});
      expect(onSelectionChange).toHaveBeenCalledTimes(1);

      await user.pointer({target: items[0], keys: '[/MouseLeft]'});
      expect(onSelectionChange).toHaveBeenCalledTimes(1);
    });

    it('should select an item on pressing down when shouldSelectOnPressUp is false', async () => {
      let onSelectionChange = jest.fn();
      let {getAllByRole} = renderGridList({
        selectionMode: 'single',
        onSelectionChange,
        shouldSelectOnPressUp: false
      });
      let items = getAllByRole('row');

      await user.pointer({target: items[0], keys: '[MouseLeft>]'});
      expect(onSelectionChange).toHaveBeenCalledTimes(1);

      await user.pointer({target: items[0], keys: '[/MouseLeft]'});
      expect(onSelectionChange).toHaveBeenCalledTimes(1);
    });

    it('should select an item on pressing up when shouldSelectOnPressUp is true', async () => {
      let onSelectionChange = jest.fn();
      let {getAllByRole} = renderGridList({
        selectionMode: 'single',
        onSelectionChange,
        shouldSelectOnPressUp: true
      });
      let items = getAllByRole('row');

      await user.pointer({target: items[0], keys: '[MouseLeft>]'});
      expect(onSelectionChange).toHaveBeenCalledTimes(0);

      await user.pointer({target: items[0], keys: '[/MouseLeft]'});
      expect(onSelectionChange).toHaveBeenCalledTimes(1);
    });
  });

  describe('async loading', () => {
    let items = [{name: 'Foo'}, {name: 'Bar'}, {name: 'Baz'}];
    let renderEmptyState = loadingState => {
      return loadingState === 'loading' ? <div>loading</div> : <div>empty state</div>;
    };
    let AsyncGridList = props => {
      let {items, isLoading, onLoadMore, ...listBoxProps} = props;
      return (
        <GridList
          {...listBoxProps}
          aria-label="async gridlist"
          renderEmptyState={() => renderEmptyState()}>
          <Collection items={items}>
            {item => <GridListItem id={item.name}>{item.name}</GridListItem>}
          </Collection>
          <GridListLoadMoreItem isLoading={isLoading} onLoadMore={onLoadMore}>
            Loading...
          </GridListLoadMoreItem>
        </GridList>
      );
    };

    let onLoadMore = jest.fn();
    let observe = jest.fn();
    afterEach(() => {
      jest.clearAllMocks();
    });

    it('should render the loading element when loading', async () => {
      let tree = render(<AsyncGridList isLoading items={items} />);

      let gridListTester = testUtilUser.createTester('GridList', {root: tree.getByRole('grid')});
      let rows = gridListTester.getRows();
      expect(rows).toHaveLength(4);
      let loaderRow = rows[3];
      expect(loaderRow).toHaveTextContent('Loading...');

      let sentinel = tree.getByTestId('loadMoreSentinel');
      expect(sentinel.parentElement).toHaveAttribute('inert');
    });

    it('should render the sentinel but not the loading indicator when not loading', async () => {
      let tree = render(<AsyncGridList items={items} />);

      let gridListTester = testUtilUser.createTester('GridList', {root: tree.getByRole('grid')});
      let rows = gridListTester.getRows();
      expect(rows).toHaveLength(3);
      expect(tree.queryByText('Loading...')).toBeFalsy();
      expect(tree.getByTestId('loadMoreSentinel')).toBeInTheDocument();
    });

    it('should properly render the renderEmptyState if gridlist is empty', async () => {
      let tree = render(<AsyncGridList items={[]} />);

      let gridListTester = testUtilUser.createTester('GridList', {root: tree.getByRole('grid')});
      let rows = gridListTester.getRows();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toHaveTextContent('empty state');
      expect(tree.queryByText('Loading...')).toBeFalsy();
      expect(tree.getByTestId('loadMoreSentinel')).toBeInTheDocument();

      // Even if the gridlist is empty, providing isLoading will render the loader
      tree.rerender(<AsyncGridList items={[]} isLoading />);
      rows = gridListTester.getRows();
      expect(rows).toHaveLength(2);
      expect(rows[1]).toHaveTextContent('empty state');
      expect(tree.queryByText('Loading...')).toBeTruthy();
      expect(tree.getByTestId('loadMoreSentinel')).toBeInTheDocument();
    });

    it('should only fire loadMore when intersection is detected regardless of loading state', async () => {
      let observer = setupIntersectionObserverMock({
        observe
      });

      let tree = render(<AsyncGridList items={items} onLoadMore={onLoadMore} isLoading />);
      let sentinel = tree.getByTestId('loadMoreSentinel');
      expect(observe).toHaveBeenLastCalledWith(sentinel);
      expect(onLoadMore).toHaveBeenCalledTimes(0);

      act(() => {
        observer.instance.triggerCallback([{isIntersecting: true}]);
      });
      expect(onLoadMore).toHaveBeenCalledTimes(1);
      observe.mockClear();

      tree.rerender(<AsyncGridList items={items} onLoadMore={onLoadMore} />);
      expect(observe).toHaveBeenLastCalledWith(sentinel);
      expect(onLoadMore).toHaveBeenCalledTimes(1);

      act(() => {
        observer.instance.triggerCallback([{isIntersecting: true}]);
      });
      expect(onLoadMore).toHaveBeenCalledTimes(2);
    });

    describe('virtualized', () => {
      let items = [];
      for (let i = 0; i < 50; i++) {
        items.push({name: 'Foo' + i});
      }
      let clientWidth, clientHeight;

      beforeAll(() => {
        clientWidth = jest
          .spyOn(window.HTMLElement.prototype, 'clientWidth', 'get')
          .mockImplementation(() => 100);
        clientHeight = jest
          .spyOn(window.HTMLElement.prototype, 'clientHeight', 'get')
          .mockImplementation(() => 100);
      });

      afterAll(function () {
        clientWidth.mockReset();
        clientHeight.mockReset();
      });

      let VirtualizedAsyncGridList = props => {
        let {items, loadingState, onLoadMore, ...listBoxProps} = props;
        return (
          <Virtualizer
            layout={ListLayout}
            layoutOptions={{
              rowHeight: 25,
              loaderHeight: 30
            }}>
            <GridList
              {...listBoxProps}
              aria-label="async virtualized gridlist"
              renderEmptyState={() => renderEmptyState(loadingState)}>
              <Collection items={items}>
                {item => <GridListItem id={item.name}>{item.name}</GridListItem>}
              </Collection>
              <GridListLoadMoreItem
                isLoading={loadingState === 'loadingMore'}
                onLoadMore={onLoadMore}>
                Loading...
              </GridListLoadMoreItem>
            </GridList>
          </Virtualizer>
        );
      };

      it('should always render the sentinel even when virtualized', async () => {
        let tree = render(<VirtualizedAsyncGridList loadingState="loadingMore" items={items} />);

        let gridListTester = testUtilUser.createTester('GridList', {root: tree.getByRole('grid')});
        let rows = gridListTester.getRows();
        expect(rows).toHaveLength(8);
        let loaderRow = rows[7];
        expect(loaderRow).toHaveTextContent('Loading...');
        expect(loaderRow).not.toHaveAttribute('aria-rowindex');
        let loaderParentStyles = loaderRow.parentElement.style;

        // 50 items * 25px = 1250
        expect(loaderParentStyles.top).toBe('1250px');
        expect(loaderParentStyles.height).toBe('30px');

        let sentinel = within(loaderRow.parentElement).getByTestId('loadMoreSentinel');
        expect(sentinel.parentElement).toHaveAttribute('inert');
      });

      it('should not reserve room for the loader if isLoading is false', async () => {
        let tree = render(<VirtualizedAsyncGridList items={items} />);

        let gridListTester = testUtilUser.createTester('GridList', {root: tree.getByRole('grid')});
        let rows = gridListTester.getRows();
        expect(rows).toHaveLength(7);
        expect(within(gridListTester.getGridlist()).queryByText('Loading...')).toBeFalsy();

        let sentinel = within(gridListTester.getGridlist()).getByTestId('loadMoreSentinel');
        let sentinelParentStyles = sentinel.parentElement.parentElement.style;
        expect(sentinelParentStyles.top).toBe('1250px');
        expect(sentinelParentStyles.height).toBe('0px');
        expect(sentinel.parentElement).toHaveAttribute('inert');

        tree.rerender(<VirtualizedAsyncGridList items={[]} />);
        rows = gridListTester.getRows();
        expect(rows).toHaveLength(1);
        let emptyStateRow = rows[0];
        expect(emptyStateRow).toHaveTextContent('empty state');
        expect(within(gridListTester.getGridlist()).queryByText('Loading...')).toBeFalsy();

        sentinel = within(gridListTester.getGridlist()).getByTestId('loadMoreSentinel');
        sentinelParentStyles = sentinel.parentElement.parentElement.style;
        expect(sentinelParentStyles.top).toBe('0px');
        expect(sentinelParentStyles.height).toBe('0px');

        tree.rerender(<VirtualizedAsyncGridList items={[]} loadingState="loading" />);
        rows = gridListTester.getRows();
        expect(rows).toHaveLength(1);
        emptyStateRow = rows[0];
        expect(emptyStateRow).toHaveTextContent('loading');

        sentinel = within(gridListTester.getGridlist()).getByTestId('loadMoreSentinel');
        sentinelParentStyles = sentinel.parentElement.parentElement.style;
        expect(sentinelParentStyles.top).toBe('0px');
        expect(sentinelParentStyles.height).toBe('0px');
      });

      it('should have the correct row indicies after loading more items', async () => {
        let tree = render(<VirtualizedAsyncGridList items={[]} loadingState="loading" />);

        let gridListTester = testUtilUser.createTester('GridList', {root: tree.getByRole('grid')});
        let rows = gridListTester.getRows();
        expect(rows).toHaveLength(1);

        let loaderRow = rows[0];
        expect(loaderRow).toHaveAttribute('aria-rowindex', '1');
        expect(loaderRow).toHaveTextContent('loading');
        for (let [index, row] of rows.entries()) {
          expect(row).toHaveAttribute('aria-rowindex', `${index + 1}`);
        }

        tree.rerender(<VirtualizedAsyncGridList items={items} />);
        rows = gridListTester.getRows();
        expect(rows).toHaveLength(7);
        expect(within(gridListTester.getGridlist()).queryByText('loading')).toBeFalsy();
        for (let [index, row] of rows.entries()) {
          expect(row).toHaveAttribute('aria-rowindex', `${index + 1}`);
        }

        tree.rerender(<VirtualizedAsyncGridList items={items} loadingState="loadingMore" />);
        rows = gridListTester.getRows();
        expect(rows).toHaveLength(8);
        loaderRow = rows[7];
        expect(loaderRow).not.toHaveAttribute('aria-rowindex');
        for (let [index, row] of rows.entries()) {
          if (index === 7) {
            continue;
          } else {
            expect(row).toHaveAttribute('aria-rowindex', `${index + 1}`);
          }
        }
      });
    });
  });

  describe('item focus events', () => {
    it.each(['keyboard', 'mouse'])(
      'should report item focus transitions using %s',
      async interactionType => {
        let onFocus = jest.fn();
        let onBlur = jest.fn();
        let onFocusChange = jest.fn();
        let itemProps = {
          onFocus: e => onFocus(e.target),
          onBlur: e => onBlur(e.target),
          onFocusChange
        };
        let {getAllByRole, getByRole} = render(
          <>
            <button>Before</button>
            <GridList aria-label="Test" selectionMode="single">
              <GridListItem id="cat" {...itemProps}>
                Cat
              </GridListItem>
              <GridListItem id="dog" {...itemProps}>
                Dog
              </GridListItem>
            </GridList>
            <button>After</button>
          </>
        );
        let rows = getAllByRole('row');

        if (interactionType === 'keyboard') {
          await user.tab();
          await user.tab();
        } else {
          await user.click(rows[0]);
        }
        expect(document.activeElement).toBe(rows[0]);
        expect(rows[0]).toHaveAttribute('data-focused', 'true');
        expect(onFocus).toHaveBeenCalledTimes(1);
        expect(onFocus).toHaveBeenLastCalledWith(rows[0]);
        expect(onBlur).not.toHaveBeenCalled();
        expect(onFocusChange.mock.calls).toEqual([[true]]);

        if (interactionType === 'keyboard') {
          expect(rows[0]).toHaveAttribute('data-focus-visible', 'true');
          await user.keyboard('{ArrowDown}');
        } else {
          expect(rows[0]).not.toHaveAttribute('data-focus-visible');
          await user.click(rows[1]);
        }
        expect(document.activeElement).toBe(rows[1]);
        expect(onFocus).toHaveBeenCalledTimes(2);
        expect(onFocus).toHaveBeenLastCalledWith(rows[1]);
        expect(onBlur).toHaveBeenCalledTimes(1);
        expect(onBlur).toHaveBeenLastCalledWith(rows[0]);
        expect(onFocusChange.mock.calls).toEqual([[true], [false], [true]]);

        if (interactionType === 'keyboard') {
          await user.tab();
        } else {
          await user.click(getByRole('button', {name: 'After'}));
        }
        expect(document.activeElement).toBe(getByRole('button', {name: 'After'}));
        expect(onBlur).toHaveBeenCalledTimes(2);
        expect(onBlur).toHaveBeenLastCalledWith(rows[1]);
        expect(onFocusChange.mock.calls).toEqual([[true], [false], [true], [false]]);
      }
    );

    it('should not report focus changes when a focused item rerenders', async () => {
      let onFocusChange = jest.fn();
      let example = label => (
        <GridList aria-label="Test">
          <GridListItem id="cat" onFocusChange={onFocusChange}>
            {label}
          </GridListItem>
        </GridList>
      );
      let {rerender, getByRole} = render(example('Cat'));
      await user.tab();
      expect(onFocusChange.mock.calls).toEqual([[true]]);
      rerender(example('Updated cat'));
      expect(document.activeElement).toBe(getByRole('row'));
      expect(onFocusChange.mock.calls).toEqual([[true]]);
    });

    it('should not report descendant focus as item focus', async () => {
      let onFocus = jest.fn();
      let onBlur = jest.fn();
      let onFocusChange = jest.fn();
      let {getByRole} = render(
        <GridList aria-label="Test">
          <GridListItem
            textValue="Cat"
            onFocus={onFocus}
            onBlur={onBlur}
            onFocusChange={onFocusChange}>
            Cat <Button>First action</Button>
            <Button>Second action</Button>
          </GridListItem>
        </GridList>
      );
      await user.tab();
      expect(document.activeElement).toBe(getByRole('row'));
      expect(onFocusChange.mock.calls).toEqual([[true]]);
      await user.keyboard('{ArrowRight}');
      expect(document.activeElement).toBe(getByRole('button', {name: 'First action'}));
      expect(onFocusChange.mock.calls).toEqual([[true], [false]]);
      await user.keyboard('{ArrowRight}');
      expect(document.activeElement).toBe(getByRole('button', {name: 'Second action'}));
      expect(onFocus).toHaveBeenCalledTimes(1);
      expect(onBlur).toHaveBeenCalledTimes(1);
      expect(onFocusChange.mock.calls).toEqual([[true], [false]]);
      expect(getByRole('row')).toHaveAttribute('data-focus-visible-within', 'true');
    });
  });

  describe('press events', () => {
    it.each`
      interactionType
      ${'mouse'}
      ${'keyboard'}
    `(
      'should support press events on items when using $interactionType',
      async function ({interactionType}) {
        let onAction = jest.fn();
        let onPressStart = jest.fn();
        let onPressEnd = jest.fn();
        let onPress = jest.fn();
        let onClick = jest.fn();
        let {getByRole} = renderGridList(
          {},
          {onAction, onPressStart, onPressEnd, onPress, onClick}
        );
        let gridListTester = testUtilUser.createTester('GridList', {root: getByRole('grid')});
        await gridListTester.triggerRowAction({row: 1, interactionType});

        expect(onAction).toHaveBeenCalledTimes(1);
        expect(onPressStart).toHaveBeenCalledTimes(1);
        expect(onPressEnd).toHaveBeenCalledTimes(1);
        expect(onPress).toHaveBeenCalledTimes(1);
        expect(onClick).toHaveBeenCalledTimes(1);
      }
    );
  });

  describe('tab navigation and textfields', () => {
    it.each([
      ['keyboardNavigationBehavior="tab"', {keyboardNavigationBehavior: 'tab'}],
      ['layout="grid"', {layout: 'grid'}]
    ])(
      'should not navigate rows when arrow keys are pressed while a text input child has focus (%s)',
      async (_, listProps) => {
        let {getByRole} = render(
          <GridList aria-label="Test" {...listProps}>
            <GridListItem id="item1" textValue="Apple">
              Apple <input aria-label="input 1" />
            </GridListItem>
            <GridListItem id="item2" textValue="Banana">
              Banana
            </GridListItem>
          </GridList>
        );

        let gridListTester = testUtilUser.createTester('GridList', {root: getByRole('grid')});
        let rows = gridListTester.getRows();
        let input = getByRole('textbox');

        await user.tab();
        expect(document.activeElement).toBe(rows[0]);
        await user.tab();
        expect(document.activeElement).toBe(input);

        await user.keyboard('{ArrowDown}');
        expect(document.activeElement).toBe(input);
        await user.keyboard('{ArrowUp}');
        expect(document.activeElement).toBe(input);
        await user.keyboard('{ArrowRight}');
        expect(document.activeElement).toBe(input);
        await user.keyboard('{ArrowLeft}');
        expect(document.activeElement).toBe(input);
      }
    );

    it.each([
      ['keyboardNavigationBehavior="tab"', {keyboardNavigationBehavior: 'tab'}],
      ['layout="grid"', {layout: 'grid'}]
    ])(
      'should not trigger typeahead when typing in a text input child (%s)',
      async (_, listProps) => {
        let {getByRole} = render(
          <GridList aria-label="Test" {...listProps}>
            <GridListItem id="item1" textValue="Apple">
              Apple <input aria-label="input 1" />
            </GridListItem>
            <GridListItem id="item2" textValue="Banana">
              Banana
            </GridListItem>
          </GridList>
        );

        let gridListTester = testUtilUser.createTester('GridList', {root: getByRole('grid')});
        let rows = gridListTester.getRows();
        let input = getByRole('textbox');

        await user.tab();
        expect(document.activeElement).toBe(rows[0]);
        await user.tab();
        expect(document.activeElement).toBe(input);

        await user.keyboard('b');
        expect(document.activeElement).toBe(input);
        expect(input).toHaveValue('b');
      }
    );

    it.each([
      ['keyboardNavigationBehavior="tab"', {keyboardNavigationBehavior: 'tab'}],
      ['layout="grid"', {layout: 'grid'}]
    ])(
      'should not trigger selection when pressing Space or Enter in a text input child (%s)',
      async (_, listProps) => {
        let onSelectionChange = jest.fn();
        let {getByRole} = render(
          <GridList
            aria-label="Test"
            {...listProps}
            selectionMode="multiple"
            onSelectionChange={onSelectionChange}>
            <GridListItem id="item1" textValue="Apple">
              Apple <input aria-label="input 1" />
            </GridListItem>
            <GridListItem id="item2" textValue="Banana">
              Banana
            </GridListItem>
          </GridList>
        );

        let gridListTester = testUtilUser.createTester('GridList', {root: getByRole('grid')});
        let rows = gridListTester.getRows();
        let input = getByRole('textbox');

        await user.tab();
        expect(document.activeElement).toBe(rows[0]);
        await user.tab();
        expect(document.activeElement).toBe(input);

        await user.keyboard(' ');
        expect(input).toHaveValue(' ');
        expect(onSelectionChange).not.toHaveBeenCalled();

        await user.keyboard('{Enter}');
        expect(onSelectionChange).not.toHaveBeenCalled();
      }
    );

    it('should not trigger selection when clicking on a tabbable child in arrow navigation mode', async () => {
      let onSelectionChange = jest.fn();
      let {getByRole} = render(
        <GridList aria-label="Test" selectionMode="multiple" onSelectionChange={onSelectionChange}>
          <GridListItem id="item1" textValue="Apple">
            Apple <input aria-label="input 1" />
          </GridListItem>
          <GridListItem id="item2" textValue="Banana">
            Banana
          </GridListItem>
        </GridList>
      );
      let input = getByRole('textbox');
      await user.click(input);
      expect(document.activeElement).toBe(input);
      expect(onSelectionChange).not.toHaveBeenCalled();
    });

    it.each([
      ['keyboardNavigationBehavior="tab"', {keyboardNavigationBehavior: 'tab'}],
      ['layout="grid"', {layout: 'grid'}]
    ])(
      'should not trigger selection when clicking on a tabbable child element (%s)',
      async (_, listProps) => {
        let onSelectionChange = jest.fn();
        let {getByRole} = render(
          <GridList
            aria-label="Test"
            {...listProps}
            selectionMode="multiple"
            onSelectionChange={onSelectionChange}>
            <GridListItem id="item1" textValue="Apple">
              Apple <input aria-label="input 1" />
            </GridListItem>
            <GridListItem id="item2" textValue="Banana">
              Banana
            </GridListItem>
          </GridList>
        );

        let input = getByRole('textbox');
        await user.click(input);
        expect(document.activeElement).toBe(input);
        expect(onSelectionChange).not.toHaveBeenCalled();
      }
    );

    it.each([
      ['keyboardNavigationBehavior="tab"', {keyboardNavigationBehavior: 'tab'}],
      ['layout="grid"', {layout: 'grid'}]
    ])(
      'should still trigger selection when clicking on a row with no tabbable children (%s)',
      async (_, listProps) => {
        let onSelectionChange = jest.fn();
        let {getByRole} = render(
          <GridList
            aria-label="Test"
            {...listProps}
            selectionMode="multiple"
            onSelectionChange={onSelectionChange}>
            <GridListItem id="item1" textValue="Apple">
              Apple
            </GridListItem>
            <GridListItem id="item2" textValue="Banana">
              Banana
            </GridListItem>
          </GridList>
        );

        let gridListTester = testUtilUser.createTester('GridList', {root: getByRole('grid')});
        let rows = gridListTester.getRows();
        await user.click(rows[0]);
        expect(onSelectionChange).toHaveBeenCalledTimes(1);
        expect(new Set(onSelectionChange.mock.calls[0][0])).toEqual(new Set(['item1']));
      }
    );

    it.each([
      ['keyboardNavigationBehavior="tab"', {keyboardNavigationBehavior: 'tab'}],
      ['layout="grid"', {layout: 'grid'}]
    ])(
      'should exit the grid when tabbing from a combobox or toolbar, not focus the next row  (%s)',
      async (_, listProps) => {
        let {getByRole} = render(
          <div>
            <input aria-label="before" />
            <GridList aria-label="Test" {...listProps}>
              <GridListItem id="1" textValue="combobox">
                <ComboBox aria-label="combobox">
                  <Input />
                  <Button>▼</Button>
                  <Popover>
                    <ListBox>
                      <ListBoxItem>Foo</ListBoxItem>
                      <ListBoxItem>Bar</ListBoxItem>
                    </ListBox>
                  </Popover>
                </ComboBox>
              </GridListItem>
              <GridListItem id="2" textValue="formatting">
                <Toolbar aria-label="formatting">
                  <Button>Bold</Button>
                  <Button>Italic</Button>
                </Toolbar>
              </GridListItem>
              <GridListItem id="3" textValue="plain input row">
                <input aria-label="row 2 input" />
              </GridListItem>
            </GridList>
            <input aria-label="after" />
          </div>
        );

        let combobox = getByRole('combobox');
        let afterInput = getByRole('textbox', {name: 'after'});
        let boldButton = getByRole('button', {name: 'Bold'});
        let row2Input = getByRole('textbox', {name: 'row 2 input'});

        let gridListTester = testUtilUser.createTester('GridList', {root: getByRole('grid')});
        let rows = gridListTester.getRows();

        await user.tab();
        await user.tab();
        await user.tab();
        expect(document.activeElement).toBe(combobox);

        await user.tab();
        expect(document.activeElement).toBe(afterInput);

        // note that shift tabbing move focus back to gridlist item not the combobox itself,
        // will need to look into this later
        await user.tab({shift: true});
        expect(document.activeElement).toBe(rows[0]);
        await user.keyboard(listProps.layout === 'grid' ? '{ArrowRight}' : '{ArrowDown}');
        expect(document.activeElement).toBe(rows[1]);
        await user.tab();
        expect(document.activeElement).toBe(boldButton);
        await user.tab();
        expect(document.activeElement).toBe(afterInput);

        await user.tab({shift: true});
        expect(document.activeElement).toBe(rows[1]);
        await user.keyboard(listProps.layout === 'grid' ? '{ArrowRight}' : '{ArrowDown}');
        expect(document.activeElement).toBe(rows[2]);
        await user.tab();
        expect(document.activeElement).toBe(row2Input);
        await user.tab();
        expect(document.activeElement).toBe(afterInput);
      }
    );
  });

  describe('focusMode and allowsArrowNavigation', () => {
    it('focusMode="child" auto-focuses first child when item receives focus', async () => {
      let {getByRole} = render(
        <GridList aria-label="Tab mode list" keyboardNavigationBehavior="tab">
          <GridListItem id="1" textValue="Item 1" focusMode="child">
            <button tabIndex={0} aria-label="Item 1 action">
              Go
            </button>
          </GridListItem>
          <GridListItem id="2" textValue="Item 2" focusMode="child">
            <button tabIndex={0} aria-label="Item 2 action">
              Go
            </button>
          </GridListItem>
          <GridListItem id="3" textValue="Item 3" focusMode="child">
            <button tabIndex={0} aria-label="Item 3 action">
              Go
            </button>
          </GridListItem>
        </GridList>
      );

      await user.tab();
      expect(document.activeElement).toBe(getByRole('button', {name: 'Item 1 action'}));
      await user.tab({shift: true});
      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toBe(getByRole('button', {name: 'Item 2 action'}));
    });

    it('allowsArrowNavigation allows arrow key row navigation when focused on child', async () => {
      let {getByRole} = render(
        <GridList aria-label="Tab mode list" keyboardNavigationBehavior="tab">
          <GridListItem id="1" textValue="Item 1" focusMode="child" allowsArrowNavigation>
            <button tabIndex={0} aria-label="Item 1 action">
              Go
            </button>
          </GridListItem>
          <GridListItem id="2" textValue="Item 2" focusMode="child" allowsArrowNavigation>
            <button tabIndex={0} aria-label="Item 2 action">
              Go
            </button>
          </GridListItem>
          <GridListItem id="3" textValue="Item 3" focusMode="child" allowsArrowNavigation>
            <button tabIndex={0} aria-label="Item 3 action">
              Go
            </button>
          </GridListItem>
        </GridList>
      );

      await user.tab();
      expect(document.activeElement).toBe(getByRole('button', {name: 'Item 1 action'}));
      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toBe(getByRole('button', {name: 'Item 2 action'}));
    });

    describe('focusMode="child" with default arrow navigation', () => {
      it('ArrowDown from child navigates to first child of next item', async () => {
        let {getByRole} = render(
          <GridList aria-label="List">
            <GridListItem id="1" textValue="Item 1" focusMode="child">
              <button tabIndex={0} aria-label="Item 1 action">
                Go
              </button>
              <input />
            </GridListItem>
            <GridListItem id="2" textValue="Item 2" focusMode="child">
              <button tabIndex={0} aria-label="Item 2 action">
                Go
              </button>
              <input />
            </GridListItem>
            <GridListItem id="3" textValue="Item 3" focusMode="child">
              <button tabIndex={0} aria-label="Item 3 action">
                Go
              </button>
              <input />
            </GridListItem>
          </GridList>
        );
        await user.tab();
        expect(document.activeElement).toBe(getByRole('button', {name: 'Item 1 action'}));
        await user.keyboard('{ArrowDown}');
        expect(document.activeElement).toBe(getByRole('button', {name: 'Item 2 action'}));
        await user.keyboard('{ArrowDown}');
        expect(document.activeElement).toBe(getByRole('button', {name: 'Item 3 action'}));
      });

      it('ArrowUp from child navigates to first child of previous item', async () => {
        let {getByRole} = render(
          <GridList aria-label="List">
            <GridListItem id="1" textValue="Item 1" focusMode="child">
              <button tabIndex={0} aria-label="Item 1 action">
                Go
              </button>
              <input />
            </GridListItem>
            <GridListItem id="2" textValue="Item 2" focusMode="child">
              <button tabIndex={0} aria-label="Item 2 action">
                Go
              </button>
              <input />
            </GridListItem>
          </GridList>
        );
        await user.tab();
        await user.keyboard('{ArrowDown}');
        expect(document.activeElement).toBe(getByRole('button', {name: 'Item 2 action'}));
        await user.keyboard('{ArrowUp}');
        expect(document.activeElement).toBe(getByRole('button', {name: 'Item 1 action'}));
      });

      it('ArrowLeft/Right cycles through children and row element', async () => {
        let {getByRole, getAllByRole} = render(
          <GridList aria-label="List">
            <GridListItem id="1" textValue="Item 1" focusMode="child">
              <button tabIndex={0} aria-label="Item 1 first">
                First
              </button>
              <button tabIndex={0} aria-label="Item 1 last">
                Last
              </button>
            </GridListItem>
          </GridList>
        );
        let rows = getAllByRole('row');
        let firstBtn = getByRole('button', {name: 'Item 1 first'});
        let lastBtn = getByRole('button', {name: 'Item 1 last'});
        await user.tab();
        expect(document.activeElement).toBe(firstBtn);
        // ArrowRight: first → last → row (wraps)
        await user.keyboard('{ArrowRight}');
        expect(document.activeElement).toBe(lastBtn);
        await user.keyboard('{ArrowRight}');
        expect(document.activeElement).toBe(rows[0]);
        // ArrowLeft from row wraps to last; from last goes to first; from first goes to row
        await user.keyboard('{ArrowLeft}');
        expect(document.activeElement).toBe(lastBtn);
        await user.keyboard('{ArrowLeft}');
        expect(document.activeElement).toBe(firstBtn);
        await user.keyboard('{ArrowLeft}');
        expect(document.activeElement).toBe(rows[0]);
        // ArrowRight from row enters first child
        await user.keyboard('{ArrowRight}');
        expect(document.activeElement).toBe(firstBtn);
      });

      describe('RTL', () => {
        it('ArrowLeft/Right RTL cycle: ArrowLeft advances forward, ArrowRight wraps to last child', async () => {
          // In RTL: ArrowLeft = forward (next), ArrowRight = backward (prev)
          let {getByRole, getAllByRole} = render(
            <I18nProvider locale="ar-AE">
              <GridList aria-label="List">
                <GridListItem id="1" textValue="Item 1" focusMode="child">
                  <button tabIndex={0} aria-label="Item 1 first">
                    First
                  </button>
                  <button tabIndex={0} aria-label="Item 1 last">
                    Last
                  </button>
                </GridListItem>
              </GridList>
            </I18nProvider>
          );
          let rows = getAllByRole('row');
          let firstBtn = getByRole('button', {name: 'Item 1 first'});
          let lastBtn = getByRole('button', {name: 'Item 1 last'});
          await user.tab();
          expect(document.activeElement).toBe(firstBtn);
          // ArrowLeft in RTL moves forward: first → last → row (lines 243-244)
          await user.keyboard('{ArrowLeft}');
          expect(document.activeElement).toBe(lastBtn);
          await user.keyboard('{ArrowLeft}');
          expect(document.activeElement).toBe(rows[0]);
          // ArrowRight in RTL wraps back: row → last child (lines 277-282)
          await user.keyboard('{ArrowRight}');
          expect(document.activeElement).toBe(lastBtn);
        });
      });
    });

    describe('focusMode="row" (default) with tab navigation', () => {
      it('Tab into list focuses row, Tab from row enters child, Shift+Tab returns to row', async () => {
        let {getByRole, getAllByRole} = render(
          <GridList aria-label="List" keyboardNavigationBehavior="tab">
            <GridListItem id="1" textValue="Item 1">
              <button tabIndex={0} aria-label="Item 1 action">
                Go
              </button>
              <button tabIndex={0} aria-label="Item 1 action 2">
                Go 2
              </button>
            </GridListItem>
          </GridList>
        );
        let rows = getAllByRole('row');
        await user.tab();
        expect(document.activeElement).toBe(rows[0]);
        await user.tab();
        expect(document.activeElement).toBe(getByRole('button', {name: 'Item 1 action'}));
        await user.tab();
        expect(document.activeElement).toBe(getByRole('button', {name: 'Item 1 action 2'}));
        await user.tab({shift: true});
        expect(document.activeElement).toBe(getByRole('button', {name: 'Item 1 action'}));
        await user.tab({shift: true});
        expect(document.activeElement).toBe(rows[0]);
      });
    });
  });
});
