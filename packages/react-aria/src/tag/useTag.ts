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

import {AriaButtonProps} from '../button/useButton';
import {DOMAttributes, FocusableElement, Node, RefObject} from '@react-types/shared';
import {filterDOMProps} from '../utils/filterDOMProps';
import {hookData} from './useTagGroup';
import intlMessages from '../../intl/tag/*.json';
import type {ListState} from 'react-stately/useListState';
import {mergeProps} from '../utils/mergeProps';
import {SelectableItemStates} from '../selection/useSelectableItem';
import {useDescription} from '../utils/useDescription';
import {useFocusable} from '../interactions/useFocusable';
import {useGridListItem} from '../gridlist/useGridListItem';
import {useId} from '../utils/useId';
import {useInteractionModality} from '../interactions/useFocusVisible';
import {useKeyboard} from '../interactions/useKeyboard';
import {useLocalizedStringFormatter} from '../i18n/useLocalizedStringFormatter';
import {useSyntheticLinkProps} from '../utils/openLink';

export interface TagAria extends SelectableItemStates {
  /** Props for the tag row element. */
  rowProps: DOMAttributes;
  /** Props for the tag cell element. */
  gridCellProps: DOMAttributes;
  /** Props for the tag description element. */
  descriptionProps: DOMAttributes;
  /** Props for the tag remove button. */
  removeButtonProps: AriaButtonProps;
  /** Whether the tag can be removed. */
  allowsRemoving: boolean;
}

export interface AriaTagProps<T> {
  /** An object representing the tag. Contains all the relevant information that makes up the tag. */
  item: Node<T>;
}

/**
 * Provides the behavior and accessibility implementation for a tag component.
 *
 * @param props - Props to be applied to the tag.
 * @param state - State for the tag group, as returned by `useListState`.
 * @param ref - A ref to a DOM element for the tag.
 */
export function useTag<T>(
  props: AriaTagProps<T>,
  state: ListState<T>,
  ref: RefObject<FocusableElement | null>
): TagAria {
  let {item} = props;
  let stringFormatter = useLocalizedStringFormatter(intlMessages, '@react-aria/tag');
  let buttonId = useId();

  let {onRemove} = hookData.get(state) || {};
  let {rowProps, gridCellProps, descriptionProps, ...states} = useGridListItem(
    {
      node: item
    },
    state,
    ref
  );

  let isDisabled = state.disabledKeys.has(item.key) || item.props.isDisabled;
  let {keyboardProps} = useKeyboard({
    isDisabled,
    shortcuts: {
      Delete: () => {
        if (state.selectionManager.isSelected(item.key)) {
          onRemove?.(new Set(state.selectionManager.selectedKeys));
        } else {
          onRemove?.(new Set([item.key]));
        }
      },
      Backspace: () => {
        if (state.selectionManager.isSelected(item.key)) {
          onRemove?.(new Set(state.selectionManager.selectedKeys));
        } else {
          onRemove?.(new Set([item.key]));
        }
      }
    },
    allowRepeats: true
  });

  let modality = useInteractionModality();
  if (modality === 'virtual' && typeof window !== 'undefined' && 'ontouchstart' in window) {
    modality = 'pointer';
  }
  let description =
    onRemove && (modality === 'keyboard' || modality === 'virtual')
      ? stringFormatter.format('removeDescription')
      : '';
  let descProps = useDescription(description);

  let isItemFocused = item.key === state.selectionManager.focusedKey;
  let isFocused = state.selectionManager.focusedKey != null;
  let tabIndex = -1;
  if (!isDisabled && (isItemFocused || !isFocused)) {
    tabIndex = 0;
  }

  let domProps = filterDOMProps(item.props, {labelable: true});
  let linkProps = useSyntheticLinkProps(item.props);
  let {focusableProps} = useFocusable(
    {
      ...item.props,
      isDisabled
    },
    ref
  );

  let descriptions = [
    domProps['aria-describedby'],
    focusableProps['aria-describedby'],
    descProps['aria-describedby']
  ].flatMap(value => value?.split(/\s+/).filter(Boolean) ?? []);
  let ariaDescribedBy = [...new Set(descriptions)].join(' ') || undefined;
  let ariaLabelledBy = domProps['aria-labelledby']
    ? [domProps['aria-labelledby'], descriptionProps.id].filter(Boolean).join(' ')
    : rowProps['aria-labelledby'];

  return {
    removeButtonProps: {
      'aria-label': stringFormatter.format('removeButtonLabel'),
      'aria-labelledby': `${buttonId} ${rowProps.id}`,
      isDisabled,
      id: buttonId,
      onPress: () => (onRemove ? onRemove(new Set([item.key])) : null)
    },
    rowProps: mergeProps(focusableProps, rowProps, domProps, linkProps, {
      tabIndex,
      ...(onRemove ? keyboardProps : {}),
      'aria-describedby': ariaDescribedBy,
      'aria-labelledby': ariaLabelledBy
    }),
    gridCellProps: mergeProps(gridCellProps, {
      'aria-errormessage': props['aria-errormessage'],
      'aria-label': props['aria-label']
    }),
    ...states,
    descriptionProps,
    allowsRemoving: !!onRemove
  };
}
