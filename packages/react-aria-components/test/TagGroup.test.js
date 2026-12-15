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
  render
} from '@react-spectrum/test-utils-internal';
import {Button} from '../src/Button';
import {FocusableProvider} from 'react-aria/private/interactions/useFocusable';
import {Label} from '../src/Label';
import React, {useRef} from 'react';
import {RouterProvider} from 'react-aria/private/utils/openLink';
import {Tag, TagGroup, TagList} from '../src/TagGroup';
import {Text} from '../src/Text';
import {Tooltip, TooltipTrigger} from '../src/Tooltip';
import {useListData} from 'react-stately/useListData';
import {User} from '@react-aria/test-utils';
import userEvent from '@testing-library/user-event';

let TestTagGroup = ({tagGroupProps, tagListProps, itemProps}) => (
  <TagGroup data-testid="group" {...tagGroupProps}>
    <Label>Test</Label>
    <TagList {...tagListProps}>
      <RemovableTag {...itemProps} id="cat">
        Cat
      </RemovableTag>
      <RemovableTag {...itemProps} id="dog">
        Dog
      </RemovableTag>
      <RemovableTag {...itemProps} id="kangaroo">
        Kangaroo
      </RemovableTag>
    </TagList>
    <Text slot="description">Description</Text>
    <Text slot="errorMessage">Error</Text>
  </TagGroup>
);

let RemovableTag = props => (
  <Tag textValue={props.children} {...props}>
    {({allowsRemoving}) => (
      <>
        {props.children}
        {allowsRemoving && <Button slot="remove">x</Button>}
      </>
    )}
  </Tag>
);

let renderTagGroup = (tagGroupProps, tagListProps, itemProps) =>
  render(<TestTagGroup {...{tagGroupProps, tagListProps, itemProps}} />);

