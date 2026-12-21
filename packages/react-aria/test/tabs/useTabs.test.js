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

import {Item} from 'react-stately/Item';
import {pointerMap, render} from '@react-spectrum/test-utils-internal';
import React, {useRef} from 'react';
import userEvent from '@testing-library/user-event';
import {useTab} from '../../src/tabs/useTab';
import {useTabList} from '../../src/tabs/useTabList';
import {useTabListState} from 'react-stately/useTabListState';
import {useTabPanel} from '../../src/tabs/useTabPanel';
import {useTabs} from '../../src/tabs/useTabs';

function Tabs(props) {
  let ref = useRef(null);
  let state = useTabListState(props);
  let {tabsProps} = useTabs(props, state, ref);

  return (
    <div {...tabsProps} ref={ref}>
      <TabPanel key={state.selectedKey} state={state} />
      <TabList {...props} state={state} />
    </div>
  );
}

function TabList({state, ...props}) {
  let ref = useRef(null);
  let {tabListProps} = useTabList(props, state, ref);

  return (
    <div {...tabListProps} ref={ref}>
      {[...state.collection].map(item => (
        <Tab key={item.key} item={item} state={state} />
      ))}
    </div>
  );
}

function Tab({item, state}) {
  let ref = useRef(null);
  let {tabProps} = useTab({key: item.key}, state, ref);

  return (
    <div {...tabProps} ref={ref}>
      {item.rendered}
    </div>
  );
}

function TabPanel({state}) {
  let ref = useRef(null);
  let {tabPanelProps} = useTabPanel({}, state, ref);

  return (
    <div {...tabPanelProps} ref={ref}>
      {state.selectedItem?.props.children}
    </div>
  );
}

describe('useTabs', function () {
  let user;
  beforeAll(() => {
    user = userEvent.setup({delay: null, pointerMap});
  });

  it('should link tabs and panels when the panels render before the tab list', async () => {
    let {getByRole, getAllByRole} = render(
      <Tabs aria-label="Test">
        <Item key="a">A</Item>
        <Item key="b">B</Item>
      </Tabs>
    );

    let tabs = getAllByRole('tab');
    let panel = getByRole('tabpanel');
    expect(panel).toHaveAttribute('aria-labelledby', tabs[0].id);
    expect(tabs[0]).toHaveAttribute('aria-controls', panel.id);

    await user.click(tabs[1]);
    panel = getByRole('tabpanel');
    expect(panel).toHaveAttribute('aria-labelledby', tabs[1].id);
    expect(tabs[1]).toHaveAttribute('aria-controls', panel.id);
  });
});
