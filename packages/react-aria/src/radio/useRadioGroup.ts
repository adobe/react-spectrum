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
  AriaValidationProps,
  DOMAttributes,
  DOMProps,
  InputDOMProps,
  ValidationResult
} from '@react-types/shared';
import {filterDOMProps} from '../utils/filterDOMProps';
import {getEventTarget} from '../utils/shadowdom/DOMFunctions';
import {getFocusableTreeWalker} from '../focus/FocusScope';
import {getOwnerWindow} from '../utils/domHelpers';
import {mergeProps} from '../utils/mergeProps';
import {radioGroupData} from './utils';
import {RadioGroupProps, RadioGroupState} from 'react-stately/useRadioGroupState';
import {useCallback, useState} from 'react';
import {useField} from '../label/useField';
import {useFocusWithin} from '../interactions/useFocusWithin';
import {useId} from '../utils/useId';
import {useKeyboard} from '../interactions/useKeyboard';
import {useLocale} from '../i18n/I18nProvider';

export interface AriaRadioGroupProps
  extends RadioGroupProps, InputDOMProps, DOMProps, AriaLabelingProps, AriaValidationProps {}

export interface RadioGroupAria extends ValidationResult {
  /** Props for the radio group wrapper element. */
  radioGroupProps: DOMAttributes;
  /** Props for the radio group's visible label (if any). */
  labelProps: DOMAttributes;
  /** Props for the radio group description element, if any. */
  descriptionProps: DOMAttributes;
  /** Props for the radio group error message element, if any. */
  errorMessageProps: DOMAttributes;
}

/**
 * Provides the behavior and accessibility implementation for a radio group component.
 * Radio groups allow users to select a single item from a list of mutually exclusive options.
 *
 * @param props - Props for the radio group.
 * @param state - State for the radio group, as returned by `useRadioGroupState`.
 */
export function useRadioGroup(props: AriaRadioGroupProps, state: RadioGroupState): RadioGroupAria {
  let {
    name,
    form,
    isReadOnly,
    isRequired,
    isDisabled,
    orientation = 'vertical',
    validationBehavior = 'aria'
  } = props;
  let {direction} = useLocale();

  let {isInvalid, validationErrors, validationDetails} = state.displayValidation;
  let {labelProps, fieldProps, descriptionProps, errorMessageProps} = useField({
    ...props,
    // Radio group is not an HTML input element so it
    // shouldn't be labeled by a <label> element.
    labelElementType: 'span',
    isInvalid: state.isInvalid,
    errorMessage: props.errorMessage || validationErrors
  });

  let domProps = filterDOMProps(props, {labelable: true});

  let [enabledValues, setEnabledValues] = useState(() => new Set<string>());
  let registerRadio = useCallback((value: string) => {
    setEnabledValues(values => new Set(values).add(value));
    return () => {
      setEnabledValues(values => {
        let next = new Set(values);
        next.delete(value);
        return next;
      });
    };
  }, []);
  // Keep the form value, but treat an unavailable selection like no selection for tabbing.
  let selectedFocusValue =
    state.selectedValue == null ||
    enabledValues.size === 0 ||
    enabledValues.has(state.selectedValue)
      ? state.selectedValue
      : null;
  let lastFocusedValue =
    state.lastFocusedValue == null ||
    enabledValues.size === 0 ||
    enabledValues.has(state.lastFocusedValue)
      ? state.lastFocusedValue
      : null;

  // When the radio group loses focus, reset the focusable radio to null if
  // there is no focusable selection. This allows tabbing into the group from either
  // direction to go to the first or last radio.
  let {focusWithinProps} = useFocusWithin({
    onBlurWithin(e) {
      props.onBlur?.(e);
      if (selectedFocusValue == null) {
        state.setLastFocusedValue(null);
      }
    },
    onFocusWithin: props.onFocus,
    onFocusWithinChange: props.onFocusChange
  });

  function getNextElement(nextDir: 'next' | 'prev', e) {
    let walker = getFocusableTreeWalker(e.currentTarget, {
      from: getEventTarget(e) as Element,
      accept: node => node instanceof getOwnerWindow(node).HTMLInputElement && node.type === 'radio'
    });
    let nextElem;
    if (nextDir === 'next') {
      nextElem = walker.nextNode();
      if (!nextElem) {
        walker.currentNode = e.currentTarget;
        nextElem = walker.firstChild();
      }
    } else {
      nextElem = walker.previousNode();
      if (!nextElem) {
        walker.currentNode = e.currentTarget;
        nextElem = walker.lastChild();
      }
    }

    if (nextElem) {
      // Call focus on nextElem so that keyboard navigation scrolls the radio into view
      nextElem.focus();
      // Select the radio with a click, like native radio groups do, so that change
      // events reach the radio's onChange and any ancestor listeners such as <form onChange>.
      nextElem.click();
      return true;
    }
    return false;
  }

  let {keyboardProps} = useKeyboard({
    shortcuts: {
      ArrowRight: e => {
        let nextDir: 'next' | 'prev' =
          direction === 'rtl' && orientation !== 'vertical' ? 'prev' : 'next';
        return getNextElement(nextDir, e);
      },
      ArrowLeft: e => {
        let nextDir: 'next' | 'prev' =
          direction === 'rtl' && orientation !== 'vertical' ? 'next' : 'prev';
        return getNextElement(nextDir, e);
      },
      ArrowDown: e => {
        return getNextElement('next', e);
      },
      ArrowUp: e => {
        return getNextElement('prev', e);
      }
    },
    allowRepeats: true
  });

  let defaultGroupName = useId();
  let groupName = name ?? defaultGroupName;
  radioGroupData.set(state, {
    name: groupName,
    form,
    descriptionId: descriptionProps.id,
    errorMessageId: errorMessageProps.id,
    validationBehavior,
    selectedFocusValue,
    lastFocusedValue,
    registerRadio
  });

  return {
    radioGroupProps: mergeProps(domProps, {
      // https://www.w3.org/TR/wai-aria-1.2/#radiogroup
      role: 'radiogroup',
      ...keyboardProps,
      'aria-invalid': state.isInvalid || undefined,
      'aria-errormessage': props['aria-errormessage'],
      'aria-readonly': isReadOnly || undefined,
      'aria-required': isRequired || undefined,
      'aria-disabled': isDisabled || undefined,
      'aria-orientation': orientation,
      ...fieldProps,
      ...focusWithinProps
    }),
    labelProps,
    descriptionProps,
    errorMessageProps,
    isInvalid,
    validationErrors,
    validationDetails
  };
}
