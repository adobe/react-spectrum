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

import {act, render} from '@react-spectrum/test-utils-internal';
import {ProgressList, ProgressListItem, ProgressListItemContent} from '../src/ProgressList';
import React from 'react';

const steps = [
  {id: 'domain', label: 'Domain'},
  {id: 'dns', label: 'DNS'},
  {id: 'advanced', label: 'Advanced'}
];

function renderProgressList(listProps = {}, itemProps = {}) {
  return render(
    <ProgressList selectedKey="dns" aria-label="Setup" {...listProps}>
      {steps.map(step => (
        <ProgressListItem key={step.id} id={step.id} {...itemProps}>
          <ProgressListItemContent>{step.label}</ProgressListItemContent>
        </ProgressListItem>
      ))}
    </ProgressList>
  );
}

describe('ProgressList', () => {
  beforeAll(() => {
    jest.useFakeTimers();
    Element.prototype.getAnimations = jest.fn().mockImplementation(() => []);
  });

  afterEach(() => {
    jest.clearAllMocks();
    act(() => jest.runAllTimers());
  });

  afterAll(() => {
    jest.restoreAllMocks();
  });

  it('should render with default classes', () => {
    let {getByRole, getAllByRole} = renderProgressList();
    expect(getByRole('list')).toHaveClass('react-aria-ProgressList');

    for (let item of getAllByRole('listitem')) {
      expect(item).toHaveClass('react-aria-ProgressListItem');
    }
  });

  it('should render with custom classes', () => {
    let {getByRole, getAllByRole} = renderProgressList({className: 'steps'}, {className: 'step'});
    expect(getByRole('list')).toHaveClass('steps');

    for (let item of getAllByRole('listitem')) {
      expect(item).toHaveClass('step');
    }
  });

  it('should mark earlier steps as completed and the selected step as current', () => {
    let {getAllByRole} = renderProgressList();
    let items = getAllByRole('listitem');

    expect(items[0]).toHaveAttribute('data-completed');
    expect(items[0]).not.toHaveAttribute('data-current');
    expect(items[0]).not.toHaveAttribute('aria-current');

    expect(items[1]).toHaveAttribute('data-current');
    expect(items[1]).toHaveAttribute('aria-current', 'step');
    expect(items[1]).not.toHaveAttribute('data-completed');

    expect(items[2]).not.toHaveAttribute('data-completed');
    expect(items[2]).not.toHaveAttribute('data-current');
  });

  it('should update the completed and current steps when selectedKey changes', () => {
    let {getAllByRole, rerender} = renderProgressList({selectedKey: 'advanced'});
    let items = getAllByRole('listitem');
    expect(items[0]).toHaveAttribute('data-completed');
    expect(items[1]).toHaveAttribute('data-completed');
    expect(items[2]).toHaveAttribute('data-current');

    rerender(
      <ProgressList selectedKey="domain" aria-label="Setup">
        {steps.map(step => (
          <ProgressListItem key={step.id} id={step.id}>
            <ProgressListItemContent>{step.label}</ProgressListItemContent>
          </ProgressListItem>
        ))}
      </ProgressList>
    );

    items = getAllByRole('listitem');
    expect(items[0]).toHaveAttribute('data-current');
    expect(items[1]).not.toHaveAttribute('data-completed');
    expect(items[2]).not.toHaveAttribute('data-completed');
  });

  it("should mark no step as completed or current when selectedKey isn't in the collection", () => {
    let {getAllByRole} = renderProgressList({selectedKey: 'nope'});

    for (let item of getAllByRole('listitem')) {
      expect(item).not.toHaveAttribute('data-completed');
      expect(item).not.toHaveAttribute('data-current');
    }
  });

  it('should provide isCurrent, isCompleted and the step number to render props', () => {
    let {getAllByRole} = render(
      <ProgressList selectedKey="dns" aria-label="Setup" items={steps}>
        {() => (
          <ProgressListItem
            className={({isCurrent, isCompleted}) =>
              isCurrent ? 'current' : isCompleted ? 'completed' : 'upcoming'
            }
            style={({stepNumber}) => ({order: stepNumber})}>
            {({stepNumber}) => (
              <ProgressListItemContent>{`Step ${stepNumber}`}</ProgressListItemContent>
            )}
          </ProgressListItem>
        )}
      </ProgressList>
    );

    let items = getAllByRole('listitem');
    expect(items.map(item => item.className)).toEqual(['completed', 'current', 'upcoming']);
    expect(items.map(item => item.style.order)).toEqual(['1', '2', '3']);
    expect(getAllByRole('img').map(content => content.textContent)).toEqual([
      'Step 1',
      'Step 2',
      'Step 3'
    ]);
  });

  it('should support refs', () => {
    let listRef = React.createRef<HTMLOListElement>();
    let itemRef = React.createRef<HTMLLIElement>();
    let {getByRole} = render(
      <ProgressList selectedKey="a" aria-label="Setup" ref={listRef}>
        <ProgressListItem id="a" ref={itemRef}>
          <ProgressListItemContent>A</ProgressListItemContent>
        </ProgressListItem>
      </ProgressList>
    );

    expect(listRef.current).toBe(getByRole('list'));
    expect(itemRef.current).toBe(getByRole('listitem'));
  });

  it('should not forward the step id to the DOM', () => {
    let {getAllByRole} = renderProgressList();

    for (let item of getAllByRole('listitem')) {
      expect(item).not.toHaveAttribute('id');
    }
  });

  it('should expose each ProgressListItemContent as a non-focusable image labelled with its step state', () => {
    let {getAllByRole} = render(
      <ProgressList selectedKey="dns" aria-label="Setup" items={steps}>
        {step => (
          <ProgressListItem>
            <ProgressListItemContent>{step.label}</ProgressListItemContent>
          </ProgressListItem>
        )}
      </ProgressList>
    );

    let contents = getAllByRole('img');
    expect(contents[0]).toHaveAccessibleName('Completed Domain');
    expect(contents[1]).toHaveAccessibleName('Current DNS');
    expect(contents[2]).toHaveAccessibleName('Not completed Advanced');
    for (let content of contents) {
      expect(content).not.toHaveAttribute('tabindex');
    }
  });
});
