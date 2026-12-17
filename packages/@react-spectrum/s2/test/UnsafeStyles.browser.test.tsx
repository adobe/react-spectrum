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

import {ActionMenu} from '../src/ActionMenu';
import {Card, CardPreview} from '../src/Card';
import {ColorSwatch} from '../src/ColorSwatch';
import {ColorSwatchPicker} from '../src/ColorSwatchPicker';
import {Content, Text} from '../src/Content';
import {describe, expect, it} from 'vitest';
import {MenuItem} from '../src/Menu';
import {RangeSlider} from '../src/RangeSlider';
import React from 'react';
import {render} from './utils/render';
import {Slider} from '../src/Slider';
import {Tab, TabList, TabPanel, Tabs} from '../src/Tabs';

describe('Unsafe styles', () => {
  let props = {UNSAFE_className: 'probe', UNSAFE_style: {outline: '3px solid magenta'}};

  it('preserves the swatch color alongside the custom class and inline style', async () => {
    let {container} = await render(<ColorSwatch color="#f00" {...props} />);
    let swatch = container.querySelector<HTMLElement>('.probe')!;
    expect(swatch).toHaveStyle(props.UNSAFE_style);
    expect(getComputedStyle(swatch).backgroundImage).toContain('rgb(255, 0, 0)');
  });

  it('applies the custom class and inline style to the ActionMenu trigger', async () => {
    let {container} = await render(
      <ActionMenu {...props}>
        <MenuItem>Item</MenuItem>
      </ActionMenu>
    );
    let trigger = container.querySelector('button');
    expect(trigger).toHaveClass('probe');
    expect(trigger).toHaveStyle(props.UNSAFE_style);
  });

  it.each([
    ['Slider', <Slider label="Value" {...props} />],
    ['RangeSlider', <RangeSlider label="Range" {...props} />],
    [
      'ColorSwatchPicker',
      <ColorSwatchPicker aria-label="Color" {...props}>
        <ColorSwatch color="#f00" />
      </ColorSwatchPicker>
    ],
    [
      'CardPreview',
      <Card variant="quiet">
        <CardPreview {...props}>Preview</CardPreview>
        <Content>
          <Text slot="title">Title</Text>
        </Content>
      </Card>
    ]
  ] as const)('applies the custom class and inline style to %s', async (_, component) => {
    let {container} = await render(component);
    expect(container.querySelector('.probe')).toHaveStyle(props.UNSAFE_style);
  });

  it('keeps the custom class and inline style when tabs collapse into a picker', async () => {
    let {container} = await render(
      <div data-testid="container" style={{width: 700}}>
        <Tabs aria-label="Settings">
          <TabList {...props}>
            <Tab id="a">Account settings</Tab>
            <Tab id="b">Notification preferences</Tab>
          </TabList>
          <TabPanel id="a">Account</TabPanel>
          <TabPanel id="b">Notifications</TabPanel>
        </Tabs>
      </div>
    );
    let wrapper = container.querySelector<HTMLElement>('.probe')!;
    expect(wrapper.querySelector('[role="tablist"]')).toBeInTheDocument();
    expect(wrapper).toHaveStyle(props.UNSAFE_style);
    container.querySelector<HTMLElement>('[data-testid="container"]')!.style.width = '100px';
    await expect.poll(() => container.querySelector('.probe button')).toBeInTheDocument();
    expect(container.querySelector('.probe')).toHaveStyle(props.UNSAFE_style);
  });
});
