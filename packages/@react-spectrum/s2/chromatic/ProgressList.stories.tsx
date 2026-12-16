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

import type {Meta, StoryObj} from '@storybook/react';
import {ProgressList, ProgressListItem, ProgressListItemContent} from '../src/ProgressList';
import React, {ReactNode} from 'react';
import {StaticColorDecorator} from '../stories/utils';
import {style} from '../style/spectrum-theme' with {type: 'macro'};

const steps = [
  {id: 'domain', label: 'Domain/Sender details'},
  {id: 'dns', label: 'Configure DNS'},
  {id: 'advanced', label: 'Advanced settings'}
];

const meta: Meta<typeof ProgressList> = {
  component: ProgressList,
  parameters: {
    chromaticProvider: {disableAnimations: true}
  },
  decorators: [StaticColorDecorator],
  title: 'S2 Chromatic/ProgressList'
};

export default meta;

type Story = StoryObj<typeof ProgressList>;

function CheckIcon(): ReactNode {
  return (
    <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" fill="none">
      <path
        d="M1 5.5 3.5 8 9 2"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const marker = style({display: 'flex', alignItems: 'center', gap: 8});

export const Example: Story = {
  args: {
    selectedKey: 'dns'
  },
  render: args => (
    <ProgressList {...args} aria-label="Email domain setup">
      {steps.map(step => (
        <ProgressListItem key={step.id} id={step.id}>
          {({isCompleted, stepNumber}) => (
            <span className={marker} role="presentation">
              {isCompleted ? (
                <CheckIcon />
              ) : (
                <span role="presentation" aria-hidden="true">
                  {stepNumber}
                </span>
              )}
              <ProgressListItemContent>
                <span>{step.label}</span>
              </ProgressListItemContent>
            </span>
          )}
        </ProgressListItem>
      ))}
    </ProgressList>
  )
};

export const CurrentFirst: Story = {
  args: {
    selectedKey: 'domain'
  },
  render: args => (
    <ProgressList {...args} aria-label="Email domain setup">
      {steps.map(step => (
        <ProgressListItem key={step.id} id={step.id}>
          {({isCompleted, stepNumber}) => (
            <span className={marker} role="presentation">
              {isCompleted ? (
                <CheckIcon />
              ) : (
                <span role="presentation" aria-hidden="true">
                  {stepNumber}
                </span>
              )}
              <ProgressListItemContent>
                <span>{step.label}</span>
              </ProgressListItemContent>
            </span>
          )}
        </ProgressListItem>
      ))}
    </ProgressList>
  )
};

export const CurrentLast: Story = {
  args: {
    selectedKey: 'advanced'
  },
  render: args => (
    <ProgressList {...args} aria-label="Email domain setup">
      {steps.map(step => (
        <ProgressListItem key={step.id} id={step.id}>
          {({isCompleted, stepNumber}) => (
            <span className={marker} role="presentation">
              {isCompleted ? (
                <CheckIcon />
              ) : (
                <span role="presentation" aria-hidden="true">
                  {stepNumber}
                </span>
              )}
              <ProgressListItemContent>
                <span>{step.label}</span>
              </ProgressListItemContent>
            </span>
          )}
        </ProgressListItem>
      ))}
    </ProgressList>
  )
};
