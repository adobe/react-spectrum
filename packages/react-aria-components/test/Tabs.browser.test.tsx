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

import {expect, it} from 'vitest';
import {hydrateRoot} from 'react-dom/client';
import {page, userEvent} from 'vitest/browser';
import React, {StrictMode, useEffect} from 'react';
import {render} from 'vitest-browser-react';
import {renderToString} from 'react-dom/server.browser';
import {SelectionIndicator} from '../src/SelectionIndicator';
import {Tab, TabList, TabPanel, TabPanels, Tabs} from '../src/Tabs';
import {User} from '@react-aria/test-utils';

const indicatorStyle = {
  position: 'absolute' as const,
  inset: 0,
  border: '2px solid currentColor',
  borderRadius: 4,
  pointerEvents: 'none' as const,
  transitionProperty: 'translate, width, height',
  transitionDuration: '200ms'
};

function TabsExample() {
  return (
    <Tabs>
      <TabList aria-label="Test">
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

it.each`
  interactionType
  ${'mouse'}
  ${'keyboard'}
`('triggers a tab via $interactionType', async ({interactionType}) => {
  let testUtilUser = new User();
  let {container} = await render(<TabsExample />);

  let tester = testUtilUser.createTester('Tabs', {
    root: container.querySelector('[role=tablist]') as HTMLElement,
    interactionType
  });
  let tabs = tester.getTabs();
  await tester.triggerTab({tab: tabs[1]});
  expect(tester.getSelectedTab()).toBe(tabs[1]);
});

const panelsStyle = {
  height: 'var(--tab-panel-height)',
  transition: 'height 500ms linear',
  overflow: 'clip'
};

function NestedTabsExample() {
  return (
    <Tabs>
      <TabList aria-label="Outer">
        <Tab id="general">General</Tab>
        <Tab id="nested">Nested</Tab>
      </TabList>
      <TabPanels data-testid="outer" style={panelsStyle}>
        <TabPanel id="general">
          <div style={{height: 50}} />
        </TabPanel>
        <TabPanel id="nested">
          <Tabs>
            <TabList aria-label="Inner" style={{display: 'flex'}}>
              <Tab id="one" style={{height: 30}}>
                One
              </Tab>
              <Tab id="two" style={{height: 30}}>
                Two
              </Tab>
            </TabList>
            <TabPanels data-testid="inner" style={panelsStyle}>
              <TabPanel id="one">
                <div style={{height: 100}} />
              </TabPanel>
              <TabPanel id="two">
                <div style={{height: 100}} />
              </TabPanel>
            </TabPanels>
          </Tabs>
        </TabPanel>
      </TabPanels>
    </Tabs>
  );
}

it('animates TabPanels to the full size of a nested Tabs', async () => {
  await render(<NestedTabsExample />);
  let outer = document.querySelector('[data-testid=outer]') as HTMLElement;
  expect(outer.getBoundingClientRect().height).toBe(50);

  await userEvent.click(page.getByRole('tab', {name: 'Nested'}));
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

  // Mid transition, the outer panels should be animating towards the nested TabList + TabPanel,
  // and the nested panels should not inherit the outer panels' size.
  let inner = document.querySelector('[data-testid=inner]') as HTMLElement;
  expect(outer.style.getPropertyValue('--tab-panel-height')).toBe('130px');
  expect(inner.getBoundingClientRect().height).toBe(100);

  await Promise.all(outer.getAnimations().map(a => a.finished));
  expect(outer.getBoundingClientRect().height).toBe(130);
});

it.each([
  {strict: false, selectedKey: 'one'},
  {strict: false, selectedKey: 'five'},
  {strict: true, selectedKey: 'one'},
  {strict: true, selectedKey: 'five'}
])(
  'aligns the indicator after hydration (strict: $strict, selected: $selectedKey)',
  async ({strict, selectedKey}) => {
    let hydrated = false;
    function HydrationMarker() {
      useEffect(() => {
        hydrated = true;
      }, []);
      return null;
    }
    let keys = ['one', 'two', 'three', 'four', 'five'];
    let tree = (
      <Tabs defaultSelectedKey={selectedKey}>
        <HydrationMarker />
        <TabList aria-label="Hydrated tabs" style={{display: 'flex', gap: 12}}>
          {keys.map(key => (
            <Tab key={key} id={key} style={{position: 'relative', padding: '12px 20px'}}>
              <SelectionIndicator style={indicatorStyle} />
              {key}
            </Tab>
          ))}
        </TabList>
        {keys.map(key => (
          <TabPanel key={key} id={key}>
            {key}
          </TabPanel>
        ))}
      </Tabs>
    );
    if (strict) {
      tree = <StrictMode>{tree}</StrictMode>;
    }
    let container = document.createElement('div');
    document.body.appendChild(container);
    container.innerHTML = renderToString(tree);
    let root: ReturnType<typeof hydrateRoot> | undefined;
    try {
      root = hydrateRoot(container, tree);
      await expect.poll(() => hydrated).toBe(true);
      await expect
        .poll(() => container.querySelector('[role="tab"][aria-selected="true"]')?.textContent)
        .toBe(selectedKey);
      let selectedTab = container.querySelector(
        '[role="tab"][aria-selected="true"]'
      ) as HTMLElement;
      let indicator = selectedTab.querySelector('.react-aria-SelectionIndicator') as HTMLElement;
      expect(selectedTab.textContent).toBe(selectedKey);
      await expect.poll(() => indicator.style.translate).toBe('');
      await expect
        .poll(() =>
          Math.abs(
            indicator.getBoundingClientRect().left - selectedTab.getBoundingClientRect().left
          )
        )
        .toBeLessThan(1);
      expect(indicator.style.width).toBe('');
      expect(indicator.style.height).toBe('');
    } finally {
      root?.unmount();
      container.remove();
    }
  }
);

const interruptedKeys = ['one', 'two', 'three'];

interface EnteringTabsProps {
  onEntering: () => void;
}

function EnteringTabs({onEntering}: EnteringTabsProps) {
  return (
    <Tabs defaultSelectedKey="two">
      <TabList aria-label="Entering tabs" style={{display: 'flex', gap: 12}}>
        {interruptedKeys.map(key => (
          <Tab key={key} id={key} style={{position: 'relative', padding: '12px 20px'}}>
            <SelectionIndicator
              style={indicatorStyle}
              // Prefer renderProps over a MutationObserver for the entering frame.
              className={({isEntering}) => {
                if (isEntering) {
                  onEntering();
                }
                return 'react-aria-SelectionIndicator';
              }}
            />
            {key}
          </Tab>
        ))}
      </TabList>
      {interruptedKeys.map(key => (
        <TabPanel key={key} id={key}>
          {key}
        </TabPanel>
      ))}
    </Tabs>
  );
}

it('does not get stuck in the entering state when effects are double invoked', async () => {
  let enteringCount = 0;
  let onEntering = () => {
    enteringCount++;
  };
  let {container} = await render(
    <StrictMode>
      <EnteringTabs onEntering={onEntering} />
    </StrictMode>
  );

  let getSelectedIndicator = () => {
    let selectedTab = container.querySelector('[role="tab"][aria-selected="true"]') as HTMLElement;
    return selectedTab.querySelector('.react-aria-SelectionIndicator') as HTMLElement;
  };

  // The entering state is applied on mount...
  await expect.poll(() => enteringCount).toBeGreaterThan(0);
  // ...and must be cleared once the entering frame has run.
  await expect.poll(() => getSelectedIndicator().hasAttribute('data-entering')).toBe(false);
});

it('animates the selection indicator in both directions', async () => {
  let testUtilUser = new User();
  let {container} = await render(
    <Tabs defaultSelectedKey="one">
      <TabList aria-label="Direction tabs" style={{display: 'flex', gap: 12}}>
        {interruptedKeys.map(key => (
          <Tab key={key} id={key} style={{position: 'relative', padding: '12px 20px'}}>
            <SelectionIndicator style={indicatorStyle} />
            {key}
          </Tab>
        ))}
      </TabList>
      {interruptedKeys.map(key => (
        <TabPanel key={key} id={key}>
          {key}
        </TabPanel>
      ))}
    </Tabs>
  );

  let tester = testUtilUser.createTester('Tabs', {
    root: container.querySelector('[role=tablist]') as HTMLElement,
    interactionType: 'keyboard'
  });
  let tabs = tester.getTabs();

  let getIndicator = (tab: Element) =>
    tab.querySelector('.react-aria-SelectionIndicator') as HTMLElement | null;

  // Move forward (arrow right): indicator should leave tab one and land on tab two.
  await tester.triggerTab({tab: tabs[1]});
  expect(tester.getSelectedTab()).toBe(tabs[1]);
  await expect.poll(() => getIndicator(tabs[1])).not.toBeNull();
  await expect.poll(() => getIndicator(tabs[1])!.style.translate).toBe('');

  // Move back (arrow left): indicator should return to tab one.
  await tester.triggerTab({tab: tabs[0]});
  expect(tester.getSelectedTab()).toBe(tabs[0]);
  await expect.poll(() => getIndicator(tabs[0])).not.toBeNull();
  await expect.poll(() => getIndicator(tabs[0])!.style.translate).toBe('');
});
