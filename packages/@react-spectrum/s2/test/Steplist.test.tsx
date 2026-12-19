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

import {act, pointerMap, render, within} from '@react-spectrum/test-utils-internal';
import {Button} from '../src/Button';
import React from 'react';
import type {ReactNode} from 'react';
import type {DOMRefValue} from '@react-types/shared';
import userEvent from '@testing-library/user-event';
import {
  Steplist,
  SteplistPanel,
  SteplistPanels,
  SteplistStep,
  SteplistStepList
} from '../src/Steplist';
import type {SteplistProps} from '../src/Steplist';

const steps = [
  {id: 'domain', label: 'Domain'},
  {id: 'dns', label: 'DNS'},
  {id: 'advanced', label: 'Advanced'},
  {id: 'review', label: 'Review'}
];
const keys = steps.map(step => step.id);

function SteplistExample({
  stepProps,
  children,
  ...props
}: SteplistProps & {stepProps?: (step: {id: string; label: string}) => any; children?: ReactNode}) {
  return (
    <Steplist {...props}>
      <SteplistStepList aria-label="Setup">
        {steps.map(step => (
          <SteplistStep key={step.id} id={step.id} {...stepProps?.(step)}>
            {step.label}
          </SteplistStep>
        ))}
      </SteplistStepList>
      <SteplistPanels>
        {steps.map(step => (
          <SteplistPanel key={step.id} id={step.id}>
            {step.label} panel
          </SteplistPanel>
        ))}
      </SteplistPanels>
      {children}
    </Steplist>
  );
}

function getSelectedStep(tree, stepKeys = keys) {
  let tabs = tree.getAllByRole('tab');
  return stepKeys[tabs.findIndex(tab => tab.getAttribute('aria-selected') === 'true')];
}

function SteplistButtons() {
  return (
    <div>
      <Button slot="previous">Back</Button>
      <Button slot="next">Next</Button>
    </div>
  );
}

