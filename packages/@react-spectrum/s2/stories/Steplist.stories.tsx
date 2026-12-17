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
import React, {ReactNode} from 'react';
import {StaticColorDecorator} from './utils';
import {style} from '../style' with {type: 'macro'};
import {
  Steplist,
  SteplistPanel,
  SteplistPanels,
  SteplistStep,
  SteplistStepList
} from '../src/Steplist';

const steps = [
  {id: 'domain', label: 'Domain/Sender details'},
  {id: 'dns', label: 'Configure DNS'},
  {id: 'advanced', label: 'Advanced settings'}
];

const meta: Meta<typeof Steplist> = {
  component: Steplist,
  parameters: {
    layout: 'centered'
  },
  argTypes: {
    children: {table: {disable: true}}
  },
  decorators: [StaticColorDecorator],
  tags: ['autodocs'],
  title: 'Steplist'
};

export default meta;

type Story = StoryObj<typeof Steplist>;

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

const steplist = style({maxWidth: 600});
const stepList = style({display: 'flex', flexDirection: 'column', gap: 8});
const step = style({display: 'flex', alignItems: 'center', gap: 8});

function StepMarker({
  isCompleted,
  stepNumber
}: {
  isCompleted: boolean;
  stepNumber: number;
}): ReactNode {
  return <span aria-hidden="true">{isCompleted ? <CheckIcon /> : stepNumber}</span>;
}

export const Example: Story = {
  args: {
    defaultSelectedKey: 'dns'
  },
  render: args => (
    <div className={steplist}>
      <Steplist {...args}>
        <SteplistStepList aria-label="Email domain setup" className={stepList}>
          {steps.map(item => (
            <SteplistStep key={item.id} id={item.id} className={step}>
              {({isCompleted, stepNumber}) => (
                <>
                  <StepMarker isCompleted={isCompleted} stepNumber={stepNumber} />
                  <span>{item.label}</span>
                </>
              )}
            </SteplistStep>
          ))}
        </SteplistStepList>
        <SteplistPanels>
          {steps.map(item => (
            <SteplistPanel key={item.id} id={item.id}>
              <p>{item.label} panel</p>
            </SteplistPanel>
          ))}
        </SteplistPanels>
      </Steplist>
    </div>
  )
};

export const WithPanels: Story = {
  args: {
    defaultSelectedKey: 'domain'
  },
  render: args => (
    <div className={steplist}>
      <Steplist {...args}>
        <SteplistStepList aria-label="Email domain setup" className={stepList}>
          {steps.map(item => (
            <SteplistStep key={item.id} id={item.id} className={step}>
              {({isCompleted, stepNumber}) => (
                <>
                  <StepMarker isCompleted={isCompleted} stepNumber={stepNumber} />
                  <span>
                    {item.label} — Step {stepNumber} of {steps.length}
                  </span>
                </>
              )}
            </SteplistStep>
          ))}
        </SteplistStepList>
        <SteplistPanels>
          {steps.map(item => (
            <SteplistPanel key={item.id} id={item.id}>
              <p>{item.label} panel</p>
            </SteplistPanel>
          ))}
        </SteplistPanels>
      </Steplist>
    </div>
  )
};
