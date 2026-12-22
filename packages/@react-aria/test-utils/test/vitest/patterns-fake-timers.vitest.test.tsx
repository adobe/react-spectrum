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

import {act, cleanup, render} from '@testing-library/react';
import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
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
const mode = process.env.VITEST_FAKE_TIMER_MODE || 'shouldAdvanceTime';

let consoleErrors: string[] = [];
let origError = console.error;

describe(`All 12 ARIA pattern testers with fake timers (mode: ${mode})`, () => {
  if (typeof (globalThis as any).beforeAll === 'function') {
    installPointerEvent();
  } else {
    beforeAll(() => installPointerEvent() as () => void);
  }

  beforeEach(() => {
    consoleErrors = [];
    console.error = (...args: any[]) => {
      consoleErrors.push(args.map(String).join(' '));
      origError(...args);
    };
    if (mode === 'shouldAdvanceTime') {
      vi.useFakeTimers({shouldAdvanceTime: true});
    } else if (mode === 'jestShim') {
      vi.stubGlobal('jest', {advanceTimersByTime: vi.advanceTimersByTime.bind(vi)});
      vi.useFakeTimers();
    } else {
      vi.useFakeTimers();
    }
  });

  afterEach(() => {
    act(() => {
      vi.runAllTimers();
    });
    vi.useRealTimers();
    if (mode === 'jestShim') {
      vi.unstubAllGlobals();
    }
    console.error = origError;
    cleanup();
  });

  describe.each(modalities)('modality: %s', interactionType => {
    it('ComboBox', async () => {
      let onSelectionChange = vi.fn();
      let {container} = render(<TestComboBox onSelectionChange={onSelectionChange} />);
      let user = new User({interactionType, advanceTimer: vi.advanceTimersByTime});
      let tester = user.createTester('ComboBox', {root: container});

      await tester.open();
      await tester.toggleOptionSelection({option: 'Dog'});
      expect(onSelectionChange).toHaveBeenCalledWith('dog');
      expect(consoleErrors).toEqual([]);
    });

    it('Select', async () => {
      let onSelectionChange = vi.fn();
      let {container} = render(<TestSelect onSelectionChange={onSelectionChange} />);
      let user = new User({interactionType, advanceTimer: vi.advanceTimersByTime});
      let tester = user.createTester('Select', {root: container});

      await tester.open();
      await tester.toggleOptionSelection({option: 'Dog'});
      expect(onSelectionChange).toHaveBeenCalledWith('dog');
      expect(consoleErrors).toEqual([]);
    });

    it('Menu + Submenu', async () => {
      let onAction = vi.fn();
      let {getByRole} = render(<TestMenu onAction={onAction} />);
      let user = new User({interactionType, advanceTimer: vi.advanceTimersByTime});
      let tester = user.createTester('Menu', {root: getByRole('button')});

      await tester.open();
      await tester.toggleOptionSelection({option: 'Dog'});
      expect(onAction.mock.calls[0][0]).toBe('dog');

      await tester.open();
      let submenu = await tester.openSubmenu({submenuTrigger: 'Share'});
      await submenu.toggleOptionSelection({option: 'Email'});
      expect(onAction.mock.calls[1][0]).toBe('email');
      expect(consoleErrors).toEqual([]);
    });

    it('Modal', async () => {
      let {getByRole} = render(<TestModal />);
      let user = new User({interactionType, advanceTimer: vi.advanceTimersByTime});
      let tester = user.createTester('Modal', {root: getByRole('button')});

      await tester.open();
      expect(tester.getModal()).not.toBeNull();
      await tester.close();
      expect(tester.getModal()).toBeNull();
      expect(consoleErrors).toEqual([]);
    });

    it('Popover', async () => {
      let {getByRole} = render(<TestPopover />);
      let user = new User({interactionType, advanceTimer: vi.advanceTimersByTime});
      let tester = user.createTester('Popover', {root: getByRole('button')});

      await tester.open();
      expect(tester.getPopover()).not.toBeNull();
      await tester.close();
      expect(tester.getPopover()).toBeNull();
      expect(consoleErrors).toEqual([]);
    });

    it('Table', async () => {
      let onRowAction = vi.fn();
      let {getByRole, unmount} = render(<TestTable />);
      let user = new User({interactionType, advanceTimer: vi.advanceTimersByTime});
      let tester = user.createTester('Table', {root: getByRole('grid')});

      await tester.toggleRowSelection({row: 'Alpha'});
      expect(tester.getSelectedRows()).toHaveLength(1);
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

    it('Tree', async () => {
      let onAction = vi.fn();
      let {getByRole, unmount} = render(<TestTree />);
      let user = new User({interactionType, advanceTimer: vi.advanceTimersByTime});
      let tester = user.createTester('Tree', {root: getByRole('treegrid')});

      await tester.toggleRowExpansion({row: 'Projects'});
      expect(tester.getRows()).toHaveLength(3);
      await tester.toggleRowSelection({row: 'Photos'});
      expect(tester.getSelectedRows()).toHaveLength(1);
      unmount();

      let actionRender = render(<TestTree onAction={onAction} />);
      let actionTester = user.createTester('Tree', {root: actionRender.getByRole('treegrid')});
      await actionTester.triggerRowAction({row: 'Photos'});
      expect(onAction).toHaveBeenCalledWith('photos');
      expect(consoleErrors).toEqual([]);
    });

    it('ListBox', async () => {
      let onAction = vi.fn();
      let {getByRole, unmount} = render(<TestListBox />);
      let user = new User({interactionType, advanceTimer: vi.advanceTimersByTime});
      let tester = user.createTester('ListBox', {root: getByRole('listbox')});

      await tester.toggleOptionSelection({option: 'Cat'});
      expect(tester.getSelectedOptions()).toHaveLength(1);
      unmount();

      let actionRender = render(<TestListBox onAction={onAction} />);
      let actionTester = user.createTester('ListBox', {root: actionRender.getByRole('listbox')});
      await actionTester.triggerOptionAction({option: 'Kangaroo'});
      expect(onAction).toHaveBeenCalledWith('kangaroo');
      expect(consoleErrors).toEqual([]);
    });

    it('GridList', async () => {
      let onAction = vi.fn();
      let {getByRole, unmount} = render(<TestGridList />);
      let user = new User({interactionType, advanceTimer: vi.advanceTimersByTime});
      let tester = user.createTester('GridList', {root: getByRole('grid')});

      await tester.toggleRowSelection({row: 'Cat'});
      expect(tester.getSelectedRows()).toHaveLength(1);
      unmount();

      let actionRender = render(<TestGridList onAction={onAction} />);
      let actionTester = user.createTester('GridList', {root: actionRender.getByRole('grid')});
      await actionTester.triggerRowAction({row: 'Kangaroo'});
      expect(onAction).toHaveBeenCalledWith('kangaroo');
      expect(consoleErrors).toEqual([]);
    });

    it('Tabs', async () => {
      let {getByRole} = render(<TestTabs />);
      let user = new User({interactionType, advanceTimer: vi.advanceTimersByTime});
      let tester = user.createTester('Tabs', {root: getByRole('tablist')});

      await tester.triggerTab({tab: 'Two'});
      expect(tester.getSelectedTab()).toBe(tester.getTabs()[1]);
      expect(consoleErrors).toEqual([]);
    });

    it('CheckboxGroup', async () => {
      let {getByRole} = render(<TestCheckboxGroup />);
      let user = new User({interactionType, advanceTimer: vi.advanceTimersByTime});
      let tester = user.createTester('CheckboxGroup', {root: getByRole('group')});

      await tester.toggleCheckbox({checkbox: 'Soccer'});
      expect(tester.getSelectedCheckboxes()).toHaveLength(1);
      expect(consoleErrors).toEqual([]);
    });

    it('RadioGroup', async () => {
      let {getByRole} = render(<TestRadioGroup />);
      let user = new User({interactionType, advanceTimer: vi.advanceTimersByTime});
      let tester = user.createTester('RadioGroup', {root: getByRole('radiogroup')});

      await tester.triggerRadio({radio: 'Cats'});
      expect(tester.getSelectedRadio()).toBe(tester.getRadios()[1]);
      expect(consoleErrors).toEqual([]);
    });
  });

  it('Menu mouse longPress with fake timers', async () => {
    let {getByRole} = render(<TestMenu trigger="longPress" />);
    let user = new User({interactionType: 'mouse', advanceTimer: vi.advanceTimersByTime});
    let tester = user.createTester('Menu', {root: getByRole('button')});

    await tester.open({needsLongPress: true});
    expect(tester.getMenu()).not.toBeNull();
    await tester.close();
    expect(tester.getMenu()).toBeNull();
    expect(consoleErrors).toEqual([]);
  });

  it('Table touch longPress selection with fake timers (selectionBehavior="replace" + onRowAction)', async () => {
    let onRowAction = vi.fn();
    let {getByRole} = render(
      <TestTable selectionBehavior="replace" withCheckboxes={false} onRowAction={onRowAction} />
    );
    let user = new User({interactionType: 'touch', advanceTimer: vi.advanceTimersByTime});
    let tester = user.createTester('Table', {root: getByRole('grid')});

    await tester.toggleRowSelection({row: 'Alpha', checkboxSelection: false, needsLongPress: true});
    expect(tester.getSelectedRows()).toHaveLength(1);
    expect(consoleErrors).toEqual([]);
  });
});
