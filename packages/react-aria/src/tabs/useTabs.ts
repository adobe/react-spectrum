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

import {DOMAttributes, RefObject} from '@react-types/shared';
import {TabListState} from 'react-stately/useTabListState';
import {tabsIds} from './utils';
import {useId} from '../utils/useId';

export interface AriaTabsProps {}

export interface TabsAria {
  /** Props for the tabs container. */
  tabsProps: DOMAttributes;
}

/**
 * Provides the behavior and accessibility implementation for a tabs container.
 * Call it where the tab list state is created, so tab panels can render before the tab list.
 */
export function useTabs<T>(
  props: AriaTabsProps,
  state: TabListState<T>,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  ref: RefObject<HTMLElement | null>
): TabsAria {
  let tabsId = useId();
  tabsIds.set(state, tabsId);

  return {tabsProps: {}};
}
