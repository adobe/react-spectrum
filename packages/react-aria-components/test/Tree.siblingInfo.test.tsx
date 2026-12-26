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

import {Button} from '../src/Button';
import {Collection} from 'react-aria/Collection';
import React from 'react';
import {render} from '@testing-library/react';
import {
  Tree,
  TreeHeader,
  TreeItem,
  TreeItemContent,
  TreeLoadMoreItem,
  TreeSection
} from '../src/Tree';

let Item = ({id, children, title}: any) => (
  <TreeItem id={id} textValue={title}>
    <TreeItemContent>
      <Button slot="chevron">v</Button>
      {title}
    </TreeItemContent>
    {children}
  </TreeItem>
);

function attrs(container: HTMLElement) {
  return [...container.querySelectorAll('[role=row]')].map(r => [
    r.getAttribute('aria-label') ?? r.textContent,
    r.getAttribute('aria-posinset'),
    r.getAttribute('aria-setsize')
  ]);
}

describe('Tree aria-setsize/aria-posinset sibling info', () => {
  it('computes root and nested set sizes, excluding content nodes and loaders', () => {
    let {container} = render(
      <Tree aria-label="t" defaultExpandedKeys={['a', 'b']}>
        <Item id="a" title="A">
          <Item id="a1" title="A1" />
          <Item id="a2" title="A2" />
          <TreeLoadMoreItem isLoading>Loading</TreeLoadMoreItem>
        </Item>
        <Item id="b" title="B">
          <Item id="b1" title="B1" />
        </Item>
        <Item id="c" title="C" />
        <TreeLoadMoreItem isLoading>Loading</TreeLoadMoreItem>
      </Tree>
    );
    expect(attrs(container)).toEqual([
      ['A', '1', '3'],
      ['A1', '1', '2'],
      ['A2', '2', '2'],
      [expect.stringContaining('Loading'), null, null],
      ['B', '2', '3'],
      ['B1', '1', '1'],
      ['C', '3', '3'],
      [expect.stringContaining('Loading'), null, null]
    ]);
  });

  it('updates set sizes when items are added or removed', () => {
    let make = (kids: string[], roots: string[]) => (
      <Tree aria-label="t" expandedKeys={['a']}>
        <Item id="a" title="A">
          {kids.map(k => (
            <Item key={k} id={k} title={k} />
          ))}
        </Item>
        {roots.map(k => (
          <Item key={k} id={k} title={k} />
        ))}
      </Tree>
    );
    let {container, rerender} = render(make(['a1', 'a2'], ['b']));
    let get = (label: string) =>
      [...container.querySelectorAll('[role=row]')].find(
        r => r.getAttribute('aria-label') === label
      )!;
    expect(get('a1')).toHaveAttribute('aria-setsize', '2');
    expect(get('b')).toHaveAttribute('aria-setsize', '2');

    rerender(make(['a1', 'a2', 'a3'], ['b', 'c']));
    expect(get('a1')).toHaveAttribute('aria-setsize', '3');
    expect(get('a3')).toHaveAttribute('aria-posinset', '3');
    expect(get('b')).toHaveAttribute('aria-setsize', '3');

    rerender(make(['a2'], ['b']));
    expect(get('a2')).toHaveAttribute('aria-setsize', '1');
    expect(get('a2')).toHaveAttribute('aria-posinset', '1');
    expect(get('b')).toHaveAttribute('aria-setsize', '2');
  });

  it('updates set sizes when an item is replaced by another (same collection size)', () => {
    let make = (second: string) => (
      <Tree
        aria-label="t"
        expandedKeys={['a']}
        items={[
          {
            id: 'a',
            name: 'A',
            children: [
              {id: 'a1', name: 'A1'},
              {id: second, name: second}
            ]
          },
          {id: 'b', name: 'B'}
        ]}>
        {function renderItem(item: any): any {
          return (
            <Item id={item.id} title={item.name}>
              <Collection items={item.children}>{renderItem}</Collection>
            </Item>
          );
        }}
      </Tree>
    );
    let {container, rerender} = render(make('a2'));
    let labels = () =>
      [...container.querySelectorAll('[role=row]')].map(
        r =>
          `${r.getAttribute('aria-label')}:${r.getAttribute('aria-posinset')}:${r.getAttribute('aria-setsize')}`
      );
    expect(labels()).toEqual(['A:1:2', 'A1:1:2', 'a2:2:2', 'B:2:2']);
    rerender(make('a3'));
    expect(labels()).toEqual(['A:1:2', 'A1:1:2', 'a3:2:2', 'B:2:2']);
  });

  it('keeps set sizes correct across expand/collapse', () => {
    let make = (expanded: string[]) => (
      <Tree aria-label="t" expandedKeys={expanded}>
        <Item id="a" title="A">
          <Item id="a1" title="A1">
            <Item id="a1x" title="A1x" />
            <Item id="a1y" title="A1y" />
          </Item>
          <Item id="a2" title="A2" />
        </Item>
        <Item id="b" title="B" />
      </Tree>
    );
    let {container, rerender} = render(make(['a', 'a1']));
    let snap = () => attrs(container).map(x => x.join(':'));
    expect(snap()).toEqual(['A:1:2', 'A1:1:2', 'A1x:1:2', 'A1y:2:2', 'A2:2:2', 'B:2:2']);
    rerender(make(['a']));
    expect(snap()).toEqual(['A:1:2', 'A1:1:2', 'A2:2:2', 'B:2:2']);
    rerender(make(['a', 'a1']));
    expect(snap()).toEqual(['A:1:2', 'A1:1:2', 'A1x:1:2', 'A1y:2:2', 'A2:2:2', 'B:2:2']);
  });

  it('computes set sizes relative to sections and updates them when a section changes', () => {
    let sections = (extra: boolean) => [
      {
        id: 's1',
        name: 'S1',
        children: [
          {
            id: 'p',
            name: 'P',
            children: [
              {id: 'p1', name: 'P1'},
              {id: 'p2', name: 'P2'}
            ]
          },
          {id: 'q', name: 'Q'}
        ]
      },
      {
        id: 's2',
        name: 'S2',
        children: [{id: 'r', name: 'R'}, ...(extra ? [{id: 's', name: 'S'}] : [])]
      }
    ];
    let make = (extra: boolean) => (
      <Tree aria-label="t" defaultExpandedKeys={['p']} items={sections(extra)}>
        {(section: any) => (
          <TreeSection id={section.id}>
            <TreeHeader>{section.name}</TreeHeader>
            <Collection items={section.children}>
              {function render(item: any): any {
                return (
                  <Item id={item.id} title={item.name}>
                    <Collection items={item.children}>{render}</Collection>
                  </Item>
                );
              }}
            </Collection>
          </TreeSection>
        )}
      </Tree>
    );
    let {container, rerender} = render(make(false));
    let snap = () => attrs(container).map(x => x.join(':'));
    let before = snap();
    expect(before).toEqual(['S1::', 'P:1:2', 'P1:1:2', 'P2:2:2', 'Q:2:2', 'S2::', 'R:1:1']);
    rerender(make(true));
    expect(snap()).toEqual([...before.slice(0, 6), 'R:1:2', 'S:2:2']);
  });

  it('supports falsy parent keys', () => {
    let {container} = render(
      <Tree aria-label="t" defaultExpandedKeys={[0]}>
        <Item id={0} title="Zero">
          <Item id="z1" title="Z1" />
          <Item id="z2" title="Z2" />
        </Item>
        <Item id="" title="Empty" />
      </Tree>
    );
    expect(attrs(container).map(x => x.slice(1).join(':'))).toEqual(['1:2', '1:2', '2:2', '2:2']);
  });
});
