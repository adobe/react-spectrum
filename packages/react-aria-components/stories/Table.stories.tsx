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

import {action} from 'storybook/actions';
import {Button} from '../src/Button';
import {
  Cell,
  CellProps,
  Column,
  ColumnProps,
  ColumnResizer,
  ResizableTableContainer,
  Row,
  Table,
  TableBody,
  TableFooter,
  TableHeader,
  TableLoadMoreItem
} from '../src/Table';
import {Checkbox, CheckboxGroup, CheckboxProps} from '../src/Checkbox';
import {Collection} from 'react-aria/Collection';
import {ComboBox} from '../src/ComboBox';
import {Dialog, DialogTrigger} from '../src/Dialog';
import {DropIndicator, isTextDropItem, useDragAndDrop} from '../exports/useDragAndDrop';
import {Heading} from '../src/Heading';
import {Input} from '../src/Input';
import {ListBox} from '../src/ListBox';
import {LoadingSpinner, MyListBoxItem, MyMenuItem} from './utils';
import {Menu, MenuItem, MenuTrigger} from '../src/Menu';
import {Meta, StoryFn, StoryObj} from '@storybook/react';
import {Modal, ModalOverlay} from '../src/Modal';
import {Popover} from '../src/Popover';
import {Radio, RadioGroup} from '../src/RadioGroup';
import React, {JSX, startTransition, Suspense, useState} from 'react';
import {Selection} from '@react-types/shared';
import styles from '../example/index.css';
import {TableLayout} from '../src/TableLayout';
import {TextField} from '../src/TextField';
import {Toolbar} from '../src/Toolbar';
import {useAsyncList} from 'react-stately/useAsyncList';
import {useListData} from 'react-stately/useListData';
import {Virtualizer} from '../src/Virtualizer';
import './styles.css';
import {useTreeData} from 'react-stately';

export default {
  title: 'React Aria Components/Table',
  component: Table,
  excludeStories: ['DndTable', 'makePromise', 'MyCheckbox']
} as Meta<typeof Table>;

export type TableStory = StoryFn<typeof Table>;
export type TableStoryObj = StoryObj<typeof Table>;

const ReorderableTable = ({initialItems}: {initialItems: {id: string; name: string}[]}) => {
  let list = useListData({initialItems});

  const {dragAndDropHooks} = useDragAndDrop({
    getItems: keys => {
      return [...keys]
        .filter(k => !!list.getItem(k))
        .map(k => {
          const item = list.getItem(k);
          return {
            'text/plain': item!.id,
            item: JSON.stringify(item)
          };
        });
    },
    getDropOperation: () => 'move',
    onReorder: e => {
      if (e.target.dropPosition === 'before') {
        list.moveBefore(e.target.key, e.keys);
      } else if (e.target.dropPosition === 'after') {
        list.moveAfter(e.target.key, e.keys);
      }
    },
    onInsert: async e => {
      const processedItems = await Promise.all(
        e.items.filter(isTextDropItem).map(async item => JSON.parse(await item.getText('item')))
      );
      if (e.target.dropPosition === 'before') {
        list.insertBefore(e.target.key, ...processedItems);
      } else if (e.target.dropPosition === 'after') {
        list.insertAfter(e.target.key, ...processedItems);
      }
    },

    onDragEnd: e => {
      if (e.dropOperation === 'move' && !e.isInternal) {
        list.remove(...e.keys);
      }
    },

    onRootDrop: async e => {
      const processedItems = await Promise.all(
        e.items.filter(isTextDropItem).map(async item => JSON.parse(await item.getText('item')))
      );

      list.append(...processedItems);
    }
  });

  return (
    <Table aria-label="Reorderable table" dragAndDropHooks={dragAndDropHooks}>
      <TableHeader>
        <MyColumn isRowHeader defaultWidth="50%">
          Id
        </MyColumn>
        <MyColumn>Name</MyColumn>
      </TableHeader>
      <TableBody
        items={list.items}
        renderEmptyState={({isDropTarget}) => (
          <span style={{color: isDropTarget ? 'red' : 'black'}}>Drop items here</span>
        )}>
        {item => (
          <Row>
            <Cell>{item.id}</Cell>
            <Cell>{item.name}</Cell>
          </Row>
        )}
      </TableBody>
    </Table>
  );
};

export const ReorderableTableExample: StoryObj<typeof Table> = {
  render: () => (
    <>
      <ResizableTableContainer style={{width: 300, overflow: 'auto'}}>
        <ReorderableTable initialItems={[{id: '1', name: 'Bob'}]} />
      </ResizableTableContainer>
      <ResizableTableContainer style={{width: 300, overflow: 'auto'}}>
        <ReorderableTable initialItems={[{id: '2', name: 'Alex'}]} />
      </ResizableTableContainer>
    </>
  )
};

