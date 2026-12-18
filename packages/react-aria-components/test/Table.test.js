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
  installPointerEvent,
  mockClickDefault,
  pointerMap,
  render,
  setupIntersectionObserverMock,
  triggerLongPress,
  within
} from '@react-spectrum/test-utils-internal';
import {Button} from '../src/Button';

import {
  Cell,
  Column,
  ColumnResizer,
  ResizableTableContainer,
  Row,
  Table,
  TableBody,
  TableFooter,
  TableHeader,
  TableLoadMoreItem,
  useTableOptions
} from '../src/Table';

import {Checkbox, CheckboxButton, CheckboxField} from '../src/Checkbox';
import {Collection} from 'react-aria/Collection';
import {composeStories} from '@storybook/react';
import {DataTransfer, DragEvent} from 'react-aria/test/dnd/mocks';
import {Dialog, DialogTrigger} from '../src/Dialog';
import {DropIndicator, useDragAndDrop} from '../src/useDragAndDrop';
import {Label} from '../src/Label';
import {Modal} from '../src/Modal';
import React, {useMemo, useState} from 'react';
import {resizingTests} from 'react-aria/test/table/tableResizingTests.tsx';
import {setInteractionModality} from 'react-aria/private/interactions/useFocusVisible';
import * as stories from '../stories/Table.stories';
import {TableLayout} from '../src/TableLayout';
import {Tag, TagGroup, TagList} from '../src/TagGroup';
import {User} from '@react-aria/test-utils';
import userEvent from '@testing-library/user-event';
import {Virtualizer} from '../src/Virtualizer';

let {
  DndTableExample,
  RenderEmptyStateStory: EmptyLoadingTable,
  TableLoadingBodyWrapperStory: LoadingMoreTable,
  TableCellColSpanWithVariousSpansExample: TableCellColSpan,
  TableWithSuspense
} = composeStories(stories);

const mockCollectionUpdate = jest.fn();

jest.mock('react', () => {
  const actual = jest.requireActual('react');

  const useSyncExternalStore = (subscribe, ...args) => {
    const fn = actual.useCallback(
      onStoreChange => {
        subscribe(() => {
          mockCollectionUpdate();
          onStoreChange();
        });
      },
      [subscribe]
    );

    return actual.useSyncExternalStore(fn, ...args);
  };

  return actual.use ? {...actual, useSyncExternalStore} : actual;
});

function MyColumn(props) {
  return (
    <Column {...props}>
      {({allowsSorting, sortDirection}) => (
        <>
          {props.children}
          {allowsSorting && (
            <span aria-hidden="true" className="sort-indicator">
              {sortDirection === 'ascending' ? '▲' : '▼'}
            </span>
          )}
          {props.allowsResizing && <ColumnResizer data-testid="resizer" />}
        </>
      )}
    </Column>
  );
}

function MyTableHeader({columns, children, ...otherProps}) {
  let {selectionBehavior, selectionMode, allowsDragging} = useTableOptions();

  return (
    <TableHeader {...otherProps}>
      {allowsDragging && <Column />}
      {selectionBehavior === 'toggle' && (
        <Column>{selectionMode === 'multiple' && <MyCheckbox />}</Column>
      )}
      <Collection items={columns}>{children}</Collection>
    </TableHeader>
  );
}

function MyRow({id, columns, children, checkboxComponent, ...otherProps}) {
  let {selectionBehavior, allowsDragging} = useTableOptions();

  return (
    <Row id={id} {...otherProps} columns={columns}>
      {allowsDragging && (
        <Cell>
          <Button slot="drag">≡</Button>
        </Cell>
      )}
      {selectionBehavior === 'toggle' && (
        <Cell>
          <MyCheckbox comp={checkboxComponent} />
        </Cell>
      )}
      <Collection items={columns}>{children}</Collection>
    </Row>
  );
}

function MyCheckbox({comp}) {
  if (comp === 'CheckboxField') {
    return (
      <CheckboxField slot="selection">
        <CheckboxButton />
      </CheckboxField>
    );
  }

  return (
    <Checkbox slot="selection">
      {({isIndeterminate}) => (
        <div className="checkbox">
          <svg viewBox="0 0 18 18">
            {isIndeterminate ? (
              <rect x={1} y={7.5} width={15} height={3} />
            ) : (
              <polyline points="1 9 7 14 15 4" />
            )}
          </svg>
        </div>
      )}
    </Checkbox>
  );
}

let TestTable = ({
  tableProps,
  tableHeaderProps,
  columnProps,
  tableBodyProps,
  rowProps,
  cellProps
}) => (
  <Table aria-label="Files" {...tableProps}>
    <MyTableHeader {...tableHeaderProps}>
      <MyColumn id="name" isRowHeader {...columnProps}>
        Name
      </MyColumn>
      <MyColumn {...columnProps}>Type</MyColumn>
      <MyColumn {...columnProps}>Date Modified</MyColumn>
    </MyTableHeader>
    <TableBody {...tableBodyProps}>
      <MyRow id="1" textValue="Games" {...rowProps}>
        <Cell {...cellProps}>Games</Cell>
        <Cell {...cellProps}>File folder</Cell>
        <Cell {...cellProps}>6/7/2020</Cell>
      </MyRow>
      <MyRow id="2" textValue="Program Files" {...rowProps}>
        <Cell {...cellProps}>Program Files</Cell>
        <Cell {...cellProps}>File folder</Cell>
        <Cell {...cellProps}>4/7/2021</Cell>
      </MyRow>
      <MyRow id="3" textValue="bootmgr" {...rowProps}>
        <Cell {...cellProps}>bootmgr</Cell>
        <Cell {...cellProps}>System file</Cell>
        <Cell {...cellProps}>11/20/2010</Cell>
      </MyRow>
    </TableBody>
  </Table>
);

let EditableTable = ({
  tableProps,
  tableHeaderProps,
  columnProps,
  tableBodyProps,
  rowProps,
  cellProps
}) => (
  <Table aria-label="Files" {...tableProps}>
    <MyTableHeader {...tableHeaderProps}>
      <MyColumn id="name" isRowHeader {...columnProps}>
        Name
      </MyColumn>
      <MyColumn {...columnProps}>Type</MyColumn>
      <MyColumn {...columnProps}>Actions</MyColumn>
    </MyTableHeader>
    <TableBody {...tableBodyProps}>
      <MyRow id="1" textValue="Edit" {...rowProps}>
        <Cell {...cellProps}>Games</Cell>
        <Cell {...cellProps}>File folder</Cell>
        <Cell {...cellProps}>
          <TagGroup aria-label="Tag group">
            <TagList>
              <Tag id="1">Tag 1</Tag>
              <Tag id="2">Tag 2</Tag>
              <Tag id="3">Tag 3</Tag>
            </TagList>
          </TagGroup>
        </Cell>
      </MyRow>
    </TableBody>
  </Table>
);

let TabModeTable = ({actionCellProps = {}, ...tableProps}) => (
  <Table aria-label="Tab mode table" keyboardNavigationBehavior="tab" {...tableProps}>
    <TableHeader>
      <Column isRowHeader>Name</Column>
      <Column>Type</Column>
      <Column>Tags</Column>
      <Column>Notes</Column>
    </TableHeader>
    <TableBody>
      <Row id="1" textValue="Games">
        <Cell>Games</Cell>
        <Cell>File folder</Cell>
        <Cell>
          <TagGroup aria-label="Games tags">
            <TagList>
              <Tag id="tag-action">Action</Tag>
              <Tag id="tag-rpg">RPG</Tag>
            </TagList>
          </TagGroup>
        </Cell>
        <Cell {...actionCellProps}>
          <input aria-label="Games notes" />
          <button>Button next to input</button>
        </Cell>
      </Row>
      <Row id="2" textValue="Program Files">
        <Cell>Program Files</Cell>
        <Cell>File folder</Cell>
        <Cell>
          <TagGroup aria-label="Program Files tags">
            <TagList>
              <Tag id="tag-office">Office</Tag>
            </TagList>
          </TagGroup>
        </Cell>
        <Cell {...actionCellProps}>
          <input aria-label="Program Files notes" />
        </Cell>
      </Row>
      <Row id="3" textValue="bootmgr">
        <Cell>bootmgr</Cell>
        <Cell>System file</Cell>
        <Cell>
          <TagGroup aria-label="bootmgr tags">
            <TagList>
              <Tag id="tag-boot">Boot</Tag>
            </TagList>
          </TagGroup>
        </Cell>
        <Cell {...actionCellProps}>
          <input aria-label="bootmgr notes" />
        </Cell>
      </Row>
    </TableBody>
  </Table>
);

let ArrowModeTable = ({cellProps = {}, ...tableProps}) => (
  <Table aria-label="Arrow mode table" {...tableProps}>
    <TableHeader>
      <Column isRowHeader>Name</Column>
      <Column>Col 2</Column>
      <Column>Col 3</Column>
    </TableHeader>
    <TableBody>
      <Row id="1" textValue="Row 1">
        <Cell>Row 1</Cell>
        <Cell {...cellProps}>
          <button aria-label="R1C2 first">first</button>
          <button aria-label="R1C2 last">last</button>
        </Cell>
        <Cell {...cellProps}>
          <button aria-label="R1C3 first">first</button>
          <button aria-label="R1C3 last">last</button>
        </Cell>
      </Row>
      <Row id="2" textValue="Row 2">
        <Cell>Row 2</Cell>
        <Cell {...cellProps}>
          <button aria-label="R2C2 first">first</button>
          <button aria-label="R2C2 last">last</button>
        </Cell>
        <Cell {...cellProps}>
          <button aria-label="R2C3 first">first</button>
          <button aria-label="R2C3 last">last</button>
        </Cell>
      </Row>
    </TableBody>
  </Table>
);

let DraggableTable = props => {
  let {dragAndDropHooks} = useDragAndDrop({
    getItems: keys => [...keys].map(key => ({'text/plain': key})),
    ...props
  });

  return <TestTable tableProps={{dragAndDropHooks}} />;
};

// A table that both accepts drops from other tables and supports reordering within itself,
// like the "Multiple positions" example in the docs.
let ReorderableTable = ({items, onInsert, ...props}) => {
  let {dragAndDropHooks} = useDragAndDrop({
    getItems: keys => [...keys].map(key => ({'custom-app-type': String(key)})),
    acceptedDragTypes: ['custom-app-type'],
    getDropOperation: () => 'move',
    onInsert: onInsert ?? (() => {}),
    onReorder: () => {},
    onRootDrop: () => {}
  });

  return (
    <Table {...props} dragAndDropHooks={dragAndDropHooks}>
      <TableHeader>
        <Column />
        <Column isRowHeader>Name</Column>
      </TableHeader>
      <TableBody items={items}>
        {item => (
          <Row>
            <Cell>
              <Button slot="drag">≡</Button>
            </Cell>
            <Cell>{item.name}</Cell>
          </Row>
        )}
      </TableBody>
    </Table>
  );
};

let DisabledRowDraggableTable = () => {
  let {dragAndDropHooks} = useDragAndDrop({
    getItems: keys => [...keys].map(key => ({'text/plain': String(key)})),
    onReorder: () => {}
  });
  return (
    <Table aria-label="Files" dragAndDropHooks={dragAndDropHooks}>
      <MyTableHeader>
        <MyColumn id="name" isRowHeader>
          Name
        </MyColumn>
        <MyColumn>Type</MyColumn>
      </MyTableHeader>
      <TableBody>
        <MyRow id="1" textValue="Games">
          <Cell>Games</Cell>
          <Cell>File folder</Cell>
        </MyRow>
        <MyRow id="2" textValue="Program Files" isDisabled>
          <Cell>Program Files</Cell>
          <Cell>File folder</Cell>
        </MyRow>
        <MyRow id="3" textValue="bootmgr">
          <Cell>bootmgr</Cell>
          <Cell>System file</Cell>
        </MyRow>
      </TableBody>
    </Table>
  );
};

let DraggableTableWithSelection = props => {
  let {dragAndDropHooks} = useDragAndDrop({
    getItems: keys => [...keys].map(key => ({'text/plain': key})),
    ...props
  });

  return <TestTable tableProps={{dragAndDropHooks, selectionMode: 'multiple'}} />;
};

let columns = [
  {name: 'Name', id: 'name', isRowHeader: true},
  {name: 'Type', id: 'type'},
  {name: 'Date Modified', id: 'date'}
];

let rows = [
  {id: 1, name: 'Games', date: '6/7/2020', type: 'File folder'},
  {id: 2, name: 'Program Files', date: '4/7/2021', type: 'File folder'},
  {id: 3, name: 'bootmgr', date: '11/20/2010', type: 'System file'},
  {id: 4, name: 'log.txt', date: '1/18/2016', type: 'Text Document'}
];

let DynamicTable = ({tableProps, tableHeaderProps, tableBodyProps, rowProps}) => (
  <Table aria-label="Files" {...tableProps}>
    <MyTableHeader columns={columns} {...tableHeaderProps}>
      {column => (
        <MyColumn isRowHeader={column.isRowHeader} childColumns={column.children}>
          {column.name}
        </MyColumn>
      )}
    </MyTableHeader>
    <TableBody items={rows} {...tableBodyProps}>
      {item => (
        <MyRow columns={columns} {...rowProps}>
          {column => <Cell>{item[column.id]}</Cell>}
        </MyRow>
      )}
    </TableBody>
  </Table>
);

let renderTable = props => render(<TestTable {...props} />);

