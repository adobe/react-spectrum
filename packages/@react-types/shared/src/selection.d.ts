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

import {Key} from '@react-types/shared';

export interface SingleSelection<T extends Key = Key> {
  /** Whether the collection allows empty selection. */
  disallowEmptySelection?: boolean;
  /** The currently selected key in the collection (controlled). */
  selectedKey?: T | null;
  /** The initial selected key in the collection (uncontrolled). */
  defaultSelectedKey?: T | null;
  /** Handler that is called when the selection changes. */
  onSelectionChange?: (key: T | null) => void;
}

export type SelectionMode = 'none' | 'single' | 'multiple';
export type SelectionBehavior = 'toggle' | 'replace';
export type Selection<T extends Key = Key> = 'all' | Set<T>;
export interface MultipleSelection<T extends Key = Key> {
  /** The type of selection that is allowed in the collection. */
  selectionMode?: SelectionMode;
  /** Whether the collection allows empty selection. */
  disallowEmptySelection?: boolean;
  /** The currently selected keys in the collection (controlled). */
  selectedKeys?: 'all' | Iterable<T>;
  /** The initial selected keys in the collection (uncontrolled). */
  defaultSelectedKeys?: 'all' | Iterable<T>;
  /** Handler that is called when the selection changes. */
  // Declared as a method so that handlers for a narrower key type, like `Selection<string>`, are accepted.
  onSelectionChange?(keys: Selection<T>): void;
  /** The currently disabled keys in the collection (controlled). */
  disabledKeys?: Iterable<T>;
}

export interface SpectrumSelectionProps {
  /** How selection should be displayed. */
  selectionStyle?: 'checkbox' | 'highlight';
}

export type FocusStrategy = 'first' | 'last';
export type DisabledBehavior = 'selection' | 'all';
export type NestedSelectionBehavior = 'independent' | 'linked';