const TableExample: TableStory = args => {
  let list = useListData({
    initialItems: [
      {id: 1, name: 'Games', date: '6/7/2020', type: 'File folder'},
      {id: 2, name: 'Program Files', date: '4/7/2021', type: 'File folder'},
      {id: 3, name: 'bootmgr', date: '11/20/2010', type: 'System file'},
      {id: 4, name: 'log.txt', date: '1/18/2016', type: 'Text Document'}
    ]
  });

  return (
    <div style={{width: 600, overflow: 'auto'}}>
      <ResizableTableContainer>
        <Table aria-label="Example table" {...args}>
          <TableHeader>
            <Column width={30} minWidth={0}>
              <MyCheckbox slot="selection" />
            </Column>
            <MyColumn isRowHeader defaultWidth="30%">
              Name
            </MyColumn>
            <MyColumn>Type</MyColumn>
            <MyColumn>Date Modified</MyColumn>
            <MyColumn>Actions</MyColumn>
          </TableHeader>
          <TableBody items={list.items}>
            {item => (
              <Row>
                <Cell>
                  <MyCheckbox slot="selection" />
                </Cell>
                <Cell>{item.name}</Cell>
                <Cell>{item.type}</Cell>
                <Cell>{item.date}</Cell>
                <Cell>
                  <DialogTrigger>
                    <Button>Delete</Button>
                    <ModalOverlay
                      style={{
                        position: 'fixed',
                        zIndex: 100,
                        top: 0,
                        left: 0,
                        bottom: 0,
                        right: 0,
                        background: 'rgba(0, 0, 0, 0.5)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}>
                      <Modal
                        style={{
                          background: 'Canvas',
                          color: 'CanvasText',
                          border: '1px solid gray',
                          padding: 30
                        }}>
                        <Dialog>
                          {({close}) => (
                            <>
                              <Heading slot="title">Delete item</Heading>
                              <p>Are you sure?</p>
                              <Button onPress={close}>Cancel</Button>
                              <Button
                                onPress={() => {
                                  close();
                                  list.remove(item.id);
                                }}>
                                Delete
                              </Button>
                            </>
                          )}
                        </Dialog>
                      </Modal>
                    </ModalOverlay>
                  </DialogTrigger>
                </Cell>
              </Row>
            )}
          </TableBody>
        </Table>
      </ResizableTableContainer>
    </div>
  );
};

export const FixedColumnWidths: StoryObj<typeof Table> = {
  render: function FixedColumnWidths(args) {
    let list = useListData({
      initialItems: [
        {id: 1, name: 'Games', date: '6/7/2020', type: 'File folder'},
        {id: 2, name: 'Program Files', date: '4/7/2021', type: 'File folder'},
        {id: 3, name: 'bootmgr', date: '11/20/2010', type: 'System file'},
        {id: 4, name: 'log.txt', date: '1/18/2016', type: 'Text Document'}
      ]
    });

    return (
      <div style={{width: 600, overflow: 'auto'}}>
        <ResizableTableContainer>
          <Table aria-label="Example table with fixed column widths" {...args}>
            <TableHeader>
              <Column width={30} minWidth={0}>
                <MyCheckbox slot="selection" />
              </Column>
              <MyColumn isRowHeader width={100}>
                Name
              </MyColumn>
              <MyColumn width={100}>Type</MyColumn>
              <MyColumn width={100}>Date Modified</MyColumn>
            </TableHeader>
            <TableBody items={list.items}>
              {item => (
                <Row>
                  <Cell>
                    <MyCheckbox slot="selection" />
                  </Cell>
                  <Cell>{item.name}</Cell>
                  <Cell>{item.type}</Cell>
                  <Cell>{item.date}</Cell>
                </Row>
              )}
            </TableBody>
          </Table>
        </ResizableTableContainer>
      </div>
    );
  }
};

export const TableExampleStory: TableStoryObj = {
  render: TableExample,
  args: {
    selectionMode: 'none',
    selectionBehavior: 'toggle',
    escapeKeyBehavior: 'clearSelection'
  },
  argTypes: {
    selectionMode: {
      control: 'radio',
      options: ['none', 'single', 'multiple']
    },
    selectionBehavior: {
      control: 'radio',
      options: ['toggle', 'replace']
    },
    escapeKeyBehavior: {
      control: 'radio',
      options: ['clearSelection', 'none']
    }
  }
};

let columns = [
  {name: 'Name', id: 'name', isRowHeader: true},
  {name: 'Type', id: 'type'},
  {name: 'Date Modified', id: 'date'}
];

let rows = [
  {id: 0, name: 'Games', date: '6/7/2020', type: 'File folder'},
  {id: 1, name: 'Program Files', date: '4/7/2021', type: 'File folder'},
  {id: 2, name: 'bootmgr', date: '11/20/2010', type: 'System file'},
  {id: 3, name: 'log.txt', date: '1/18/20167', type: 'Text Document'}
];

export const TableDynamicExample: StoryObj<typeof Table> = {
  render: () => {
    return (
      <Table aria-label="Files">
        <TableHeader columns={columns}>
          {column => <Column isRowHeader={column.isRowHeader}>{column.name}</Column>}
        </TableHeader>
        <TableBody items={rows}>
          {item => (
            <Row columns={columns} id={item.id}>
              {column => {
                return <Cell>{item[column.id]}</Cell>;
              }}
            </Row>
          )}
        </TableBody>
      </Table>
    );
  }
};

export const RowFocusEvents: StoryObj<typeof Table> = {
  render: args => (
    <div>
      <p>
        Tab into the table and use the up and down arrow keys to focus rows. Focus events appear in
        the Actions panel. Moving into a cell or its button blurs the row.
      </p>
      <Table {...args} aria-label="Row focus events" style={{width: 400}}>
        <TableHeader>
          <Column isRowHeader>Name</Column>
          <Column>Actions</Column>
        </TableHeader>
        <TableBody>
          {['Cat', 'Dog', 'Kangaroo'].map(name => (
            <Row
              key={name}
              id={name}
              onFocus={action(name + ': onFocus')}
              onBlur={action(name + ': onBlur')}
              onFocusChange={action(name + ': onFocusChange')}>
              <Cell>{name}</Cell>
              <Cell>
                <Button>Open {name}</Button>
              </Cell>
            </Row>
          ))}
        </TableBody>
      </Table>
      <Button>After the table</Button>
    </div>
  ),
  args: {selectionMode: 'single'}
};

let timeTableColumns = [
  {name: 'Time', id: 'time', isRowHeader: true},
  {name: 'Monday', id: 'monday'},
  {name: 'Tuesday', id: 'tuesday'},
  {name: 'Wednesday', id: 'wednesday'},
  {name: 'Thursday', id: 'thursday'},
  {name: 'Friday', id: 'friday'}
];

let timeTableRows = [
  {
    id: 1,
    time: '08:00 - 09:00',
    monday: 'Math',
    tuesday: 'History',
    wednesday: 'Science',
    thursday: 'English',
    friday: 'Art'
  },
  {id: 2, time: '09:00 - 10:00', name: 'Break', type: 'break'},
  {
    id: 3,
    time: '10:00 - 11:00',
    monday: 'Math',
    tuesday: 'History',
    wednesday: 'Science',
    thursday: 'English',
    friday: 'Art'
  },
  {
    id: 4,
    time: '11:00 - 12:00',
    monday: 'Math',
    tuesday: 'History',
    wednesday: 'Science',
    thursday: 'English',
    friday: 'Art'
  },
  {id: 5, time: '12:00 - 13:00', name: 'Break', type: 'break'},
  {
    id: 6,
    time: '13:00 - 14:00',
    monday: 'History',
    tuesday: 'Math',
    wednesday: 'English',
    thursday: 'Science',
    friday: 'Art'
  }
];

export const TableCellColSpanExample: StoryObj<typeof Table> = {
  render: () => {
    return (
      <Table aria-label="Timetable">
        <TableHeader columns={timeTableColumns}>
          {column => <Column isRowHeader={column.isRowHeader}>{column.name}</Column>}
        </TableHeader>
        <TableBody items={timeTableRows}>
          {item => (
            <Row columns={columns}>
              {item.type === 'break' ? (
                <>
                  <Cell>{item.time}</Cell>
                  <Cell colSpan={5}>{item.name}</Cell>
                </>
              ) : (
                <>
                  <Cell>{item.time}</Cell>
                  <Cell>{item.monday}</Cell>
                  <Cell>{item.tuesday}</Cell>
                  <Cell>{item.wednesday}</Cell>
                  <Cell>{item.thursday}</Cell>
                  <Cell>{item.friday}</Cell>
                </>
              )}
            </Row>
          )}
        </TableBody>
      </Table>
    );
  }
};

export const TableCellColSpanWithVariousSpansExample: StoryObj<typeof Table> = {
  render: () => {
    return (
      <Table aria-label="Table with various colspans">
        <TableHeader>
          <Column isRowHeader>Col 1</Column>
          <Column>Col 2</Column>
          <Column>Col 3</Column>
          <Column>Col 4</Column>
        </TableHeader>
        <TableBody>
          <Row>
            <Cell>Cell</Cell>
            <Cell colSpan={2}>Span 2</Cell>
            <Cell>Cell</Cell>
          </Row>
          <Row>
            <Cell>Cell</Cell>
            <Cell>Cell</Cell>
            <Cell>Cell</Cell>
            <Cell>Cell</Cell>
          </Row>
          <Row>
            <Cell colSpan={4}>Span 4</Cell>
          </Row>
          <Row>
            <Cell>Cell</Cell>
            <Cell>Cell</Cell>
            <Cell>Cell</Cell>
            <Cell>Cell</Cell>
          </Row>
          <Row>
            <Cell colSpan={3}>Span 3</Cell>
            <Cell>Cell</Cell>
          </Row>
          <Row>
            <Cell>Cell</Cell>
            <Cell>Cell</Cell>
            <Cell>Cell</Cell>
            <Cell>Cell</Cell>
          </Row>
          <Row>
            <Cell>Cell</Cell>
            <Cell colSpan={3}>Span 3</Cell>
          </Row>
        </TableBody>
      </Table>
    );
  }
};

const MyColumn = (props: ColumnProps) => {
  return (
    <Column {...props}>
      {({startResize}) => (
        <div style={{display: 'flex'}}>
          <MenuTrigger>
            <Button style={{flex: 1, textAlign: 'left'}}>
              {props.children as React.ReactNode}
            </Button>
            <Popover>
              <Menu className={styles.menu} onAction={() => startResize()}>
                <MyMenuItem id="resize">Resize</MyMenuItem>
              </Menu>
            </Popover>
          </MenuTrigger>
          <ColumnResizer
            onHoverStart={e => action('onHoverStart')({type: e.type, pointerType: e.pointerType})}
            onHoverChange={action('onHoverChange')}
            onHoverEnd={e => action('onHoverEnd')({type: e.type, pointerType: e.pointerType})}>
            ↔
          </ColumnResizer>
        </div>
      )}
    </Column>
  );
};

interface FileItem {
  id: string;
  name: string;
  type: string;
}

interface DndTableProps {
  initialItems: FileItem[];
  'aria-label': string;
  isDisabled?: boolean;
  isLoading?: boolean;
  onSelectionChange?: (keys: Selection) => void;
}

function DndTableRender(props: DndTableProps): JSX.Element {
  let list = useListData({
    initialItems: props.initialItems
  });

  let {dragAndDropHooks} = useDragAndDrop({
    isDisabled: props.isDisabled,
    // Provide drag data in a custom format as well as plain text.
    getItems(keys) {
      return [...keys]
        .filter(k => !!list.getItem(k))
        .map(key => {
          let item = list.getItem(key);
          return {
            'custom-app-type': JSON.stringify(item),
            'text/plain': item!.name
          };
        });
    },

    // Accept drops with the custom format.
    acceptedDragTypes: ['custom-app-type'],

    // Ensure items are always moved rather than copied.
    getDropOperation: () => 'move',

    // Handle drops between items from other lists.
    async onInsert(e) {
      let processedItems = await Promise.all(
        e.items
          .filter(isTextDropItem)
          .map(async item => JSON.parse(await item.getText('custom-app-type')))
      );
      if (e.target.dropPosition === 'before') {
        list.insertBefore(e.target.key, ...processedItems);
      } else if (e.target.dropPosition === 'after') {
        list.insertAfter(e.target.key, ...processedItems);
      }
    },

    // Handle drops on the collection when empty.
    async onRootDrop(e) {
      let processedItems = await Promise.all(
        e.items
          .filter(isTextDropItem)
          .map(async item => JSON.parse(await item.getText('custom-app-type')))
      );
      list.append(...processedItems);
    },

    // Handle reordering items within the same list.
    onReorder(e) {
      if (e.target.dropPosition === 'before') {
        list.moveBefore(e.target.key, e.keys);
      } else if (e.target.dropPosition === 'after') {
        list.moveAfter(e.target.key, e.keys);
      }
    },

    // Remove the items from the source list on drop
    // if they were moved to a different list.
    onDragEnd(e) {
      if (e.dropOperation === 'move' && !e.isInternal) {
        list.remove(...e.keys);
      }
    }
  });

  return (
    <Table
      aria-label={props['aria-label']}
      selectionMode="multiple"
      selectedKeys={list.selectedKeys}
      onSelectionChange={keys => {
        props.onSelectionChange?.(keys);
        list.setSelectedKeys(keys);
      }}
      dragAndDropHooks={dragAndDropHooks}>
      <TableHeader>
        <Column />
        <Column>
          <MyCheckbox slot="selection" />
        </Column>
        <Column>ID</Column>
        <Column isRowHeader>Name</Column>
        <Column>Type</Column>
      </TableHeader>
      <TableBody
        items={list.items}
        renderEmptyState={() => renderEmptyLoader({isLoading: props.isLoading, tableWidth: 200})}>
        <Collection items={list.items}>
          {item => (
            <Row>
              <Cell>
                <Button slot="drag">≡</Button>
              </Cell>
              <Cell>
                <MyCheckbox slot="selection" />
              </Cell>
              <Cell>{item.id}</Cell>
              <Cell>{item.name}</Cell>
              <Cell>{item.type}</Cell>
            </Row>
          )}
        </Collection>
        <MyTableLoadingIndicator isLoading={props.isLoading} />
      </TableBody>
    </Table>
  );
}

export const DndTable: StoryFn<typeof DndTableRender> = props => {
  return <DndTableRender {...props} />;
};

type DndTableExampleProps = {
  isDisabledFirstTable?: boolean;
  isDisabledSecondTable?: boolean;
  isLoading?: boolean;
};

function DndTableExampleRender(props: DndTableExampleProps): JSX.Element {
  return (
    <div style={{display: 'flex', gap: 12, flexWrap: 'wrap'}}>
      <DndTableRender
        isLoading={props.isLoading}
        initialItems={[
          {id: '1', type: 'file', name: 'Adobe Photoshop'},
          {id: '2', type: 'file', name: 'Adobe XD'},
          {id: '3', type: 'folder', name: 'Documents'},
          {id: '4', type: 'file', name: 'Adobe InDesign'},
          {id: '5', type: 'folder', name: 'Utilities'},
          {id: '6', type: 'file', name: 'Adobe AfterEffects'}
        ]}
        aria-label="First Table"
        isDisabled={props.isDisabledFirstTable}
      />
      <DndTableRender
        isLoading={props.isLoading}
        initialItems={[
          {id: '7', type: 'folder', name: 'Pictures'},
          {id: '8', type: 'file', name: 'Adobe Fresco'},
          {id: '9', type: 'folder', name: 'Apps'},
          {id: '10', type: 'file', name: 'Adobe Illustrator'},
          {id: '11', type: 'file', name: 'Adobe Lightroom'},
          {id: '12', type: 'file', name: 'Adobe Dreamweaver'}
        ]}
        aria-label="Second Table"
        isDisabled={props.isDisabledSecondTable}
      />
    </div>
  );
}

export const DndTableExample: StoryObj<typeof DndTableExampleRender> = {
  render: props => {
    return <DndTableExampleRender {...props} />;
  },
  args: {
    isDisabledFirstTable: false,
    isDisabledSecondTable: false,
    isLoading: false
  }
};

function DndTableWithNoValidDropTargetsRender(): JSX.Element {
  let list = useListData({
    initialItems: [
      {id: '1', type: 'file', name: 'Adobe Photoshop'},
      {id: '2', type: 'file', name: 'Adobe XD'},
      {id: '3', type: 'folder', name: 'Documents'},
      {id: '4', type: 'file', name: 'Adobe InDesign'},
      {id: '5', type: 'folder', name: 'Utilities'},
      {id: '6', type: 'file', name: 'Adobe AfterEffects'}
    ]
  });

  let {dragAndDropHooks} = useDragAndDrop({
    getItems(keys) {
      return [...keys]
        .filter(k => !!list.getItem(k))
        .map(key => {
          let item = list.getItem(key);
          return {
            'custom-app-type': JSON.stringify(item),
            'text/plain': item!.name
          };
        });
    },
    onItemDrop() {},
    shouldAcceptItemDrop() {
      return false;
    }
  });

  return (
    <Table
      aria-label="Table (rejects all item drops)"
      selectionMode="multiple"
      selectedKeys={list.selectedKeys}
      onSelectionChange={list.setSelectedKeys}
      dragAndDropHooks={dragAndDropHooks}>
      <TableHeader>
        <Column />
        <Column>
          <MyCheckbox slot="selection" />
        </Column>
        <Column>ID</Column>
        <Column isRowHeader>Name</Column>
        <Column>Type</Column>
      </TableHeader>
      <TableBody items={list.items}>
        <Collection items={list.items}>
          {item => (
            <Row>
              <Cell>
                <Button slot="drag">≡</Button>
              </Cell>
              <Cell>
                <MyCheckbox slot="selection" />
              </Cell>
              <Cell>{item.id}</Cell>
              <Cell>{item.name}</Cell>
              <Cell>{item.type}</Cell>
            </Row>
          )}
        </Collection>
      </TableBody>
    </Table>
  );
}

export const DndTableWithNoValidDropTargets: TableStoryObj = {
  render: DndTableWithNoValidDropTargetsRender,
  name: 'Dnd Table with no valid drop targets',
  parameters: {
    description: {
      data: `Tests that arrow keys work after canceling a keyboard drag when shouldAcceptItemDrop rejects all drop targets.
      Test Instructions:
      1. Focus on an item's drag button
      2. Press Enter to start keyboard drag
      3. Notice there are no valid drop targets (shouldAcceptItemDrop rejects all item drops)
      4. Press Escape to cancel the drag
      5. Try pressing arrow keys
      6. Observe that focus moves (and we've exited virtual drag mode)
    `
    }
  }
};

export const MyCheckbox = ({children, ...props}: CheckboxProps) => {
  return (
    <Checkbox {...props}>
      {({isIndeterminate}) => (
        <>
          <div className="checkbox">
            <svg viewBox="0 0 18 18" aria-hidden="true">
              {isIndeterminate ? (
                <rect x={1} y={7.5} width={15} height={3} />
              ) : (
                <polyline points="1 9 7 14 15 4" />
              )}
            </svg>
          </div>
          {children}
        </>
      )}
    </Checkbox>
  );
};

const MyTableLoadingIndicator = props => {
  let {tableWidth = 400, ...otherProps} = props;
  return (
    // These styles will make the load more spinner sticky. A user would know if their table is virtualized and thus could control this styling if they wanted to
    // TODO: this doesn't work because the virtualizer wrapper around the table body has overflow: hidden. Perhaps could change this by extending the table layout and
    // making the layoutInfo for the table body have allowOverflow
    <TableLoadMoreItem style={{height: 30, width: tableWidth}} {...otherProps}>
      <LoadingSpinner style={{height: 20, position: 'unset'}} />
    </TableLoadMoreItem>
  );
};

function MyTableBody(props) {
  let {rows, children, isLoading, onLoadMore, tableWidth, ...otherProps} = props;
  return (
    <TableBody {...otherProps}>
      <Collection items={rows}>{children}</Collection>
      <MyTableLoadingIndicator
        tableWidth={tableWidth}
        isLoading={isLoading}
        onLoadMore={onLoadMore}
      />
    </TableBody>
  );
}

const TableLoadingBodyWrapper = (args: {isLoadingMore: boolean}): JSX.Element => {
  return (
    <Table aria-label="Files">
      <TableHeader columns={columns}>
        {column => <Column isRowHeader={column.isRowHeader}>{column.name}</Column>}
      </TableHeader>
      <MyTableBody rows={rows} isLoading={args.isLoadingMore}>
        {item => (
          <Row columns={columns}>
            {column => {
              return <Cell>{item[column.id]}</Cell>;
            }}
          </Row>
        )}
      </MyTableBody>
    </Table>
  );
};

export const TableLoadingBodyWrapperStory: StoryObj<typeof TableLoadingBodyWrapper> = {
  render: TableLoadingBodyWrapper,
  args: {
    isLoadingMore: false
  },
  name: 'Table loading, table body wrapper with collection'
};

function MyRow(props) {
  return (
    <>
      {/* Note that all the props are propagated from MyRow to Row, ensuring the id propagates */}
      <Row {...props} />
      {props.shouldRenderLoader && <MyTableLoadingIndicator isLoading={props.isLoadingMore} />}
    </>
  );
}

const TableLoadingRowRenderWrapper = (args: {isLoadingMore: boolean}): JSX.Element => {
  return (
    <Table aria-label="Files">
      <TableHeader columns={columns}>
        {column => <Column isRowHeader={column.isRowHeader}>{column.name}</Column>}
      </TableHeader>
      <TableBody items={rows} dependencies={[args.isLoadingMore]}>
        {item => (
          <MyRow
            columns={columns}
            shouldRenderLoader={item.id === 4}
            isLoadingMore={args.isLoadingMore}>
            {column => {
              return <Cell>{item[column.id]}</Cell>;
            }}
          </MyRow>
        )}
      </TableBody>
    </Table>
  );
};

export const TableLoadingRowRenderWrapperStory: StoryObj<typeof TableLoadingRowRenderWrapper> = {
  render: TableLoadingRowRenderWrapper,
  args: {
    isLoadingMore: false
  },
  name: 'Table loading, row renderer wrapper and dep array'
};

function renderEmptyLoader({isLoading, tableWidth = 400}) {
  let contents = isLoading ? (
    <LoadingSpinner style={{height: 20, width: 20, transform: 'translate(-50%, -50%)'}} />
  ) : (
    'No results found'
  );
  return (
    <div style={{height: 30, position: 'sticky', top: 0, left: 0, width: tableWidth}}>
      {contents}
    </div>
  );
}

const RenderEmptyState = (args: {isLoading: boolean}): JSX.Element => {
  let {isLoading} = args;
  return (
    <Table aria-label="Files" selectionMode="multiple">
      <TableHeader columns={columns}>
        <Column>
          <MyCheckbox slot="selection" />
        </Column>
        <Collection items={columns}>
          {column => <Column isRowHeader={column.isRowHeader}>{column.name}</Column>}
        </Collection>
      </TableHeader>
      <TableBody renderEmptyState={() => renderEmptyLoader({isLoading})}>
        <Collection items={[]}>
          {item => (
            <Row columns={columns}>
              {column => {
                return <Cell>{item[column.id]}</Cell>;
              }}
            </Row>
          )}
        </Collection>
      </TableBody>
    </Table>
  );
};

export const RenderEmptyStateStory: StoryObj<typeof RenderEmptyState> = {
  render: RenderEmptyState,
  args: {
    isLoading: false
  },
  name: 'Empty/Loading Table rendered with TableLoadingIndicator collection element'
};

interface Character {
  name: string;
  height: number;
  mass: number;
  birth_year: number;
}

const OnLoadMoreTable = (args: {delay: number}): JSX.Element => {
  let list = useAsyncList<Character>({
    async load({signal, cursor}) {
      if (cursor) {
        cursor = cursor.replace(/^http:\/\//i, 'https://');
      }

      // Slow down load so progress circle can appear
      await new Promise(resolve => setTimeout(resolve, args.delay));
      let res = await fetch(cursor || 'https://swapi.py4e.com/api/people/?search=', {signal});
      let json = await res.json();

      return {
        items: json.results,
        cursor: json.next
      };
    }
  });

  return (
    <ResizableTableContainer style={{height: 150, width: 400, overflow: 'auto'}}>
      <Table aria-label="Load more table">
        <TableHeader>
          <Column
            id="name"
            isRowHeader
            style={{position: 'sticky', top: 0, backgroundColor: 'lightgray'}}>
            Name
          </Column>
          <Column id="height" style={{position: 'sticky', top: 0, backgroundColor: 'lightgray'}}>
            Height
          </Column>
          <Column id="mass" style={{position: 'sticky', top: 0, backgroundColor: 'lightgray'}}>
            Mass
          </Column>
          <Column
            id="birth_year"
            style={{position: 'sticky', top: 0, backgroundColor: 'lightgray'}}>
            Birth Year
          </Column>
        </TableHeader>
        <MyTableBody
          tableWidth={400}
          renderEmptyState={() =>
            renderEmptyLoader({isLoading: list.loadingState === 'loading', tableWidth: 400})
          }
          isLoading={list.loadingState === 'loadingMore'}
          onLoadMore={list.loadMore}
          rows={list.items}>
          {item => (
            <Row id={item.name} style={{width: 'inherit', height: 'inherit'}}>
              <Cell>{item.name}</Cell>
              <Cell>{item.height}</Cell>
              <Cell>{item.mass}</Cell>
              <Cell>{item.birth_year}</Cell>
            </Row>
          )}
        </MyTableBody>
      </Table>
    </ResizableTableContainer>
  );
};

export const OnLoadMoreTableStory: StoryObj<typeof OnLoadMoreTable> = {
  render: OnLoadMoreTable,
  name: 'onLoadMore table',
  args: {
    delay: 50
  }
};

export const VirtualizedTable: StoryObj<typeof Table> = {
  render: function VirtualizedTable() {
    let items: {id: number; foo: string; bar: string; baz: string}[] = [];
    for (let i = 0; i < 1000; i++) {
      items.push({id: i, foo: `Foo ${i}`, bar: `Bar ${i}`, baz: `Baz ${i}`});
    }

    let list = useListData({
      initialItems: items
    });

    let {dragAndDropHooks} = useDragAndDrop({
      getItems: keys => {
        return [...keys]
          .filter(k => !!list.getItem(k))
          .map(key => ({'text/plain': list.getItem(key)!.foo}));
      },
      onReorder(e) {
        if (e.target.dropPosition === 'before') {
          list.moveBefore(e.target.key, e.keys);
        } else if (e.target.dropPosition === 'after') {
          list.moveAfter(e.target.key, e.keys);
        }
      },
      renderDropIndicator(target) {
        return (
          <DropIndicator
            target={target}
            style={({isDropTarget}) => ({
              width: '100%',
              height: '100%',
              background: isDropTarget ? 'blue' : 'transparent'
            })}
          />
        );
      }
    });

    return (
      <Virtualizer
        layout={TableLayout}
        layoutOptions={{
          rowHeight: 25,
          headingHeight: 25
        }}>
        <Table
          aria-label="virtualized table"
          selectionMode="multiple"
          dragAndDropHooks={dragAndDropHooks}
          style={{height: 400, width: 400, overflow: 'auto', scrollPaddingTop: 25}}>
          <TableHeader
            style={{background: 'var(--spectrum-gray-100)', width: '100%', height: '100%'}}>
            <Column width={30} minWidth={0} />
            <Column width={30} minWidth={0}>
              <MyCheckbox slot="selection" />
            </Column>
            <Column isRowHeader>
              <strong>Foo</strong>
            </Column>
            <Column>
              <strong>Bar</strong>
            </Column>
            <Column>
              <strong>Baz</strong>
            </Column>
          </TableHeader>
          <TableBody items={list.items}>
            {item => (
              <Row style={{width: 'inherit', height: 'inherit'}}>
                <Cell>
                  <Button slot="drag">≡</Button>
                </Cell>
                <Cell>
                  <MyCheckbox slot="selection" />
                </Cell>
                <Cell>{item.foo}</Cell>
                <Cell>{item.bar}</Cell>
                <Cell>{item.baz}</Cell>
              </Row>
            )}
          </TableBody>
        </Table>
      </Virtualizer>
    );
  }
};

export const VirtualizedTableWithResizing: StoryObj<typeof Table> = {
  render: () => {
    let items: {id: number; foo: string; bar: string; baz: string}[] = [];
    for (let i = 0; i < 1000; i++) {
      items.push({id: i, foo: `Foo ${i}`, bar: `Bar ${i}`, baz: `Baz ${i}`});
    }

    return (
      <ResizableTableContainer
        style={{height: 400, width: 400, overflow: 'auto', scrollPaddingTop: 25}}>
        <Virtualizer
          layout={TableLayout}
          layoutOptions={{
            rowHeight: 25,
            headingHeight: 25
          }}>
          <Table aria-label="virtualized table">
            <TableHeader
              style={{background: 'var(--spectrum-gray-100)', width: '100%', height: '100%'}}>
              <MyColumn isRowHeader>Foo</MyColumn>
              <MyColumn>Bar</MyColumn>
              <MyColumn>Baz</MyColumn>
            </TableHeader>
            <TableBody items={items}>
              {item => (
                <Row style={{width: 'inherit', height: 'inherit'}}>
                  <Cell>{item.foo}</Cell>
                  <Cell>{item.bar}</Cell>
                  <Cell>{item.baz}</Cell>
                </Row>
              )}
            </TableBody>
          </Table>
        </Virtualizer>
      </ResizableTableContainer>
    );
  }
};

function VirtualizedTableWithEmptyState(args: {
  isLoading: boolean;
  showRows: boolean;
}): JSX.Element {
  let rows = [
    {foo: 'Foo 1', bar: 'Bar 1', baz: 'Baz 1'},
    {foo: 'Foo 2', bar: 'Bar 2', baz: 'Baz 2'},
    {foo: 'Foo 3', bar: 'Bar 3', baz: 'Baz 3'},
    {foo: 'Foo 4', bar: 'Bar 4', baz: 'Baz 4'}
  ];

  return (
    <ResizableTableContainer
      style={{height: 400, width: 400, overflow: 'auto', scrollPaddingTop: 25}}>
      <Virtualizer
        layout={TableLayout}
        layoutOptions={{
          rowHeight: 25,
          headingHeight: 25
        }}>
        <Table aria-label="virtualized table">
          <TableHeader
            style={{background: 'var(--spectrum-gray-100)', width: '100%', height: '100%'}}>
            <MyColumn isRowHeader>Foo</MyColumn>
            <MyColumn>Bar</MyColumn>
            <MyColumn>Baz</MyColumn>
          </TableHeader>
          <MyTableBody
            isLoading={args.isLoading && args.showRows}
            renderEmptyState={() =>
              renderEmptyLoader({isLoading: !args.showRows && args.isLoading})
            }
            rows={!args.showRows ? [] : rows}>
            {item => (
              <Row id={item.foo} style={{width: 'inherit', height: 'inherit'}}>
                <Cell>{item.foo}</Cell>
                <Cell>{item.bar}</Cell>
                <Cell>{item.baz}</Cell>
              </Row>
            )}
          </MyTableBody>
        </Table>
      </Virtualizer>
    </ResizableTableContainer>
  );
}

export const VirtualizedTableWithEmptyStateStory: StoryObj<typeof VirtualizedTableWithEmptyState> =
  {
    render: VirtualizedTableWithEmptyState,
    args: {
      isLoading: false,
      showRows: false
    },
    name: 'Virtualized Table With Empty State'
  };

const OnLoadMoreTableVirtualized = (args: {delay: number}): JSX.Element => {
  let list = useAsyncList<Character>({
    async load({signal, cursor}) {
      if (cursor) {
        cursor = cursor.replace(/^http:\/\//i, 'https://');
      }

      // Slow down load so progress circle can appear
      await new Promise(resolve => setTimeout(resolve, args.delay));
      let res = await fetch(cursor || 'https://swapi.py4e.com/api/people/?search=', {signal});
      let json = await res.json();
      return {
        items: json.results,
        cursor: json.next
      };
    }
  });

  return (
    <Virtualizer
      layout={TableLayout}
      layoutOptions={{
        rowHeight: 25,
        headingHeight: 25,
        loaderHeight: 30
      }}>
      <Table
        aria-label="Load more table virtualized"
        style={{height: 150, width: 400, overflow: 'auto'}}>
        <TableHeader
          style={{background: 'var(--spectrum-gray-100)', width: '100%', height: '100%'}}>
          <Column id="name" isRowHeader>
            Name
          </Column>
          <Column id="height">Height</Column>
          <Column id="mass">Mass</Column>
          <Column id="birth_year">Birth Year</Column>
        </TableHeader>
        <MyTableBody
          renderEmptyState={() => renderEmptyLoader({isLoading: list.loadingState === 'loading'})}
          isLoading={list.loadingState === 'loadingMore'}
          onLoadMore={list.loadMore}
          rows={list.items}>
          {item => (
            <Row id={item.name} style={{width: 'inherit', height: 'inherit'}}>
              <Cell>{item.name}</Cell>
              <Cell>{item.height}</Cell>
              <Cell>{item.mass}</Cell>
              <Cell>{item.birth_year}</Cell>
            </Row>
          )}
        </MyTableBody>
      </Table>
    </Virtualizer>
  );
};

export const OnLoadMoreTableStoryVirtualized: StoryObj<typeof OnLoadMoreTableVirtualized> = {
  render: OnLoadMoreTableVirtualized,
  name: 'Virtualized Table with async loading',
  args: {
    delay: 50
  }
};

const OnLoadMoreTableVirtualizedResizeWrapper = (args: {delay: number}): JSX.Element => {
  let list = useAsyncList<Character>({
    async load({signal, cursor}) {
      if (cursor) {
        cursor = cursor.replace(/^http:\/\//i, 'https://');
      }

      // Slow down load so progress circle can appear
      await new Promise(resolve => setTimeout(resolve, args.delay));
      let res = await fetch(cursor || 'https://swapi.py4e.com/api/people/?search=', {signal});
      let json = await res.json();
      return {
        items: json.results,
        cursor: json.next
      };
    }
  });

  return (
    <ResizableTableContainer style={{height: 150, width: 400, overflow: 'auto'}}>
      <Virtualizer
        layout={TableLayout}
        layoutOptions={{
          rowHeight: 25,
          headingHeight: 25,
          loaderHeight: 30
        }}>
        <Table aria-label="Load more table virtualized">
          <TableHeader
            style={{background: 'var(--spectrum-gray-100)', width: '100%', height: '100%'}}>
            <Column id="name" isRowHeader>
              Name
            </Column>
            <Column id="height">Height</Column>
            <Column id="mass">Mass</Column>
            <Column id="birth_year">Birth Year</Column>
          </TableHeader>
          <MyTableBody
            renderEmptyState={() => renderEmptyLoader({isLoading: list.loadingState === 'loading'})}
            isLoading={list.loadingState === 'loadingMore'}
            onLoadMore={list.loadMore}
            rows={list.items}>
            {item => (
              <Row id={item.name} style={{width: 'inherit', height: 'inherit'}}>
                <Cell>{item.name}</Cell>
                <Cell>{item.height}</Cell>
                <Cell>{item.mass}</Cell>
                <Cell>{item.birth_year}</Cell>
              </Row>
            )}
          </MyTableBody>
        </Table>
      </Virtualizer>
    </ResizableTableContainer>
  );
};

export const OnLoadMoreTableVirtualizedResizeWrapperStory: StoryObj<
  typeof OnLoadMoreTableVirtualizedResizeWrapper
> = {
  render: OnLoadMoreTableVirtualizedResizeWrapper,
  name: 'Virtualized Table with async loading, with wrapper around Virtualizer',
  args: {
    delay: 50
  },
  parameters: {
    description: {
      data: 'This table has a ResizableTableContainer wrapper around the Virtualizer. The table itself doesnt have any resizablity, this is simply to test that it still loads/scrolls in this configuration.'
    }
  }
};

const VirtualizedTableLoaderWidthTest = (args: {delay: number}): JSX.Element => {
  let list = useAsyncList<Character>({
    async load({signal, cursor}) {
      if (cursor) {
        cursor = cursor.replace(/^http:\/\//i, 'https://');
        await new Promise(resolve => setTimeout(resolve, args.delay));
      }
      let res = await fetch(cursor || 'https://swapi.py4e.com/api/people/?search=', {signal});
      let json = await res.json();
      return {
        items: json.results,
        cursor: json.next
      };
    }
  });

  return (
    <div
      style={{
        resize: 'horizontal',
        overflow: 'auto',
        width: 600,
        height: 400,
        minWidth: 300,
        border: '1px solid gray',
        padding: 8
      }}>
      <Virtualizer
        layout={TableLayout}
        layoutOptions={{
          rowHeight: 25,
          headingHeight: 25,
          loaderHeight: 30
        }}>
        <Table
          aria-label="Star Wars characters"
          style={{width: '100%', height: '100%', overflow: 'auto'}}>
          <TableHeader>
            <Column id="name" isRowHeader>
              Name
            </Column>
            <Column id="height">Height</Column>
            <Column id="mass">Mass</Column>
            <Column id="birth_year">Birth Year</Column>
          </TableHeader>
          <TableBody
            renderEmptyState={() =>
              renderEmptyLoader({isLoading: list.loadingState === 'loading'})
            }>
            <Collection items={list.items}>
              {item => (
                <Row id={item.name}>
                  <Cell>{item.name}</Cell>
                  <Cell>{item.height}</Cell>
                  <Cell>{item.mass}</Cell>
                  <Cell>{item.birth_year}</Cell>
                </Row>
              )}
            </Collection>
            <TableLoadMoreItem
              onLoadMore={list.loadMore}
              isLoading={list.loadingState === 'loadingMore'}
              style={{height: 30, width: '100%'}}>
              <LoadingSpinner style={{height: 20, position: 'unset'}} />
            </TableLoadMoreItem>
          </TableBody>
        </Table>
      </Virtualizer>
    </div>
  );
};

export const VirtualizedTableLoaderWidthTestStory: StoryObj<
  typeof VirtualizedTableLoaderWidthTest
> = {
  render: VirtualizedTableLoaderWidthTest,
  name: 'virtualized table, loader dynamic width',
  args: {delay: 10000},
  parameters: {
    description: {
      data: 'resizing the table should also resize the loader element width'
    }
  }
};

const wideColumns = Array.from({length: 12}, (_, i) => ({id: `c${i}`, name: `Column ${i + 1}`}));

const HorizontallyScrolledLoadMoreTable = (args: {
  delay: number;
  isVirtualized: boolean;
}): JSX.Element => {
  let [loadMoreCount, setLoadMoreCount] = useState(0);
  let list = useAsyncList<{id: number}>({
    async load({cursor}) {
      let start = cursor ? Number(cursor) : 0;
      if (cursor) {
        setLoadMoreCount(count => count + 1);
      }
      await new Promise(resolve => setTimeout(resolve, args.delay));
      return {
        items: Array.from({length: 20}, (_, i) => ({id: start + i})),
        cursor: start + 20 < 200 ? String(start + 20) : undefined
      };
    }
  });

  let table = (
    <Table
      aria-label="Wide load more table"
      style={
        args.isVirtualized
          ? {width: 400, height: 300, overflow: 'auto'}
          : {width: 2400, tableLayout: 'fixed'}
      }>
      <TableHeader columns={wideColumns}>
        {column => (
          <Column id={column.id} isRowHeader={column.id === 'c0'} width={200}>
            {column.name}
          </Column>
        )}
      </TableHeader>
      <TableBody>
        <Collection items={list.items}>
          {item => (
            <Row id={item.id} columns={wideColumns}>
              {column => <Cell>{`${column.name}, row ${item.id + 1}`}</Cell>}
            </Row>
          )}
        </Collection>
        <TableLoadMoreItem
          onLoadMore={list.loadMore}
          isLoading={list.loadingState === 'loadingMore'}
          style={{height: 30}}>
          <LoadingSpinner style={{height: 20, position: 'unset'}} />
        </TableLoadMoreItem>
      </TableBody>
    </Table>
  );

  return (
    <div>
      <p data-testid="load-more-status">
        Pages loaded by onLoadMore: {loadMoreCount}, rows loaded: {list.items.length}
      </p>
      {args.isVirtualized ? (
        <Virtualizer
          layout={TableLayout}
          layoutOptions={{rowHeight: 25, headingHeight: 25, loaderHeight: 30}}>
          {table}
        </Virtualizer>
      ) : (
        <div data-testid="scroller" style={{width: 400, height: 300, overflow: 'auto'}}>
          {table}
        </div>
      )}
    </div>
  );
};

export const HorizontallyScrolledLoadMoreTableStory: StoryObj<
  typeof HorizontallyScrolledLoadMoreTable
> = {
  render: HorizontallyScrolledLoadMoreTable,
  name: 'onLoadMore table, scrolled horizontally',
  args: {delay: 200, isVirtualized: false},
  parameters: {
    description: {
      data: 'Scroll all the way to the right, then to the bottom. onLoadMore should still fire and load more rows.'
    }
  }
};

export const HorizontallyScrolledLoadMoreTableVirtualizedStory: StoryObj<
  typeof HorizontallyScrolledLoadMoreTable
> = {
  ...HorizontallyScrolledLoadMoreTableStory,
  name: 'Virtualized onLoadMore table, scrolled horizontally',
  args: {delay: 200, isVirtualized: true}
};

interface Launch {
  id: number;
  mission_name: string;
  launch_year: number;
}

const items: Launch[] = [
  {id: 0, mission_name: 'FalconSat', launch_year: 2006},
  {id: 1, mission_name: 'DemoSat', launch_year: 2007},
  {id: 2, mission_name: 'Trailblazer', launch_year: 2008},
  {id: 3, mission_name: 'RatSat', launch_year: 2009}
];

export function makePromise(items: Launch[]): Promise<Launch[]> {
  return new Promise(resolve => setTimeout(() => resolve(items), 1000));
}

function TableSuspense({reactTransition = false}: {reactTransition?: boolean}): JSX.Element {
  let [promise, setPromise] = useState(() => makePromise(items.slice(0, 2)));
  let [isPending, startTransition] = React.useTransition();
  return (
    <div>
      <Table aria-label="Suspense table">
        <TableHeader>
          <Column isRowHeader>Name</Column>
          <Column>Year</Column>
        </TableHeader>
        <TableBody>
          <Suspense
            fallback={
              <Row>
                <Cell colSpan={2}>Loading...</Cell>
              </Row>
            }>
            <LocationsTableBody promise={promise} />
          </Suspense>
        </TableBody>
      </Table>
      <button
        onClick={() => {
          let update = () => {
            setPromise(makePromise(items));
          };

          if (reactTransition) {
            startTransition(update);
          } else {
            update();
          }
        }}>
        {isPending ? 'Loading' : 'Load more'}
      </button>
    </div>
  );
}

function LocationsTableBody({promise}) {
  let items = React.use<Launch[]>(promise);

  return items.map(item => (
    <Row key={item.id}>
      <Cell>{item.mission_name}</Cell>
      <Cell>{item.launch_year}</Cell>
    </Row>
  ));
}

export const TableWithSuspense: StoryObj<typeof TableSuspense> = {
  render:
    React.use != null
      ? args => <TableSuspense {...args} />
      : () => <>'This story requires React 19.'</>,
  args: {
    reactTransition: false
  },
  parameters: {
    description: {
      data: 'Expected behavior: With reactTransition=false, rows should be replaced by loading indicator when pressing button. With reactTransition=true, existing rows should remain and loading should appear inside the button.'
    }
  }
};

let rows1 = [
  {
    id: 25,
    name: 'Web Development',
    date: '7/10/2023',
    type: 'File folder'
  },
  {
    id: 26,
    name: 'drivers',
    date: '2/2/2022',
    type: 'System file'
  },
  {
    id: 27,
    name: 'debug.txt',
    date: '12/5/2024',
    type: 'Text Document'
  },
  {
    id: 28,
    name: 'Marketing Plan.pptx',
    date: '3/15/2025',
    type: 'PowerPoint file'
  },
  {
    id: 29,
    name: 'Contract_v3.pdf',
    date: '1/2/2025',
    type: 'PDF Document'
  },
  {
    id: 30,
    name: 'Movies',
    date: '5/20/2024',
    type: 'File folder'
  },
  {
    id: 31,
    name: 'User Manual.docx',
    date: '9/1/2024',
    type: 'Word Document'
  },
  {
    id: 32,
    name: 'Sales Data_Q1.xlsx',
    date: '4/10/2025',
    type: 'Excel file'
  },
  {
    id: 33,
    name: 'archive_old.rar',
    date: '6/1/2023',
    type: 'RAR archive'
  },
  {
    id: 34,
    name: 'logo.svg',
    date: '11/22/2024',
    type: 'SVG image'
  },
  {
    id: 35,
    name: 'main.py',
    date: '10/1/2024',
    type: 'Python file'
  },
  {
    id: 36,
    name: 'base.html',
    date: '8/18/2024',
    type: 'HTML file'
  },
  {
    id: 37,
    name: 'Configurations',
    date: '4/5/2024',
    type: 'File folder'
  },
  {
    id: 38,
    name: 'kernel32.dll',
    date: '9/10/2018',
    type: 'System file'
  },
  {
    id: 39,
    name: 'security_log.txt',
    date: '3/28/2025',
    type: 'Text Document'
  },
  {
    id: 40,
    name: 'Project Proposal v2.pptx',
    date: '1/15/2025',
    type: 'PowerPoint file'
  },
  {
    id: 41,
    name: 'NDA_Signed.pdf',
    date: '12/20/2024',
    type: 'PDF Document'
  },
  {
    id: 42,
    name: 'Downloads',
    date: '7/1/2024',
    type: 'File folder'
  },
  {
    id: 43,
    name: 'Meeting Minutes.docx',
    date: '4/12/2025',
    type: 'Word Document'
  },
  {
    id: 44,
    name: 'Financial Report_FY24.xlsx',
    date: '3/5/2025',
    type: 'Excel file'
  },
  {
    id: 45,
    name: 'data_backup_v1.tar.gz',
    date: '11/8/2024',
    type: 'GZIP archive'
  },
  {
    id: 46,
    name: 'icon.ico',
    date: '6/25/2024',
    type: 'ICO file'
  },
  {
    id: 47,
    name: 'app.config',
    date: '9/30/2024',
    type: 'Configuration file'
  },
  {
    id: 48,
    name: 'Templates',
    date: '2/10/2025',
    type: 'File folder'
  }
];

let rows2 = [
  {
    id: 100,
    name: 'Assets',
    date: '8/15/2024',
    type: 'File folder'
  },
  {
    id: 101,
    name: 'drivers64',
    date: '3/3/2023',
    type: 'System file'
  },
  {
    id: 102,
    name: 'install.log',
    date: '1/8/2025',
    type: 'Text Document'
  },
  {
    id: 103,
    name: 'Product Demo.pptx',
    date: '4/20/2025',
    type: 'PowerPoint file'
  },
  {
    id: 104,
    name: 'Terms_of_Service.pdf',
    date: '2/5/2025',
    type: 'PDF Document'
  },
  {
    id: 105,
    name: 'Animations',
    date: '6/25/2024',
    type: 'File folder'
  },
  {
    id: 106,
    name: 'Release Notes.docx',
    date: '10/1/2024',
    type: 'Word Document'
  },
  {
    id: 107,
    name: 'Financial Projections.xlsx',
    date: '5/12/2025',
    type: 'Excel file'
  },
  {
    id: 108,
    name: 'backup_2023.tar',
    date: '7/1/2024',
    type: 'TAR archive'
  },
  {
    id: 109,
    name: 'thumbnail.jpg',
    date: '12/1/2024',
    type: 'JPEG image'
  },
  {
    id: 110,
    name: 'api_client.py',
    date: '11/15/2024',
    type: 'Python file'
  },
  {
    id: 111,
    name: 'index.html',
    date: '9/28/2024',
    type: 'HTML file'
  },
  {
    id: 112,
    name: 'Resources',
    date: '5/5/2024',
    type: 'File folder'
  },
  {
    id: 113,
    name: 'msvcr100.dll',
    date: '10/10/2019',
    type: 'System file'
  },
  {
    id: 114,
    name: 'system_events.txt',
    date: '4/1/2025',
    type: 'Text Document'
  },
  {
    id: 115,
    name: 'Training Presentation.pptx',
    date: '2/20/2025',
    type: 'PowerPoint file'
  },
  {
    id: 116,
    name: 'Privacy_Policy.pdf',
    date: '1/10/2025',
    type: 'PDF Document'
  },
  {
    id: 117,
    name: 'Desktop',
    date: '8/1/2024',
    type: 'File folder'
  },
  {
    id: 118,
    name: 'Meeting Agenda.docx',
    date: '5/15/2025',
    type: 'Word Document'
  },
  {
    id: 119,
    name: 'Budget_Forecast.xlsx',
    date: '4/15/2025',
    type: 'Excel file'
  },
  {
    id: 120,
    name: 'code_backup.7z',
    date: '12/1/2024',
    type: '7Z archive'
  },
  {
    id: 121,
    name: 'icon_large.ico',
    date: '7/1/2024',
    type: 'ICO file'
  },
  {
    id: 122,
    name: 'settings.ini',
    date: '10/5/2024',
    type: 'Configuration file'
  },
  {
    id: 123,
    name: 'Project Docs',
    date: '3/1/2025',
    type: 'File folder'
  },
  {
    id: 124,
    name: 'winload.exe',
    date: '11/1/2010',
    type: 'System file'
  },
  {
    id: 125,
    name: 'application.log',
    date: '6/1/2025',
    type: 'Text Document'
  },
  {
    id: 126,
    name: 'Client Presentation.pptx',
    date: '3/1/2025',
    type: 'PowerPoint file'
  },
  {
    id: 127,
    name: 'EULA.pdf',
    date: '2/15/2025',
    type: 'PDF Document'
  },
  {
    id: 128,
    name: 'Temporary',
    date: '9/1/2024',
    type: 'File folder'
  },
  {
    id: 129,
    name: 'Action Items.docx',
    date: '6/1/2025',
    type: 'Word Document'
  },
  {
    id: 130,
    name: 'Revenue_Report.xlsx',
    date: '5/20/2025',
    type: 'Excel file'
  },
  {
    id: 131,
    name: 'data_dump.sql',
    date: '1/1/2025',
    type: 'SQL Dump'
  },
  {
    id: 132,
    name: 'image_preview.bmp',
    date: '8/20/2024',
    type: 'Bitmap image'
  },
  {
    id: 133,
    name: 'server.conf',
    date: '11/20/2024',
    type: 'Configuration file'
  },
  {
    id: 134,
    name: 'Documentation',
    date: '4/1/2025',
    type: 'File folder'
  },
  {
    id: 135,
    name: 'hal.dll',
    date: '12/25/2007',
    type: 'System file'
  },
  {
    id: 136,
    name: 'access.log',
    date: '7/1/2025',
    type: 'Text Document'
  },
  {
    id: 137,
    name: 'Strategy Presentation.pptx',
    date: '4/1/2025',
    type: 'PowerPoint file'
  },
  {
    id: 138,
    name: 'Service Agreement.pdf',
    date: '3/1/2025',
    type: 'PDF Document'
  },
  {
    id: 139,
    name: 'Recycle Bin',
    date: '1/1/2000',
    type: 'System folder'
  }
];

const columns1 = [
  {
    id: 'name',
    name: 'Name',
    isRowHeader: true,
    allowsSorting: true
  },
  {
    id: 'type',
    name: 'Type',
    allowsSorting: true
  },
  {
    id: 'date',
    name: 'Date Modified',
    allowsSorting: true
  }
];

export const TableWithReactTransition: StoryObj<typeof Table> = {
  render: function TableWithReactTransition() {
    const [show, setShow] = useState(true);
    const items = show ? rows2 : rows1;

    return (
      <div>
        <Button
          onPress={() =>
            startTransition(() => {
              setShow(s => !s);
            })
          }>
          Toggle data using useState + startTransition
        </Button>
        <Table aria-label="test">
          <TableHeader columns={columns1}>
            {column => <Column {...column}>{column.name}</Column>}
          </TableHeader>
          <TableBody items={items}>
            {(row: any) => (
              <Row id={row.id} columns={columns1}>
                {/* @ts-ignore */}
                {column => <Cell>{row[column.id]}</Cell>}
              </Row>
            )}
          </TableBody>
        </Table>
      </div>
    );
  }
};

function NameCell(props: CellProps) {
  return (
    <Cell style={({level}) => ({paddingLeft: (level - 1) * 32})}>
      {({hasChildItems, isTreeColumn, isExpanded}) => (
        <>
          {hasChildItems && isTreeColumn && (
            <Button className={styles.chevron} slot="chevron">
              <div
                style={{
                  transform: `rotate(${isExpanded ? 90 : 0}deg)`,
                  width: '16px',
                  height: '16px'
                }}>
                <svg viewBox="0 0 24 24" style={{width: '16px', height: '16px'}}>
                  <path d="m8.25 4.5 7.5 7.5-7.5 7.5" />
                </svg>
              </div>
            </Button>
          )}
          {props.children}
        </>
      )}
    </Cell>
  );
}

export const TableNestedRows: StoryObj<typeof Table> = {
  render: args => {
    return (
      <Table aria-label="Files" selectionMode="multiple" treeColumn="name" {...args}>
        <TableHeader>
          <Column id="name" isRowHeader>
            Name
          </Column>
          <Column id="type">Type</Column>
          <Column id="date">Date Modified</Column>
        </TableHeader>
        <TableBody>
          <MyRow>
            <NameCell>Games</NameCell>
            <Cell>File folder</Cell>
            <Cell>6/7/2020</Cell>
            <MyRow>
              <NameCell>Pokemon</NameCell>
              <Cell>File</Cell>
              <Cell>2/3/2025</Cell>
            </MyRow>
          </MyRow>
          <MyRow>
            <NameCell>Program Files</NameCell>
            <Cell>File folder</Cell>
            <Cell>4/7/2021</Cell>
          </MyRow>
          <MyRow>
            <NameCell>bootmgr</NameCell>
            <Cell>System file</Cell>
            <Cell>11/20/2010</Cell>
          </MyRow>
        </TableBody>
      </Table>
    );
  }
};

const invoices = [
  {title: 'Website Design', status: 'Paid', paymentMethod: 'Credit Card', price: '$1,200'},
  {title: 'Logo Creation', status: 'Pending', paymentMethod: 'PayPal', price: '$350'},
  {title: 'SEO Optimization', status: 'Overdue', paymentMethod: 'Bank Transfer', price: '$800'},
  {title: 'Social Media Setup', status: 'Paid', paymentMethod: 'Debit Card', price: '$450'},
  {title: 'Content Writing', status: 'Pending', paymentMethod: 'Credit Card', price: '$600'},
  {title: 'App Development', status: 'Paid', paymentMethod: 'Wire Transfer', price: '$5,000'},
  {title: 'Maintenance Plan', status: 'Overdue', paymentMethod: 'PayPal', price: '$200'}
];

export const TableFooterExample: StoryObj<typeof Table> = {
  render: args => {
    return (
      <Table aria-label="Files" selectionMode="multiple" {...args}>
        <TableHeader style={{background: 'light-dark(#ccc, #333)', fontWeight: 'bold'}}>
          <Column isRowHeader>Title</Column>
          <Column>Status</Column>
          <Column>Payment Method</Column>
          <Column>Price</Column>
        </TableHeader>
        <TableBody items={invoices}>
          {item => (
            <MyRow id={item.title}>
              <Cell>{item.title}</Cell>
              <Cell>{item.status}</Cell>
              <Cell>{item.paymentMethod}</Cell>
              <Cell>{item.price}</Cell>
            </MyRow>
          )}
        </TableBody>
        <TableFooter style={{background: 'light-dark(#ccc, #333)', fontWeight: 'bold'}}>
          <MyRow>
            <Cell colSpan={3} style={{textAlign: 'end'}}>
              Total:
            </Cell>
            <Cell>
              {invoices
                .reduce((p, item) => p + Number(item.price.replace(/[$,]/g, '')), 0)
                .toLocaleString('en-US', {
                  style: 'currency',
                  currency: 'USD',
                  maximumFractionDigits: 0
                })}
            </Cell>
          </MyRow>
        </TableFooter>
      </Table>
    );
  }
};

export const VirtualizedTableFooter: StoryObj<typeof Table> = {
  render: args => {
    return (
      <Virtualizer layout={TableLayout}>
        <Table aria-label="Files" selectionMode="multiple" style={{width: 500}} {...args}>
          <TableHeader
            style={{height: '100%', background: 'light-dark(#ccc, #333)', fontWeight: 'bold'}}>
            <Column isRowHeader>Title</Column>
            <Column>Status</Column>
            <Column>Payment Method</Column>
            <Column>Price</Column>
          </TableHeader>
          <TableBody items={invoices}>
            {item => (
              <MyRow id={item.title}>
                <Cell>{item.title}</Cell>
                <Cell>{item.status}</Cell>
                <Cell>{item.paymentMethod}</Cell>
                <Cell>{item.price}</Cell>
              </MyRow>
            )}
          </TableBody>
          <TableFooter
            style={{height: '100%', background: 'light-dark(#ccc, #333)', fontWeight: 'bold'}}>
            <MyRow>
              <Cell colSpan={3} style={{textAlign: 'end'}}>
                Total:
              </Cell>
              <Cell>
                {invoices
                  .reduce((p, item) => p + Number(item.price.replace(/[$,]/g, '')), 0)
                  .toLocaleString('en-US', {
                    style: 'currency',
                    currency: 'USD',
                    maximumFractionDigits: 0
                  })}
              </Cell>
            </MyRow>
          </TableFooter>
        </Table>
      </Virtualizer>
    );
  }
};

export const TableSectionExample: StoryObj<typeof Table> = {
  render: args => {
    let sections = ['Overdue', 'Pending', 'Paid'];

    return (
      <Table aria-label="Files" selectionMode="multiple" {...args}>
        <TableHeader style={{background: 'light-dark(#ccc, #333)', fontWeight: 'bold'}}>
          <Column isRowHeader>Title</Column>
          <Column>Payment Method</Column>
          <Column>Price</Column>
        </TableHeader>
        {sections.map(section => (
          <TableBody key={section}>
            <MyRow
              style={{height: '100%', background: 'light-dark(#ccc, #333)', fontWeight: 'bold'}}>
              <Cell colSpan={3}>{section}</Cell>
            </MyRow>
            <Collection items={invoices.filter(invoice => invoice.status === section)}>
              {item => (
                <MyRow id={item.title}>
                  <Cell>{item.title}</Cell>
                  <Cell>{item.paymentMethod}</Cell>
                  <Cell>{item.price}</Cell>
                </MyRow>
              )}
            </Collection>
          </TableBody>
        ))}
      </Table>
    );
  }
};

export const TableSectionDnd: StoryObj<typeof Table> = {
  render: function TableSectionDnd(args) {
    let sections = ['Overdue', 'Pending', 'Paid'];
    let tree = useTreeData({
      initialItems: sections.map(section => ({
        title: section,
        children: invoices.filter(invoice => invoice.status === section)
      })),
      getKey: item => item.title
    });

    let {dragAndDropHooks} = useDragAndDrop({
      getItems: (keys, items: typeof tree.items) =>
        items.map(item => ({'text/plain': item.value.title})),
      getDropOperation(target) {
        // Prevent dropping on section headers or at the top-level (turning an item into a section)
        if (target.type === 'item' && target.dropPosition !== 'on') {
          let item = tree.getItem(target.key);
          return item?.parentKey ? 'move' : 'cancel';
        }
        return 'cancel';
      },
      onMove(e) {
        if (e.target.dropPosition === 'before') {
          tree.moveBefore(e.target.key, e.keys);
        } else if (e.target.dropPosition === 'after') {
          tree.moveAfter(e.target.key, e.keys);
        } else if (e.target.dropPosition === 'on') {
          let targetNode = tree.getItem(e.target.key);
          if (targetNode) {
            let targetIndex = targetNode.children ? targetNode.children.length : 0;
            let keyArray = Array.from(e.keys);
            for (let i = 0; i < keyArray.length; i++) {
              tree.move(keyArray[i], e.target.key, targetIndex + i);
            }
          }
        }
      }
    });

    return (
      <Table
        aria-label="Files"
        selectionMode="multiple"
        dragAndDropHooks={dragAndDropHooks}
        {...args}>
        <TableHeader style={{background: 'light-dark(#ccc, #333)', fontWeight: 'bold'}}>
          <Column />
          <Column isRowHeader>Title</Column>
          <Column>Payment Method</Column>
          <Column>Price</Column>
        </TableHeader>
        <Collection items={tree.items}>
          {section => (
            <TableBody>
              <MyRow
                isDisabled
                style={{height: '100%', background: 'light-dark(#ccc, #333)', fontWeight: 'bold'}}>
                <Cell colSpan={4}>{section.value.title}</Cell>
              </MyRow>
              <Collection items={section.children!}>
                {(item: any) => (
                  <MyRow id={item.value.title}>
                    <Column>
                      <Button slot="drag">≡</Button>
                    </Column>
                    <Cell>{item.value.title}</Cell>
                    <Cell>{item.value.paymentMethod}</Cell>
                    <Cell>{item.value.price}</Cell>
                  </MyRow>
                )}
              </Collection>
            </TableBody>
          )}
        </Collection>
        <TableFooter
          style={{height: '100%', background: 'light-dark(#ccc, #333)', fontWeight: 'bold'}}>
          <MyRow isDisabled>
            <Cell colSpan={3}>Total</Cell>
            <Cell>
              {invoices
                .reduce((p, item) => p + Number(item.price.replace(/[$,]/g, '')), 0)
                .toLocaleString('en-US', {
                  style: 'currency',
                  currency: 'USD',
                  maximumFractionDigits: 0
                })}
            </Cell>
          </MyRow>
        </TableFooter>
      </Table>
    );
  }
};

let comboboxEmptyState = () => {
  return <div style={{height: 30, width: '100%'}}>No results</div>;
};

type TableWithTextfieldArgs = {
  autoFocusChildren?: boolean;
  keyboardNavigationBehavior?: 'tab' | 'arrow';
  selectionMode?: 'none' | 'single' | 'multiple';
  selectionBehavior?: 'toggle' | 'replace';
};

const TableWithTextfieldRender = (args: TableWithTextfieldArgs) => {
  let {
    autoFocusChildren,
    keyboardNavigationBehavior = 'tab',
    selectionMode = 'multiple',
    ...otherArgs
  } = args;
  let focusMode =
    autoFocusChildren && keyboardNavigationBehavior === 'tab'
      ? 'child'
      : (undefined as 'child' | undefined);
  let allowsArrowNavigation =
    autoFocusChildren && keyboardNavigationBehavior === 'tab' ? true : undefined;
  return (
    <div style={{display: 'flex', flexDirection: 'column'}}>
      <input aria-label="input before table" />
      <Table
        aria-label="Table with textfield"
        selectionMode={selectionMode}
        keyboardNavigationBehavior={keyboardNavigationBehavior}
        {...otherArgs}>
        <TableHeader>
          <Column focusMode={focusMode} allowsArrowNavigation={allowsArrowNavigation}>
            <MyCheckbox slot="selection" />
          </Column>
          <Column isRowHeader>Col 1</Column>
          <Column>Col 2</Column>
          <Column>Col 3</Column>
          <Column>Col 4</Column>
        </TableHeader>
        <TableBody>
          <Row>
            <Cell focusMode={focusMode} allowsArrowNavigation={allowsArrowNavigation}>
              <MyCheckbox slot="selection" />
            </Cell>
            <Cell>RAC Textfield</Cell>
            <Cell>
              <TextField aria-label="Name">
                <Input />
              </TextField>
            </Cell>
            <Cell>Raw input</Cell>
            <Cell>
              <input aria-label="Raw text input" style={{marginLeft: 4}} />
            </Cell>
          </Row>
          <Row>
            <Cell focusMode={focusMode} allowsArrowNavigation={allowsArrowNavigation}>
              <MyCheckbox slot="selection" />
            </Cell>
            <Cell>TextField + Button</Cell>
            <Cell>
              <TextField aria-label="Search">
                <Input />
              </TextField>
              <Button>Go</Button>
            </Cell>
            <Cell> Toolbar</Cell>
            <Cell>
              <Toolbar aria-label="Text formatting" style={{gap: 4}}>
                <Button onPress={action('Bold press')}>Bold</Button>
                <Button onPress={action('Italics press')}>Italic</Button>
                <Button onPress={action('Underline press')}>Underline</Button>
              </Toolbar>
            </Cell>
          </Row>
          <Row>
            <Cell focusMode={focusMode} allowsArrowNavigation={allowsArrowNavigation}>
              <MyCheckbox slot="selection" />
            </Cell>
            <Cell>Menu</Cell>
            <Cell allowsArrowNavigation={allowsArrowNavigation}>
              <MenuTrigger>
                <Button aria-label="Options">▾</Button>
                <Popover>
                  <Menu className={styles.menu}>
                    <MenuItem>Cut</MenuItem>
                    <MenuItem>Copy</MenuItem>
                    <MenuItem>Paste</MenuItem>
                  </Menu>
                </Popover>
              </MenuTrigger>
            </Cell>
            <Cell>RadioGroup</Cell>
            <Cell>
              <RadioGroup
                aria-label="Radiogroup"
                className={styles.radiogroup}
                style={{flexDirection: 'row'}}>
                <Radio className={styles.radio} value="dogs" data-testid="radio-dog">
                  Dog
                </Radio>
                <Radio className={styles.radio} value="cats">
                  Cat
                </Radio>
                <Radio className={styles.radio} value="dragon">
                  Dragon
                </Radio>
              </RadioGroup>
            </Cell>
          </Row>
          <Row>
            <Cell focusMode={focusMode} allowsArrowNavigation={allowsArrowNavigation}>
              <MyCheckbox slot="selection" />
            </Cell>
            <Cell>CheckboxGroup</Cell>
            <Cell>
              <CheckboxGroup
                aria-label="Checkboxgroup"
                style={{display: 'flex', flexDirection: 'row'}}>
                <Checkbox value="soccer">
                  <div className="checkbox" aria-hidden="true">
                    <svg viewBox="0 0 18 18">
                      <polyline points="1 9 7 14 15 4" />
                    </svg>
                  </div>
                  Soccer
                </Checkbox>
                <Checkbox value="baseball">
                  <div className="checkbox" aria-hidden="true">
                    <svg viewBox="0 0 18 18">
                      <polyline points="1 9 7 14 15 4" />
                    </svg>
                  </div>
                  Baseball
                </Checkbox>
                <Checkbox value="basketball">
                  <div className="checkbox" aria-hidden="true">
                    <svg viewBox="0 0 18 18">
                      <polyline points="1 9 7 14 15 4" />
                    </svg>
                  </div>
                  Basketball
                </Checkbox>
              </CheckboxGroup>
            </Cell>
            <Cell>ComboBox</Cell>
            <Cell>
              <ComboBox aria-label="combobox" allowsEmptyCollection>
                <div style={{display: 'flex'}}>
                  <Input />
                  <Button>
                    <span aria-hidden="true" style={{padding: '0 2px'}}>
                      ▼
                    </span>
                  </Button>
                </div>
                <Popover>
                  <ListBox
                    renderEmptyState={comboboxEmptyState}
                    data-testid="combo-box-list-box"
                    className={styles.menu}
                    style={{width: 'var(--trigger-width)'}}>
                    <MyListBoxItem>Foo</MyListBoxItem>
                    <MyListBoxItem>Bar</MyListBoxItem>
                    <MyListBoxItem>Baz</MyListBoxItem>
                    <MyListBoxItem href="http://google.com">Google</MyListBoxItem>
                  </ListBox>
                </Popover>
              </ComboBox>
            </Cell>
          </Row>
        </TableBody>
      </Table>
      <input aria-label="input after table" />
    </div>
  );
};

export const TableWithTextfield: StoryObj<typeof TableWithTextfieldRender> = {
  render: args => <TableWithTextfieldRender {...args} />,
  args: {
    keyboardNavigationBehavior: 'tab'
  },
  argTypes: {
    keyboardNavigationBehavior: {
      control: 'radio',
      options: ['arrow', 'tab']
    },
    autoFocusChildren: {
      control: 'boolean'
    },
    selectionMode: {
      control: 'radio',
      options: ['none', 'single', 'multiple']
    },
    selectionBehavior: {
      control: 'radio',
      options: ['toggle', 'replace']
    }
  },
  parameters: {
    description: {
      data: 'Note that toggling autoFocusChildren will make each cell automatically focus its children. For the selection checkboxes and menu, allowsArrowNavigation is also applied so that arrow keys can be used to move focus between cells and rows'
    }
  }
};

function DndTableWithTextFieldsRender({
  pointerDragSource,
  selectionMode
}: {
  pointerDragSource: 'item' | 'handle';
  selectionMode: 'none' | 'single' | 'multiple';
}) {
  let list = useListData({
    initialItems: [
      {id: '1', name: 'Games', type: 'File folder'},
      {id: '2', name: 'Program Files', type: 'File folder'},
      {id: '3', name: 'bootmgr', type: 'System file'},
      {id: '4', name: 'log.txt', type: 'Text Document'}
    ]
  });

  let {dragAndDropHooks} = useDragAndDrop({
    pointerDragSource,
    getItems: keys => [...keys].map(key => ({'text/plain': list.getItem(key)!.name})),
    onReorder(e) {
      if (e.target.dropPosition === 'before') {
        list.moveBefore(e.target.key, e.keys);
      } else if (e.target.dropPosition === 'after') {
        list.moveAfter(e.target.key, e.keys);
      }
    }
  });

  return (
    <Table
      aria-label="Editable reorderable table"
      selectionMode={selectionMode}
      dragAndDropHooks={dragAndDropHooks}>
      <TableHeader>
        <Column />
        {selectionMode !== 'none' && (
          <Column>{selectionMode === 'multiple' && <MyCheckbox slot="selection" />}</Column>
        )}
        <Column isRowHeader>Name</Column>
        <Column>Type</Column>
      </TableHeader>
      <TableBody items={list.items}>
        {item => (
          <Row>
            <Cell>
              <Button slot="drag" style={{cursor: 'grab'}}>
                ≡
              </Button>
            </Cell>
            {selectionMode !== 'none' && (
              <Cell>
                <MyCheckbox slot="selection" />
              </Cell>
            )}
            <Cell>
              <TextField
                aria-label="Name"
                value={item.name}
                onChange={name => list.update(item.id, {...item, name})}>
                <Input />
              </TextField>
            </Cell>
            <Cell>{item.type}</Cell>
          </Row>
        )}
      </TableBody>
    </Table>
  );
}

export const DndTableWithTextFields: StoryObj<typeof DndTableWithTextFieldsRender> = {
  render: args => <DndTableWithTextFieldsRender {...args} />,
  args: {
    pointerDragSource: 'handle',
    selectionMode: 'multiple'
  },
  argTypes: {
    pointerDragSource: {
      control: 'radio',
      options: ['item', 'handle']
    },
    selectionMode: {
      control: 'radio',
      options: ['none', 'single', 'multiple']
    }
  },
  parameters: {
    description: {
      data: 'With pointerDragSource="handle", mouse and touch dragging can only start from the drag handle, so text in the fields can be selected.'
    }
  }
};

export const TreeGridTableDnd: StoryObj<typeof Table> = {
  render: function TreeGridTableDnd() {
    let tree = useTreeData({
      initialItems: [
        {
          id: '1',
          title: 'Documents',
          type: 'Directory',
          date: '10/20/2025',
          children: [
            {
              id: '2',
              title: 'Project',
              type: 'Directory',
              date: '8/2/2025',
              children: [
                {id: '3', title: 'Weekly Report', type: 'File', date: '7/10/2025', children: []},
                {id: '4', title: 'Budget', type: 'File', date: '8/20/2025', children: []}
              ]
            }
          ]
        },
        {
          id: '5',
          title: 'Photos',
          type: 'Directory',
          date: '2/3/2026',
          children: [
            {id: '6', title: 'Image 1', type: 'File', date: '1/23/2026', children: []},
            {id: '7', title: 'Image 2', type: 'File', date: '2/3/2026', children: []}
          ]
        }
      ]
    });

    let {dragAndDropHooks} = useDragAndDrop({
      getItems(_keys, items: typeof tree.items) {
        return items.map(item => {
          let serializeItem = nodeItem => ({
            ...nodeItem.value,
            children: nodeItem.children?.map(serializeItem) ?? []
          });
          return {
            'text/plain': item.value.title,
            'tree-item': JSON.stringify(serializeItem(item))
          };
        });
      },
      onMove(e) {
        if (e.target.dropPosition === 'before') {
          tree.moveBefore(e.target.key, e.keys);
        } else if (e.target.dropPosition === 'after') {
          tree.moveAfter(e.target.key, e.keys);
        } else if (e.target.dropPosition === 'on') {
          // Move items to become children of the target
          let targetNode = tree.getItem(e.target.key);
          if (targetNode) {
            let targetIndex = targetNode.children ? targetNode.children.length : 0;
            let keyArray = Array.from(e.keys);
            for (let i = 0; i < keyArray.length; i++) {
              tree.move(keyArray[i], e.target.key, targetIndex + i);
            }
          }
        }
      }
    });

    return (
      <Table
        aria-label="Files"
        selectionMode="multiple"
        treeColumn="name"
        className={styles.treeGridTable}
        defaultExpandedKeys={['1', '2', '5']}
        dragAndDropHooks={dragAndDropHooks}>
        <TableHeader>
          <Column />
          <Column>
            <MyCheckbox slot="selection" />
          </Column>
          <Column id="name" isRowHeader>
            Name
          </Column>
          <Column id="type">Type</Column>
          <Column id="date">Date Modified</Column>
        </TableHeader>
        <TableBody items={tree.items}>
          {function renderItem(item) {
            return (
              <Row id={item.key} textValue={item.value.title}>
                <Cell>
                  <Button slot="drag">≡</Button>
                </Cell>
                <Cell>
                  <MyCheckbox slot="selection" />
                </Cell>
                <NameCell>{item.value.title}</NameCell>
                <Cell>{item.value.type}</Cell>
                <Cell>{item.value.date}</Cell>
                {/* oxlint-disable-next-line react/react-compiler */}
                {item.children && <Collection items={item.children}>{renderItem}</Collection>}
              </Row>
            );
          }}
        </TableBody>
      </Table>
    );
  }
};
export const ReadOnlyPerformance: TableStory = () => {
  const columns = Array.from({length: 10}, (_, i) => ({
    id: `c${i}`
  }));

  const makeRows = (version: number) =>
    Array.from({length: 200}, (_, i) => ({
      id: `r${i}`,
      values: columns.map((_, c) => `${i}.${c}.${version}`)
    }));

  const [rows, setRows] = useState(() => makeRows(0));

  return (
    <>
      <button
        id="update-rows"
        onClick={() =>
          setRows(previous => makeRows(Number(previous[0].values[0].split('.')[2]) + 1))
        }>
        Update all rows
      </button>

      <Table aria-label="Performance" selectionMode="none">
        <TableHeader columns={columns}>
          {column => (
            <Column id={column.id} isRowHeader={column.id === 'c0'}>
              {column.id}
            </Column>
          )}
        </TableHeader>

        <TableBody items={rows}>
          {row => (
            <Row id={row.id} columns={columns}>
              {column => <Cell>{row.values[Number(column.id.slice(1))]}</Cell>}
            </Row>
          )}
        </TableBody>
      </Table>
    </>
  );
};