describe('Table', () => {
  let user;
  let testUtilUser = new User();
  let onSelectionChange = jest.fn();
  beforeAll(() => {
    user = userEvent.setup({delay: null, pointerMap});
  });

  beforeEach(() => {
    jest.useFakeTimers();
    mockCollectionUpdate.mockClear();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should restore focus to the associated dialog trigger inside a cell', async () => {
    let tree = render(
      <>
        <button>Before</button>
        <Table aria-label="Files" selectionMode="multiple">
          <MyTableHeader>
            <MyColumn id="name" isRowHeader>
              Name
            </MyColumn>
            <MyColumn>Type</MyColumn>
            <MyColumn>Date Modified</MyColumn>
          </MyTableHeader>
          <TableBody>
            <MyRow id="1" textValue="Games">
              <Cell>Games</Cell>
              <Cell>File folder</Cell>
              <Cell>
                <DialogTrigger>
                  <Button>Open 1</Button>
                  <Modal>
                    <Dialog>
                      <Checkbox>
                        <Label>Agree 1</Label>
                      </Checkbox>
                    </Dialog>
                  </Modal>
                </DialogTrigger>
                <DialogTrigger>
                  <Button>Open 2</Button>
                  <Modal>
                    <Dialog>
                      <Checkbox>
                        <Label>Agree 2</Label>
                      </Checkbox>
                    </Dialog>
                  </Modal>
                </DialogTrigger>
                <DialogTrigger>
                  <Button>Open 3</Button>
                  <Modal>
                    <Dialog>
                      <Checkbox>
                        <Label>Agree 3</Label>
                      </Checkbox>
                    </Dialog>
                  </Modal>
                </DialogTrigger>
              </Cell>
            </MyRow>
          </TableBody>
        </Table>
        <button>After</button>
      </>
    );
    await user.click(tree.getByRole('button', {name: 'Open 2'}));
    let dialog = tree.getByRole('dialog');
    expect(document.activeElement).toBe(dialog);
    await user.keyboard('{Escape}');
    act(() => jest.runAllTimers());
    expect(dialog).not.toBeInTheDocument();
    expect(document.activeElement).toBe(tree.getByRole('button', {name: 'Open 2'}));
  });

  it('should render with default classes', () => {
    let {getByRole} = renderTable();
    let tableTester = testUtilUser.createTester('Table', {root: getByRole('grid')});
    let table = tableTester.getTable();
    expect(table).toHaveAttribute('class', 'react-aria-Table');

    for (let row of tableTester.getRows()) {
      expect(row).toHaveAttribute('class', 'react-aria-Row');
    }

    let rowGroups = tableTester.getRowGroups();
    expect(rowGroups).toHaveLength(2);
    expect(rowGroups[0]).toHaveAttribute('class', 'react-aria-TableHeader');
    expect(rowGroups[1]).toHaveAttribute('class', 'react-aria-TableBody');

    for (let cell of tableTester.getColumns()) {
      expect(cell).toHaveAttribute('class', 'react-aria-Column');
    }

    for (let cell of tableTester.getRowHeaders()) {
      expect(cell).toHaveAttribute('class', 'react-aria-Cell');
    }

    for (let cell of tableTester.getCells()) {
      expect(cell).toHaveAttribute('class', 'react-aria-Cell');
    }
  });

  it('should render with custom classes', () => {
    let {getByRole, getAllByRole} = renderTable({
      tableProps: {className: 'table'},
      tableHeaderProps: {className: 'table-header'},
      columnProps: {className: 'column'},
      tableBodyProps: {className: 'table-body'},
      rowProps: {className: 'row'},
      cellProps: {className: 'cell'}
    });
    let table = getByRole('grid');
    expect(table).toHaveAttribute('class', 'table');

    for (let row of getAllByRole('row').slice(1)) {
      expect(row).toHaveAttribute('class', 'row');
    }

    let rowGroups = getAllByRole('rowgroup');
    expect(rowGroups).toHaveLength(2);
    expect(rowGroups[0]).toHaveAttribute('class', 'table-header');
    expect(rowGroups[1]).toHaveAttribute('class', 'table-body');

    for (let cell of getAllByRole('columnheader')) {
      expect(cell).toHaveAttribute('class', 'column');
    }

    for (let cell of getAllByRole('rowheader')) {
      expect(cell).toHaveAttribute('class', 'cell');
    }

    for (let cell of getAllByRole('gridcell')) {
      expect(cell).toHaveAttribute('class', 'cell');
    }
  });

  it('should support DOM props', () => {
    let {getByRole, getAllByRole} = renderTable({
      tableProps: {'data-testid': 'table'},
      tableHeaderProps: {'data-testid': 'table-header'},
      columnProps: {'data-testid': 'column'},
      tableBodyProps: {'data-testid': 'table-body'},
      rowProps: {'data-testid': 'row'},
      cellProps: {'data-testid': 'cell'}
    });
    let table = getByRole('grid');
    expect(table).toHaveAttribute('data-testid', 'table');

    for (let row of getAllByRole('row').slice(1)) {
      expect(row).toHaveAttribute('data-testid', 'row');
    }

    let rowGroups = getAllByRole('rowgroup');
    expect(rowGroups).toHaveLength(2);
    expect(rowGroups[0]).toHaveAttribute('data-testid', 'table-header');
    expect(rowGroups[1]).toHaveAttribute('data-testid', 'table-body');

    for (let cell of getAllByRole('columnheader')) {
      expect(cell).toHaveAttribute('data-testid', 'column');
    }

    for (let cell of getAllByRole('rowheader')) {
      expect(cell).toHaveAttribute('data-testid', 'cell');
    }

    for (let cell of getAllByRole('gridcell')) {
      expect(cell).toHaveAttribute('data-testid', 'cell');
    }
  });

  it('should support custom render function', () => {
    let {getByRole, getAllByRole} = renderTable({
      tableProps: {render: props => <table {...props} data-custom="true" />},
      tableHeaderProps: {render: props => <thead {...props} data-custom="true" />},
      columnProps: {render: props => <th {...props} data-custom="true" />},
      tableBodyProps: {render: props => <tbody {...props} data-custom="true" />},
      rowProps: {render: props => <tr {...props} data-custom="true" />},
      cellProps: {render: props => <td {...props} data-custom="true" />}
    });
    let table = getByRole('grid');
    expect(table).toHaveAttribute('data-custom', 'true');

    for (let row of getAllByRole('row').slice(1)) {
      expect(row).toHaveAttribute('data-custom', 'true');
    }

    let rowGroups = getAllByRole('rowgroup');
    expect(rowGroups).toHaveLength(2);
    expect(rowGroups[0]).toHaveAttribute('data-custom', 'true');
    expect(rowGroups[1]).toHaveAttribute('data-custom', 'true');

    for (let cell of getAllByRole('columnheader')) {
      expect(cell).toHaveAttribute('data-custom', 'true');
    }

    for (let cell of getAllByRole('rowheader')) {
      expect(cell).toHaveAttribute('data-custom', 'true');
    }

    for (let cell of getAllByRole('gridcell')) {
      expect(cell).toHaveAttribute('data-custom', 'true');
    }
  });

  it.each(['Checkbox', 'CheckboxField'])(
    'should render checkboxes for selection using %s',
    async comp => {
      let {getAllByRole} = renderTable({
        tableProps: {selectionMode: 'multiple'},
        rowProps: {checkboxComponent: comp}
      });

      for (let row of getAllByRole('row')) {
        let checkbox = within(row).getByRole('checkbox');
        expect(checkbox).not.toBeChecked();
      }

      let checkbox = getAllByRole('checkbox')[0];
      expect(checkbox).toHaveAttribute('aria-label', 'Select All');

      await user.click(checkbox);

      for (let row of getAllByRole('row')) {
        let checkbox = within(row).getByRole('checkbox');
        expect(checkbox).toBeChecked();
      }
    }
  );

  it('should support select all with Mod+A', async () => {
    // eslint-disable-next-line no-unused-vars
    using _spy = jest.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    let onSelectionChange = jest.fn();
    renderTable({
      tableProps: {selectionMode: 'multiple', onSelectionChange}
    });
    await user.tab();
    await user.keyboard('{Meta>}a{/Meta}');
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    expect(onSelectionChange).toHaveBeenLastCalledWith('all');
  });

  it('should support select all with Mod+A (Control) on Windows', async () => {
    // eslint-disable-next-line no-unused-vars
    using _spy = jest.spyOn(navigator, 'platform', 'get').mockReturnValue('Win32');
    let onSelectionChange = jest.fn();
    renderTable({
      tableProps: {selectionMode: 'multiple', onSelectionChange}
    });
    await user.tab();
    await user.keyboard('{Control>}a{/Control}');
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    expect(onSelectionChange).toHaveBeenLastCalledWith('all');
  });

  it('should not select all with Mod+A when selection mode is single', async () => {
    // eslint-disable-next-line no-unused-vars
    using _spy = jest.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    let onSelectionChange = jest.fn();
    renderTable({
      tableProps: {selectionMode: 'single', onSelectionChange}
    });
    await user.tab();
    await user.keyboard('{Meta>}a{/Meta}');
    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  it('should prevent Esc from clearing selection if escapeKeyBehavior is "none"', async () => {
    let onSelectionChange = jest.fn();
    let {getAllByRole} = renderTable({
      tableProps: {selectionMode: 'multiple', escapeKeyBehavior: 'none', onSelectionChange}
    });

    let checkbox1 = getAllByRole('checkbox')[1];
    await user.click(checkbox1);
    expect(checkbox1).toBeChecked();
    expect(new Set(onSelectionChange.mock.calls[0][0])).toEqual(new Set(['1']));

    let checkbox2 = getAllByRole('checkbox')[2];
    await user.click(checkbox2);
    expect(checkbox2).toBeChecked();
    expect(new Set(onSelectionChange.mock.calls[1][0])).toEqual(new Set(['1', '2']));

    await user.keyboard('{Escape}');
    expect(onSelectionChange).toHaveBeenCalledTimes(2);
    expect(checkbox1).toBeChecked();
    expect(checkbox2).toBeChecked();
  });

  it('should support range selection with shift+click on row checkboxes', async () => {
    let onSelectionChange = jest.fn();
    let {getAllByRole} = renderTable({
      tableProps: {selectionMode: 'multiple', onSelectionChange}
    });

    let checkboxes = getAllByRole('checkbox');
    await user.click(checkboxes[1]);
    expect(new Set(onSelectionChange.mock.calls[0][0])).toEqual(new Set(['1']));

    await user.keyboard('{Shift>}');
    await user.click(checkboxes[3]);
    await user.keyboard('{/Shift}');
    expect(new Set(onSelectionChange.mock.calls[1][0])).toEqual(new Set(['1', '2', '3']));

    // Shift-clicking another row extends the range from the same anchor row.
    await user.keyboard('{Shift>}');
    await user.click(checkboxes[2]);
    await user.keyboard('{/Shift}');
    expect(new Set(onSelectionChange.mock.calls[2][0])).toEqual(new Set(['1', '2']));

    // The range selection should not break normal checkbox toggling.
    await user.click(checkboxes[3]);
    expect(new Set(onSelectionChange.mock.calls[3][0])).toEqual(new Set(['1', '2', '3']));
  });

  it('should support range selection with shift+space on row checkboxes', async () => {
    let onSelectionChange = jest.fn();
    let {getAllByRole} = renderTable({
      tableProps: {selectionMode: 'multiple', onSelectionChange}
    });

    let checkboxes = getAllByRole('checkbox');
    await user.tab();
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(checkboxes[1]);

    await user.keyboard(' ');
    expect(new Set(onSelectionChange.mock.calls[0][0])).toEqual(new Set(['1']));

    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(document.activeElement).toBe(checkboxes[3]);

    await user.keyboard('{Shift>} {/Shift}');
    expect(new Set(onSelectionChange.mock.calls[1][0])).toEqual(new Set(['1', '2', '3']));
  });

  it('should extend checkbox selection when selectedKeys is controlled', async () => {
    let onSelectionChange = jest.fn();
    function ControlledTable() {
      // Pass the Selection object received from onSelectionChange back through
      // selectedKeys so its range anchor is preserved between renders.
      let [selected, setSelected] = useState(new Set());
      return (
        <TestTable
          tableProps={{
            selectionMode: 'multiple',
            selectedKeys: selected,
            onSelectionChange: keys => {
              setSelected(keys);
              onSelectionChange(keys);
            }
          }}
        />
      );
    }

    let {getAllByRole} = render(<ControlledTable />);
    let checkboxes = getAllByRole('checkbox');
    await user.click(checkboxes[1]);

    await user.keyboard('{Shift>}');
    await user.click(checkboxes[3]);
    await user.keyboard('{/Shift}');
    expect(new Set(onSelectionChange.mock.calls[1][0])).toEqual(new Set(['1', '2', '3']));

    // Shift-clicking another row extends the range from the same anchor row.
    await user.keyboard('{Shift>}');
    await user.click(checkboxes[2]);
    await user.keyboard('{/Shift}');
    expect(new Set(onSelectionChange.mock.calls[2][0])).toEqual(new Set(['1', '2']));
  });

  it('should let Escape close a parent dialog when the selection cannot be emptied', async () => {
    let tree = render(
      <DialogTrigger>
        <Button>Open</Button>
        <Modal>
          <Dialog aria-label="Choose one">
            <Table
              aria-label="Options"
              selectionMode="single"
              disallowEmptySelection
              defaultSelectedKeys={['a']}>
              <TableHeader>
                <Column isRowHeader>Name</Column>
              </TableHeader>
              <TableBody>
                <Row id="a">
                  <Cell>A</Cell>
                </Row>
                <Row id="b">
                  <Cell>B</Cell>
                </Row>
              </TableBody>
            </Table>
          </Dialog>
        </Modal>
      </DialogTrigger>
    );

    await user.click(tree.getByRole('button', {name: 'Open'}));
    let dialog = tree.getByRole('dialog');
    await user.tab();
    expect(document.activeElement).toBe(tree.getAllByRole('row')[1]);

    await user.keyboard('{Escape}');
    act(() => jest.runAllTimers());
    expect(dialog).not.toBeInTheDocument();
  });

  it('should not render checkboxes for selection with selectionBehavior=replace', async () => {
    let {getAllByRole} = renderTable({
      tableProps: {
        selectionMode: 'multiple',
        selectionBehavior: 'replace'
      }
    });

    for (let row of getAllByRole('row')) {
      let checkbox = within(row).queryByRole('checkbox');
      expect(checkbox).toBeNull();
    }

    let row = getAllByRole('row')[1];
    expect(row).toHaveAttribute('aria-selected', 'false');
    await user.click(row);
    expect(row).toHaveAttribute('aria-selected', 'true');
  });

  it('should support dynamic collections', () => {
    let {getAllByRole} = render(<DynamicTable />);
    expect(getAllByRole('row')).toHaveLength(5);
  });

  it('should support rows with a falsy key', () => {
    let falsyKeyRows = [
      {id: 1, name: 'One', date: '4/7/2021', type: 'File folder'},
      {id: 0, name: 'Zero', date: '6/7/2020', type: 'File folder'},
      {id: 2, name: 'Two', date: '11/20/2010', type: 'System file'}
    ];

    let {getAllByRole} = render(
      <Table aria-label="Files">
        <MyTableHeader columns={columns}>
          {column => (
            <MyColumn isRowHeader={column.isRowHeader} childColumns={column.children}>
              {column.name}
            </MyColumn>
          )}
        </MyTableHeader>
        <TableBody items={falsyKeyRows}>
          {item => <MyRow columns={columns}>{column => <Cell>{item[column.id]}</Cell>}</MyRow>}
        </TableBody>
      </Table>
    );

    let rows = getAllByRole('row');
    expect(rows).toHaveLength(4);
    expect(rows[1]).toHaveTextContent('One');
    expect(rows[2]).toHaveTextContent('Zero');
    expect(rows[3]).toHaveTextContent('Two');
  });

  it('should support column hover when sorting is allowed', async () => {
    let {getAllByRole} = renderTable({
      columnProps: {allowsSorting: true, className: ({isHovered}) => (isHovered ? 'hover' : '')}
    });
    let column = getAllByRole('columnheader')[0];

    expect(column).not.toHaveAttribute('data-hovered');
    expect(column).not.toHaveClass('hover');

    await user.hover(column);
    expect(column).toHaveAttribute('data-hovered', 'true');
    expect(column).toHaveClass('hover');

    await user.unhover(column);
    expect(column).not.toHaveAttribute('data-hovered');
    expect(column).not.toHaveClass('hover');
  });

  it('should not show column hover state when column is not sortable', async () => {
    let {getAllByRole} = renderTable({
      columnProps: {className: ({isHovered}) => (isHovered ? 'hover' : '')}
    });
    let column = getAllByRole('columnheader')[0];

    expect(column).not.toHaveAttribute('data-hovered');
    expect(column).not.toHaveClass('hover');

    await user.hover(column);
    expect(column).not.toHaveAttribute('data-hovered');
    expect(column).not.toHaveClass('hover');
  });

  describe('row focus events', () => {
    it('should report row focus transitions using the keyboard', async () => {
      let onFocus = jest.fn();
      let onBlur = jest.fn();
      let onFocusChange = jest.fn();
      let {getAllByRole, getByRole} = render(
        <>
          <button>Before</button>
          <TestTable
            rowProps={{
              onFocus: e => onFocus(e.target),
              onBlur: e => onBlur(e.target),
              onFocusChange
            }}
          />
          <button>After</button>
        </>
      );
      let rows = getAllByRole('row').slice(1);

      await user.tab();
      await user.tab();
      expect(document.activeElement).toBe(rows[0]);
      expect(rows[0]).toHaveAttribute('data-focused', 'true');
      expect(rows[0]).toHaveAttribute('data-focus-visible', 'true');
      expect(onFocus).toHaveBeenCalledTimes(1);
      expect(onFocus).toHaveBeenLastCalledWith(rows[0]);
      expect(onBlur).not.toHaveBeenCalled();
      expect(onFocusChange.mock.calls).toEqual([[true]]);

      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toBe(rows[1]);
      expect(rows[0]).not.toHaveAttribute('data-focused');
      expect(rows[0]).not.toHaveAttribute('data-focus-visible');
      expect(rows[1]).toHaveAttribute('data-focused', 'true');
      expect(rows[1]).toHaveAttribute('data-focus-visible', 'true');
      expect(onFocus).toHaveBeenCalledTimes(2);
      expect(onFocus).toHaveBeenLastCalledWith(rows[1]);
      expect(onBlur).toHaveBeenCalledTimes(1);
      expect(onBlur).toHaveBeenLastCalledWith(rows[0]);
      expect(onFocusChange.mock.calls).toEqual([[true], [false], [true]]);

      await user.tab();
      expect(document.activeElement).toBe(getByRole('button', {name: 'After'}));
      expect(onBlur).toHaveBeenCalledTimes(2);
      expect(onBlur).toHaveBeenLastCalledWith(rows[1]);
      expect(onFocusChange.mock.calls).toEqual([[true], [false], [true], [false]]);
    });

    it('should not report focus changes when a focused row rerenders', async () => {
      let onFocusChange = jest.fn();
      let {rerender, getAllByRole} = renderTable({rowProps: {onFocusChange}});
      await user.tab();
      expect(onFocusChange.mock.calls).toEqual([[true]]);
      rerender(<TestTable rowProps={{onFocusChange, 'aria-label': 'Updated row'}} />);
      expect(document.activeElement).toBe(getAllByRole('row')[1]);
      expect(onFocusChange.mock.calls).toEqual([[true]]);
    });

    it('should not report cell or descendant focus as row focus', async () => {
      let onFocus = jest.fn();
      let onBlur = jest.fn();
      let onFocusChange = jest.fn();
      let {getByRole} = render(
        <Table aria-label="Files">
          <TableHeader>
            <Column isRowHeader>Name</Column>
            <Column>Actions</Column>
          </TableHeader>
          <TableBody>
            <Row onFocus={onFocus} onBlur={onBlur} onFocusChange={onFocusChange}>
              <Cell>Cat</Cell>
              <Cell>
                <Button>First action</Button>
                <Button>Second action</Button>
              </Cell>
            </Row>
          </TableBody>
        </Table>
      );
      await user.tab();
      let row = getByRole('row', {name: 'Cat'});
      expect(document.activeElement).toBe(row);
      expect(onFocus).toHaveBeenCalledTimes(1);
      expect(onBlur).not.toHaveBeenCalled();
      expect(onFocusChange.mock.calls).toEqual([[true]]);
      await user.keyboard('{ArrowRight}');
      expect(document.activeElement).toBe(getByRole('rowheader'));
      expect(onFocus).toHaveBeenCalledTimes(1);
      expect(onBlur).toHaveBeenCalledTimes(1);
      expect(onFocusChange.mock.calls).toEqual([[true], [false]]);

      onFocus.mockClear();
      onBlur.mockClear();
      onFocusChange.mockClear();

      await user.keyboard('{ArrowRight}');
      expect(document.activeElement).toBe(getByRole('button', {name: 'First action'}));
      await user.keyboard('{ArrowRight}');
      expect(document.activeElement).toBe(getByRole('button', {name: 'Second action'}));
      expect(row).toHaveAttribute('data-focus-visible-within', 'true');
      await user.click(getByRole('rowheader'));
      expect(document.activeElement).toBe(getByRole('rowheader'));
      expect(row).not.toHaveAttribute('data-focus-visible');
      expect(onFocus).not.toHaveBeenCalled();
      expect(onBlur).not.toHaveBeenCalled();
      expect(onFocusChange).not.toHaveBeenCalled();
    });
  });

  it('should support hover', async () => {
    let onHoverStart = jest.fn();
    let onHoverChange = jest.fn();
    let onHoverEnd = jest.fn();
    let {getAllByRole} = renderTable({
      tableProps: {selectionMode: 'multiple'},
      rowProps: {
        className: ({isHovered}) => (isHovered ? 'hover' : ''),
        onHoverStart,
        onHoverChange,
        onHoverEnd
      }
    });
    let row = getAllByRole('row')[1];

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
    let {getAllByRole} = render(<DraggableTable />);
    let row = getAllByRole('row')[1];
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
    let {getAllByRole} = renderTable({
      rowProps: {
        className: ({isHovered}) => (isHovered ? 'hover' : ''),
        onHoverStart,
        onHoverChange,
        onHoverEnd
      }
    });
    let row = getAllByRole('row')[1];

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

  it('should support hover events on the TableHeader', async () => {
    let onHoverStart = jest.fn();
    let onHoverChange = jest.fn();
    let onHoverEnd = jest.fn();
    let {getAllByRole} = renderTable({
      tableHeaderProps: {
        className: ({isHovered}) => (isHovered ? 'hover' : ''),
        onHoverStart,
        onHoverChange,
        onHoverEnd
      }
    });
    let headerRow = getAllByRole('rowgroup')[0];

    expect(headerRow).not.toHaveAttribute('data-hovered');
    expect(headerRow).not.toHaveClass('hover');
    expect(onHoverStart).not.toHaveBeenCalled();
    expect(onHoverChange).not.toHaveBeenCalled();
    expect(onHoverEnd).not.toHaveBeenCalled();

    await user.hover(headerRow);
    expect(headerRow).toHaveAttribute('data-hovered');
    expect(headerRow).toHaveClass('hover');
    expect(onHoverStart).toHaveBeenCalledTimes(1);
    expect(onHoverChange).toHaveBeenCalledTimes(1);

    await user.unhover(headerRow);
    expect(headerRow).not.toHaveAttribute('data-hovered');
    expect(headerRow).not.toHaveClass('hover');
    expect(onHoverEnd).toHaveBeenCalledTimes(1);
    expect(onHoverChange).toHaveBeenCalledTimes(2);
  });

  it('should support focus ring', async () => {
    let {getAllByRole} = renderTable({
      rowProps: {className: ({isFocusVisible}) => (isFocusVisible ? 'focus' : '')},
      cellProps: {className: ({isFocusVisible}) => (isFocusVisible ? 'focus' : '')},
      columnProps: {className: ({isFocusVisible}) => (isFocusVisible ? 'focus' : '')}
    });

    let row = getAllByRole('row')[1];
    let cell = within(row).getAllByRole('rowheader')[0];

    expect(row).not.toHaveAttribute('data-focus-visible');
    expect(row).not.toHaveClass('focus');

    await user.tab();
    expect(document.activeElement).toBe(row);
    expect(row).toHaveAttribute('data-focus-visible', 'true');
    expect(row).toHaveClass('focus');

    fireEvent.keyDown(row, {key: 'ArrowRight'});
    fireEvent.keyUp(row, {key: 'ArrowRight'});

    expect(document.activeElement).toBe(cell);
    expect(row).not.toHaveAttribute('data-focus-visible');
    expect(row).not.toHaveClass('focus');
    expect(cell).toHaveAttribute('data-focus-visible', 'true');
    expect(cell).toHaveClass('focus');

    fireEvent.keyDown(row, {key: 'ArrowUp'});
    fireEvent.keyUp(row, {key: 'ArrowUp'});

    let column = getAllByRole('columnheader')[0];
    expect(document.activeElement).toBe(column);
    expect(column).toHaveAttribute('data-focus-visible', 'true');
    expect(column).toHaveClass('focus');
  });

  it('should support press state', async () => {
    let {getAllByRole} = renderTable({
      tableProps: {selectionMode: 'multiple'},
      rowProps: {className: ({isPressed}) => (isPressed ? 'pressed' : '')}
    });

    let row = getAllByRole('row')[1];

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
    let {getAllByRole} = renderTable({
      rowProps: {className: ({isPressed}) => (isPressed ? 'pressed' : '')}
    });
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

  it('should support row actions', async () => {
    let onRowAction = jest.fn();
    let {getAllByRole} = renderTable({
      tableProps: {onRowAction},
      rowProps: {className: ({isPressed}) => (isPressed ? 'pressed' : '')}
    });

    let row = getAllByRole('row')[1];

    expect(row).not.toHaveAttribute('data-pressed');
    expect(row).not.toHaveClass('pressed');

    await user.pointer({target: row, keys: '[MouseLeft>]'});
    expect(row).toHaveAttribute('data-pressed', 'true');
    expect(row).toHaveClass('pressed');

    await user.pointer({target: row, keys: '[/MouseLeft]'});
    expect(row).not.toHaveAttribute('data-pressed');
    expect(row).not.toHaveClass('pressed');

    expect(onRowAction).toHaveBeenCalledTimes(1);
  });

  it('should support disabled state', async () => {
    let {getByRole} = renderTable({
      tableProps: {selectionMode: 'multiple', disabledKeys: ['2'], disabledBehavior: 'all'},
      rowProps: {className: ({isDisabled}) => (isDisabled ? 'disabled' : '')}
    });
    let tableTester = testUtilUser.createTester('Table', {root: getByRole('grid')});
    let disabledRow = tableTester.getRows()[1];
    expect(disabledRow).toHaveAttribute('aria-disabled', 'true');
    expect(disabledRow).toHaveClass('disabled');
    expect(within(disabledRow).getByRole('checkbox')).toBeDisabled();

    await user.tab();
    expect(document.activeElement).toBe(tableTester.getRows()[0]);
    fireEvent.keyDown(document.activeElement, {key: 'ArrowDown'});
    fireEvent.keyUp(document.activeElement, {key: 'ArrowDown'});
    expect(document.activeElement).toBe(tableTester.getRows()[2]);
    await expect(tableTester.toggleRowSelection({row: 1})).rejects.toThrow();
    await expect(tableTester.triggerRowAction({row: 1})).rejects.toThrow();
  });

  it('should support isDisabled prop on rows', async () => {
    let {getAllByRole} = render(
      <Table aria-label="Table" selectionMode="multiple" disabledBehavior="all">
        <MyTableHeader>
          <Column isRowHeader>Foo</Column>
          <Column>Bar</Column>
          <Column>Baz</Column>
        </MyTableHeader>
        <TableBody>
          <MyRow>
            <Cell>Foo 1</Cell>
            <Cell>Bar 1</Cell>
            <Cell>Baz 1</Cell>
          </MyRow>
          <MyRow isDisabled>
            <Cell>Foo 2</Cell>
            <Cell>Bar 2</Cell>
            <Cell>Baz 2</Cell>
          </MyRow>
          <MyRow>
            <Cell>Foo 3</Cell>
            <Cell>Bar 3</Cell>
            <Cell>Baz 3</Cell>
          </MyRow>
        </TableBody>
      </Table>
    );
    let items = getAllByRole('row');
    expect(items[2]).toHaveAttribute('aria-disabled', 'true');

    await user.tab();
    expect(document.activeElement).toBe(items[1]);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(items[3]);
  });

  it('should support onAction on items', async () => {
    let onAction = jest.fn();
    let {getByRole} = render(
      <Table aria-label="Table" selectionMode="multiple" disabledBehavior="all">
        <MyTableHeader>
          <Column isRowHeader>Foo</Column>
          <Column>Bar</Column>
          <Column>Baz</Column>
        </MyTableHeader>
        <TableBody>
          <MyRow onAction={onAction}>
            <Cell>Foo 1</Cell>
            <Cell>Bar 1</Cell>
            <Cell>Baz 1</Cell>
          </MyRow>
          <MyRow>
            <Cell>Foo 2</Cell>
            <Cell>Bar 2</Cell>
            <Cell>Baz 2</Cell>
          </MyRow>
        </TableBody>
      </Table>
    );

    let tableTester = testUtilUser.createTester('Table', {root: getByRole('grid')});
    await tableTester.triggerRowAction({row: 0});
    expect(onAction).toHaveBeenCalled();
  });

  it('should support sorting', async () => {
    let onSortChange = jest.fn();
    let {getByRole} = renderTable({
      tableProps: {sortDescriptor: {column: 'name', direction: 'ascending'}, onSortChange},
      columnProps: {allowsSorting: true}
    });

    let tableTester = testUtilUser.createTester('Table', {root: getByRole('grid')});

    let columns = tableTester.getColumns();
    expect(columns[0]).toHaveAttribute('aria-sort', 'ascending');
    expect(columns[0]).toHaveTextContent('▲');
    expect(columns[1]).toHaveAttribute('aria-sort', 'none');
    expect(columns[1]).not.toHaveTextContent('▲');
    expect(columns[2]).toHaveAttribute('aria-sort', 'none');
    expect(columns[2]).not.toHaveTextContent('▲');

    await tableTester.toggleSort({column: 0});
    expect(onSortChange).toHaveBeenCalledTimes(1);
    expect(onSortChange).toHaveBeenCalledWith({column: 'name', direction: 'descending'});
  });

  it('should support empty state', () => {
    let {getAllByRole, getByRole} = render(
      <Table aria-label="Search results">
        <TableHeader>
          <Column isRowHeader>Name</Column>
          <Column>Type</Column>
          <Column>Date Modified</Column>
        </TableHeader>
        <TableBody renderEmptyState={() => 'No results'}>{[]}</TableBody>
      </Table>
    );
    let body = getAllByRole('rowgroup')[1];
    expect(body).toHaveAttribute('data-empty', 'true');
    let cell = getByRole('rowheader');
    expect(cell).toHaveTextContent('No results');
  });

  it('supports removing rows', async () => {
    let {rerender, getByRole} = render(<DynamicTable tableBodyProps={{rows}} />);

    let tableTester = testUtilUser.createTester('Table', {root: getByRole('grid')});
    await user.tab();
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{ArrowRight}');

    let gridRows = tableTester.getRows();
    expect(gridRows).toHaveLength(4);
    let cell = within(gridRows[1]).getAllByRole('rowheader')[0];
    expect(cell).toHaveTextContent('Program Files');
    expect(document.activeElement).toBe(cell);

    rerender(<DynamicTable tableBodyProps={{items: [rows[0], ...rows.slice(2)]}} />);

    gridRows = tableTester.getRows();
    expect(gridRows).toHaveLength(3);
    cell = within(gridRows[1]).getAllByRole('rowheader')[0];
    expect(cell).toHaveTextContent('bootmgr');
    expect(document.activeElement).toBe(cell);
  });

  it('does not hang restoring focus when no focusable row remains', async () => {
    let {rerender, getByRole} = render(<DynamicTable tableBodyProps={{rows}} />);

    let tableTester = testUtilUser.createTester('Table', {root: getByRole('grid')});
    await user.tab();
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{ArrowRight}');

    let gridRows = tableTester.getRows();
    let cell = within(gridRows[1]).getAllByRole('rowheader')[0];
    expect(cell).toHaveTextContent('Program Files');
    expect(document.activeElement).toBe(cell);

    // Remove the focused row and disable every remaining row. Restoring focus
    // previously infinite-looped (the search bounced between the focused index
    // and the end and never terminated when no focusable row existed).
    let remaining = [rows[0], ...rows.slice(2)];
    rerender(
      <DynamicTable
        tableProps={{disabledBehavior: 'all', disabledKeys: remaining.map(r => r.id)}}
        tableBodyProps={{items: remaining}}
      />
    );

    // Completes without hanging; focus left the now-removed row.
    gridRows = tableTester.getRows();
    expect(gridRows).toHaveLength(3);
    expect(document.activeElement).not.toBe(cell);
  });

  it('should support refs', () => {
    let tableRef = React.createRef();
    let headerRef = React.createRef();
    let columnRef = React.createRef();
    let bodyRef = React.createRef();
    let rowRef = React.createRef();
    let cellRef = React.createRef();
    render(
      <Table aria-label="Search results" ref={tableRef}>
        <TableHeader ref={headerRef}>
          <Column isRowHeader ref={columnRef}>
            Name
          </Column>
          <Column>Type</Column>
        </TableHeader>
        <TableBody ref={bodyRef}>
          <Row ref={rowRef}>
            <Cell ref={cellRef}>Foo</Cell>
            <Cell>Bar</Cell>
          </Row>
        </TableBody>
      </Table>
    );
    expect(tableRef.current).toBeInstanceOf(HTMLTableElement);
    expect(headerRef.current).toBeInstanceOf(HTMLTableSectionElement);
    expect(columnRef.current).toBeInstanceOf(HTMLTableCellElement);
    expect(bodyRef.current).toBeInstanceOf(HTMLTableSectionElement);
    expect(rowRef.current).toBeInstanceOf(HTMLTableRowElement);
    expect(cellRef.current).toBeInstanceOf(HTMLTableCellElement);
  });

  it('should support row render function and not call it with state', () => {
    let renderRow = jest.fn(() => {});
    render(
      <Table aria-label="Search results">
        <TableHeader columns={[columns[0]]}>
          {column => <Column isRowHeader={column.isRowHeader}>{column.name}</Column>}
        </TableHeader>
        <TableBody items={[rows[0]]}>
          {item => (
            <Row columns={[columns[0]]}>
              {column => {
                renderRow(column);
                return <Cell>{item[column.id]}</Cell>;
              }}
            </Row>
          )}
        </TableBody>
      </Table>
    );

    // React 19 only calls render function once, vs twice in React 18, 17 and 16.
    // Every call should be the same, so just loop over them.
    expect(renderRow.mock.calls.length).toBeGreaterThanOrEqual(1);
    renderRow.mock.calls.forEach(call => {
      expect(call[0]).toBe(columns[0]);
    });
    renderRow.mockReset();

    // We do not currently call the renderProps function on any of these changes
    // let rowElems = getAllByRole('row');
    // let cells = getAllByRole('rowheader');
    // act(() => rowElems[1].focus());
    // expect(cells[0]).toHaveTextContent('Games focused');
  });

  it('should support cell render props', () => {
    let {getAllByRole} = render(
      <Table aria-label="Search results">
        <TableHeader>
          <Column isRowHeader>{({isFocused}) => `Name${isFocused ? ' (focused)' : ''}`}</Column>
          <Column>Type</Column>
        </TableHeader>
        <TableBody>
          <Row>
            <Cell>{({isFocused}) => `Foo${isFocused ? ' (focused)' : ''}`}</Cell>
            <Cell>Bar</Cell>
          </Row>
        </TableBody>
      </Table>
    );

    let headers = getAllByRole('columnheader');
    expect(headers[0]).toHaveTextContent('Name');
    act(() => headers[0].focus());
    expect(headers[0]).toHaveTextContent('Name (focused)');

    let cells = getAllByRole('rowheader');
    expect(cells[0]).toHaveTextContent('Foo');
    act(() => cells[0].focus());
    expect(cells[0]).toHaveTextContent('Foo (focused)');
  });

  it('should support column index in render props', () => {
    let {getAllByRole} = render(
      <Table aria-label="Search results">
        <TableHeader>
          <Column isRowHeader>Name</Column>
          <Column isRowHeader>Type</Column>
          <Column isRowHeader>Price</Column>
          <Column isRowHeader>Total</Column>
        </TableHeader>
        <TableBody>
          <Row>
            <Cell>{({columnIndex}) => `cell index: ${columnIndex}`}</Cell>
            <Cell>{({columnIndex}) => `cell index: ${columnIndex}`}</Cell>
            <Cell>{({columnIndex}) => `cell index: ${columnIndex}`}</Cell>
            <Cell>{({columnIndex}) => `cell index: ${columnIndex}`}</Cell>
          </Row>
        </TableBody>
      </Table>
    );

    let cells = getAllByRole('rowheader');
    expect(cells[0]).toHaveTextContent('cell index: 0');
    expect(cells[1]).toHaveTextContent('cell index: 1');
    expect(cells[2]).toHaveTextContent('cell index: 2');
    expect(cells[3]).toHaveTextContent('cell index: 3');
    expect(cells[0]).toHaveAttribute('data-column-index', '0');
    expect(cells[1]).toHaveAttribute('data-column-index', '1');
    expect(cells[2]).toHaveAttribute('data-column-index', '2');
    expect(cells[3]).toHaveAttribute('data-column-index', '3');
  });

  it('should support colspan with cell index', () => {
    let {getAllByRole} = render(
      <Table aria-label="Search results">
        <TableHeader>
          <Column isRowHeader>Name</Column>
          <Column isRowHeader>Type</Column>
          <Column isRowHeader>Price</Column>
          <Column isRowHeader>Total</Column>
        </TableHeader>
        <TableBody>
          <Row>
            <Cell colSpan={2}>{({columnIndex}) => `cell index: ${columnIndex}`}</Cell>
            <Cell>{({columnIndex}) => `cell index: ${columnIndex}`}</Cell>
            <Cell>{({columnIndex}) => `cell index: ${columnIndex}`}</Cell>
          </Row>
          <Row>
            <Cell>{({columnIndex}) => `cell index: ${columnIndex}`}</Cell>
            <Cell>{({columnIndex}) => `cell index: ${columnIndex}`}</Cell>
            <Cell>{({columnIndex}) => `cell index: ${columnIndex}`}</Cell>
            <Cell>{({columnIndex}) => `cell index: ${columnIndex}`}</Cell>
          </Row>
        </TableBody>
      </Table>
    );

    let cells = getAllByRole('rowheader');
    // first row
    expect(cells[0]).toHaveTextContent('cell index: 0');
    expect(cells[1]).toHaveTextContent('cell index: 2');
    expect(cells[2]).toHaveTextContent('cell index: 3');
    expect(cells[0]).toHaveAttribute('data-column-index', '0');
    expect(cells[1]).toHaveAttribute('data-column-index', '2');
    expect(cells[2]).toHaveAttribute('data-column-index', '3');

    // second row
    expect(cells[3]).toHaveTextContent('cell index: 0');
    expect(cells[4]).toHaveTextContent('cell index: 1');
    expect(cells[5]).toHaveTextContent('cell index: 2');
    expect(cells[6]).toHaveTextContent('cell index: 3');
    expect(cells[3]).toHaveAttribute('data-column-index', '0');
    expect(cells[4]).toHaveAttribute('data-column-index', '1');
    expect(cells[5]).toHaveAttribute('data-column-index', '2');
    expect(cells[6]).toHaveAttribute('data-column-index', '3');
  });

  it('should support columnHeader typeahead', async () => {
    let {getAllByRole} = render(
      <Table aria-label="Files">
        <MyTableHeader columns={columns}>
          {column => (
            <MyColumn isRowHeader={column.isRowHeader} childColumns={column.children}>
              {column.name}
            </MyColumn>
          )}
        </MyTableHeader>
        <TableBody items={rows}>
          {item => <MyRow columns={columns}>{column => <Cell>{item[column.id]}</Cell>}</MyRow>}
        </TableBody>
      </Table>
    );
    let rowElements = getAllByRole('row');

    await user.tab();
    expect(document.activeElement).toBe(rowElements[1]);
    await user.keyboard('boo');
    expect(document.activeElement).toBe(rowElements[3]);
  });

  it('should support textValue overriding typeahead', async () => {
    let rows = [
      {id: 1, name: '1. Games', date: '6/7/2020', type: 'File folder', textValue: 'Games'},
      {
        id: 2,
        name: '2. Program Files',
        date: '4/7/2021',
        type: 'File folder',
        textValue: 'Program Files'
      },
      {id: 3, name: '3. bootmgr', date: '11/20/2010', type: 'System file', textValue: 'bootmgr'},
      {id: 4, name: '4. log.txt', date: '1/18/2016', type: 'Text Document', textValue: 'log.txt'}
    ];
    let {getAllByRole} = render(
      <Table aria-label="Files">
        <MyTableHeader columns={columns}>
          {column => (
            <MyColumn isRowHeader={column.isRowHeader} childColumns={column.children}>
              {column.name}
            </MyColumn>
          )}
        </MyTableHeader>
        <TableBody items={rows}>
          {item => (
            <MyRow columns={columns} textValue={item.textValue}>
              {column => <Cell>{item[column.id]}</Cell>}
            </MyRow>
          )}
        </TableBody>
      </Table>
    );
    let rowElements = getAllByRole('row');

    await user.tab();
    expect(document.activeElement).toBe(rowElements[1]);
    await user.keyboard('boo');
    expect(document.activeElement).toBe(rowElements[3]);
  });

  it('should cycle through matching rows on repeated character typeahead', async () => {
    let items = [
      {id: 1, name: 'Apple', date: '6/7/2020', type: 'File'},
      {id: 2, name: 'Apricot', date: '4/7/2021', type: 'File'},
      {id: 3, name: 'Avocado', date: '11/20/2010', type: 'File'},
      {id: 4, name: 'Banana', date: '1/18/2016', type: 'File'}
    ];
    let {getAllByRole} = render(
      <Table aria-label="Fruits">
        <MyTableHeader columns={columns}>
          {column => (
            <MyColumn isRowHeader={column.isRowHeader} childColumns={column.children}>
              {column.name}
            </MyColumn>
          )}
        </MyTableHeader>
        <TableBody items={items}>
          {item => <MyRow columns={columns}>{column => <Cell>{item[column.id]}</Cell>}</MyRow>}
        </TableBody>
      </Table>
    );
    let rowElements = getAllByRole('row');

    await user.tab();
    expect(document.activeElement).toBe(rowElements[1]);

    // Rapid repeated keystrokes cycle through matching rows and wrap around.
    await user.keyboard('a');
    expect(document.activeElement).toBe(rowElements[2]);

    await user.keyboard('a');
    expect(document.activeElement).toBe(rowElements[3]);

    await user.keyboard('a');
    expect(document.activeElement).toBe(rowElements[1]);

    // After timeout, typing the same character again still advances to the next match.
    act(() => {
      jest.runAllTimers();
    });
    await user.keyboard('a');
    expect(document.activeElement).toBe(rowElements[2]);

    // Multi-character search still matches across the table.
    act(() => {
      jest.runAllTimers();
    });
    await user.keyboard('av');
    expect(document.activeElement).toBe(rowElements[3]);

    // Typing a multi-character search whose only match is before the focused row wraps around.
    act(() => {
      jest.runAllTimers();
    });
    await user.keyboard('app');
    expect(document.activeElement).toBe(rowElements[1]);

    // Typing a non-matching character leaves focus unchanged.
    act(() => {
      jest.runAllTimers();
    });
    await user.keyboard('z');
    expect(document.activeElement).toBe(rowElements[1]);

    // Typing a character that only matches the currently focused row keeps focus on that row.
    await user.keyboard('b');
    expect(document.activeElement).toBe(rowElements[4]);
    await user.keyboard('b');
    expect(document.activeElement).toBe(rowElements[4]);
  });

  it('should preserve cell focus when cycling and wrapping via repeated character typeahead', async () => {
    let items = [
      {id: 1, name: 'Apple', date: '6/7/2020', type: 'File'},
      {id: 2, name: 'Apricot', date: '4/7/2021', type: 'File'},
      {id: 3, name: 'Banana', date: '1/18/2016', type: 'File'}
    ];
    let {getAllByRole} = render(
      <Table aria-label="Fruits">
        <MyTableHeader columns={columns}>
          {column => (
            <MyColumn isRowHeader={column.isRowHeader} childColumns={column.children}>
              {column.name}
            </MyColumn>
          )}
        </MyTableHeader>
        <TableBody items={items}>
          {item => <MyRow columns={columns}>{column => <Cell>{item[column.id]}</Cell>}</MyRow>}
        </TableBody>
      </Table>
    );
    let rowHeaders = getAllByRole('rowheader');

    await user.tab();
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(rowHeaders[0]);

    await user.keyboard('a');
    expect(document.activeElement).toBe(rowHeaders[1]);

    // Wrapping around from the last matching row preserves cell focus.
    await user.keyboard('a');
    expect(document.activeElement).toBe(rowHeaders[0]);
  });

  it('should support updating columns', () => {
    let tree = render(
      <DynamicTable
        tableHeaderProps={{columns}}
        tableBodyProps={{dependencies: [columns]}}
        rowProps={{columns}}
      />
    );
    let headers = tree.getAllByRole('columnheader');
    expect(headers).toHaveLength(3);

    let newColumns = [columns[0], columns[2]];
    tree.rerender(
      <DynamicTable
        tableHeaderProps={{columns: newColumns}}
        tableBodyProps={{dependencies: [newColumns]}}
        rowProps={{columns: newColumns}}
      />
    );

    headers = tree.getAllByRole('columnheader');
    expect(headers).toHaveLength(2);
  });

  it('should support updating and reordering a row at the same time', () => {
    let tree = render(<DynamicTable tableBodyProps={{items: rows}} />);
    let rowHeaders = tree.getAllByRole('rowheader');
    expect(rowHeaders.map(r => r.textContent)).toEqual([
      'Games',
      'Program Files',
      'bootmgr',
      'log.txt'
    ]);

    tree.rerender(
      <DynamicTable
        tableBodyProps={{items: [rows[1], {...rows[0], name: 'XYZ'}, ...rows.slice(2)]}}
      />
    );
    rowHeaders = tree.getAllByRole('rowheader');
    expect(rowHeaders.map(r => r.textContent)).toEqual([
      'Program Files',
      'XYZ',
      'bootmgr',
      'log.txt'
    ]);
  });

  it('should support onScroll', () => {
    let onScroll = jest.fn();
    let {getByRole} = renderTable({tableProps: {onScroll}});
    let grid = getByRole('grid');
    fireEvent.scroll(grid);
    expect(onScroll).toHaveBeenCalled();
  });

  it('should support data-focus-visible-within', async () => {
    let {getAllByRole} = renderTable();
    let items = getAllByRole('row');
    expect(items[1]).not.toHaveAttribute('data-focus-visible-within', 'true');

    await user.tab();
    expect(document.activeElement).toBe(items[1]);
    expect(items[1]).toHaveAttribute('data-focus-visible-within', 'true');
    await user.keyboard('{ArrowRight}');

    let cell = within(items[1]).getAllByRole('rowheader')[0];
    expect(document.activeElement).toBe(cell);
    expect(cell).toHaveAttribute('data-focus-visible', 'true');
    expect(items[1]).toHaveAttribute('data-focus-visible-within', 'true');

    await user.keyboard('{ArrowDown}');
    expect(items[1]).not.toHaveAttribute('data-focus-visible-within', 'true');
  });

  it('should support virtualizer', async () => {
    let items = [];
    for (let i = 0; i < 50; i++) {
      items.push({id: i, foo: 'Foo ' + i, bar: 'Bar ' + i});
    }

    jest.spyOn(window.HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => 100);
    jest.spyOn(window.HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => 100);

    let {getByRole, getAllByRole} = render(
      <Virtualizer layout={TableLayout} layoutOptions={{rowHeight: 25}}>
        <Table aria-label="Test">
          <TableHeader>
            <Column isRowHeader>Foo</Column>
            <Column>Bar</Column>
          </TableHeader>
          <TableBody items={items}>
            {item => (
              <Row>
                <Cell>{item.foo}</Cell>
                <Cell>{item.bar}</Cell>
              </Row>
            )}
          </TableBody>
        </Table>
      </Virtualizer>
    );

    let rows = getAllByRole('row');
    expect(rows).toHaveLength(7);
    expect(rows.map(r => r.textContent)).toEqual([
      'FooBar',
      'Foo 0Bar 0',
      'Foo 1Bar 1',
      'Foo 2Bar 2',
      'Foo 3Bar 3',
      'Foo 4Bar 4',
      'Foo 5Bar 5'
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
      'FooBar',
      'Foo 7Bar 7',
      'Foo 8Bar 8',
      'Foo 9Bar 9',
      'Foo 10Bar 10',
      'Foo 11Bar 11',
      'Foo 12Bar 12',
      'Foo 13Bar 13'
    ]);

    await user.tab();
    await user.keyboard('{End}');

    rows = getAllByRole('row');
    expect(rows).toHaveLength(9);
    expect(rows.map(r => r.textContent)).toEqual([
      'FooBar',
      'Foo 7Bar 7',
      'Foo 8Bar 8',
      'Foo 9Bar 9',
      'Foo 10Bar 10',
      'Foo 11Bar 11',
      'Foo 12Bar 12',
      'Foo 13Bar 13',
      'Foo 49Bar 49'
    ]);
  });

  it('should batch ResizableTableContainer width updates with Virtualizer when revealed from 0x0', () => {
    let items = [];
    for (let i = 0; i < 30; i++) {
      items.push({id: i, foo: 'Foo ' + i, bar: 'Bar ' + i});
    }

    let width = 0;
    let height = 0;
    jest.spyOn(window.HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
    jest
      .spyOn(window.HTMLElement.prototype, 'clientHeight', 'get')
      .mockImplementation(() => height);

    let observers = [];
    let OriginalResizeObserver = window.ResizeObserver;
    window.ResizeObserver = class MockResizeObserver {
      constructor(callback) {
        this.callback = callback;
        this.elements = [];
        observers.push(this);
      }
      observe(el) {
        this.elements.push(el);
      }
      unobserve() {}
      disconnect() {}
      trigger() {
        this.callback(
          this.elements.map(target => ({target})),
          this
        );
      }
    };

    try {
      let cellRenderCount = 0;
      let TrackedContent = ({children}) => {
        cellRenderCount++;
        return <span>{children}</span>;
      };

      let renderTable = () => (
        <ResizableTableContainer>
          <Virtualizer layout={TableLayout} layoutOptions={{rowHeight: 25}}>
            <Table aria-label="Test">
              <TableHeader>
                <Column isRowHeader>Foo</Column>
                <Column>Bar</Column>
              </TableHeader>
              <TableBody items={items}>
                {item => (
                  <Row>
                    <Cell>
                      <TrackedContent>{item.foo}</TrackedContent>
                    </Cell>
                    <Cell>{item.bar}</Cell>
                  </Row>
                )}
              </TableBody>
            </Table>
          </Virtualizer>
        </ResizableTableContainer>
      );

      let {getAllByRole, queryAllByRole, rerender} = render(renderTable());

      // Re-rendering while still 0x0 should not infinite loop or render body rows.
      rerender(renderTable());
      expect(queryAllByRole('row').length).toBeLessThanOrEqual(1);
      expect(cellRenderCount).toBe(0);

      // Reveal container: ScrollView's ResizeObserver (child) runs before ResizableTableContainer's (parent).
      width = 400;
      height = 100;
      expect(observers.length).toBeGreaterThanOrEqual(2);

      act(() => {
        observers[0].trigger();
      });

      // Visible rows and column widths should already be updated from the single ScrollView flush.
      let rows = getAllByRole('row');
      expect(rows.length).toBeGreaterThan(1);
      let headers = getAllByRole('columnheader');
      expect(headers[0].style.width).toBe('200px');
      expect(headers[1].style.width).toBe('200px');

      let countAfterScrollViewResize = cellRenderCount;
      expect(countAfterScrollViewResize).toBeGreaterThan(0);

      // Firing ResizableTableContainer's own ResizeObserver should not cause a second render of all rows.
      act(() => {
        for (let i = 1; i < observers.length; i++) {
          observers[i].trigger();
        }
      });

      expect(cellRenderCount).toBe(countAfterScrollViewResize);
    } finally {
      window.ResizeObserver = OriginalResizeObserver;
    }
  });

  it('should remeasure Virtualizer immediately when revealed from 0x0 on rerender', () => {
    let items = [];
    for (let i = 0; i < 30; i++) {
      items.push({id: i, foo: 'Foo ' + i, bar: 'Bar ' + i});
    }

    let width = 0;
    let height = 0;
    jest.spyOn(window.HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
    jest
      .spyOn(window.HTMLElement.prototype, 'clientHeight', 'get')
      .mockImplementation(() => height);

    let renderTable = visible => (
      <div style={{display: visible ? 'block' : 'none'}}>
        <ResizableTableContainer>
          <Virtualizer layout={TableLayout} layoutOptions={{rowHeight: 25}}>
            <Table aria-label="Test">
              <TableHeader>
                <Column isRowHeader>Foo</Column>
                <Column>Bar</Column>
              </TableHeader>
              <TableBody items={items}>
                {item => (
                  <Row>
                    <Cell>{item.foo}</Cell>
                    <Cell>{item.bar}</Cell>
                  </Row>
                )}
              </TableBody>
            </Table>
          </Virtualizer>
        </ResizableTableContainer>
      </div>
    );

    let {getAllByRole, queryAllByRole, rerender} = render(renderTable(false));
    expect(queryAllByRole('row', {hidden: true}).length).toBeLessThanOrEqual(1);

    // Reveal container without waiting for ResizeObserver.
    width = 400;
    height = 100;
    rerender(renderTable(true));

    let rows = getAllByRole('row');
    expect(rows.length).toBeGreaterThan(1);
    let headers = getAllByRole('columnheader');
    expect(headers[0].style.width).toBe('200px');
    expect(headers[1].style.width).toBe('200px');
  });

  it('should support nested collections with colliding keys', async () => {
    let {container} = render(<EditableTable />);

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

  describe('colSpan', () => {
    it('should render table with colSpans', () => {
      let {getAllByRole} = render(<TableCellColSpan />);

      const rows = getAllByRole('row');
      expect(rows).toHaveLength(8);

      let cells1 = [
        ...within(rows[1]).getAllByRole('rowheader'),
        ...within(rows[1]).getAllByRole('gridcell')
      ];
      expect(cells1).toHaveLength(3);
      expect(cells1[0]).not.toHaveAttribute('aria-colindex');
      expect(cells1[1]).not.toHaveAttribute('aria-colindex');
      expect(cells1[1]).toHaveAttribute('colspan', '2');
      expect(cells1[2]).toHaveAttribute('aria-colindex', '4');

      let cells2 = [
        ...within(rows[2]).getAllByRole('rowheader'),
        ...within(rows[2]).getAllByRole('gridcell')
      ];
      expect(cells2).toHaveLength(4);
      expect(cells2[0]).not.toHaveAttribute('aria-colindex', '1');
      expect(cells2[1]).not.toHaveAttribute('aria-colindex', '2');
      expect(cells2[2]).not.toHaveAttribute('aria-colindex', '3');
      expect(cells2[3]).not.toHaveAttribute('aria-colindex', '4');

      let cells3 = within(rows[3]).getAllByRole('rowheader');
      expect(cells3).toHaveLength(1);
      expect(cells3[0]).not.toHaveAttribute('aria-colindex');
      expect(cells3[0]).toHaveAttribute('colspan', '4');

      let cells5 = [
        ...within(rows[5]).getAllByRole('rowheader'),
        ...within(rows[5]).getAllByRole('gridcell')
      ];
      expect(cells5).toHaveLength(2);
      expect(cells5[0]).not.toHaveAttribute('aria-colindex');
      expect(cells5[0]).toHaveAttribute('colspan', '3');
      expect(cells5[1]).toHaveAttribute('aria-colindex', '4');
    });

    it('should focus to the same colIndex when moving focus up or down', async () => {
      let {getAllByRole} = render(<TableCellColSpan />);
      let rows = getAllByRole('row');
      await user.tab();
      expect(document.activeElement).toBe(rows[1]);
      await user.keyboard('{ArrowRight}');
      expect(document.activeElement).toBe(within(rows[1]).getByRole('rowheader'));

      await user.keyboard('{ArrowRight}');
      expect(document.activeElement).toBe(within(rows[1]).getAllByRole('gridcell')[0]);

      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toBe(within(rows[2]).getAllByRole('gridcell')[0]);

      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toBe(within(rows[3]).getByRole('rowheader'));

      await user.keyboard('{ArrowDown}');
      await user.keyboard('{ArrowRight}');
      expect(document.activeElement).toBe(within(rows[4]).getAllByRole('gridcell')[0]);

      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toBe(within(rows[5]).getByRole('rowheader'));

      await user.keyboard('{ArrowDown}');
      await user.keyboard('{ArrowRight}');
      expect(document.activeElement).toBe(within(rows[6]).getAllByRole('gridcell')[0]);

      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toBe(within(rows[7]).getAllByRole('gridcell')[0]);

      await user.keyboard('{ArrowUp}');
      expect(document.activeElement).toBe(within(rows[6]).getAllByRole('gridcell')[0]);

      await user.keyboard('{ArrowRight}');
      await user.keyboard('{ArrowRight}');
      await user.keyboard('{ArrowUp}');
      expect(document.activeElement).toBe(within(rows[5]).getAllByRole('gridcell')[0]);

      await user.keyboard('{ArrowUp}');
      expect(document.activeElement).toBe(within(rows[4]).getAllByRole('gridcell')[2]);

      await user.keyboard('{ArrowUp}');
      expect(document.activeElement).toBe(within(rows[3]).getByRole('rowheader'));

      await user.keyboard('{ArrowUp}');
      expect(document.activeElement).toBe(within(rows[2]).getByRole('rowheader'));

      await user.keyboard('{ArrowRight}');
      await user.keyboard('{ArrowUp}');
      expect(document.activeElement).toBe(within(rows[1]).getAllByRole('gridcell')[0]);
    });

    it('should throw error if number of cells do not match column count', () => {
      jest.spyOn(console, 'error').mockImplementation(() => {});
      let error;
      try {
        render(
          <Table aria-label="Col Span Table with wrong number of cells">
            <TableHeader>
              <Column isRowHeader>Col 1</Column>
              <Column>Col 2</Column>
              <Column>Col 3</Column>
              <Column>Col 4</Column>
            </TableHeader>
            <TableBody>
              <Row>
                <Cell>Cell 11</Cell>
                <Cell colSpan={2}>Cell 12</Cell>
                <Cell>Cell 14</Cell>
              </Row>
              <Row>
                <Cell>Cell 21</Cell>
                <Cell colSpan={2}>Cell 22</Cell>
                <Cell>Cell 24</Cell>
                <Cell>Cell 25</Cell>
              </Row>
            </TableBody>
          </Table>
        );
      } catch (e) {
        error = e;
      }
      expect(error?.message).toEqual(
        'Cell count must match column count. Found 5 cells and 4 columns.'
      );
      try {
        render(
          <Table aria-label="Col Span Table with wrong number of cells">
            <TableHeader>
              <Column isRowHeader>Col 1</Column>
              <Column>Col 2</Column>
            </TableHeader>
            <TableBody>
              <Row>
                <Cell>Cell</Cell>
              </Row>
            </TableBody>
          </Table>
        );
      } catch (e) {
        error = e;
      }
      expect(error?.message).toEqual(
        'Cell count must match column count. Found 1 cells and 2 columns.'
      );
    });
  });

  describe('drag and drop', () => {
    it('should support drag button slot', () => {
      let {getAllByRole} = render(<DraggableTable />);
      let button = getAllByRole('button')[0];
      expect(button).toHaveAttribute('aria-label', 'Drag Games');
    });

    describe('pointerDragSource', () => {
      it('should allow dragging from anywhere on the row by default', () => {
        let onDragStart = jest.fn();
        let {getAllByRole} = render(<DraggableTable onDragStart={onDragStart} />);
        let row = getAllByRole('row')[1];
        let button = within(row).getByRole('button');
        expect(row).toHaveAttribute('draggable', 'true');
        expect(button).not.toHaveAttribute('draggable');
        expect(button).toHaveStyle({pointerEvents: 'none'});

        let cell = within(row).getAllByRole('rowheader')[0];
        let dataTransfer = new DataTransfer();
        fireEvent.pointerDown(cell, {pointerType: 'mouse', button: 0, pointerId: 1});
        fireEvent(cell, new DragEvent('dragstart', {dataTransfer, clientX: 0, clientY: 0}));
        act(() => jest.runAllTimers());
        expect(onDragStart).toHaveBeenCalledTimes(1);
      });

      it('should only allow pointer dragging from the drag button when set to "handle"', () => {
        let onDragStart = jest.fn();
        let {getAllByRole} = render(
          <DraggableTable pointerDragSource="handle" onDragStart={onDragStart} />
        );
        let row = getAllByRole('row')[1];
        let button = within(row).getByRole('button');
        expect(row).not.toHaveAttribute('draggable');
        expect(button).toHaveAttribute('draggable', 'true');
        expect(button).not.toHaveStyle({pointerEvents: 'none'});

        for (let pointerType of ['mouse', 'touch']) {
          let cell = within(row).getAllByRole('rowheader')[0];
          let dataTransfer = new DataTransfer();
          fireEvent.pointerDown(cell, {pointerType, button: 0, pointerId: 1});
          fireEvent(cell, new DragEvent('dragstart', {dataTransfer, clientX: 0, clientY: 0}));
          act(() => jest.runAllTimers());
          expect(onDragStart).not.toHaveBeenCalled();
          expect(row).not.toHaveAttribute('data-dragging');
        }

        let dataTransfer = new DataTransfer();
        fireEvent.pointerDown(button, {pointerType: 'mouse', button: 0, pointerId: 1});
        fireEvent(button, new DragEvent('dragstart', {dataTransfer, clientX: 0, clientY: 0}));
        act(() => jest.runAllTimers());
        expect(onDragStart).toHaveBeenCalledTimes(1);
        expect(onDragStart).toHaveBeenCalledWith(expect.objectContaining({keys: new Set(['1'])}));
        expect(row).toHaveAttribute('data-dragging', 'true');
        // Without a custom drag preview, the whole row is used as the drag image.
        expect(dataTransfer._dragImage.node).toBe(row);

        fireEvent(button, new DragEvent('dragend', {dataTransfer, clientX: 0, clientY: 0}));
        act(() => jest.runAllTimers());
        expect(row).not.toHaveAttribute('data-dragging');
      });

      it('should not select the row when clicking the drag button when set to "handle"', async () => {
        let onSelectionChange = jest.fn();
        function SelectableTable() {
          let {dragAndDropHooks} = useDragAndDrop({
            getItems: keys => [...keys].map(key => ({'text/plain': key})),
            pointerDragSource: 'handle'
          });
          return (
            <TestTable
              tableProps={{dragAndDropHooks, selectionMode: 'multiple', onSelectionChange}}
            />
          );
        }
        let {getAllByRole} = render(<SelectableTable />);
        let row = getAllByRole('row')[1];
        let button = within(row).getAllByRole('button')[0];
        await user.click(button);
        expect(onSelectionChange).not.toHaveBeenCalled();
        expect(row).toHaveAttribute('aria-selected', 'false');
      });

      it('should support keyboard dragging via the drag button when set to "handle"', async () => {
        let onDragStart = jest.fn();
        render(<DraggableTable pointerDragSource="handle" onDragStart={onDragStart} />);
        await user.tab();
        await user.keyboard('{ArrowRight}');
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
        <DraggableTable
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
      expect(rows[0]).not.toHaveAttribute('aria-level');
      expect(rows[0]).toHaveAttribute('class', 'react-aria-DropIndicator');
      expect(rows[0]).not.toHaveAttribute('data-drop-target', 'true');
      expect(rows[0]).toHaveTextContent('Test');
      expect(within(rows[0]).getByRole('button')).toHaveAttribute(
        'aria-label',
        'Insert before Games'
      );
      expect(rows[2]).toHaveAttribute('class', 'react-aria-DropIndicator');
      expect(rows[2]).toHaveAttribute('data-drop-target');
      expect(within(rows[2]).getByRole('button')).toHaveAttribute(
        'aria-label',
        'Insert between Games and Program Files'
      );
      expect(rows[3]).toHaveAttribute('class', 'react-aria-DropIndicator');
      expect(rows[3]).not.toHaveAttribute('data-drop-target');
      expect(within(rows[3]).getByRole('button')).toHaveAttribute(
        'aria-label',
        'Insert between Program Files and bootmgr'
      );
      expect(rows[4]).toHaveAttribute('class', 'react-aria-DropIndicator');
      expect(rows[4]).not.toHaveAttribute('data-drop-target');
      expect(within(rows[4]).getByRole('button')).toHaveAttribute(
        'aria-label',
        'Insert after bootmgr'
      );

      await user.keyboard('{ArrowDown}');

      expect(document.activeElement).toHaveAttribute(
        'aria-label',
        'Insert between Program Files and bootmgr'
      );
      expect(rows[0]).not.toHaveAttribute('data-drop-target', 'true');
      expect(rows[2]).not.toHaveAttribute('data-drop-target', 'true');
      expect(rows[3]).toHaveAttribute('data-drop-target', 'true');

      await user.keyboard('{Enter}');
      act(() => jest.runAllTimers());

      expect(onReorder).toHaveBeenCalledTimes(1);
    });

    it('should not skip drop positions before/after a disabled item', async () => {
      render(<DisabledRowDraggableTable />);
      await user.tab();
      await user.keyboard('{ArrowRight}');
      await user.keyboard('{Enter}');
      act(() => jest.runAllTimers());
      expect(document.activeElement).toHaveAttribute(
        'aria-label',
        'Insert between Games and Program Files'
      );
      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toHaveAttribute(
        'aria-label',
        'Insert between Program Files and bootmgr'
      );
      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toHaveAttribute('aria-label', 'Insert after bootmgr');
      await user.keyboard('{Escape}');
      act(() => jest.runAllTimers());
    });

    it('should support dropping on rows', async () => {
      let onItemDrop = jest.fn();
      let {getAllByRole} = render(
        <>
          <DraggableTable />
          <DraggableTable onItemDrop={onItemDrop} />
        </>
      );

      await user.tab();
      await user.keyboard('{ArrowRight}');
      await user.keyboard('{Enter}');
      act(() => jest.runAllTimers());

      let grids = getAllByRole('grid');
      let rows = within(grids[1]).getAllByRole('row');
      expect(rows).toHaveLength(3);
      expect(within(rows[0]).getByRole('button')).toHaveAttribute('aria-label', 'Drop on Games');
      expect(rows[0].nextElementSibling).toHaveAttribute('data-drop-target', 'true');
      expect(within(rows[1]).getByRole('button')).toHaveAttribute(
        'aria-label',
        'Drop on Program Files'
      );
      expect(rows[1].nextElementSibling).not.toHaveAttribute('data-drop-target');
      expect(within(rows[2]).getByRole('button')).toHaveAttribute('aria-label', 'Drop on bootmgr');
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
          <DraggableTable />
          <DraggableTable onRootDrop={onRootDrop} />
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

    it('should support disabled drag and drop', async () => {
      let {queryAllByRole, getByRole, getAllByRole} = render(<DraggableTable isDisabled />);

      let buttons = queryAllByRole('button');
      buttons.forEach(button => {
        expect(button).toBeDisabled();
      });

      let table = getByRole('grid');
      expect(table).not.toHaveAttribute('data-allows-dragging', 'true');
      expect(table).not.toHaveAttribute('draggable', 'true');

      let rows = getAllByRole('row');
      rows.forEach(row => {
        expect(row).not.toHaveAttribute('draggable', 'true');
      });
    });

    it('should allow selection even when drag and drop is disabled', async () => {
      let {getAllByRole} = render(<DraggableTableWithSelection isDisabled />);

      for (let row of getAllByRole('row')) {
        let checkbox = within(row).getByRole('checkbox');
        expect(checkbox).not.toBeChecked();
      }

      let checkbox = getAllByRole('checkbox')[0];
      expect(checkbox).toHaveAttribute('aria-label', 'Select All');

      await user.click(checkbox);

      for (let row of getAllByRole('row')) {
        let checkbox = within(row).getByRole('checkbox');
        expect(checkbox).toBeChecked();
      }
    });

    it('support drop target keyboard navigation', async () => {
      render(<DndTableExample />);
      await user.tab();
      await user.keyboard('{ArrowRight}');
      await user.keyboard('{Enter}');
      act(() => jest.runAllTimers());
      expect(document.activeElement).toHaveAttribute(
        'aria-label',
        'Insert between Adobe Photoshop and Adobe XD'
      );
      await user.tab();
      expect(document.activeElement).toHaveAttribute('aria-label', 'Drop on');

      const labels = [
        'Pictures',
        'Adobe Fresco',
        'Apps',
        'Adobe Illustrator',
        'Adobe Lightroom',
        'Adobe Dreamweaver'
      ];

      for (let i = 0; i <= labels.length; i++) {
        fireEvent.keyDown(document.activeElement, {key: 'ArrowDown'});
        fireEvent.keyUp(document.activeElement, {key: 'ArrowDown'});

        if (i === 0) {
          expect(document.activeElement).toHaveAttribute(
            'aria-label',
            `Insert before ${labels[i]}`
          );
        } else if (i === labels.length) {
          expect(document.activeElement).toHaveAttribute(
            'aria-label',
            `Insert after ${labels[i - 1]}`
          );
        } else {
          expect(document.activeElement).toHaveAttribute(
            'aria-label',
            `Insert between ${labels[i - 1]} and ${labels[i]}`
          );
        }
      }

      await user.keyboard('{Home}');
      expect(document.activeElement).toHaveAttribute('aria-label', 'Drop on');

      for (let i = labels.length; i >= 0; i--) {
        fireEvent.keyDown(document.activeElement, {key: 'ArrowUp'});
        fireEvent.keyUp(document.activeElement, {key: 'ArrowUp'});

        if (i === 0) {
          expect(document.activeElement).toHaveAttribute(
            'aria-label',
            `Insert before ${labels[i]}`
          );
        } else if (i === labels.length) {
          expect(document.activeElement).toHaveAttribute(
            'aria-label',
            `Insert after ${labels[i - 1]}`
          );
        } else {
          expect(document.activeElement).toHaveAttribute(
            'aria-label',
            `Insert between ${labels[i - 1]} and ${labels[i]}`
          );
        }
      }

      await user.keyboard('{End}');
      expect(document.activeElement).toHaveAttribute(
        'aria-label',
        'Insert after Adobe Dreamweaver'
      );
      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toHaveAttribute('aria-label', 'Drop on');
      await user.keyboard('{Escape}');
      act(() => jest.runAllTimers());
    });

    it('should select dropped item', async () => {
      let {getAllByRole} = render(<DndTableExample />);
      let tableTester = testUtilUser.createTester('Table', {root: getAllByRole('grid')[1]});
      expect(tableTester.getRows()).toHaveLength(7);
      expect(tableTester.getSelectedRows()).toHaveLength(0);
      await user.tab();
      await user.keyboard('{ArrowRight}');
      await user.keyboard('{Enter}');
      act(() => jest.runAllTimers());
      expect(document.activeElement).toHaveAttribute(
        'aria-label',
        'Insert between Adobe Photoshop and Adobe XD'
      );
      await user.tab();
      expect(document.activeElement).toHaveAttribute('aria-label', 'Drop on');
      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toHaveAttribute('aria-label', 'Insert before Pictures');
      fireEvent.keyDown(document.activeElement, {key: 'Enter'});
      fireEvent.keyUp(document.activeElement, {key: 'Enter'});
      // run onInsert promise in DnDTableExample first, otherwise updateFocusAfterDrop doesn't run properly
      await act(async () => {});
      act(() => jest.runAllTimers());
      expect(tableTester.getRows()).toHaveLength(8);
      expect(tableTester.getSelectedRows()).toHaveLength(1);
    });

    it('should target the last row when dragging past the end of the table', async () => {
      let onInsert = jest.fn();
      let {getAllByRole} = render(
        <>
          <ReorderableTable aria-label="First table" items={[{id: 'a1', name: 'One'}]} />
          <ReorderableTable
            aria-label="Second table"
            items={[
              {id: 'b1', name: 'Two'},
              {id: 'b2', name: 'Three'}
            ]}
            onInsert={onInsert}
          />
        </>
      );
      let grids = getAllByRole('grid');
      let draggedRow = within(grids[0]).getAllByRole('row')[1];

      let dataTransfer = new DataTransfer();
      fireEvent(draggedRow, new DragEvent('dragstart', {dataTransfer, clientX: 5, clientY: 5}));
      act(() => jest.runAllTimers());

      // Drag below the last row. Past the end of the table the drop target used to escalate to
      // the <TableBody>, whose key is generated rather than provided by the user, so the item
      // was never inserted. Several pointer paths reach that state; moving downward and moving
      // horizontally each suffice, so exercise both.
      fireEvent(grids[1], new DragEvent('dragenter', {dataTransfer, clientX: 100, clientY: 50}));
      fireEvent(grids[1], new DragEvent('dragover', {dataTransfer, clientX: 100, clientY: 50}));
      fireEvent(grids[1], new DragEvent('dragover', {dataTransfer, clientX: 70, clientY: 50}));
      fireEvent(grids[1], new DragEvent('dragover', {dataTransfer, clientX: 70, clientY: 75}));

      await act(async () =>
        fireEvent(grids[1], new DragEvent('drop', {dataTransfer, clientX: 70, clientY: 75}))
      );
      act(() => jest.runAllTimers());

      expect(onInsert).toHaveBeenCalledTimes(1);
      expect(onInsert.mock.calls[0][0].target).toEqual({
        type: 'item',
        key: 'b2',
        dropPosition: 'after'
      });
    });
  });

  describe('column resizing', () => {
    // I'd use tree.getByRole(role, {name: text}) here, but it's unbearably slow.
    function getColumn(tree, name) {
      // Find by text, then go up to the element with the cell role.
      let el = tree.getByText(name);
      while (el && !/columnheader/.test(el.getAttribute('role'))) {
        el = el.parentElement;
      }

      return el;
    }

    function resizeCol(tree, col, delta) {
      act(() => {
        setInteractionModality('pointer');
      });
      let column = getColumn(tree, col);
      let resizer = within(column).getByRole('slider');

      fireEvent.pointerEnter(resizer);

      // actual locations do not matter, the delta matters between events for the calculation of useMove
      fireEvent.pointerDown(resizer, {pointerType: 'mouse', pointerId: 1, pageX: 0, pageY: 30});
      fireEvent.pointerMove(resizer, {pointerType: 'mouse', pointerId: 1, pageX: delta, pageY: 25});
      fireEvent.pointerUp(resizer, {pointerType: 'mouse', pointerId: 1});
    }

    function resizeTable(clientWidth, newValue) {
      clientWidth.mockImplementation(() => newValue);
      fireEvent(window, new Event('resize'));
      act(() => {
        jest.runAllTimers();
      });
    }

    let defaultColumns = [
      {name: 'Name', uid: 'name', width: '1fr'},
      {name: 'Type', uid: 'type', width: '1fr'},
      {name: 'Height', uid: 'height'},
      {name: 'Weight', uid: 'weight'},
      {name: 'Level', uid: 'level', width: '5fr'}
    ];

    resizingTests(
      render,
      (tree, ...args) => tree.rerender(...args),
      ResizableTable,
      ControlledResizableTable,
      resizeCol,
      resizeTable
    );

    function ResizableTable(props) {
      let {columns, rows, onResizeStart, onResize, onResizeEnd, ...otherProps} = props;
      return (
        <ResizableTableContainer
          onResizeStart={onResizeStart}
          onResize={onResize}
          onResizeEnd={onResizeEnd}>
          <Table aria-label="Files" {...otherProps}>
            <MyTableHeader columns={columns}>
              {column => (
                <MyColumn {...column} isRowHeader={column.id === 'name'}>
                  {column.name}
                </MyColumn>
              )}
            </MyTableHeader>
            <TableBody items={rows}>
              {item => <MyRow columns={columns}>{column => <Cell>{item[column.id]}</Cell>}</MyRow>}
            </TableBody>
          </Table>
        </ResizableTableContainer>
      );
    }

    function ControlledResizableTable(props) {
      let {columns = defaultColumns, rows} = props;
      let [widths, setWidths] = useState(
        () => new Map(columns.filter(col => col.width).map(col => [col.uid, col.width]))
      );
      let cols = useMemo(
        () => columns.map(col => ({...col, width: widths.get(col.uid)})),
        [columns, widths]
      );
      return (
        <ResizableTableContainer
          onResizeStart={props.onResizeStart}
          onResize={w => {
            setWidths(w);
            props.onResize?.(w);
          }}
          onResizeEnd={props.onResizeEnd}>
          <Table aria-label="Files">
            <MyTableHeader columns={cols}>
              {column => (
                <MyColumn
                  {...column}
                  id={column.uid}
                  isRowHeader={column.uid === 'name'}
                  allowsResizing>
                  {column.name}
                </MyColumn>
              )}
            </MyTableHeader>
            <TableBody items={rows}>
              {item => <MyRow columns={columns}>{column => <Cell>{item[column.id]}</Cell>}</MyRow>}
            </TableBody>
          </Table>
        </ResizableTableContainer>
      );
    }

    it('Column resizer accepts data attributes', () => {
      let {getAllByTestId} = render(<ControlledResizableTable />);
      let resizers = getAllByTestId('resizer');
      expect(resizers).toHaveLength(5);
    });
  });

  it('should support overriding table style', () => {
    let {getByRole} = render(
      <Table aria-label="Table" style={{width: 200}}>
        <MyTableHeader>
          <Column isRowHeader>Foo</Column>
          <Column>Bar</Column>
          <Column>Baz</Column>
        </MyTableHeader>
        <TableBody>
          <MyRow href="https://google.com">
            <Cell>Foo 1</Cell>
            <Cell>Bar 1</Cell>
            <Cell>Baz 1</Cell>
          </MyRow>
          <MyRow href="https://adobe.com">
            <Cell>Foo 2</Cell>
            <Cell>Bar 2</Cell>
            <Cell>Baz 2</Cell>
          </MyRow>
        </TableBody>
      </Table>
    );

    let table = getByRole('grid');
    expect(table).toHaveAttribute('style', expect.stringContaining('width: 200px'));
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
          <Table aria-label="Table">
            <MyTableHeader>
              <Column isRowHeader>Foo</Column>
              <Column>Bar</Column>
              <Column>Baz</Column>
            </MyTableHeader>
            <TableBody>
              <MyRow href="https://google.com">
                <Cell>Foo 1</Cell>
                <Cell>Bar 1</Cell>
                <Cell>Baz 1</Cell>
              </MyRow>
              <MyRow href="https://adobe.com">
                <Cell>Foo 2</Cell>
                <Cell>Bar 2</Cell>
                <Cell>Baz 2</Cell>
              </MyRow>
            </TableBody>
          </Table>
        );

        let items = getAllByRole('row').slice(1);
        for (let item of items) {
          expect(item.tagName).not.toBe('A');
          expect(item).toHaveAttribute('data-href');
        }

        let onClick = mockClickDefault();
        await trigger(items[0]);
        expect(onClick).toHaveBeenCalledTimes(1);
        expect(onClick.mock.calls[0][0].target).toBeInstanceOf(HTMLAnchorElement);
        expect(onClick.mock.calls[0][0].target.href).toBe('https://google.com/');
      });

      it.each(['single', 'multiple'])(
        'should support links with selectionBehavior="toggle" selectionMode="%s"',
        async function (selectionMode) {
          let {getAllByRole} = render(
            <Table aria-label="Table" selectionMode={selectionMode}>
              <MyTableHeader>
                <Column isRowHeader>Foo</Column>
                <Column>Bar</Column>
                <Column>Baz</Column>
              </MyTableHeader>
              <TableBody>
                <MyRow href="https://google.com">
                  <Cell>Foo 1</Cell>
                  <Cell>Bar 1</Cell>
                  <Cell>Baz 1</Cell>
                </MyRow>
                <MyRow href="https://adobe.com">
                  <Cell>Foo 2</Cell>
                  <Cell>Bar 2</Cell>
                  <Cell>Baz 2</Cell>
                </MyRow>
              </TableBody>
            </Table>
          );

          let items = getAllByRole('row').slice(1);
          for (let item of items) {
            expect(item.tagName).not.toBe('A');
            expect(item).toHaveAttribute('data-href');
          }

          let onClick = mockClickDefault();
          await trigger(items[0]);
          expect(onClick).toHaveBeenCalledTimes(1);
          expect(onClick.mock.calls[0][0].target).toBeInstanceOf(HTMLAnchorElement);
          expect(onClick.mock.calls[0][0].target.href).toBe('https://google.com/');

          await user.click(within(items[0]).getByRole('checkbox'));
          expect(items[0]).toHaveAttribute('aria-selected', 'true');

          await trigger(items[1], ' ');
          expect(onClick).toHaveBeenCalledTimes(1);
          expect(items[1]).toHaveAttribute('aria-selected', 'true');
        }
      );

      it.each(['single', 'multiple'])(
        'should support links with selectionBehavior="replace" selectionMode="%s"',
        async function (selectionMode) {
          let {getAllByRole} = render(
            <Table aria-label="Table" selectionMode={selectionMode} selectionBehavior="replace">
              <MyTableHeader>
                <Column isRowHeader>Foo</Column>
                <Column>Bar</Column>
                <Column>Baz</Column>
              </MyTableHeader>
              <TableBody>
                <MyRow href="https://google.com">
                  <Cell>Foo 1</Cell>
                  <Cell>Bar 1</Cell>
                  <Cell>Baz 1</Cell>
                </MyRow>
                <MyRow href="https://adobe.com">
                  <Cell>Foo 2</Cell>
                  <Cell>Bar 2</Cell>
                  <Cell>Baz 2</Cell>
                </MyRow>
              </TableBody>
            </Table>
          );

          let items = getAllByRole('row').slice(1);
          for (let item of items) {
            expect(item.tagName).not.toBe('A');
            expect(item).toHaveAttribute('data-href');
          }
          let onClick = mockClickDefault({once: true});
          if (type === 'mouse') {
            await user.click(items[0]);
          } else {
            fireEvent.keyDown(items[0], {key: ' '});
            fireEvent.keyUp(items[0], {key: ' '});
          }
          expect(onClick).not.toHaveBeenCalled();
          expect(items[0]).toHaveAttribute('aria-selected', 'true');

          if (type === 'mouse') {
            await user.dblClick(items[0], {pointerType: 'mouse'});
          } else {
            fireEvent.keyDown(items[0], {key: 'Enter'});
            fireEvent.keyUp(items[0], {key: 'Enter'});
          }
          expect(onClick).toHaveBeenCalledTimes(1);
          expect(onClick.mock.calls[0][0].target).toBeInstanceOf(HTMLAnchorElement);
          expect(onClick.mock.calls[0][0].target.href).toBe('https://google.com/');
        }
      );
    });
  });

  describe('error state', () => {
    let consoleWarnSpy = jest.fn();
    let consoleWarn = console.warn;
    let consoleError = console.error;
    beforeEach(() => {
      console.warn = consoleWarnSpy;
      console.error = jest.fn();
    });

    afterEach(() => {
      console.warn = consoleWarn;
      console.error = consoleError;
      jest.clearAllMocks();
    });

    afterAll(() => {
      jest.restoreAllMocks();
    });

    it('should throw a warning if the rows are rendered staticly without ids but the cells are rendered dynamically', () => {
      function StaticRowDynamicCell() {
        let columns = [
          {name: 'Name', id: 'name', isRowHeader: true},
          {name: 'Type', id: 'type'},
          {name: 'Date Modified', id: 'date'}
        ];

        return (
          <Table aria-label="Files">
            <TableHeader columns={columns}>
              {column => <Column isRowHeader={column.isRowHeader}>{column.name}</Column>}
            </TableHeader>
            <TableBody>
              <Row columns={columns}>
                {() => {
                  return <Cell>filler</Cell>;
                }}
              </Row>
              <Row columns={columns}>
                {() => {
                  return <Cell>filler</Cell>;
                }}
              </Row>
            </TableBody>
          </Table>
        );
      }

      expect(() => render(<StaticRowDynamicCell />)).toThrow(
        'No id detected for the Row element. The Row element requires a id to be provided to it when the cells are rendered dynamically.'
      );
    });

    it('should throw an error if two rows share an id', () => {
      function DuplicateRowIds() {
        return (
          <Table aria-label="Files">
            <TableHeader>
              <Column isRowHeader>Name</Column>
              <Column>Type</Column>
            </TableHeader>
            <TableBody>
              <Row id="1">
                <Cell>Games</Cell>
                <Cell>File folder</Cell>
              </Row>
              <Row id="1">
                <Cell>Program Files</Cell>
                <Cell>File folder</Cell>
              </Row>
              <Row id="2">
                <Cell>bootmgr</Cell>
                <Cell>System file</Cell>
              </Row>
            </TableBody>
          </Table>
        );
      }

      expect(() => render(<DuplicateRowIds />)).toThrow(
        'Duplicate key "1" found in collection. Every item in a collection must have a unique key.'
      );
    });
  });

  describe('load more spinner', () => {
    let clientHeight, scrollHeight;
    let DndTable = stories.DndTable;
    let initialItems = [
      {id: '1', type: 'file', name: 'Adobe Photoshop'},
      {id: '2', type: 'file', name: 'Adobe XD'}
    ];
    beforeAll(function () {
      scrollHeight = jest
        .spyOn(window.HTMLElement.prototype, 'scrollHeight', 'get')
        .mockImplementation(() => 200);
      clientHeight = jest
        .spyOn(window.HTMLElement.prototype, 'clientHeight', 'get')
        .mockImplementation(function () {
          if (this.getAttribute('role') === 'grid') {
            return 200;
          }

          return 40;
        });
    });

    afterAll(function () {
      clientHeight.mockReset();
      scrollHeight.mockReset();
    });

    it('should render the load more element with the expected attributes', () => {
      let {getAllByRole} = render(<LoadingMoreTable isLoadingMore />);

      let rows = getAllByRole('row');
      expect(rows).toHaveLength(7);
      let loader = rows[6];
      expect(loader).not.toHaveAttribute('aria-level');

      let cell = within(loader).getByRole('rowheader');
      expect(cell).toHaveAttribute('colspan', '3');

      let spinner = within(cell).getByRole('progressbar');
      expect(spinner).toHaveAttribute('aria-label', 'loading');

      let sentinel = rows[5];
      expect(sentinel).toHaveAttribute('inert');
    });

    it('should still render the sentinel, but not render the spinner if it isnt loading', () => {
      let {getAllByRole, queryByRole} = render(<LoadingMoreTable />);

      let rows = getAllByRole('row');
      expect(rows).toHaveLength(6);

      let sentinel = rows[5];
      expect(sentinel).toHaveAttribute('inert');

      let spinner = queryByRole('progressbar');
      expect(spinner).toBeFalsy();
    });

    it('should not focus the load more row when using ArrowDown', async () => {
      let {getAllByRole} = render(<LoadingMoreTable isLoadingMore />);

      let rows = getAllByRole('row');
      let loader = rows[6];
      let spinner = within(loader).getByRole('progressbar');
      expect(spinner).toHaveAttribute('aria-label', 'loading');

      await user.tab();
      expect(document.activeElement).toBe(rows[1]);
      await user.keyboard('{ArrowDown}');
      await user.keyboard('{ArrowDown}');
      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toBe(rows[4]);

      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toBe(rows[4]);

      // Check that it didn't shift the focusedkey to the loader key even if DOM focus didn't shift to the loader
      await user.keyboard('{ArrowUp}');
      expect(document.activeElement).toBe(rows[3]);
    });

    it('should not focus the load more row when using End', async () => {
      let {getAllByRole} = render(<LoadingMoreTable isLoadingMore />);

      let rows = getAllByRole('row');
      let loader = rows[6];
      let spinner = within(loader).getByRole('progressbar');
      expect(spinner).toHaveAttribute('aria-label', 'loading');

      await user.tab();
      expect(document.activeElement).toBe(rows[1]);
      await user.keyboard('{End}');
      expect(document.activeElement).toBe(rows[4]);

      // Check that it didn't shift the focusedkey to the loader key even if DOM focus didn't shift to the loader
      await user.keyboard('{ArrowUp}');
      expect(document.activeElement).toBe(rows[3]);
    });

    it('should not focus the load more row when using PageDown', async () => {
      let {getAllByRole} = render(<LoadingMoreTable isLoadingMore />);

      let rows = getAllByRole('row');
      let loader = rows[6];
      let spinner = within(loader).getByRole('progressbar');
      expect(spinner).toHaveAttribute('aria-label', 'loading');

      await user.tab();
      expect(document.activeElement).toBe(rows[1]);
      await user.keyboard('{PageDown}');
      expect(document.activeElement).toBe(rows[4]);

      // Check that it didn't shift the focusedkey to the loader key even if DOM focus didn't shift to the loader
      await user.keyboard('{ArrowUp}');
      expect(document.activeElement).toBe(rows[3]);

      // Check that the same when cell is focused
      await user.keyboard('{ArrowRight}');
      expect(document.activeElement).toBe(within(rows[3]).getByRole('rowheader'));
      await user.keyboard('{ArrowUp}');
      expect(document.activeElement).toBe(within(rows[2]).getByRole('rowheader'));
      await user.keyboard('{PageDown}');
      expect(document.activeElement).toBe(within(rows[4]).getByRole('rowheader'));
    });

    it('should disable the select all checkbox and column focusablity when the table is empty and loading', async () => {
      let {getByRole, getAllByRole} = render(<EmptyLoadingTable isLoading />);

      let table = getByRole('grid');
      await user.tab();
      expect(document.activeElement).toBe(table);
      let column = getAllByRole('columnheader')[0];
      expect(within(column).getByRole('checkbox', {hidden: true})).toBeDisabled();
    });

    it('should not render no results state and the loader at the same time', () => {
      let {getAllByRole, rerender} = render(<EmptyLoadingTable isLoading />);

      let rows = getAllByRole('row');
      let loader = rows[1];
      let body = getAllByRole('rowgroup')[1];

      expect(rows).toHaveLength(2);
      expect(body).toHaveAttribute('data-empty', 'true');
      let spinner = within(loader).getByRole('progressbar');
      expect(spinner).toHaveAttribute('aria-label', 'loading');

      rerender(<EmptyLoadingTable />);

      rows = getAllByRole('row');
      expect(rows).toHaveLength(2);
      expect(body).toHaveAttribute('data-empty', 'true');
      expect(rows[1]).toHaveTextContent('No results');
    });

    it('should not include the loader in the selection when selecting all/deselecting all', async () => {
      let onSelectionChange = jest.fn();
      let {getAllByRole} = render(
        <DndTable
          initialItems={initialItems}
          aria-label="selection table with loader test"
          isLoading
          onSelectionChange={onSelectionChange}
        />
      );

      let rows = getAllByRole('row');
      expect(rows).toHaveLength(5);
      let loader = rows[4];
      let spinner = within(loader).getByRole('progressbar');
      expect(spinner).toHaveAttribute('aria-label', 'loading');

      let selectAll = getAllByRole('checkbox')[0];
      expect(selectAll).toHaveAttribute('aria-label', 'Select All');

      await user.click(selectAll);
      expect(onSelectionChange).toHaveBeenLastCalledWith('all');

      let checkbox = getAllByRole('checkbox')[2];
      await user.click(checkbox);
      expect(new Set(onSelectionChange.mock.calls[1][0])).toEqual(new Set(['1']));
    });

    it('should not crash when dragging over the loader', async () => {
      let {getAllByRole} = render(
        <DndTable
          initialItems={initialItems}
          aria-label="selection table with loader test"
          isLoading
        />
      );

      let rows = getAllByRole('row');
      expect(rows).toHaveLength(5);
      expect(rows[1]).toHaveTextContent('Adobe Photoshop');
      let loader = rows[4];
      let spinner = within(loader).getByRole('progressbar');
      expect(spinner).toHaveAttribute('aria-label', 'loading');

      let dragButton = getAllByRole('button')[0];
      expect(dragButton).toHaveAttribute('aria-label', 'Drag Adobe Photoshop');
      await user.tab();
      await user.keyboard('{Right}');
      expect(document.activeElement).toBe(dragButton);
      await user.keyboard('{Enter}');
      act(() => jest.runAllTimers());
      rows = getAllByRole('row');

      // There should be 4 rows aka the drag indicator rows (1 for before the first row, between the two rows, and after the last row) + the original dragged row
      expect(rows).toHaveLength(4);
      expect(within(rows[0]).getByRole('button')).toHaveAttribute(
        'aria-label',
        'Insert before Adobe Photoshop'
      );

      await user.keyboard('{Escape}');
      act(() => jest.runAllTimers());
      rows = getAllByRole('row');

      let dragCell = within(rows[1]).getAllByRole('rowheader')[0];

      let dataTransfer = new DataTransfer();
      fireEvent.pointerDown(dragCell, {
        pointerType: 'mouse',
        button: 0,
        pointerId: 1,
        clientX: 0,
        clientY: 0
      });
      fireEvent(dragCell, new DragEvent('dragstart', {dataTransfer, clientX: 0, clientY: 0}));
      let dropTarget = rows[2];
      fireEvent.pointerMove(dragCell, {
        pointerType: 'mouse',
        button: 0,
        pointerId: 1,
        clientX: 1,
        clientY: 1
      });
      fireEvent(dragCell, new DragEvent('drag', {dataTransfer, clientX: 1, clientY: 1}));
      fireEvent(dropTarget, new DragEvent('dragover', {dataTransfer, clientX: 1, clientY: 80}));
      fireEvent.pointerUp(dragCell, {
        pointerType: 'mouse',
        button: 0,
        pointerId: 1,
        clientX: 1,
        clientY: 1
      });
      fireEvent(dropTarget, new DragEvent('drop', {dataTransfer, clientX: 1, clientY: 80}));
      fireEvent(dragCell, new DragEvent('dragend', {dataTransfer, clientX: 1, clientY: 1}));
      act(() => jest.runAllTimers());

      rows = getAllByRole('row');
      expect(rows[2]).toHaveTextContent('Adobe Photoshop');
    });
  });

  describe('async loading', function () {
    let onLoadMore = jest.fn();
    let items = [];
    for (let i = 1; i <= 10; i++) {
      items.push({id: i, foo: 'Foo ' + i, bar: 'Bar ' + i});
    }

    function LoadMoreTable({onLoadMore, isLoading, items}) {
      return (
        <ResizableTableContainer data-testid="scrollRegion">
          <Table aria-label="Load more table" selectionMode="multiple">
            <MyTableHeader>
              <Column isRowHeader>Foo</Column>
              <Column>Bar</Column>
            </MyTableHeader>
            <TableBody renderEmptyState={() => 'No results'}>
              <Collection items={items}>
                {item => (
                  <MyRow>
                    <Cell>{item.foo}</Cell>
                    <Cell>{item.bar}</Cell>
                  </MyRow>
                )}
              </Collection>
              <TableLoadMoreItem isLoading={isLoading} onLoadMore={onLoadMore}>
                <div>spinner</div>
              </TableLoadMoreItem>
            </TableBody>
          </Table>
        </ResizableTableContainer>
      );
    }

    afterEach(() => {
      onLoadMore.mockRestore();
    });

    it('should render the loading element when loading', async () => {
      let tree = render(<LoadMoreTable isLoading items={items} />);
      let tableTester = testUtilUser.createTester('Table', {root: tree.getByRole('grid')});
      let rows = tableTester.getRows();
      expect(rows).toHaveLength(12);
      let loaderRow = rows[11];
      expect(loaderRow).toHaveTextContent('spinner');

      let sentinel = within(loaderRow.parentElement).getByTestId('loadMoreSentinel');
      expect(sentinel.closest('[inert]')).toBeTruthy();
    });

    it('should render the sentinel but not the loading indicator when not loading', async () => {
      let tree = render(<LoadMoreTable items={items} />);
      let tableTester = testUtilUser.createTester('Table', {root: tree.getByRole('grid')});
      let rows = tableTester.getRows();
      expect(rows).toHaveLength(11);
      expect(tree.queryByText('spinner')).toBeFalsy();
      expect(tree.getByTestId('loadMoreSentinel')).toBeInTheDocument();
    });

    it('should span the sentinel across every column so it can be observed when scrolled horizontally', async () => {
      let tree = render(<LoadMoreTable items={items} />);
      let sentinel = tree.getByTestId('loadMoreSentinel');
      expect(sentinel.closest('td')).toHaveAttribute('colspan', '3');
      expect(sentinel).toHaveStyle({width: '100%'});
    });

    it('should properly render the renderEmptyState if table is empty', async () => {
      let tree = render(<LoadMoreTable items={[]} />);
      let tableTester = testUtilUser.createTester('Table', {root: tree.getByRole('grid')});
      let rows = tableTester.getRows();
      expect(rows).toHaveLength(2);
      expect(rows[1]).toHaveTextContent('No results');
      expect(tree.queryByText('spinner')).toBeFalsy();
      expect(tree.getByTestId('loadMoreSentinel')).toBeInTheDocument();
      let body = tableTester.getRowGroups()[1];
      expect(body).toHaveAttribute('data-empty', 'true');
      let selectAll = tree.getAllByRole('checkbox')[0];
      expect(selectAll).toBeDisabled();

      // Even if the table is empty, providing isLoading will render the loader
      tree.rerender(<LoadMoreTable items={[]} isLoading />);
      rows = tableTester.getRows();
      expect(rows).toHaveLength(3);
      expect(rows[2]).toHaveTextContent('No results');
      expect(tree.queryByText('spinner')).toBeTruthy();
      expect(tree.getByTestId('loadMoreSentinel')).toBeInTheDocument();
      body = tableTester.getRowGroups()[1];
      expect(body).toHaveAttribute('data-empty', 'true');
      selectAll = tree.getAllByRole('checkbox')[0];
      expect(selectAll).toBeDisabled();
    });

    it('should fire onLoadMore when intersecting with the sentinel', function () {
      let observe = jest.fn();
      let observer = setupIntersectionObserverMock({
        observe
      });

      let tree = render(<LoadMoreTable onLoadMore={onLoadMore} />);
      expect(onLoadMore).toHaveBeenCalledTimes(0);
      let sentinel = tree.getByTestId('loadMoreSentinel');
      expect(observe).toHaveBeenLastCalledWith(sentinel);
      expect(sentinel.nodeName).toBe('DIV');
      expect(sentinel.parentElement.nodeName).toBe('TD');
      expect(sentinel.parentElement.parentElement.nodeName).toBe('TR');

      expect(onLoadMore).toHaveBeenCalledTimes(0);
      act(() => {
        observer.instance.triggerCallback([{isIntersecting: true}]);
      });
      act(() => {
        jest.runAllTimers();
      });

      expect(onLoadMore).toHaveBeenCalledTimes(1);
    });

    it('should only fire loadMore when intersection is detected regardless of loading state', function () {
      let observe = jest.fn();
      let observer = setupIntersectionObserverMock({
        observe
      });

      let tree = render(<LoadMoreTable items={items} onLoadMore={onLoadMore} isLoading />);
      let sentinel = tree.getByTestId('loadMoreSentinel');
      expect(observe).toHaveBeenLastCalledWith(sentinel);
      expect(onLoadMore).toHaveBeenCalledTimes(0);
      observe.mockClear();

      act(() => {
        observer.instance.triggerCallback([{isIntersecting: true}]);
      });
      expect(onLoadMore).toHaveBeenCalledTimes(1);

      tree.rerender(<LoadMoreTable items={items} onLoadMore={onLoadMore} />);
      expect(observe).toHaveBeenLastCalledWith(sentinel);
      expect(onLoadMore).toHaveBeenCalledTimes(1);

      act(() => {
        observer.instance.triggerCallback([{isIntersecting: true}]);
      });
      expect(onLoadMore).toHaveBeenCalledTimes(2);
    });

    it("should automatically fire onLoadMore if there aren't enough items to fill the Table", function () {
      let observer = setupIntersectionObserverMock();
      jest.spyOn(window.HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => 100);
      jest.spyOn(window.HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => 100);

      let tree = render(<LoadMoreTable onLoadMore={onLoadMore} isLoading items={items} />);
      tree.rerender(<LoadMoreTable onLoadMore={onLoadMore} items={items} />);
      act(() => {
        observer.instance.triggerCallback([{isIntersecting: true}]);
      });

      expect(onLoadMore).toHaveBeenCalledTimes(1);
    });

    // TODO: this test doesn't work due to the TableBody not being rendered immediately, hence scrollRef.current is undef when
    // we try to attach it via useEvent
    // This could be remedied perhaps by moving the useLoadOnScroll call to TableBody internally and passing down the scrollRef and other load props via context from body.
    // That would guarentee that the ref for the table body is defined at the time the hook renders. Stashed this change locally, to be discussed.
    it.skip('accepts a user defined scrollRef', function () {
      jest.spyOn(window.HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => 100);
      jest.spyOn(window.HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => 25);
      let LoadMoreTableBodyScroll = ({onLoadMore, isLoading, scrollOffset, items}) => {
        let scrollRef = React.useRef();
        return (
          <Table
            aria-label="Load more table"
            onLoadMore={onLoadMore}
            isLoading={isLoading}
            scrollRef={scrollRef}
            scrollOffset={scrollOffset}>
            <TableHeader>
              <Column isRowHeader>Foo</Column>
              <Column>Bar</Column>
            </TableHeader>
            <TableBody items={items} ref={scrollRef}>
              {item => (
                <Row>
                  <Cell>{item.foo}</Cell>
                  <Cell>{item.bar}</Cell>
                </Row>
              )}
            </TableBody>
          </Table>
        );
      };

      let tree = render(<LoadMoreTableBodyScroll onLoadMore={onLoadMore} />);

      let table = tree.getByRole('grid');
      expect(onLoadMore).toHaveBeenCalledTimes(0);

      table.scrollTop = 76;
      fireEvent.scroll(table);
      act(() => {
        jest.runAllTimers();
      });

      expect(onLoadMore).toHaveBeenCalledTimes(0);

      let scrollView = tree.getAllByRole('rowgroup')[1];
      scrollView.scrollTop = 76;
      fireEvent.scroll(scrollView);
      act(() => {
        jest.runAllTimers();
      });
      expect(onLoadMore).toHaveBeenCalledTimes(1);
    });

    describe('virtualized', () => {
      let items = [];
      for (let i = 1; i <= 50; i++) {
        items.push({id: i, foo: 'Foo ' + i, bar: 'Bar ' + i});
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

      beforeEach(() => {
        act(() => {
          jest.runAllTimers();
        });
      });

      afterAll(function () {
        clientWidth.mockReset();
        clientHeight.mockReset();
      });

      let VirtualizedTableLoad = props => {
        let {items, loadingState, onLoadMore} = props;

        return (
          <Virtualizer layout={TableLayout} layoutOptions={{rowHeight: 25, loaderHeight: 30}}>
            <Table aria-label="Load more table">
              <TableHeader>
                <Column isRowHeader>Foo</Column>
                <Column>Bar</Column>
              </TableHeader>
              <TableBody
                renderEmptyState={() => (loadingState === 'loading' ? 'loading' : 'No results')}>
                <Collection items={items}>
                  {item => (
                    <Row>
                      <Cell>{item.foo}</Cell>
                      <Cell>{item.bar}</Cell>
                    </Row>
                  )}
                </Collection>
                <TableLoadMoreItem
                  isLoading={loadingState === 'loadingMore'}
                  onLoadMore={onLoadMore}>
                  <div>spinner</div>
                </TableLoadMoreItem>
              </TableBody>
            </Table>
          </Virtualizer>
        );
      };

      it('should always render the sentinel even when virtualized', () => {
        let tree = render(<VirtualizedTableLoad loadingState="loadingMore" items={items} />);
        let tableTester = testUtilUser.createTester('Table', {root: tree.getByRole('grid')});
        let rows = tableTester.getRows();
        expect(rows).toHaveLength(7);
        let loaderRow = rows[6];
        expect(loaderRow).toHaveTextContent('spinner');
        expect(loaderRow).not.toHaveAttribute('aria-rowindex');
        let loaderParentStyles = loaderRow.parentElement.style;

        // 50 items * 25px = 1250
        expect(loaderParentStyles.top).toBe('1250px');
        expect(loaderParentStyles.height).toBe('30px');

        let sentinel = within(loaderRow.parentElement).getByTestId('loadMoreSentinel');
        expect(sentinel.closest('[inert]')).toBeTruthy();
      });

      it('should not reserve room for the loader if isLoading is false', () => {
        let tree = render(<VirtualizedTableLoad items={items} />);
        let tableTester = testUtilUser.createTester('Table', {root: tree.getByRole('grid')});
        let rows = tableTester.getRows();
        expect(rows).toHaveLength(6);
        expect(within(tableTester.getTable()).queryByText('spinner')).toBeFalsy();

        let sentinel = within(tableTester.getTable()).getByTestId('loadMoreSentinel');
        let sentinelVirtWrapperStyles = sentinel.closest('[role="presentation"]').style;
        expect(sentinelVirtWrapperStyles.top).toBe('1250px');
        expect(sentinelVirtWrapperStyles.height).toBe('0px');
        expect(sentinel.closest('[inert]')).toBeTruthy();

        tree.rerender(<VirtualizedTableLoad items={[]} />);
        rows = tableTester.getRows();
        expect(rows).toHaveLength(1);
        let emptyStateRow = rows[0];
        expect(emptyStateRow).toHaveTextContent('No results');
        expect(within(tableTester.getTable()).queryByText('spinner')).toBeFalsy();
        sentinel = within(tableTester.getTable()).getByTestId('loadMoreSentinel', {hidden: true});
        sentinelVirtWrapperStyles = sentinel.closest('[role="presentation"]').style;
        expect(sentinelVirtWrapperStyles.top).toBe('0px');
        expect(sentinelVirtWrapperStyles.height).toBe('0px');

        tree.rerender(<VirtualizedTableLoad items={[]} loadingState="loading" />);
        rows = tableTester.getRows();
        expect(rows).toHaveLength(1);
        emptyStateRow = rows[0];
        expect(emptyStateRow).toHaveTextContent('loading');

        sentinel = within(tableTester.getTable()).getByTestId('loadMoreSentinel', {hidden: true});
        sentinelVirtWrapperStyles = sentinel.closest('[role="presentation"]').style;
        expect(sentinelVirtWrapperStyles.top).toBe('0px');
        expect(sentinelVirtWrapperStyles.height).toBe('0px');
      });

      it('should have the correct row indicies after loading more items', async () => {
        let tree = render(<VirtualizedTableLoad items={[]} loadingState="loading" />);
        let tableTester = testUtilUser.createTester('Table', {root: tree.getByRole('grid')});
        let rows = tableTester.getRows();
        expect(rows).toHaveLength(1);

        let loaderRow = rows[0];
        expect(loaderRow).not.toHaveAttribute('aria-rowindex');
        expect(loaderRow).toHaveTextContent('loading');
        expect(loaderRow).not.toHaveAttribute('aria-rowindex');

        tree.rerender(<VirtualizedTableLoad items={items} />);
        rows = tableTester.getRows();
        expect(rows).toHaveLength(6);
        expect(within(tableTester.getTable()).queryByText('spinner')).toBeFalsy();
        for (let [index, row] of rows.entries()) {
          expect(row).toHaveAttribute('aria-rowindex', `${index + 2}`);
        }

        tree.rerender(<VirtualizedTableLoad items={items} loadingState="loadingMore" />);
        rows = tableTester.getRows();
        expect(rows).toHaveLength(7);
        loaderRow = rows[6];
        expect(loaderRow).not.toHaveAttribute('aria-rowindex');
        for (let [index, row] of rows.entries()) {
          if (index === 6) {
            continue;
          } else {
            expect(row).toHaveAttribute('aria-rowindex', `${index + 2}`);
          }
        }
      });
    });
  });

  describe('with pointer events', () => {
    installPointerEvent();

    it('should show checkboxes on long press', async () => {
      let {getAllByRole} = renderTable({
        tableProps: {
          selectionMode: 'multiple',
          selectionBehavior: 'replace',
          onRowAction: () => {}
        }
      });

      for (let row of getAllByRole('row')) {
        let checkbox = within(row).queryByRole('checkbox');
        expect(checkbox).toBeNull();
      }

      let row = getAllByRole('row')[1];
      // Note that long press interactions with rows is strictly touch only for grid rows
      await triggerLongPress({
        element: row,
        advanceTimer: jest.advanceTimersByTime,
        pointerOpts: {pointerType: 'touch'}
      });
      expect(row).toHaveAttribute('aria-selected', 'true');

      for (let row of getAllByRole('row')) {
        let checkbox = within(row).queryByRole('checkbox');
        expect(checkbox).toBeInTheDocument();
      }
    });
  });

  describe('contexts', () => {
    it('should not propagate the checkbox context from selection into other cells', async () => {
      let tree = render(
        <Table aria-label="Files" selectionMode="multiple">
          <MyTableHeader>
            <MyColumn id="name" isRowHeader>
              Name
            </MyColumn>
            <MyColumn>Type</MyColumn>
            <MyColumn>Date Modified</MyColumn>
          </MyTableHeader>
          <TableBody>
            <MyRow id="1" textValue="Games">
              <Cell>Games</Cell>
              <Cell>File folder</Cell>
              <Cell>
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
              </Cell>
            </MyRow>
          </TableBody>
        </Table>
      );
      await user.click(tree.getByRole('button'));
      let checkbox = tree.getByRole('checkbox');
      expect(checkbox).toBeInTheDocument();
    });
  });

  describe('Suspense', () => {
    it('should support React Suspense without transitions', async () => {
      // Only supported in React 19.
      if (!React.use) {
        return;
      }

      // Render must be wrapped in an awaited act because the table suspends.
      let tree = await act(() => render(<TableWithSuspense />));

      let rows = tree.getAllByRole('row');
      expect(rows).toHaveLength(2);
      expect(rows[1]).toHaveTextContent('Loading...');

      await act(async () => jest.runAllTimers());

      rows = tree.getAllByRole('row');
      expect(rows).toHaveLength(3);
      expect(rows[1]).toHaveTextContent('FalconSat');
      expect(rows[2]).toHaveTextContent('DemoSat');

      let button = tree.getByRole('button');
      let promise = act(() => button.click());

      rows = tree.getAllByRole('row');
      expect(rows).toHaveLength(2);
      expect(rows[1]).toHaveTextContent('Loading...');

      // Make react think we've awaited the promise.
      // We can't actually await until after we runAllTimers, which is
      // what resolves the promise above.
      promise.then(() => {});
      // eslint-disable-next-line
      jest.runAllTimers();
      await promise;

      rows = tree.getAllByRole('row');
      expect(rows).toHaveLength(5);
      expect(rows[1]).toHaveTextContent('FalconSat');
      expect(rows[2]).toHaveTextContent('DemoSat');
      expect(rows[3]).toHaveTextContent('Trailblazer');
      expect(rows[4]).toHaveTextContent('RatSat');
    });

    it('should support React Suspense with transitions', async () => {
      // Only supported in React 19.
      if (!React.use) {
        return;
      }

      let tree = await act(() => render(<TableWithSuspense reactTransition />));

      let rows = tree.getAllByRole('row');
      expect(rows).toHaveLength(2);
      expect(rows[1]).toHaveTextContent('Loading...');

      await act(async () => jest.runAllTimers());

      rows = tree.getAllByRole('row');
      expect(rows).toHaveLength(3);
      expect(rows[1]).toHaveTextContent('FalconSat');
      expect(rows[2]).toHaveTextContent('DemoSat');

      let button = tree.getByRole('button');
      expect(button).toHaveTextContent('Load more');

      let promise = act(() => button.click());

      expect(button).toHaveTextContent('Loading');

      rows = tree.getAllByRole('row');
      expect(rows).toHaveLength(3);
      expect(rows[1]).toHaveTextContent('FalconSat');
      expect(rows[2]).toHaveTextContent('DemoSat');

      promise.then(() => {});
      // eslint-disable-next-line
      jest.runAllTimers();
      await promise;

      expect(button).toHaveTextContent('Load more');

      rows = tree.getAllByRole('row');
      expect(rows).toHaveLength(5);
      expect(rows[1]).toHaveTextContent('FalconSat');
      expect(rows[2]).toHaveTextContent('DemoSat');
      expect(rows[3]).toHaveTextContent('Trailblazer');
      expect(rows[4]).toHaveTextContent('RatSat');
    });

    it('should not render excessively in React Suspense with transitions', async () => {
      // Only supported in React 19.
      if (!React.use) {
        return;
      }

      jest.useRealTimers();

      let tree = await act(() => render(<TableWithSuspense reactTransition />));

      await act(() => stories.makePromise([]));

      expect(mockCollectionUpdate).toHaveBeenCalledTimes(2);

      let button = tree.getByRole('button');
      await act(() => button.click());

      expect(mockCollectionUpdate).toHaveBeenCalledTimes(3);
    });
  });

  describe('selectionBehavior="replace"', () => {
    // Required for proper touch detection
    installPointerEvent();

    describe.each(['mouse', 'keyboard', 'touch'])('%s', type => {
      it('should perform selection with single selection', async () => {
        let {getByRole} = renderTable({
          tableProps: {
            selectionMode: 'single',
            selectionBehavior: 'replace',
            onSelectionChange
          }
        });
        let tableTester = testUtilUser.createTester('Table', {
          user,
          root: getByRole('grid'),
          interactionType: type
        });
        let rows = tableTester.getRows();

        for (let row of tableTester.getRows()) {
          let checkbox = within(row).queryByRole('checkbox');
          expect(checkbox).toBeNull();
          expect(row).toHaveAttribute('aria-selected', 'false');
          expect(row).not.toHaveAttribute('data-selected');
          expect(row).toHaveAttribute('data-selection-mode', 'single');
        }

        let row2 = rows[2];
        expect(onSelectionChange).toHaveBeenCalledTimes(0);
        await tableTester.toggleRowSelection({row: row2, selectionBehavior: 'replace'});
        expect(row2).toHaveAttribute('aria-selected', 'true');
        expect(row2).toHaveAttribute('data-selected', 'true');
        if (type === 'keyboard') {
          // Called twice because initial focus will select the first keyboard focused row
          expect(onSelectionChange).toHaveBeenCalledTimes(2);
        } else {
          expect(onSelectionChange).toHaveBeenCalledTimes(1);
        }
        expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(new Set(['3']));
        expect(tableTester.getSelectedRows()).toHaveLength(1);
        expect(tableTester.getSelectedRows()[0]).toBe(row2);

        let row1 = rows[1];
        await tableTester.toggleRowSelection({row: row1, selectionBehavior: 'replace'});
        expect(row1).toHaveAttribute('aria-selected', 'true');
        expect(row1).toHaveAttribute('data-selected', 'true');
        expect(row2).toHaveAttribute('aria-selected', 'false');
        expect(row2).not.toHaveAttribute('data-selected');
        if (type === 'keyboard') {
          expect(onSelectionChange).toHaveBeenCalledTimes(3);
        } else {
          expect(onSelectionChange).toHaveBeenCalledTimes(2);
        }
        expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(new Set(['2']));
        expect(tableTester.getSelectedRows()).toHaveLength(1);
        expect(tableTester.getSelectedRows()[0]).toBe(row1);

        await tableTester.toggleRowSelection({row: row1, selectionBehavior: 'replace'});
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
        expect(tableTester.getSelectedRows()).toHaveLength(0);
      });

      it('should perform toggle selection in highlight mode when using modifier keys', async () => {
        let {getByRole} = renderTable({
          tableProps: {
            selectionMode: 'multiple',
            selectionBehavior: 'replace',
            onSelectionChange
          }
        });
        let tableTester = testUtilUser.createTester('Table', {
          user,
          root: getByRole('grid'),
          interactionType: type
        });
        let rows = tableTester.getRows();

        for (let row of tableTester.getRows()) {
          let checkbox = within(row).queryByRole('checkbox');
          expect(checkbox).toBeNull();
          expect(row).toHaveAttribute('aria-selected', 'false');
          expect(row).not.toHaveAttribute('data-selected');
          expect(row).toHaveAttribute('data-selection-mode', 'multiple');
        }

        let row2 = rows[2];
        await tableTester.toggleRowSelection({row: row2, selectionBehavior: 'replace'});
        expect(row2).toHaveAttribute('aria-selected', 'true');
        expect(row2).toHaveAttribute('data-selected', 'true');
        if (type === 'keyboard') {
          // Called twice because initial focus will select the first keyboard focused row, meaning we have two items selected
          expect(onSelectionChange).toHaveBeenCalledTimes(2);
          expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(new Set(['1', '3']));
          expect(tableTester.getSelectedRows()).toHaveLength(2);
          expect(tableTester.getSelectedRows()[1]).toBe(row2);
        } else {
          expect(onSelectionChange).toHaveBeenCalledTimes(1);
          expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(new Set(['3']));
          expect(tableTester.getSelectedRows()).toHaveLength(1);
          expect(tableTester.getSelectedRows()[0]).toBe(row2);
        }

        let row1 = rows[1];
        await tableTester.toggleRowSelection({row: row1, selectionBehavior: 'replace'});
        expect(row1).toHaveAttribute('aria-selected', 'true');
        expect(row1).toHaveAttribute('data-selected', 'true');
        expect(row2).toHaveAttribute('aria-selected', 'true');
        expect(row2).toHaveAttribute('data-selected', 'true');
        if (type === 'keyboard') {
          expect(onSelectionChange).toHaveBeenCalledTimes(3);
          expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(new Set(['1', '2', '3']));
          expect(tableTester.getSelectedRows()).toHaveLength(3);
          expect(tableTester.getSelectedRows()[1]).toBe(row1);
          expect(tableTester.getSelectedRows()[2]).toBe(row2);
        } else {
          expect(onSelectionChange).toHaveBeenCalledTimes(2);
          expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(new Set(['2', '3']));
          expect(tableTester.getSelectedRows()).toHaveLength(2);
          expect(tableTester.getSelectedRows()[0]).toBe(row1);
          expect(tableTester.getSelectedRows()[1]).toBe(row2);
        }

        // With modifier key, you should be able to deselect on press of the same row
        await tableTester.toggleRowSelection({row: row1, selectionBehavior: 'replace'});
        expect(row1).toHaveAttribute('aria-selected', 'false');
        expect(row1).not.toHaveAttribute('data-selected');
        expect(row2).toHaveAttribute('aria-selected', 'true');
        expect(row2).toHaveAttribute('data-selected', 'true');
        if (type === 'keyboard') {
          expect(onSelectionChange).toHaveBeenCalledTimes(4);
          expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(new Set(['1', '3']));
          expect(tableTester.getSelectedRows()).toHaveLength(2);
          expect(tableTester.getSelectedRows()[1]).toBe(row2);
        } else {
          expect(onSelectionChange).toHaveBeenCalledTimes(3);
          expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(new Set(['3']));
          expect(tableTester.getSelectedRows()).toHaveLength(1);
          expect(tableTester.getSelectedRows()[0]).toBe(row2);
        }
      });

      it('should perform replace selection in highlight mode when not using modifier keys', async () => {
        let {getByRole} = renderTable({
          tableProps: {
            selectionMode: 'multiple',
            selectionBehavior: 'replace',
            onSelectionChange
          }
        });
        let tableTester = testUtilUser.createTester('Table', {
          user,
          root: getByRole('grid'),
          interactionType: type
        });
        let rows = tableTester.getRows();

        for (let row of tableTester.getRows()) {
          let checkbox = within(row).queryByRole('checkbox');
          expect(checkbox).toBeNull();
          expect(row).toHaveAttribute('aria-selected', 'false');
          expect(row).not.toHaveAttribute('data-selected');
          expect(row).toHaveAttribute('data-selection-mode', 'multiple');
        }

        let row2 = rows[2];
        await tableTester.toggleRowSelection({row: row2});
        expect(row2).toHaveAttribute('aria-selected', 'true');
        expect(row2).toHaveAttribute('data-selected', 'true');
        if (type === 'keyboard') {
          // Called multiple times since selection changes on option focus as we arrow down to the target option
          expect(onSelectionChange).toHaveBeenCalledTimes(3);
        } else {
          expect(onSelectionChange).toHaveBeenCalledTimes(1);
        }
        expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(new Set(['3']));
        expect(tableTester.getSelectedRows()).toHaveLength(1);
        expect(tableTester.getSelectedRows()[0]).toBe(row2);

        let row1 = rows[1];
        await tableTester.toggleRowSelection({row: row1});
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
          expect(new Set(onSelectionChange.mock.calls.at(-1)[0])).toEqual(new Set(['2']));
          expect(tableTester.getSelectedRows()).toHaveLength(1);
          expect(tableTester.getSelectedRows()[0]).toBe(row1);

          // pressing without modifier keys won't deselect the row
          await tableTester.toggleRowSelection({row: row1});
          expect(row1).toHaveAttribute('aria-selected', 'true');
          expect(row1).toHaveAttribute('data-selected', 'true');
          if (type === 'keyboard') {
            expect(onSelectionChange).toHaveBeenCalledTimes(4);
          } else {
            expect(onSelectionChange).toHaveBeenCalledTimes(2);
          }
          expect(tableTester.getSelectedRows()).toHaveLength(1);
        } else {
          // touch always behaves as toggle
          expect(row1).toHaveAttribute('aria-selected', 'true');
          expect(row1).toHaveAttribute('data-selected', 'true');
          expect(row2).toHaveAttribute('aria-selected', 'true');
          expect(row2).toHaveAttribute('data-selected', 'true');
          expect(onSelectionChange).toHaveBeenCalledTimes(2);
          expect(new Set(onSelectionChange.mock.calls[1][0])).toEqual(new Set(['2', '3']));
          expect(tableTester.getSelectedRows()).toHaveLength(2);
          expect(tableTester.getSelectedRows()[0]).toBe(row1);

          await tableTester.toggleRowSelection({row: row1});
          expect(row1).toHaveAttribute('aria-selected', 'false');
          expect(row1).not.toHaveAttribute('data-selected');
          expect(onSelectionChange).toHaveBeenCalledTimes(3);
          expect(new Set(onSelectionChange.mock.calls[2][0])).toEqual(new Set(['3']));
          expect(tableTester.getSelectedRows()).toHaveLength(1);
          expect(tableTester.getSelectedRows()[0]).toBe(row2);
        }
      });
    });
  });

  describe('shouldSelectOnPressUp', () => {
    it('should select an item on pressing down when shouldSelectOnPressUp is not provided', async () => {
      let onSelectionChange = jest.fn();
      let {getAllByRole} = renderTable({tableProps: {selectionMode: 'single', onSelectionChange}});
      let items = getAllByRole('row');

      await user.pointer({target: items[1], keys: '[MouseLeft>]'});
      expect(onSelectionChange).toHaveBeenCalledTimes(1);

      await user.pointer({target: items[1], keys: '[/MouseLeft]'});
      expect(onSelectionChange).toHaveBeenCalledTimes(1);
    });

    it('should select an item on pressing down when shouldSelectOnPressUp is false', async () => {
      let onSelectionChange = jest.fn();
      let {getAllByRole} = renderTable({
        tableProps: {selectionMode: 'single', onSelectionChange, shouldSelectOnPressUp: false}
      });
      let items = getAllByRole('row');

      await user.pointer({target: items[1], keys: '[MouseLeft>]'});
      expect(onSelectionChange).toHaveBeenCalledTimes(1);

      await user.pointer({target: items[1], keys: '[/MouseLeft]'});
      expect(onSelectionChange).toHaveBeenCalledTimes(1);
    });

    it('should select an item on pressing up when shouldSelectOnPressUp is true', async () => {
      let onSelectionChange = jest.fn();
      let {getAllByRole} = renderTable({
        tableProps: {selectionMode: 'single', onSelectionChange, shouldSelectOnPressUp: true}
      });
      let items = getAllByRole('row');

      await user.pointer({target: items[1], keys: '[MouseLeft>]'});
      expect(onSelectionChange).toHaveBeenCalledTimes(0);

      await user.pointer({target: items[1], keys: '[/MouseLeft]'});
      expect(onSelectionChange).toHaveBeenCalledTimes(1);
    });
  });

  it('supports removing a column and adding it back static', async () => {
    let {getByRole} = render(<HidingColumnsExample />);
    let button = getByRole('button');
    expect(button).toHaveTextContent('Hide Columns');

    await user.click(button);
    expect(button).toHaveTextContent('Show Columns');

    await user.click(button);
    expect(button).toHaveTextContent('Hide Columns');
  });

  it('supports removing a column and adding it back dynamic', async () => {
    let {getByRole} = render(<HidingColumnsExample dynamic />);
    let button = getByRole('button');
    expect(button).toHaveTextContent('Hide Columns');

    await user.click(button);
    expect(button).toHaveTextContent('Show Columns');

    await user.click(button);
    expect(button).toHaveTextContent('Hide Columns');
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
        let {getByRole} = renderTable({
          rowProps: {onAction, onPressStart, onPressEnd, onPress, onClick}
        });
        let tableTester = testUtilUser.createTester('Table', {root: getByRole('grid')});
        await tableTester.triggerRowAction({row: 1, interactionType});

        expect(onAction).toHaveBeenCalledTimes(1);
        expect(onPressStart).toHaveBeenCalledTimes(1);
        expect(onPressEnd).toHaveBeenCalledTimes(1);
        expect(onPress).toHaveBeenCalledTimes(1);
        expect(onClick).toHaveBeenCalledTimes(1);
      }
    );
  });

  it('should support table footer', async () => {
    const invoices = [
      {title: 'Website Design', status: 'Paid', paymentMethod: 'Credit Card', price: '$1,200'},
      {title: 'Logo Creation', status: 'Pending', paymentMethod: 'PayPal', price: '$350'},
      {title: 'SEO Optimization', status: 'Overdue', paymentMethod: 'Bank Transfer', price: '$800'},
      {title: 'Social Media Setup', status: 'Paid', paymentMethod: 'Debit Card', price: '$450'},
      {title: 'Content Writing', status: 'Pending', paymentMethod: 'Credit Card', price: '$600'},
      {title: 'App Development', status: 'Paid', paymentMethod: 'Wire Transfer', price: '$5,000'},
      {title: 'Maintenance Plan', status: 'Overdue', paymentMethod: 'PayPal', price: '$200'}
    ];

    let {container: root} = render(
      <Table aria-label="Files" selectionMode="multiple">
        <TableHeader style={{background: 'light-dark(#ccc, #333)', fontWeight: 'bold'}}>
          <Column isRowHeader>Title</Column>
          <Column>Status</Column>
          <Column>Payment Method</Column>
          <Column>Price</Column>
        </TableHeader>
        <TableBody items={invoices}>
          {item => (
            <Row id={item.title}>
              <Cell>{item.title}</Cell>
              <Cell>{item.status}</Cell>
              <Cell>{item.paymentMethod}</Cell>
              <Cell>{item.price}</Cell>
            </Row>
          )}
        </TableBody>
        <TableFooter style={{background: 'light-dark(#ccc, #333)', fontWeight: 'bold'}}>
          <Row>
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
          </Row>
        </TableFooter>
      </Table>
    );

    let tableTester = testUtilUser.createTester('Table', {root});

    let groups = tableTester.getRowGroups();
    expect(groups).toHaveLength(3);
    expect(groups[0].tagName).toBe('THEAD');
    expect(groups[1].tagName).toBe('TBODY');
    expect(groups[2].tagName).toBe('TFOOT');
    expect(tableTester.getRows()).toHaveLength(8);

    await user.tab();
    for (let row of tableTester.getRows()) {
      expect(document.activeElement).toBe(row);
      await user.keyboard('{ArrowDown}');
    }

    for (let row of tableTester.getRows().toReversed().slice(1)) {
      await user.keyboard('{ArrowUp}');
      expect(document.activeElement).toBe(row);
    }
  });

  it('should support table footer with virtualizer', async () => {
    const invoices = [
      {title: 'Website Design', status: 'Paid', paymentMethod: 'Credit Card', price: '$1,200'},
      {title: 'Logo Creation', status: 'Pending', paymentMethod: 'PayPal', price: '$350'},
      {title: 'SEO Optimization', status: 'Overdue', paymentMethod: 'Bank Transfer', price: '$800'},
      {title: 'Social Media Setup', status: 'Paid', paymentMethod: 'Debit Card', price: '$450'},
      {title: 'Content Writing', status: 'Pending', paymentMethod: 'Credit Card', price: '$600'},
      {title: 'App Development', status: 'Paid', paymentMethod: 'Wire Transfer', price: '$5,000'},
      {title: 'Maintenance Plan', status: 'Overdue', paymentMethod: 'PayPal', price: '$200'}
    ];

    let clientWidth = jest
      .spyOn(window.HTMLElement.prototype, 'clientWidth', 'get')
      .mockImplementation(() => 1000);
    let clientHeight = jest
      .spyOn(window.HTMLElement.prototype, 'clientHeight', 'get')
      .mockImplementation(() => 1000);

    let {container: root} = render(
      <Virtualizer layout={TableLayout}>
        <Table aria-label="Files" selectionMode="multiple">
          <TableHeader style={{background: 'light-dark(#ccc, #333)', fontWeight: 'bold'}}>
            <Column isRowHeader>Title</Column>
            <Column>Status</Column>
            <Column>Payment Method</Column>
            <Column>Price</Column>
          </TableHeader>
          <TableBody items={invoices}>
            {item => (
              <Row id={item.title}>
                <Cell>{item.title}</Cell>
                <Cell>{item.status}</Cell>
                <Cell>{item.paymentMethod}</Cell>
                <Cell>{item.price}</Cell>
              </Row>
            )}
          </TableBody>
          <TableFooter style={{background: 'light-dark(#ccc, #333)', fontWeight: 'bold'}}>
            <Row>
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
            </Row>
          </TableFooter>
        </Table>
      </Virtualizer>
    );

    let tableTester = testUtilUser.createTester('Table', {root});

    let groups = tableTester.getRowGroups();
    expect(groups).toHaveLength(3);
    expect(tableTester.getRows()).toHaveLength(8);

    await user.tab();
    for (let row of tableTester.getRows()) {
      expect(document.activeElement).toBe(row);
      await user.keyboard('{ArrowDown}');
    }

    for (let row of tableTester.getRows().toReversed().slice(1)) {
      await user.keyboard('{ArrowUp}');
      expect(document.activeElement).toBe(row);
    }

    clientWidth.mockRestore();
    clientHeight.mockRestore();
  });

  it('should support multiple table bodies', async () => {
    let sections = ['Overdue', 'Pending', 'Paid'];
    let invoices = [
      {title: 'Website Design', status: 'Paid', paymentMethod: 'Credit Card', price: '$1,200'},
      {title: 'Logo Creation', status: 'Pending', paymentMethod: 'PayPal', price: '$350'},
      {title: 'SEO Optimization', status: 'Overdue', paymentMethod: 'Bank Transfer', price: '$800'},
      {title: 'Social Media Setup', status: 'Paid', paymentMethod: 'Debit Card', price: '$450'},
      {title: 'Content Writing', status: 'Pending', paymentMethod: 'Credit Card', price: '$600'},
      {title: 'App Development', status: 'Paid', paymentMethod: 'Wire Transfer', price: '$5,000'},
      {title: 'Maintenance Plan', status: 'Overdue', paymentMethod: 'PayPal', price: '$200'}
    ];

    let {container: root} = render(
      <Table aria-label="Files" selectionMode="multiple">
        <TableHeader>
          <Column isRowHeader>Title</Column>
          <Column>Payment Method</Column>
          <Column>Price</Column>
        </TableHeader>
        {sections.map(section => (
          <TableBody key={section}>
            <Row>
              <Cell colSpan={3}>{section}</Cell>
            </Row>
            <Collection items={invoices.filter(invoice => invoice.status === section)}>
              {item => (
                <Row id={item.title}>
                  <Cell>{item.title}</Cell>
                  <Cell>{item.paymentMethod}</Cell>
                  <Cell>{item.price}</Cell>
                </Row>
              )}
            </Collection>
          </TableBody>
        ))}
        <TableFooter>
          <Row>
            <Cell colSpan={2}>Total</Cell>
            <Cell>Blah</Cell>
          </Row>
        </TableFooter>
      </Table>
    );

    let tableTester = testUtilUser.createTester('Table', {root});

    let groups = tableTester.getRowGroups();
    expect(groups).toHaveLength(5);
    expect(groups[0].tagName).toBe('THEAD');
    expect(groups[1].tagName).toBe('TBODY');
    expect(groups[2].tagName).toBe('TBODY');
    expect(groups[3].tagName).toBe('TBODY');
    expect(tableTester.getRows()).toHaveLength(11);

    expect(tableTester.getRows({element: groups[1]})).toHaveLength(3);
    expect(tableTester.getRows({element: groups[2]})).toHaveLength(3);
    expect(tableTester.getRows({element: groups[3]})).toHaveLength(4);

    await user.tab();
    for (let row of tableTester.getRows()) {
      expect(document.activeElement).toBe(row);
      await user.keyboard('{ArrowDown}');
    }

    for (let row of tableTester.getRows().toReversed().slice(1)) {
      await user.keyboard('{ArrowUp}');
      expect(document.activeElement).toBe(row);
    }

    expect(tableTester.getFooterRows()).toHaveLength(1);
    expect(tableTester.getFooterRows()[0]).toHaveTextContent('Blah');
  });

  describe("keyboardNavigationBehavior='tab' and textfields in row", () => {
    it('Tab from a focused cell moves focus to the first tabbable child', async () => {
      let {getByRole} = render(<TabModeTable />);
      let tableTester = testUtilUser.createTester('Table', {
        root: getByRole('grid', {name: 'Tab mode table'})
      });
      let row = tableTester.getRows()[0];
      let cells = tableTester.getCells({element: row});
      await user.tab();
      await user.keyboard('{ArrowLeft}');
      expect(document.activeElement).toBe(cells[cells.length - 1]);
      await user.tab();
      expect(document.activeElement).toBe(getByRole('textbox', {name: 'Games notes'}));
    });

    it('Tab from a cell with no tabbable children or from the last child in a cell exits the table', async () => {
      let {getAllByRole, getByRole} = render(
        <div>
          <button>Before</button>
          <TabModeTable />
          <button>After</button>
        </div>
      );
      let tableTester = testUtilUser.createTester('Table', {
        root: getByRole('grid', {name: 'Tab mode table'})
      });
      let rowheader = tableTester.getRowHeaders()[0];
      let row = tableTester.getRows()[0];
      let cells = tableTester.getCells({element: row});
      await user.tab();
      await user.tab();
      await user.keyboard('{ArrowRight}');
      expect(document.activeElement).toBe(rowheader);
      await user.tab();
      let buttons = getAllByRole('button');
      expect(document.activeElement).toBe(buttons[2]);

      await user.tab({shift: true});
      await user.keyboard('{ArrowLeft}');
      await user.keyboard('{ArrowLeft}');
      expect(document.activeElement).toBe(cells[cells.length - 1]);
      await user.tab();
      expect(document.activeElement).toBe(getByRole('textbox', {name: 'Games notes'}));
      await user.tab();
      expect(document.activeElement).toBe(getByRole('button', {name: 'Button next to input'}));
      await user.tab();
      expect(document.activeElement).toBe(buttons[2]);
    });

    it('Shift+Tab from a child returns focus to the cell', async () => {
      let {getByRole} = render(<TabModeTable />);
      let tableTester = testUtilUser.createTester('Table', {
        root: getByRole('grid', {name: 'Tab mode table'})
      });
      let row = tableTester.getRows()[0];
      let cells = tableTester.getCells({element: row});
      await user.tab();
      await user.keyboard('{ArrowLeft}');
      expect(document.activeElement).toBe(cells[cells.length - 1]);
      await user.tab();
      expect(document.activeElement).toBe(getByRole('textbox', {name: 'Games notes'}));
      await user.tab({shift: true});
      expect(document.activeElement).toBe(cells[cells.length - 1]);
    });

    it('should not navigate to next cell when arrow keys are pressed while a text input child has focus', async () => {
      let {getByRole} = render(<TabModeTable />);
      let tableTester = testUtilUser.createTester('Table', {
        root: getByRole('grid', {name: 'Tab mode table'})
      });
      let row = tableTester.getRows()[0];
      let cells = tableTester.getCells({element: row});

      await user.tab();
      await user.keyboard('{ArrowLeft}');
      expect(document.activeElement).toBe(cells[cells.length - 1]);
      await user.tab();
      let input = getByRole('textbox', {name: 'Games notes'});
      expect(document.activeElement).toBe(input);

      await user.keyboard('{ArrowDown}');
      expect(document.activeElement).toBe(input);
      await user.keyboard('{ArrowUp}');
      expect(document.activeElement).toBe(input);
      await user.keyboard('{ArrowRight}');
      expect(document.activeElement).toBe(input);
      await user.keyboard('{ArrowLeft}');
      expect(document.activeElement).toBe(input);
    });

    it('should not trigger typeahead when typing in a text input child', async () => {
      let {getByRole} = render(<TabModeTable />);
      let tableTester = testUtilUser.createTester('Table', {
        root: getByRole('grid', {name: 'Tab mode table'})
      });
      let row = tableTester.getRows()[0];
      let cells = tableTester.getCells({element: row});

      await user.tab();
      await user.keyboard('{ArrowLeft}');
      expect(document.activeElement).toBe(cells[cells.length - 1]);
      await user.tab();

      let input = getByRole('textbox', {name: 'Games notes'});
      expect(document.activeElement).toBe(input);
      await user.type(input, 'Games');
      expect(input).toHaveValue('Games');
      expect(document.activeElement).toBe(input);
    });

    it('should not trigger selection when pressing Space or Enter in a text input child', async () => {
      let {getByRole} = render(
        <TabModeTable selectionMode="multiple" onSelectionChange={onSelectionChange} />
      );
      let tableTester = testUtilUser.createTester('Table', {
        root: getByRole('grid', {name: 'Tab mode table'})
      });
      let row = tableTester.getRows()[0];
      let cells = tableTester.getCells({element: row});

      await user.tab();
      await user.keyboard('{ArrowLeft}');
      expect(document.activeElement).toBe(cells[cells.length - 1]);
      await user.tab();
      let input = getByRole('textbox', {name: 'Games notes'});
      expect(document.activeElement).toBe(input);

      await user.keyboard(' ');
      expect(input).toHaveValue(' ');
      expect(onSelectionChange).not.toHaveBeenCalled();

      await user.keyboard('{Enter}');
      expect(onSelectionChange).not.toHaveBeenCalled();
    });

    it('should not trigger selection when clicking on a tabbable child element', async () => {
      let {getByRole} = render(
        <TabModeTable selectionMode="multiple" onSelectionChange={onSelectionChange} />
      );
      let input = getByRole('textbox', {name: 'Games notes'});

      await user.click(input);
      expect(document.activeElement).toBe(input);
      expect(onSelectionChange).not.toHaveBeenCalled();
    });

    it('should not trigger row selection when clicking a TagGroup tag nested inside a cell', async () => {
      let {getByRole} = render(
        <TabModeTable selectionMode="multiple" onSelectionChange={onSelectionChange} />
      );

      // click on actual grid cell since that mimics what would happen in browser
      // note that grid cell is not tabbable nor has the data-collection/etc attributes since those
      // are on a wrapping div
      let tagGrid = getByRole('grid', {name: 'Games tags'});
      let tagInnerCell = within(tagGrid).getAllByRole('gridcell')[0];

      await user.click(tagInnerCell);
      expect(onSelectionChange).not.toHaveBeenCalled();
    });

    it('should still trigger selection when clicking on a row with no tabbable children ', async () => {
      let {getByRole} = render(
        <TabModeTable selectionMode="multiple" onSelectionChange={onSelectionChange} />
      );
      let tableTester = testUtilUser.createTester('Table', {
        root: getByRole('grid', {name: 'Tab mode table'})
      });
      let row = tableTester.getRows()[0];

      await user.click(row);
      expect(onSelectionChange).toHaveBeenCalledTimes(1);
      expect(new Set(onSelectionChange.mock.calls[0][0])).toEqual(new Set(['1']));
    });

    describe("focusMode='child'", () => {
      it('arrow navigating to a focusMode="child" cell focuses the child directly', async () => {
        let {getByRole} = render(<TabModeTable actionCellProps={{focusMode: 'child'}} />);
        await user.tab();
        // ArrowLeft navigation uses childFocusStrategy='last', so focuses the last child (button)
        await user.keyboard('{ArrowLeft}');
        expect(document.activeElement).toBe(getByRole('button', {name: 'Button next to input'}));
      });

      it('allowsArrowNavigation allows arrow key row navigation when focused on child', async () => {
        let {getByRole} = render(
          <TabModeTable actionCellProps={{focusMode: 'child', allowsArrowNavigation: true}} />
        );
        await user.tab();
        await user.keyboard('{ArrowLeft}');
        expect(document.activeElement).toBe(getByRole('button', {name: 'Button next to input'}));
        await user.keyboard('{ArrowDown}');
        expect(document.activeElement).toBe(getByRole('textbox', {name: 'Program Files notes'}));
      });

      it('Shift+Tab from a focusMode="child" child skips the cell and does not return to it', async () => {
        let {getByRole} = render(<TabModeTable actionCellProps={{focusMode: 'child'}} />);
        let button = getByRole('button', {name: 'Button next to input'});
        let input = getByRole('textbox', {name: 'Games notes'});

        await user.tab();
        await user.keyboard('{ArrowLeft}');
        act(() => jest.runAllTimers());
        expect(document.activeElement).toBe(button);

        await user.tab({shift: true});
        expect(document.activeElement).toBe(input);

        await user.tab({shift: true});
        expect(document.activeElement).toBe(document.body);
      });
    });
  });

  describe('cells with focusable children in arrow navigation mode', () => {
    it('default focusMode: ArrowRight crosses from last child to first child of next cell, ArrowLeft reverses', async () => {
      let {getByRole} = render(<ArrowModeTable />);
      await user.tab();
      // Tab → row, ArrowRight×2 → col2 first child (col1 is text-only, focuses cell then crosses)
      await user.keyboard('{ArrowRight}');
      await user.keyboard('{ArrowRight}');
      expect(document.activeElement).toBe(getByRole('button', {name: 'R1C2 first'}));
      await user.keyboard('{ArrowRight}');
      expect(document.activeElement).toBe(getByRole('button', {name: 'R1C2 last'}));
      // ArrowRight from last child crosses into first child of next cell
      await user.keyboard('{ArrowRight}');
      expect(document.activeElement).toBe(getByRole('button', {name: 'R1C3 first'}));
      // ArrowLeft from first child crosses back to last child of previous cell
      await user.keyboard('{ArrowLeft}');
      expect(document.activeElement).toBe(getByRole('button', {name: 'R1C2 last'}));
    });

    describe("focusMode='cell'", () => {
      it('arrow navigation with focusMode="cell": cell element stays focused on navigate, arrows enter/exit children within cell', async () => {
        // walker.previousNode() from first child returns cell root → stays on same cell
        // (contrast with default focusMode="child" which crosses to prev cell's last child)
        let {getByRole, getAllByRole} = render(<ArrowModeTable cellProps={{focusMode: 'cell'}} />);
        let rows = getAllByRole('row');
        let col2Cell = within(rows[1]).getAllByRole('gridcell')[0];
        let col3Cell = within(rows[1]).getAllByRole('gridcell')[1];

        await user.tab();
        // ArrowRight×2: row → col1 (text-only, focuses cell) → col2Cell (focusMode='cell' stays on cell element)
        await user.keyboard('{ArrowRight}');
        await user.keyboard('{ArrowRight}');
        expect(document.activeElement).toBe(col2Cell);

        // ArrowRight from cell element enters first child
        await user.keyboard('{ArrowRight}');
        expect(document.activeElement).toBe(getByRole('button', {name: 'R1C2 first'}));

        // ArrowRight within cell advances to next child
        await user.keyboard('{ArrowRight}');
        expect(document.activeElement).toBe(getByRole('button', {name: 'R1C2 last'}));

        // ArrowLeft within cell retreats to previous child
        await user.keyboard('{ArrowLeft}');
        expect(document.activeElement).toBe(getByRole('button', {name: 'R1C2 first'}));

        // ArrowLeft from first child returns to same cell element (not previous cell's last child)
        await user.keyboard('{ArrowLeft}');
        expect(document.activeElement).toBe(col2Cell);

        // Navigate forward to reach col3: col2Cell → first → last → col3Cell
        await user.keyboard('{ArrowRight}');
        await user.keyboard('{ArrowRight}');
        // ArrowRight from last child of col2 enters next cell element (not its first child)
        await user.keyboard('{ArrowRight}');
        expect(document.activeElement).toBe(col3Cell);

        // ArrowRight from col3Cell enters its first child
        await user.keyboard('{ArrowRight}');
        expect(document.activeElement).toBe(getByRole('button', {name: 'R1C3 first'}));

        // ArrowLeft from first child of col3 returns to col3Cell (same cell, not col2)
        await user.keyboard('{ArrowLeft}');
        expect(document.activeElement).toBe(col3Cell);

        // ArrowLeft from cell element moves to previous cell element
        await user.keyboard('{ArrowLeft}');
        expect(document.activeElement).toBe(col2Cell);
      });
    });
  });
});

function HidingColumnsExample({dynamic = false}) {
  const [hideColumns, setHideColumns] = React.useState(false);

  const label = hideColumns ? 'Show Columns' : 'Hide Columns';

  return (
    <>
      {dynamic ? (
        <StockTableExampleDynamic hideColumns={hideColumns} />
      ) : (
        <StockTableExampleStatic hideColumns={hideColumns} />
      )}
      <button onClick={() => setHideColumns(prev => !prev)}>{label}</button>
    </>
  );
}

function StockTableExampleDynamic({hideColumns}) {
  return (
    <div>
      <ResizableTableContainer>
        <Table aria-label="Stocks" selectionMode="multiple" selectionBehavior="replace">
          <TableHeader>
            <Column id="symbol">Symbol</Column>
            <Column id="name" isRowHeader>
              Name
            </Column>
            {!hideColumns && <Column id="marketCap">Market Cap</Column>}
            {!hideColumns && <Column id="sector">Sector</Column>}
            <Column id="industry">Industry</Column>
          </TableHeader>
          <TableBody items={stocks} dependencies={[hideColumns]}>
            {item => (
              <Row id={item.symbol}>
                <Cell>
                  <span>${item.symbol}</span>
                </Cell>
                <Cell>{item.name}</Cell>
                {!hideColumns && <Cell>{item.marketCap}</Cell>}
                {!hideColumns && <Cell>{item.sector}</Cell>}
                <Cell>{item.industry}</Cell>
              </Row>
            )}
          </TableBody>
        </Table>
      </ResizableTableContainer>
    </div>
  );
}

function StockTableExampleStatic({hideColumns}) {
  return (
    <div>
      <ResizableTableContainer>
        <Table aria-label="Stocks" selectionMode="multiple" selectionBehavior="replace">
          <TableHeader>
            <Column id="symbol">Symbol</Column>
            <Column id="name" isRowHeader>
              Name
            </Column>
            {!hideColumns && <Column id="marketCap">Market Cap</Column>}
            {!hideColumns && <Column id="sector">Sector</Column>}
            <Column id="industry">Industry</Column>
          </TableHeader>
          <TableBody>
            {stocks.map(item => (
              <Row id={item.symbol} key={item.symbol}>
                <Cell>
                  <span>${item.symbol}</span>
                </Cell>
                <Cell>{item.name}</Cell>
                {!hideColumns && <Cell>{item.marketCap}</Cell>}
                {!hideColumns && <Cell>{item.sector}</Cell>}
                <Cell>{item.industry}</Cell>
              </Row>
            ))}
          </TableBody>
        </Table>
      </ResizableTableContainer>
    </div>
  );
}

const stocks = [
  {
    id: 1,
    symbol: 'PAACR',
    name: 'Pacific Special Acquisition Corp.',
    sector: 'Finance',
    marketCap: 'n/a',
    industry: 'Business Services'
  },
  {
    id: 2,
    symbol: 'PAACR-DEDUPE',
    name: 'Pacific Special Acquisition Corp.',
    sector: 'Finance',
    marketCap: 'n/a',
    industry: 'Business Services'
  }
];
