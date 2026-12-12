/*
 * Copyright 2024 Adobe. All rights reserved.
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
  AnchorHTMLAttributes,
  ButtonHTMLAttributes,
  ElementType,
  HTMLAttributes,
  InputHTMLAttributes
} from 'react';
import {
  AriaLabelingProps,
  DOMAttributes,
  FocusableElement,
  Key,
  Orientation,
  RefObject
} from '@react-types/shared';
import {AriaToggleButtonProps, ToggleButtonAria, useToggleButton} from './useToggleButton';
import {getEventTarget, nodeContains} from '../utils/shadowdom/DOMFunctions';
import {getFocusableTreeWalker} from '../focus/FocusScope';
import {getInteractionModality} from '../interactions/useFocusVisible';
import {ToggleGroupProps, ToggleGroupState} from 'react-stately/useToggleGroupState';
import {ToggleState} from 'react-stately/useToggleState';
import {useToolbar} from '../toolbar/useToolbar';

export interface AriaToggleButtonGroupProps extends ToggleGroupProps, AriaLabelingProps {
  /**
   * The orientation of the the toggle button group.
   *
   * @default 'horizontal'
   */
  orientation?: Orientation;
}

export interface ToggleButtonGroupAria {
  /**
   * Props for the toggle button group container.
   */
  groupProps: DOMAttributes;
}

/**
 * Provides the behavior and accessibility implementation for a toggle button group component.
 * Toggle button groups allow users to select one or more options from a group.
 *
 * @param props - Props for the toggle button group.
 * @param state - State for the toggle button group, as returned by `useToggleGroupState`.
 * @param ref - A ref to the toggle button group element.
 */
export function useToggleButtonGroup(
  props: AriaToggleButtonGroupProps,
  state: ToggleGroupState,
  ref: RefObject<HTMLElement | null>
): ToggleButtonGroupAria {
  let {isDisabled} = props;
  let {toolbarProps} = useToolbar(props, ref);

  let onFocusCapture = toolbarProps.onFocusCapture;
  if (state.selectionMode === 'single' && onFocusCapture) {
    let toolbarOnFocusCapture = onFocusCapture;
    onFocusCapture = e => {
      if (
        !nodeContains(e.currentTarget, e.relatedTarget) &&
        nodeContains(ref.current, getEventTarget(e)) &&
        getInteractionModality() === 'keyboard' &&
        state.selectedKeys.size > 0 &&
        ref.current
      ) {
        let walker = getFocusableTreeWalker(ref.current, {
          accept: node =>
            node.getAttribute('role') === 'radio' &&
            node.getAttribute('aria-checked') === 'true' &&
            node.getAttribute('aria-disabled') !== 'true'
        });
        let selected = walker.nextNode() as FocusableElement | null;
        if (selected) {
          if (selected !== getEventTarget(e)) {
            selected.focus();
          }
          return;
        }
      }
      toolbarOnFocusCapture(e);
    };
  }

  return {
    groupProps: {
      ...toolbarProps,
      onFocusCapture,
      role: state.selectionMode === 'single' ? 'radiogroup' : toolbarProps.role,
      'aria-disabled': isDisabled
    }
  };
}

export interface AriaToggleButtonGroupItemProps<E extends ElementType = 'button'> extends Omit<
  AriaToggleButtonProps<E>,
  'id' | 'isSelected' | 'defaultSelected' | 'onChange'
> {
  /** An identifier for the item in the `selectedKeys` of a ToggleButtonGroup. */
  id: Key;
}

export interface AriaToggleButtonGroupItemOptions<E extends ElementType> extends Omit<
  AriaToggleButtonGroupItemProps<E>,
  'children'
> {}

// Order with overrides is important: 'button' should be default
export function useToggleButtonGroupItem(
  props: AriaToggleButtonGroupItemOptions<'button'>,
  state: ToggleGroupState,
  ref: RefObject<HTMLButtonElement | null>
): ToggleButtonAria<ButtonHTMLAttributes<HTMLButtonElement>>;
export function useToggleButtonGroupItem(
  props: AriaToggleButtonGroupItemOptions<'a'>,
  state: ToggleGroupState,
  ref: RefObject<HTMLAnchorElement | null>
): ToggleButtonAria<AnchorHTMLAttributes<HTMLAnchorElement>>;
export function useToggleButtonGroupItem(
  props: AriaToggleButtonGroupItemOptions<'div'>,
  state: ToggleGroupState,
  ref: RefObject<HTMLDivElement | null>
): ToggleButtonAria<HTMLAttributes<HTMLDivElement>>;
export function useToggleButtonGroupItem(
  props: AriaToggleButtonGroupItemOptions<'input'>,
  state: ToggleGroupState,
  ref: RefObject<HTMLInputElement | null>
): ToggleButtonAria<InputHTMLAttributes<HTMLInputElement>>;
export function useToggleButtonGroupItem(
  props: AriaToggleButtonGroupItemOptions<'span'>,
  state: ToggleGroupState,
  ref: RefObject<HTMLSpanElement | null>
): ToggleButtonAria<HTMLAttributes<HTMLSpanElement>>;
export function useToggleButtonGroupItem(
  props: AriaToggleButtonGroupItemOptions<ElementType>,
  state: ToggleGroupState,
  ref: RefObject<Element | null>
): ToggleButtonAria<DOMAttributes>;
/**
 * Provides the behavior and accessibility implementation for a toggle button component.
 * ToggleButtons allow users to toggle a selection on or off, for example switching between two
 * states or modes.
 */
export function useToggleButtonGroupItem(
  props: AriaToggleButtonGroupItemOptions<ElementType>,
  state: ToggleGroupState,
  ref: RefObject<any>
): ToggleButtonAria<HTMLAttributes<any>> {
  let toggleState: ToggleState = {
    isSelected: state.selectedKeys.has(props.id),
    defaultSelected: false,
    setSelected(isSelected) {
      state.setSelected(props.id, isSelected);
    },
    toggle() {
      state.toggleKey(props.id);
    }
  };

  let {isPressed, isSelected, isDisabled, buttonProps} = useToggleButton(
    {
      ...props,
      id: undefined,
      isDisabled: props.isDisabled || state.isDisabled
    },
    toggleState,
    ref
  );
  if (state.selectionMode === 'single') {
    // oxlint-disable-next-line react/react-compiler
    buttonProps.role = 'radio';
    // oxlint-disable-next-line react/react-compiler
    buttonProps['aria-checked'] = toggleState.isSelected;
    // oxlint-disable-next-line react/react-compiler
    delete buttonProps['aria-pressed'];
  }

  return {
    isPressed,
    isSelected,
    isDisabled,
    buttonProps
  };
}
