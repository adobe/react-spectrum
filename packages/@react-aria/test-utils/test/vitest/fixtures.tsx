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

import {
  Button,
  Cell,
  Checkbox,
  CheckboxGroup,
  Column,
  ComboBox,
  Dialog,
  DialogTrigger,
  GridList,
  GridListItem,
  Header,
  Heading,
  Input,
  Label,
  ListBox,
  ListBoxItem,
  ListBoxSection,
  Menu,
  MenuItem,
  MenuTrigger,
  Modal,
  Popover,
  Radio,
  RadioGroup,
  Row,
  Select,
  SelectValue,
  SortDescriptor,
  SubmenuTrigger,
  Tab,
  Table,
  TableBody,
  TableFooter,
  TableHeader,
  TabList,
  TabPanel,
  Tabs,
  Text,
  Tree,
  TreeItem,
  TreeItemContent
} from 'react-aria-components';
import React, {useState} from 'react';

export function TestComboBox({
  menuTrigger = 'input',
  onSelectionChange
}: {
  menuTrigger?: 'input' | 'focus' | 'manual';
  onSelectionChange?: (key: any) => void;
}) {
  return (
    <ComboBox menuTrigger={menuTrigger} onSelectionChange={onSelectionChange}>
      <Label>Favorite Animal</Label>
      <Input />
      <Button>▼</Button>
      <Popover>
        <ListBox>
          <ListBoxItem id="cat">Cat</ListBoxItem>
          <ListBoxItem id="dog">Dog</ListBoxItem>
          <ListBoxItem id="kangaroo">Kangaroo</ListBoxItem>
        </ListBox>
      </Popover>
    </ComboBox>
  );
}

export function TestSelect({
  selectionMode = 'single',
  onSelectionChange
}: {
  selectionMode?: 'single' | 'multiple';
  onSelectionChange?: (keys: any) => void;
}) {
  return (
    <Select selectionMode={selectionMode} onChange={onSelectionChange}>
      <Label>Favorite Animal</Label>
      <Button>
        <SelectValue />
      </Button>
      <Popover>
        <ListBox>
          <ListBoxItem id="cat">Cat</ListBoxItem>
          <ListBoxItem id="dog">Dog</ListBoxItem>
          <ListBoxItem id="kangaroo">Kangaroo</ListBoxItem>
        </ListBox>
      </Popover>
    </Select>
  );
}

export function TestMenu({
  trigger = 'press',
  onAction,
  selectionMode = 'none'
}: {
  trigger?: 'press' | 'longPress';
  onAction?: (key: any) => void;
  selectionMode?: 'none' | 'single' | 'multiple';
}) {
  return (
    <MenuTrigger trigger={trigger}>
      <Button>Menu</Button>
      <Popover>
        <Menu onAction={onAction} selectionMode={selectionMode}>
          <MenuItem id="cat">Cat</MenuItem>
          <MenuItem id="dog">Dog</MenuItem>
          <MenuItem id="kangaroo">Kangaroo</MenuItem>
          <SubmenuTrigger>
            <MenuItem id="share">Share</MenuItem>
            <Popover>
              <Menu onAction={onAction}>
                <MenuItem id="email">Email</MenuItem>
                <MenuItem id="sms">SMS</MenuItem>
              </Menu>
            </Popover>
          </SubmenuTrigger>
        </Menu>
      </Popover>
    </MenuTrigger>
  );
}

export function TestModal() {
  return (
    <DialogTrigger>
      <Button>Open Modal</Button>
      <Modal>
        <Dialog>
          <Heading slot="title">Modal Title</Heading>
          <Button slot="close" autoFocus>
            Close
          </Button>
        </Dialog>
      </Modal>
    </DialogTrigger>
  );
}