describe('Steplist', () => {
  let user;

  beforeAll(() => {
    jest.useFakeTimers();
    user = userEvent.setup({delay: null, pointerMap});
    Element.prototype.getAnimations = jest.fn().mockImplementation(() => []);
  });

  afterEach(() => {
    jest.clearAllMocks();
    act(() => jest.runAllTimers());
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  it('should render a step list and the panel of the selected step', () => {
    let tree = render(<SteplistExample />);
    let stepList = tree.getByRole('tablist');
    expect(stepList).toHaveAttribute('aria-label', 'Setup');

    let tabs = within(stepList).getAllByRole('tab');
    expect(tabs).toHaveLength(4);
    expect(getSelectedStep(tree)).toBe('domain');

    let panel = tree.getByRole('tabpanel');
    expect(panel).toHaveTextContent('Domain panel');
    expect(tabs[0]).toHaveAttribute('aria-controls', panel.id);
  });

  it('should render with default classes', () => {
    let tree = render(<SteplistExample />);
    let stepList = tree.getByRole('tablist');
    expect(stepList).toHaveClass('react-aria-WizardStepList');
    for (let step of within(stepList).getAllByRole('tab')) {
      expect(step).toHaveClass('react-aria-WizardStep');
    }

    let panel = tree.getByRole('tabpanel');
    expect(panel.parentElement).toHaveClass('react-aria-WizardPanels');
    expect(panel).toHaveClass('react-aria-WizardPanel');
  });

  it('should support uncontrolled selection', async () => {
    let onSelectionChange = jest.fn();
    let tree = render(
      <SteplistExample defaultSelectedKey="dns" onSelectionChange={onSelectionChange} />
    );
    expect(getSelectedStep(tree)).toBe('dns');
    expect(tree.getByRole('tabpanel')).toHaveTextContent('DNS panel');

    await user.click(tree.getAllByRole('tab')[0]);
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    expect(onSelectionChange).toHaveBeenLastCalledWith('domain');
    expect(getSelectedStep(tree)).toBe('domain');
    expect(tree.getByRole('tabpanel')).toHaveTextContent('Domain panel');
  });

  it('should support controlled selection', async () => {
    let onSelectionChange = jest.fn();
    let tree = render(<SteplistExample selectedKey="dns" onSelectionChange={onSelectionChange} />);

    await user.click(tree.getAllByRole('tab')[0]);
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    expect(onSelectionChange).toHaveBeenLastCalledWith('domain');
    expect(getSelectedStep(tree)).toBe('dns');
  });

  it('should identify only the selected step as the current step for assistive technology', async () => {
    let tree = render(<SteplistExample completedKeys={['domain', 'dns']} />);
    let tabs = tree.getAllByRole('tab');
    expect(tabs[0]).toHaveAttribute('aria-current', 'step');
    for (let tab of tabs.slice(1)) {
      expect(tab).not.toHaveAttribute('aria-current');
    }

    await user.click(tabs[2]);
    expect(tabs[2]).toHaveAttribute('aria-current', 'step');
    for (let tab of [tabs[0], tabs[1], tabs[3]]) {
      expect(tab).not.toHaveAttribute('aria-current');
    }
  });

  it('should base completion on the selected step by default, so going back marks later steps as not completed', async () => {
    let tree = render(<SteplistExample defaultSelectedKey="advanced" />);
    let tabs = tree.getAllByRole('tab');

    expect(tabs.map(tab => tab.textContent)).toEqual([
      'Completed Domain',
      'Completed DNS',
      'Advanced',
      'Not completed Review'
    ]);
    expect(tabs[0]).toHaveAttribute('data-completed');
    expect(tabs[1]).toHaveAttribute('data-completed');
    expect(tabs[2]).toHaveAttribute('data-current');
    expect(tabs[2]).not.toHaveAttribute('data-completed');
    expect(tabs[3]).not.toHaveAttribute('data-completed');
    expect(tabs[3]).not.toHaveAttribute('data-current');

    await user.click(tabs[0]);
    expect(tabs.map(tab => tab.textContent)).toEqual([
      'Domain',
      'Not completed DNS',
      'Not completed Advanced',
      'Not completed Review'
    ]);
    expect(tabs[0]).toHaveAttribute('data-current');
    expect(tabs[0]).not.toHaveAttribute('data-completed');
  });

  it('should provide the step state as render props', () => {
    let tree = render(
      <Steplist defaultSelectedKey="advanced">
        <SteplistStepList aria-label="Setup">
          {steps.map(step => (
            <SteplistStep
              key={step.id}
              id={step.id}
              className={({isCurrent, isCompleted, isDisabled}) =>
                isCurrent
                  ? 'current'
                  : isCompleted
                    ? 'completed'
                    : isDisabled
                      ? 'locked'
                      : 'upcoming'
              }>
              {({stepNumber}) => `${stepNumber}. ${step.label}`}
            </SteplistStep>
          ))}
        </SteplistStepList>
      </Steplist>
    );

    let tabs = tree.getAllByRole('tab');
    expect(tabs.map(tab => tab.className)).toEqual(['completed', 'completed', 'current', 'locked']);
    expect(tabs.map(tab => tab.textContent)).toEqual([
      'Completed 1. Domain',
      'Completed 2. DNS',
      '3. Advanced',
      'Not completed 4. Review'
    ]);
  });

  it('should support refs', () => {
    let steplistRef = React.createRef<DOMRefValue<HTMLDivElement>>();
    let stepListRef = React.createRef<HTMLDivElement>();
    let stepRef = React.createRef<HTMLDivElement>();
    let panelsRef = React.createRef<HTMLDivElement>();
    let panelRef = React.createRef<HTMLDivElement>();
    let tree = render(
      <Steplist ref={steplistRef}>
        <SteplistStepList ref={stepListRef} aria-label="Setup">
          <SteplistStep id="domain" ref={stepRef}>
            Domain
          </SteplistStep>
        </SteplistStepList>
        <SteplistPanels ref={panelsRef}>
          <SteplistPanel id="domain" ref={panelRef}>
            Domain panel
          </SteplistPanel>
        </SteplistPanels>
      </Steplist>
    );

    expect(stepListRef.current).toBe(tree.getByRole('tablist'));
    expect(steplistRef.current?.UNSAFE_getDOMNode()).toBe(tree.getByRole('tablist').parentElement);
    expect(stepRef.current).toBe(tree.getByRole('tab'));
    expect(panelRef.current).toBe(tree.getByRole('tabpanel'));
    expect(panelsRef.current).toBe(tree.getByRole('tabpanel').parentElement);
  });

  it('should skip disabled steps with the previous and next buttons', async () => {
    let tree = render(
      <SteplistExample disabledKeys={['dns']}>
        <SteplistButtons />
      </SteplistExample>
    );

    await user.click(tree.getByRole('button', {name: 'Next'}));
    expect(getSelectedStep(tree)).toBe('advanced');
    expect(tree.getByRole('tabpanel')).toHaveTextContent('Advanced panel');

    await user.click(tree.getByRole('button', {name: 'Back'}));
    expect(getSelectedStep(tree)).toBe('domain');
  });
});
