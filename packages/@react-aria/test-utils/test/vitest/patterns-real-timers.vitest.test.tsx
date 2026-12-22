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

import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {cleanup, render} from '@testing-library/react';
import {installPointerEvent, User} from '../../src';
import React from 'react';
import {
  TestCheckboxGroup,
  TestComboBox,
  TestGridList,
  TestListBox,
  TestMenu,
  TestModal,
  TestPopover,
  TestRadioGroup,
  TestSelect,
  TestTable,
  TestTabs,
  TestTree
} from './fixtures';

const modalities = ['mouse', 'keyboard', 'touch'] as const;

let consoleErrors: string[] = [];
let origError = console.error;

beforeEach(() => {
  consoleErrors = [];
  console.error = (...args: any[]) => {
    consoleErrors.push(args.map(String).join(' '));
    origError(...args);
  };
});

afterEach(() => {
  console.error = origError;
  cleanup();
});

describe('All 12 ARIA pattern testers (real timers)', () => {
  describe.each(modalities)('modality: %s', interactionType => {
    it('ComboBox: open, findOption, select, close, focus trigger', async () => {
      let onSelectionChange = vi.fn();
      let {container, unmount} = render(<TestComboBox onSelectionChange={onSelectionChange} />);
      let user = new User({interactionType});
      let tester = user.createTester('ComboBox', {root: container});

      await tester.open();
      expect(tester.getListbox()).not.toBeNull();
      expect(tester.getOptions()).toHaveLength(3);
      expect(tester.findOption({indexOrText: 'Dog'})).toBe(tester.getOptions()[1]);

      await tester.toggleOptionSelection({option: 'Dog'});
      expect(onSelectionChange).toHaveBeenCalledWith('dog');
      expect(tester.getListbox()).toBeNull();

      await tester.open();
      expect(tester.getListbox()).not.toBeNull();
      await tester.close();
      expect(tester.getListbox()).toBeNull();
      unmount();

      let focusRender = render(<TestComboBox menuTrigger="focus" />);
      let focusTester = user.createTester('ComboBox', {root: focusRender.container});
      await focusTester.open({triggerBehavior: 'focus'});
      expect(focusTester.getListbox()).not.toBeNull();
      await focusTester.close();
      expect(consoleErrors).toEqual([]);
    });

    it('Select: open, findOption, select, close, multi-select', async () => {
      let onSelectionChange = vi.fn();
      let {container, unmount} = render(<TestSelect onSelectionChange={onSelectionChange} />);
      let user = new User({interactionType});
      let tester = user.createTester('Select', {root: container});

      await tester.open();
      expect(tester.getListbox()).not.toBeNull();
      expect(tester.getOptions()).toHaveLength(3);
      expect(tester.findOption({indexOrText: 'Dog'})).toBe(tester.getOptions()[1]);

      await tester.toggleOptionSelection({option: 'Dog'});
      expect(onSelectionChange).toHaveBeenCalledWith('dog');
      expect(tester.getListbox()).toBeNull();

      await tester.open();
      expect(tester.getListbox()).not.toBeNull();
      await tester.close();
      expect(tester.getListbox()).toBeNull();
      unmount();

      let multi = render(<TestSelect selectionMode="multiple" />);
      let multiTester = user.createTester('Select', {root: multi.container});
      await multiTester.toggleOptionSelection({option: 'Cat'});
      await multiTester.toggleOptionSelection({option: 'Dog'});
      expect(multiTester.getListbox()).not.toBeNull();
      await multiTester.close();
      expect(consoleErrors).toEqual([]);
    });

    it('Menu: open, findOption, select, openSubmenu, close', async () => {
      let onAction = vi.fn();
      let {getByRole} = render(<TestMenu onAction={onAction} />);
      let user = new User({interactionType});
      let tester = user.createTester('Menu', {root: getByRole('button')});

      await tester.open();
      expect(tester.getMenu()).not.toBeNull();
      expect(tester.getOptions()).toHaveLength(4);
      expect(tester.findOption({indexOrText: 'Dog'})).toBe(tester.getOptions()[1]);

      await tester.toggleOptionSelection({option: 'Dog'});
      expect(onAction.mock.calls[0][0]).toBe('dog');
      expect(tester.getMenu()).toBeNull();

      await tester.open();
      let submenu = await tester.openSubmenu({submenuTrigger: 'Share'});
      expect(submenu.getMenu()).not.toBeNull();
      await submenu.toggleOptionSelection({option: 'Email'});
      expect(onAction.mock.calls[1][0]).toBe('email');
      expect(tester.getMenu()).toBeNull();

      await tester.open();
      await tester.close();
      expect(tester.getMenu()).toBeNull();
      expect(consoleErrors).toEqual([]);
    });

    it('Modal: open and close', async () => {
      let {getByRole} = render(<TestModal />);
      let user = new User({interactionType});
      let tester = user.createTester('Modal', {root: getByRole('button')});

      await tester.open();
      expect(tester.getModal()).not.toBeNull();
      expect(tester.getModal()!.contains(document.activeElement)).toBe(true);

      await tester.close();
      expect(tester.getModal()).toBeNull();
      expect(consoleErrors).toEqual([]);
    });

    it('Popover: open and close', async () => {
      let {getByRole} = render(<TestPopover />);
      let user = new User({interactionType});
      let tester = user.createTester('Popover', {root: getByRole('button')});

      await tester.open();
      expect(tester.getPopover()).not.toBeNull();

      await tester.close();
      expect(tester.getPopover()).toBeNull();
      expect(consoleErrors).toEqual([]);
    });

    it('Table: selection, select all, sort, row action, footer', async () => {
      let onRowAction = vi.fn();
      let {getByRole, unmount} = render(<TestTable />);
      let user = new User({interactionType});
      let tester = user.createTester('Table', {root: getByRole('grid')});

      expect(tester.getColumns()).toHaveLength(3);
      expect(tester.getFooterRows()).toHaveLength(1);
      expect(tester.findRow({indexOrText: 'Beta'})).toBeDefined();
      expect(tester.findCell({text: 'Alpha'})).toBeDefined();

      await tester.toggleRowSelection({row: 'Alpha'});
      expect(tester.getSelectedRows()).toHaveLength(1);

      await tester.toggleRowSelection({row: 'Beta', checkboxSelection: false});
      expect(tester.getSelectedRows()).toHaveLength(2);

      await tester.toggleSelectAll();
      expect(tester.getSelectedRows().length).toBeGreaterThanOrEqual(3);

      await tester.toggleSort({column: 'Name'});
      expect(tester.getColumns()[1].getAttribute('aria-sort')).toBe('descending');
      unmount();

      let actionRender = render(<TestTable onRowAction={onRowAction} />);
      let actionTester = user.createTester('Table', {root: actionRender.getByRole('grid')});
      await actionTester.triggerRowAction({row: 'Alpha'});
      expect(onRowAction).toHaveBeenCalledWith('1');
      expect(consoleErrors).toEqual([]);
    });

    it('Tree: expansion, selection, row action', async () => {
      let onAction = vi.fn();
      let {getByRole, unmount} = render(<TestTree />);
      let user = new User({interactionType});
      let tester = user.createTester('Tree', {root: getByRole('treegrid')});

      expect(tester.getRows()).toHaveLength(2);
      await tester.toggleRowExpansion({row: 'Projects'});
      expect(tester.getRows()).toHaveLength(3);
      expect(tester.findRow({indexOrText: 'Project 1'})).toBeDefined();

      await tester.toggleRowSelection({row: 'Photos'});
      expect(tester.getSelectedRows()).toHaveLength(1);

      await tester.toggleRowSelection({row: 'Projects', checkboxSelection: false});
      expect(tester.getSelectedRows()).toHaveLength(2);
      unmount();

      let actionRender = render(<TestTree onAction={onAction} />);
      let actionTester = user.createTester('Tree', {root: actionRender.getByRole('treegrid')});
      await actionTester.triggerRowAction({row: 'Photos'});
      expect(onAction).toHaveBeenCalledWith('photos');
      expect(consoleErrors).toEqual([]);
    });

    it('ListBox: sections, selection, action', async () => {
      let onAction = vi.fn();
      let {getByRole, unmount} = render(<TestListBox />);
      let user = new User({interactionType});
      let tester = user.createTester('ListBox', {root: getByRole('listbox')});

      expect(tester.getSections()).toHaveLength(2);
      expect(tester.getOptions()).toHaveLength(3);
      expect(tester.findOption({indexOrText: 'Dog'})).toBe(tester.getOptions()[1]);

      await tester.toggleOptionSelection({option: 'Cat'});
      expect(tester.getSelectedOptions()).toHaveLength(1);

      await tester.toggleOptionSelection({option: 'Dog'});
      expect(tester.getSelectedOptions()).toHaveLength(2);
      unmount();

      let actionRender = render(<TestListBox onAction={onAction} />);
      let actionTester = user.createTester('ListBox', {root: actionRender.getByRole('listbox')});
      await actionTester.triggerOptionAction({option: 'Kangaroo'});
      expect(onAction).toHaveBeenCalledWith('kangaroo');
      expect(consoleErrors).toEqual([]);
    });

    it('GridList: selection, row action', async () => {
      let onAction = vi.fn();
      let {getByRole, unmount} = render(<TestGridList />);
      let user = new User({interactionType});
      let tester = user.createTester('GridList', {root: getByRole('grid')});

      expect(tester.getRows()).toHaveLength(3);
      expect(tester.findRow({indexOrText: 'Dog'})).toBe(tester.getRows()[1]);

      await tester.toggleRowSelection({row: 'Cat'});
      expect(tester.getSelectedRows()).toHaveLength(1);

      await tester.toggleRowSelection({row: 'Dog', checkboxSelection: false});
      expect(tester.getSelectedRows()).toHaveLength(2);
      unmount();

      let actionRender = render(<TestGridList onAction={onAction} />);
      let actionTester = user.createTester('GridList', {root: actionRender.getByRole('grid')});
      await actionTester.triggerRowAction({row: 'Kangaroo'});
      expect(onAction).toHaveBeenCalledWith('kangaroo');
      expect(consoleErrors).toEqual([]);
    });

    it('Tabs: automatic and manual activation', async () => {
      let {getByRole, unmount} = render(<TestTabs />);
      let user = new User({interactionType});
      let tester = user.createTester('Tabs', {root: getByRole('tablist')});

      expect(tester.getTabs()).toHaveLength(3);
      expect(tester.findTab({indexOrText: 'Two'})).toBe(tester.getTabs()[1]);
      expect(tester.getSelectedTab()).toBe(tester.getTabs()[0]);

      await tester.triggerTab({tab: 'Two'});
      expect(tester.getSelectedTab()).toBe(tester.getTabs()[1]);
      expect(tester.getActiveTabpanel()!.textContent).toBe('Panel Two');
      unmount();

      let manual = render(<TestTabs keyboardActivation="manual" />);
      let manualTester = user.createTester('Tabs', {root: manual.getByRole('tablist')});
      await manualTester.triggerTab({tab: 'Three', manualActivation: true});
      expect(manualTester.getSelectedTab()).toBe(manualTester.getTabs()[2]);
      expect(consoleErrors).toEqual([]);
    });

    it('CheckboxGroup: toggle checkboxes', async () => {
      let {getByRole} = render(<TestCheckboxGroup />);
      let user = new User({interactionType});
      let tester = user.createTester('CheckboxGroup', {root: getByRole('group')});

      expect(tester.getCheckboxes()).toHaveLength(3);
      expect(tester.findCheckbox({indexOrText: 'Baseball'})).toBe(tester.getCheckboxes()[1]);

      await tester.toggleCheckbox({checkbox: 'Soccer'});
      await tester.toggleCheckbox({checkbox: 'Basketball'});
      expect(tester.getSelectedCheckboxes()).toHaveLength(2);

      await tester.toggleCheckbox({checkbox: 'Soccer'});
      expect(tester.getSelectedCheckboxes()).toHaveLength(1);
      expect(consoleErrors).toEqual([]);
    });

    it('RadioGroup: trigger radios', async () => {
      let {getByRole} = render(<TestRadioGroup />);
      let user = new User({interactionType});
      let tester = user.createTester('RadioGroup', {root: getByRole('radiogroup')});

      expect(tester.getRadios()).toHaveLength(3);
      expect(tester.findRadio({indexOrText: 'Cats'})).toBe(tester.getRadios()[1]);
      expect(tester.getSelectedRadio()).toBeNull();

      await tester.triggerRadio({radio: 'Cats'});
      expect(tester.getSelectedRadio()).toBe(tester.getRadios()[1]);

      await tester.triggerRadio({radio: 'Dragons'});
      expect(tester.getSelectedRadio()).toBe(tester.getRadios()[2]);
      expect(consoleErrors).toEqual([]);
    });
  });

  describe('longPress & replace selection with installPointerEvent (real timers)', () => {
    if (typeof (globalThis as any).beforeAll === 'function') {
      installPointerEvent();
    } else {
      beforeAll(() => installPointerEvent() as () => void);
    }

    it('Menu mouse longPress opens and closes', async () => {
      let {getByRole} = render(<TestMenu trigger="longPress" />);
      let user = new User({interactionType: 'mouse'});
      let tester = user.createTester('Menu', {root: getByRole('button')});

      await tester.open({needsLongPress: true});
      expect(tester.getMenu()).not.toBeNull();
      await tester.close();
      expect(tester.getMenu()).toBeNull();
      expect(consoleErrors).toEqual([]);
    });

    it('ListBox replace selection (mouse, keyboard, touch)', async () => {
      for (let interactionType of modalities) {
        let {getByRole, unmount} = render(<TestListBox selectionBehavior="replace" />);
        let user = new User({interactionType});
        let tester = user.createTester('ListBox', {root: getByRole('listbox')});
        if (interactionType === 'keyboard') {
          // Focus selects Cat automatically on replace-mode ListBox; toggling Dog selects both Cat + Dog
          await tester.toggleOptionSelection({option: 'Dog', selectionBehavior: 'replace'});
        } else {
          await tester.toggleOptionSelection({option: 'Cat', selectionBehavior: 'replace'});
          await tester.toggleOptionSelection({option: 'Dog', selectionBehavior: 'replace'});
        }
        expect(tester.getSelectedOptions()).toHaveLength(2);
        unmount();
      }
      expect(consoleErrors).toEqual([]);
    });

    it('Table touch longPress selection (selectionBehavior="replace" + onRowAction)', async () => {
      let onRowAction = vi.fn();
      let {getByRole} = render(
        <TestTable selectionBehavior="replace" withCheckboxes={false} onRowAction={onRowAction} />
      );
      let user = new User({interactionType: 'touch'});
      let tester = user.createTester('Table', {root: getByRole('grid')});

      await tester.toggleRowSelection({
        row: 'Alpha',
        checkboxSelection: false,
        needsLongPress: true
      });
      expect(tester.getSelectedRows()).toHaveLength(1);
      expect(consoleErrors).toEqual([]);
    });
  });
});