describe('TagGroup', () => {
  let user;
  let testUtilUser = new User();
  beforeAll(() => {
    user = userEvent.setup({delay: null, pointerMap});
    jest.useFakeTimers();
  });

  it('should render with default classes', () => {
    let {getByRole, getAllByRole, getByTestId} = renderTagGroup();
    let group = getByTestId('group');
    let grid = getByRole('grid');
    expect(group).toHaveAttribute('class', 'react-aria-TagGroup');
    expect(grid).toHaveAttribute('class', 'react-aria-TagList');

    for (let row of getAllByRole('row')) {
      expect(row).toHaveAttribute('class', 'react-aria-Tag');
    }
  });

  it('should render with custom classes', () => {
    let {getByRole, getAllByRole, getByTestId} = renderTagGroup(
      {className: 'taggroup'},
      {className: 'taglist'},
      {className: 'item'}
    );
    let group = getByTestId('group');
    let grid = getByRole('grid');
    expect(group).toHaveAttribute('class', 'taggroup');
    expect(grid).toHaveAttribute('class', 'taglist');

    for (let row of getAllByRole('row')) {
      expect(row).toHaveAttribute('class', 'item');
    }
  });

  it('should support DOM props', () => {
    let {getByRole, getAllByRole, getByTestId} = renderTagGroup(
      {'data-foo': 'bar'},
      {'data-baz': 'baz'},
      {'data-bar': 'foo'}
    );
    let group = getByTestId('group');
    let grid = getByRole('grid');
    expect(group).toHaveAttribute('data-foo', 'bar');
    expect(grid).toHaveAttribute('data-baz', 'baz');

    for (let row of getAllByRole('row')) {
      expect(row).toHaveAttribute('data-bar', 'foo');
    }
  });

  it('should support custom render function', () => {
    let {getByTestId, getByRole, getAllByRole} = renderTagGroup(
      {render: props => <div {...props} data-custom="true" />},
      {render: props => <div {...props} data-custom="true" />},
      {render: props => <div {...props} data-custom="true" />}
    );
    let group = getByTestId('group');
    let grid = getByRole('grid');
    expect(group).toHaveAttribute('data-custom', 'true');
    expect(grid).toHaveAttribute('data-custom', 'true');

    for (let row of getAllByRole('row')) {
      expect(row).toHaveAttribute('data-custom', 'true');
    }
  });

  it('should support refs', () => {
    let tagGroupRef = React.createRef();
    let tagListRef = React.createRef();
    let itemRef = React.createRef();
    render(
      <TagGroup aria-label="Test" ref={tagGroupRef}>
        <TagList ref={tagListRef}>
          <Tag ref={itemRef}>Cat</Tag>
        </TagList>
      </TagGroup>
    );
    expect(tagGroupRef.current).toBeInstanceOf(HTMLElement);
    expect(tagListRef.current).toBeInstanceOf(HTMLElement);
    expect(itemRef.current).toBeInstanceOf(HTMLElement);
  });

  it('provides slots for description and error message', () => {
    let {getByRole} = renderTagGroup();

    let grid = getByRole('grid');
    expect(grid).toHaveAttribute('aria-labelledby');
    let label = document.getElementById(grid.getAttribute('aria-labelledby'));
    expect(label).toHaveAttribute('class', 'react-aria-Label');
    expect(label).toHaveTextContent('Test');

    expect(grid).toHaveAttribute('aria-describedby');
    expect(
      grid
        .getAttribute('aria-describedby')
        .split(' ')
        .map(id => document.getElementById(id).textContent)
        .join(' ')
    ).toBe('Description Error');
  });

  it('keeps a tag description and merges it with the remove hint', async () => {
    let {getAllByRole} = render(
      <FocusableProvider aria-describedby="focus-hint">
        <TagGroup onRemove={() => {}}>
          <Label>Test</Label>
          <TagList>
            <Tag id="cat" textValue="Cat" aria-describedby="status-1">
              Cat
            </Tag>
          </TagList>
        </TagGroup>
      </FocusableProvider>
    );

    let tag = getAllByRole('row')[0];
    expect(tag).toHaveAttribute('aria-describedby', 'status-1 focus-hint');

    await user.tab();
    act(() => jest.runAllTimers());

    expect(tag.getAttribute('aria-describedby').split(' ')).toEqual([
      'status-1',
      'focus-hint',
      expect.stringMatching(/^react-aria-description-/)
    ]);
  });

  it('links a description slot inside a tag to the row', () => {
    let {getAllByRole} = render(
      <TagGroup>
        <Label>Test</Label>
        <TagList>
          <Tag id="cat" textValue="Cat">
            Cat
            <Text slot="description">Over 25 MB</Text>
          </Tag>
        </TagList>
      </TagGroup>
    );

    let tag = getAllByRole('row')[0];
    let labelledBy = tag.getAttribute('aria-labelledby').split(' ');
    let description = labelledBy
      .map(id => document.getElementById(id))
      .find(element => element?.textContent === 'Over 25 MB');

    expect(description).toBeTruthy();
  });

  it('preserves a custom label alongside the description slot without exposing description props', () => {
    let children = jest.fn(() => <Text slot="description">Over 25 MB</Text>);
    let {getAllByRole, getByText} = render(
      <div>
        <span id="custom-tag-label">Upload status</span>
        <TagGroup>
          <Label>Test</Label>
          <TagList>
            <Tag id="status" textValue="Status" aria-labelledby="custom-tag-label">
              {children}
            </Tag>
          </TagList>
        </TagGroup>
      </div>
    );

    let tag = getAllByRole('row')[0];
    expect(tag.getAttribute('aria-labelledby').split(' ')).toEqual([
      'custom-tag-label',
      getByText('Over 25 MB').id
    ]);
    expect(tag).toHaveAccessibleName('Upload status Over 25 MB');
    expect(children).toHaveBeenCalled();
    expect(children.mock.calls.at(-1)[0]).not.toHaveProperty('descriptionProps');
  });

  it('should support hover', async () => {
    let onHoverStart = jest.fn();
    let onHoverChange = jest.fn();
    let onHoverEnd = jest.fn();
    let {getAllByRole} = renderTagGroup(
      {selectionMode: 'multiple'},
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

  it('should not show hover state when item is not interactive', async () => {
    let onHoverStart = jest.fn();
    let onHoverChange = jest.fn();
    let onHoverEnd = jest.fn();
    let {getAllByRole} = renderTagGroup(
      {},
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

  it('should show hover state when tag has an href even without selectionMode', async () => {
    let onHoverStart = jest.fn();
    let onHoverChange = jest.fn();
    let onHoverEnd = jest.fn();
    let {getAllByRole} = renderTagGroup(
      {},
      {},
      {
        href: '/',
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

  it('should support focus ring', async () => {
    let onFocus = jest.fn();
    let onFocusChange = jest.fn();
    let onBlur = jest.fn();
    let {getAllByRole} = renderTagGroup(
      {selectionMode: 'multiple'},
      {},
      {
        className: ({isFocusVisible}) => (isFocusVisible ? 'focus' : ''),
        onFocus,
        onFocusChange,
        onBlur
      }
    );
    let row = getAllByRole('row')[0];

    expect(row).not.toHaveAttribute('data-focus-visible');
    expect(row).not.toHaveClass('focus');

    await user.tab();
    expect(document.activeElement).toBe(row);
    expect(row).toHaveAttribute('data-focus-visible', 'true');
    expect(row).toHaveClass('focus');
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onFocusChange).toHaveBeenCalledTimes(1);
    expect(onBlur).not.toHaveBeenCalled();
    onFocus.mockClear();
    onFocusChange.mockClear();
    onBlur.mockClear();

    fireEvent.keyDown(row, {key: 'ArrowDown'});
    fireEvent.keyUp(row, {key: 'ArrowDown'});
    expect(row).not.toHaveAttribute('data-focus-visible');
    expect(row).not.toHaveClass('focus');
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onFocusChange).toHaveBeenCalledTimes(2); // once for each tag
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it('should support press state', async () => {
    let {getAllByRole} = renderTagGroup(
      {selectionMode: 'multiple'},
      {},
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
    let {getAllByRole} = renderTagGroup(
      {},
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

  it('should support selection state', async () => {
    let {getAllByRole} = renderTagGroup(
      {selectionMode: 'multiple'},
      {},
      {className: ({isSelected}) => (isSelected ? 'selected' : '')}
    );
    let row = getAllByRole('row')[0];

    expect(row).not.toHaveAttribute('aria-selected', 'true');
    expect(row).not.toHaveClass('selected');

    await user.click(row);
    expect(row).toHaveAttribute('aria-selected', 'true');
    expect(row).toHaveClass('selected');

    await user.click(row);
    expect(row).not.toHaveAttribute('aria-selected', 'true');
    expect(row).not.toHaveClass('selected');
  });

  it('should support disabled state', () => {
    let {getAllByRole} = renderTagGroup(
      {selectionMode: 'multiple', disabledKeys: ['cat']},
      {},
      {className: ({isDisabled}) => (isDisabled ? 'disabled' : '')}
    );
    let row = getAllByRole('row')[0];

    expect(row).toHaveAttribute('aria-disabled', 'true');
    expect(row).toHaveClass('disabled');
  });

  it('should support isDisabled prop on items', async () => {
    let {getAllByRole} = render(
      <TagGroup data-testid="group">
        <Label>Test</Label>
        <TagList>
          <RemovableTag id="cat">Cat</RemovableTag>
          <RemovableTag id="dog" isDisabled>
            Dog
          </RemovableTag>
          <RemovableTag id="kangaroo">Kangaroo</RemovableTag>
        </TagList>
      </TagGroup>
    );
    let items = getAllByRole('row');
    expect(items[1]).toHaveAttribute('aria-disabled', 'true');

    await user.tab();
    expect(document.activeElement).toBe(items[0]);
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(items[2]);
  });

  it('should support removing items', async () => {
    let onRemove = jest.fn();
    let {getAllByRole} = renderTagGroup(
      {onRemove},
      {},
      {className: ({allowsRemoving}) => (allowsRemoving ? 'removable' : '')}
    );
    let row = getAllByRole('row')[0];

    expect(row).toHaveAttribute('data-allows-removing', 'true');
    expect(row).toHaveClass('removable');

    let button = getAllByRole('button')[0];
    expect(button).toHaveAttribute('aria-label', 'Remove');
    await user.click(button);
    expect(onRemove).toHaveBeenCalledTimes(1);
  });
  if (parseInt(React.version, 10) >= 18) {
    it('should support repeat keydown events when holding the remove key', async () => {
      let removed = [];
      function Example() {
        let list = useListData({
          initialItems: [
            {id: 'cat', name: 'Cat'},
            {id: 'dog', name: 'Dog'},
            {id: 'kangaroo', name: 'Kangaroo'}
          ]
        });
        return (
          <TagGroup
            aria-label="Animals"
            onRemove={keys => {
              removed.push(...keys);
              list.remove(...keys);
            }}>
            <TagList items={list.items}>
              {item => (
                <Tag textValue={item.name}>
                  {item.name}
                  <Button slot="remove" aria-label="remove" />
                </Tag>
              )}
            </TagList>
          </TagGroup>
        );
      }

      let {getAllByRole, queryAllByRole} = render(<Example />);
      expect(getAllByRole('row')).toHaveLength(3);

      await user.tab();
      expect(getAllByRole('row')[0]).toHaveFocus();

      // Hold the key down for three keydown events. Each removes
      // the focused tag and shifts focus to the next one, so all three tags are removed.
      await user.keyboard('{Backspace>3/}');

      expect(queryAllByRole('row')).toHaveLength(0);
      expect(removed).toEqual(['cat', 'dog', 'kangaroo']);
    });
  }

  it('should disable the remove button if the tag is disabled', async () => {
    let onRemove = jest.fn();
    let {getAllByRole} = render(
      <TagGroup data-testid="group" onRemove={onRemove} disabledKeys={new Set(['dog'])}>
        <Label>Test</Label>
        <TagList>
          <RemovableTag id="cat">Cat</RemovableTag>
          <RemovableTag id="dog">Dog</RemovableTag>
          <RemovableTag id="kangaroo">Kangaroo</RemovableTag>
        </TagList>
        <Text slot="description">Description</Text>
        <Text slot="errorMessage">Error</Text>
      </TagGroup>
    );

    let row = getAllByRole('row')[0];

    expect(row).toHaveAttribute('data-allows-removing', 'true');

    let button = getAllByRole('button', {hidden: true})[1];
    expect(button).toHaveAttribute('aria-label', 'Remove');
    expect(button).toHaveAttribute('disabled');
    await user.click(button);
    expect(onRemove).toHaveBeenCalledTimes(0);
  });

  it('should support empty state', () => {
    let {getByTestId} = render(
      <TagGroup data-testid="group">
        <Label>Test</Label>
        <TagList data-testid="list" renderEmptyState={() => 'No results'}>
          {[]}
        </TagList>
      </TagGroup>
    );
    let grid = getByTestId('list');
    expect(grid).toHaveAttribute('data-empty', 'true');
    expect(grid).toHaveTextContent('No results');
    expect(grid).toHaveAttribute('role', 'group');
  });

  it('supports tooltips', async function () {
    let {getByRole, getAllByRole} = render(
      <TagGroup>
        <Label>Test</Label>
        <TagList>
          <RemovableTag id="cat">Cat</RemovableTag>
          <RemovableTag id="dog">Dog</RemovableTag>
          <TooltipTrigger>
            <RemovableTag id="kangaroo">Kangaroo</RemovableTag>
            <Tooltip>Test</Tooltip>
          </TooltipTrigger>
        </TagList>
      </TagGroup>
    );

    let tag = getAllByRole('row')[2];
    await user.hover(tag);
    act(() => jest.runAllTimers());
    expect(getByRole('tooltip')).toHaveTextContent('Test');
  });

  it('preserves the tag description when a tooltip opens', async function () {
    let {getByRole} = render(
      <TagGroup>
        <Label>Test</Label>
        <TagList>
          <TooltipTrigger>
            <RemovableTag id="kangaroo" aria-describedby="tag-help">
              Kangaroo
            </RemovableTag>
            <Tooltip>Test</Tooltip>
          </TooltipTrigger>
        </TagList>
        <span id="tag-help">Tag help</span>
      </TagGroup>
    );

    let tag = getByRole('row');
    expect(tag).toHaveAttribute('aria-describedby', 'tag-help');

    await user.tab();
    expect(tag).toHaveFocus();
    act(() => jest.runAllTimers());
    let tooltip = getByRole('tooltip');
    expect(tooltip).toHaveTextContent('Test');
    expect(tooltip.id).toBeTruthy();
    expect(tag).toHaveAttribute('aria-describedby', `tag-help ${tooltip.id}`);
  });

  describe('supports links', function () {
    describe.each(['mouse', 'keyboard'])('%s', type => {
      let trigger = async item => {
        if (type === 'mouse') {
          await user.click(item);
        } else {
          fireEvent.keyDown(item, {key: 'Enter'});
          fireEvent.keyUp(item, {key: 'Enter'});
        }
      };

      it.each(['none', 'single', 'multiple'])(
        'with selectionMode = %s',
        async function (selectionMode) {
          let onSelectionChange = jest.fn();
          let tree = render(
            <TagGroup selectionMode={selectionMode} onSelectionChange={onSelectionChange}>
              <Label>Tags</Label>
              <TagList>
                <Tag href="https://google.com">One</Tag>
                <Tag href="https://adobe.com">Two</Tag>
                <Tag>Non link</Tag>
              </TagList>
            </TagGroup>
          );

          let items = tree.getAllByRole('row');
          expect(items).toHaveLength(3);
          expect(items[0].tagName).not.toBe('A');
          expect(items[0]).toHaveAttribute('data-href', 'https://google.com');
          expect(items[1].tagName).not.toBe('A');
          expect(items[1]).toHaveAttribute('data-href', 'https://adobe.com');
          expect(items[2]).not.toHaveAttribute('data-href');

          let onClick = mockClickDefault();

          await trigger(items[1]);
          expect(onSelectionChange).not.toHaveBeenCalled();
          expect(onClick).toHaveBeenCalledTimes(1);

          if (selectionMode !== 'none') {
            await trigger(items[2]);
            expect(onSelectionChange).toHaveBeenCalledTimes(1);
            expect(items[2]).toHaveAttribute('aria-selected', 'true');

            await trigger(items[1]);
            expect(onSelectionChange).toHaveBeenCalledTimes(1);
            expect(onClick).toHaveBeenCalledTimes(2);

            document.removeEventListener('click', onClick);
          }
        }
      );

      it('should work with RouterProvider', async () => {
        let navigate = jest.fn();
        let useHref = href => '/base' + href;
        let {getAllByRole} = render(
          <RouterProvider navigate={navigate} useHref={useHref}>
            <TagGroup selectionMode="none">
              <Label>Tags</Label>
              <TagList>
                <Tag href="/foo" routerOptions={{foo: 'bar'}}>
                  One
                </Tag>
              </TagList>
            </TagGroup>
          </RouterProvider>
        );

        let items = getAllByRole('row');
        expect(items[0]).toHaveAttribute('data-href', '/base/foo');
        await trigger(items[0]);
        expect(navigate).toHaveBeenCalledWith('/foo', {foo: 'bar'});
      });
    });
  });
  it('if we cannot restore focus to next, then restore to previous but do not try focusing next again', async () => {
    function MyTagGroup(props) {
      const fruitsList = useListData({
        initialItems: [
          {id: 2, name: 'Grape'},
          {id: 3, name: 'Plum'},
          {id: 4, name: 'Watermelon'}
        ]
      });
      return (
        <TagGroup
          data-testid="group"
          aria-label="Fruits"
          items={fruitsList.items}
          selectionMode="multiple"
          disabledKeys={[2, 3]}
          onRemove={keys => fruitsList.remove(...keys)}>
          <TagList items={fruitsList.items}>
            {item => <MyTag item={item}>{item.name}</MyTag>}
          </TagList>
        </TagGroup>
      );
    }
    function MyTag({children, item, ...props}) {
      return (
        <Tag textValue={item.name} {...props}>
          {({isDisabled}) => (
            <>
              {children}
              <Button slot="remove" isDisabled={isDisabled} aria-label={'remove'} />
            </>
          )}
        </Tag>
      );
    }
    let {getByRole, getAllByRole} = render(<MyTagGroup />);
    let grid = getByRole('grid');
    let tags = getAllByRole('row');
    await user.tab();
    expect(tags[2]).toHaveFocus();
    await user.keyboard('{Backspace}');
    expect(grid).toHaveFocus();
  });

  it('disabled tags should not be deletable', async () => {
    let onRemove = jest.fn();
    let tree = render(
      <>
        <TagGroup data-testid="group" onRemove={onRemove} disabledKeys={['cat', 'dog', 'kangaroo']}>
          <Label>Test</Label>
          <TagList>
            <RemovableTag id="cat">Cat</RemovableTag>
            <RemovableTag id="dog">Dog</RemovableTag>
            <RemovableTag id="kangaroo">Kangaroo</RemovableTag>
          </TagList>
          <Text slot="description">Description</Text>
          <Text slot="errorMessage">Error</Text>
        </TagGroup>
        <Button>Click here first</Button>
      </>
    );
    let items = tree.getAllByRole('row');

    act(() => items[2].focus());
    await user.keyboard('{Backspace}');

    expect(onRemove).not.toHaveBeenCalled();

    await user.click(tree.getAllByRole('button')[3]);
    await user.tab({shift: true});

    expect(document.activeElement).toBe(tree.getByRole('grid'));
  });

  it('should support tabbing to remove buttons', async () => {
    let onRemove = jest.fn();
    let {getAllByRole, getAllByText} = render(
      <TagGroup data-testid="group" onRemove={onRemove}>
        <Label>Test</Label>
        <TagList>
          <RemovableTag id="cat">Cat</RemovableTag>
          <RemovableTag id="dog">Dog</RemovableTag>
          <RemovableTag id="kangaroo">Kangaroo</RemovableTag>
        </TagList>
        <Text slot="description">Description</Text>
        <Text slot="errorMessage">Error</Text>
      </TagGroup>
    );

    let tags = getAllByRole('row');
    let removeButtons = getAllByText('x');
    expect(removeButtons).toHaveLength(3);

    // Tab to focus the first tag
    await user.tab();
    act(() => jest.runAllTimers());
    expect(document.activeElement).toBe(tags[0]);

    // Tab to focus the first remove button
    await user.tab();
    expect(document.activeElement).toBe(removeButtons[0]);

    // Test remove button functionality
    await user.keyboard(' '); // Press space to activate button
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenLastCalledWith(new Set(['cat']));

    await user.keyboard('{Delete}');
    expect(onRemove).toHaveBeenCalledTimes(2);
    expect(onRemove).toHaveBeenLastCalledWith(new Set(['cat']));

    await user.tab({shift: true});
    expect(tags[0]).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(tags[1]).toHaveFocus();

    await user.keyboard('{Delete}');
    expect(onRemove).toHaveBeenCalledTimes(3);
    expect(onRemove).toHaveBeenLastCalledWith(new Set(['dog']));
  });

  it('should maintain item order when adding new items', async () => {
    function MyTag(props) {
      return (
        <Tag
          {...props}
          style={({isSelected}) => ({
            border: '1px solid gray',
            borderRadius: 4,
            padding: '0 4px',
            background: isSelected ? 'black' : '',
            color: isSelected ? 'white' : '',
            cursor: props.href ? 'pointer' : 'default'
          })}
        />
      );
    }
    function Example() {
      const list = useListData({
        initialItems: []
      });

      const nextIdRef = useRef(0);

      const insertItem = () => {
        const id = nextIdRef.current++;
        list.insert(0, {
          id,
          label: `Item ${id + 1}`
        });
      };

      return (
        <div>
          <Button onPress={insertItem}>Insert item</Button>
          <TagGroup onRemove={keys => list.remove(...keys)}>
            <Label>Categories</Label>
            <TagList
              style={{display: 'flex', gap: 4}}
              items={list.items}
              renderEmptyState={() => 'No categories.'}>
              {item => (
                <MyTag textValue={item.label}>
                  {item.label}
                  <Button slot="remove">X</Button>
                </MyTag>
              )}
            </TagList>
          </TagGroup>
        </div>
      );
    }
    let {getAllByRole, queryAllByRole, getByRole} = render(<Example />);
    let addButton = getAllByRole('button')[0];
    let tagGroup = getByRole('group');

    await user.click(addButton);
    await user.click(addButton);
    await user.click(addButton);
    await user.click(addButton);
    act(() => jest.runAllTimers());
    let items = getAllByRole('row');
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveTextContent('Item 4');

    await user.tab();

    await user.keyboard('{Delete}');
    items = getAllByRole('row');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Item 3');

    await user.keyboard('{Delete}');
    items = getAllByRole('row');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Item 2');

    await user.keyboard('{Delete}');
    items = getAllByRole('row');
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent('Item 1');

    await user.keyboard('{Delete}');
    let noItems = queryAllByRole('row');
    expect(noItems).toHaveLength(0);
    expect(document.activeElement).toBe(tagGroup);
  });

  it('should support onAction', async () => {
    let onAction = jest.fn();
    let {getAllByRole} = renderTagGroup({onAction, selectionMode: 'none'});
    let items = getAllByRole('row');

    await user.click(items[0]);
    expect(onAction).toHaveBeenCalledTimes(1);
    onAction.mockReset();

    await user.keyboard('{Enter}');
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('should support onAction on the items', async () => {
    let onAction = jest.fn();
    let {getAllByRole} = renderTagGroup({selectionMode: 'none'}, {}, {onAction});
    let items = getAllByRole('row');

    await user.click(items[0]);
    expect(onAction).toHaveBeenCalledTimes(1);
    onAction.mockReset();

    await user.keyboard('{Enter}');
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('should support onAction with selectionMode = single, behaviour = replace', async () => {
    let onAction = jest.fn();
    let {getAllByRole} = renderTagGroup({
      onAction,
      selectionMode: 'single',
      selectionBehavior: 'replace'
    });
    let items = getAllByRole('row');

    await user.dblClick(items[0]);
    expect(onAction).toHaveBeenCalledTimes(1);
    onAction.mockReset();

    await user.click(items[1]);
    expect(onAction).not.toHaveBeenCalled();
    expect(items[1]).toHaveAttribute('aria-selected', 'true');

    await user.dblClick(items[0]);
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(items[0]).toHaveAttribute('aria-selected', 'false');
    expect(items[1]).toHaveAttribute('aria-selected', 'false');
    onAction.mockReset();

    await user.keyboard('{Enter}');
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(items[0]).toHaveAttribute('aria-selected', 'false');
    expect(items[1]).toHaveAttribute('aria-selected', 'false');
  });

  it('should support onAction with selectionMode = multiple, behaviour = replace', async () => {
    let onAction = jest.fn();
    let {getAllByRole} = renderTagGroup({
      onAction,
      selectionMode: 'multiple',
      selectionBehavior: 'replace'
    });
    let items = getAllByRole('row');

    await user.dblClick(items[0]);
    expect(onAction).toHaveBeenCalledTimes(1);
    onAction.mockReset();

    await user.click(items[1]);
    expect(onAction).not.toHaveBeenCalled();
    onAction.mockReset();
    expect(items[1]).toHaveAttribute('aria-selected', 'true');

    await user.dblClick(items[0]);
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(items[0]).toHaveAttribute('aria-selected', 'true');
    expect(items[1]).toHaveAttribute('aria-selected', 'false');
    onAction.mockReset();

    await user.keyboard('{Enter}');
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(items[0]).toHaveAttribute('aria-selected', 'true');
    expect(items[1]).toHaveAttribute('aria-selected', 'false');
  });

  describe('shouldSelectOnPressUp', () => {
    it('should select an item on pressing down when shouldSelectOnPressUp is not provided', async () => {
      let onSelectionChange = jest.fn();
      let {getAllByRole} = renderTagGroup({selectionMode: 'single', onSelectionChange});
      let items = getAllByRole('row');

      await user.pointer({target: items[0], keys: '[MouseLeft>]'});
      expect(onSelectionChange).toHaveBeenCalledTimes(1);

      await user.pointer({target: items[0], keys: '[/MouseLeft]'});
      expect(onSelectionChange).toHaveBeenCalledTimes(1);
    });

    it('should select an item on pressing down when shouldSelectOnPressUp is false', async () => {
      let onSelectionChange = jest.fn();
      let {getAllByRole} = renderTagGroup({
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
      let {getAllByRole} = renderTagGroup({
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

  describe('press events', () => {
    it.each`
      interactionType
      ${'mouse'}
      ${'keyboard'}
    `(
      'should support press events on items when using $interactionType',
      async function ({interactionType}) {
        let onPressStart = jest.fn();
        let onPressEnd = jest.fn();
        let onPress = jest.fn();
        let onClick = jest.fn();
        let {getByRole} = renderTagGroup(
          {selectionMode: 'multiple'},
          {},
          {onPressStart, onPressEnd, onPress, onClick}
        );
        let tester = testUtilUser.createTester('GridList', {root: getByRole('grid')});
        await tester.triggerRowAction({row: 1, interactionType});

        expect(onPressStart).toHaveBeenCalledTimes(1);
        expect(onPressEnd).toHaveBeenCalledTimes(1);
        expect(onPress).toHaveBeenCalledTimes(1);
        expect(onClick).toHaveBeenCalledTimes(1);
      }
    );
  });
});