export function TestPopover() {
  return (
    <DialogTrigger>
      <Button>Open Popover</Button>
      <Popover>
        <Dialog>
          <Heading slot="title">Popover Title</Heading>
          <p>Popover content</p>
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}

export function TestTable({
  selectionMode = 'multiple',
  selectionBehavior = 'toggle',
  onRowAction,
  withCheckboxes = true
}: {
  selectionMode?: 'single' | 'multiple';
  selectionBehavior?: 'toggle' | 'replace';
  onRowAction?: (key: any) => void;
  withCheckboxes?: boolean;
}) {
  let [sortDescriptor, setSortDescriptor] = useState<SortDescriptor>({
    column: 'name',
    direction: 'ascending'
  });
  let items = [
    {id: '1', name: 'Alpha', type: 'File'},
    {id: '2', name: 'Beta', type: 'Folder'},
    {id: '3', name: 'Gamma', type: 'File'}
  ];
  let sorted = [...items].sort((a, b) => {
    let cmp = a.name.localeCompare(b.name);
    return sortDescriptor.direction === 'descending' ? -cmp : cmp;
  });

  return (
    <Table
      aria-label="Files"
      selectionMode={selectionMode}
      selectionBehavior={selectionBehavior}
      sortDescriptor={sortDescriptor}
      onSortChange={setSortDescriptor}
      onRowAction={onRowAction}>
      <TableHeader>
        {withCheckboxes && (
          <Column>
            <Checkbox slot="selection" />
          </Column>
        )}
        <Column id="name" isRowHeader allowsSorting>
          Name
        </Column>
        <Column id="type">Type</Column>
      </TableHeader>
      <TableBody items={sorted}>
        {item => (
          <Row id={item.id}>
            {withCheckboxes && (
              <Cell>
                <Checkbox slot="selection" />
              </Cell>
            )}
            <Cell>{item.name}</Cell>
            <Cell>{item.type}</Cell>
          </Row>
        )}
      </TableBody>
      <TableFooter>
        <Row id="footer">
          {withCheckboxes && <Cell />}
          <Cell>Total</Cell>
          <Cell>3</Cell>
        </Row>
      </TableFooter>
    </Table>
  );
}

export function TestTree({
  selectionMode = 'multiple',
  selectionBehavior = 'toggle',
  onAction,
  withCheckboxes = true
}: {
  selectionMode?: 'single' | 'multiple';
  selectionBehavior?: 'toggle' | 'replace';
  onAction?: (key: any) => void;
  withCheckboxes?: boolean;
}) {
  return (
    <Tree
      aria-label="Files"
      selectionMode={selectionMode}
      selectionBehavior={selectionBehavior}
      onAction={onAction}>
      <TreeItem id="photos" textValue="Photos">
        <TreeItemContent>
          {withCheckboxes && <Checkbox slot="selection" />}
          <Text>Photos</Text>
        </TreeItemContent>
      </TreeItem>
      <TreeItem id="projects" textValue="Projects">
        <TreeItemContent>
          {withCheckboxes && <Checkbox slot="selection" />}
          <Button slot="chevron">▶</Button>
          <Text>Projects</Text>
        </TreeItemContent>
        <TreeItem id="project-1" textValue="Project 1">
          <TreeItemContent>
            {withCheckboxes && <Checkbox slot="selection" />}
            <Text>Project 1</Text>
          </TreeItemContent>
        </TreeItem>
      </TreeItem>
    </Tree>
  );
}

export function TestListBox({
  selectionMode = 'multiple',
  selectionBehavior = 'toggle',
  onAction
}: {
  selectionMode?: 'single' | 'multiple';
  selectionBehavior?: 'toggle' | 'replace';
  onAction?: (key: any) => void;
}) {
  return (
    <ListBox
      aria-label="Animals"
      selectionMode={selectionMode}
      selectionBehavior={selectionBehavior}
      onAction={onAction}>
      <ListBoxSection>
        <Header>Mammals</Header>
        <ListBoxItem id="cat">Cat</ListBoxItem>
        <ListBoxItem id="dog">Dog</ListBoxItem>
      </ListBoxSection>
      <ListBoxSection>
        <Header>Marsupials</Header>
        <ListBoxItem id="kangaroo">Kangaroo</ListBoxItem>
      </ListBoxSection>
    </ListBox>
  );
}

export function TestGridList({
  selectionMode = 'multiple',
  selectionBehavior = 'toggle',
  onAction,
  withCheckboxes = true
}: {
  selectionMode?: 'single' | 'multiple';
  selectionBehavior?: 'toggle' | 'replace';
  onAction?: (key: any) => void;
  withCheckboxes?: boolean;
}) {
  return (
    <GridList
      aria-label="Items"
      selectionMode={selectionMode}
      selectionBehavior={selectionBehavior}
      onAction={onAction}>
      <GridListItem id="cat" textValue="Cat">
        {withCheckboxes && <Checkbox slot="selection" />}
        Cat
      </GridListItem>
      <GridListItem id="dog" textValue="Dog">
        {withCheckboxes && <Checkbox slot="selection" />}
        Dog
      </GridListItem>
      <GridListItem id="kangaroo" textValue="Kangaroo">
        {withCheckboxes && <Checkbox slot="selection" />}
        Kangaroo
      </GridListItem>
    </GridList>
  );
}

export function TestTabs({
  keyboardActivation = 'automatic'
}: {
  keyboardActivation?: 'automatic' | 'manual';
}) {
  return (
    <Tabs keyboardActivation={keyboardActivation}>
      <TabList aria-label="History">
        <Tab id="one">One</Tab>
        <Tab id="two">Two</Tab>
        <Tab id="three">Three</Tab>
      </TabList>
      <TabPanel id="one">Panel One</TabPanel>
      <TabPanel id="two">Panel Two</TabPanel>
      <TabPanel id="three">Panel Three</TabPanel>
    </Tabs>
  );
}

export function TestCheckboxGroup() {
  return (
    <CheckboxGroup>
      <Label>Favorite sports</Label>
      <Checkbox value="soccer">Soccer</Checkbox>
      <Checkbox value="baseball">Baseball</Checkbox>
      <Checkbox value="basketball">Basketball</Checkbox>
    </CheckboxGroup>
  );
}

export function TestRadioGroup() {
  return (
    <RadioGroup>
      <Label>Favorite pet</Label>
      <Radio value="dogs">Dogs</Radio>
      <Radio value="cats">Cats</Radio>
      <Radio value="dragons">Dragons</Radio>
    </RadioGroup>
  );
}
