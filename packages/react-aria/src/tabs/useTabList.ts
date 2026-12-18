/*
 * Copyright 2020 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {
  AriaLabelingProps,
  DOMAttributes,
  DOMProps,
  Orientation,
  RefObject
} from '@react-types/shared';
import {mergeProps} from '../utils/mergeProps';
import {TabListProps, TabListState} from 'react-stately/useTabListState';
import {tabsIds} from './utils';
import {TabsKeyboardDelegate} from './TabsKeyboardDelegate';
import {useId} from '../utils/useId';
import {useLabels} from '../utils/useLabels';
import {useLocale} from '../i18n/I18nProvider';
import {useMemo} from 'react';
import {useSelectableCollection} from '../selection/useSelectableCollection';

export interface AriaTabListProps<T> extends TabListProps<T>, DOMProps, AriaLabelingProps {
  /**
   * Whether tabs are activated automatically on focus or manually.
   *
   * @default 'automatic'
   */
  keyboardActivation?: 'automatic' | 'manual';
  /**
   * The orientation of the tabs.
   *
   * @default 'horizontal'
   */
  orientation?: Orientation;
  /**
   * Whether focus should wrap around when the end/start is reached.
   *
   * @default true
   */
  shouldFocusWrap?: boolean;
}

export interface AriaTabListOptions<T> extends Omit<AriaTabListProps<T>, 'children'> {}

export interface TabListAria {
  /** Props for the tablist container. */
  tabListProps: DOMAttributes;
}

/**
 * Provides the behavior and accessibility implementation for a tab list.
 * Tabs organize content into multiple sections and allow users to navigate between them.
 */
export function useTabList<T>(
  props: AriaTabListOptions<T>,
  state: TabListState<T>,
  ref: RefObject<HTMLElement | null>
): TabListAria {
  let {
    orientation = 'horizontal',
    keyboardActivation = 'automatic',
    shouldFocusWrap = true
  } = props;
  let {collection, selectionManager: manager, disabledKeys} = state;
  let {direction} = useLocale();
  let delegate = useMemo(
    () => new TabsKeyboardDelegate({collection, ref, direction, orientation, disabledKeys}),
    [collection, ref, disabledKeys, orientation, direction]
  );

  let {collectionProps} = useSelectableCollection({
    ref,
    selectionManager: manager,
    keyboardDelegate: delegate,
    shouldFocusWrap,
    selectOnFocus: keyboardActivation === 'automatic',
    disallowEmptySelection: true,
    scrollRef: ref,
    linkBehavior: 'selection'
  });

  // Compute base id for all tabs
  let tabsId = useId();
  // RAC's TabsInner registers an id before its children render, so panels can come before the list.
  if (!tabsIds.has(state)) {
    tabsIds.set(state, tabsId);
  }

  let tabListLabelProps = useLabels({...props, id: tabsIds.get(state)});

  return {
    tabListProps: {
      ...mergeProps(collectionProps, tabListLabelProps),
      role: 'tablist',
      'aria-orientation': orientation,
      tabIndex: undefined
    }
  };
}
