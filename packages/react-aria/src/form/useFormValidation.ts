/*
 * Copyright 2023 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {FormValidationState} from 'react-stately/private/form/useFormValidationState';

import {getEventTarget} from '../utils/shadowdom/DOMFunctions';
import {RefObject, Validation, ValidationResult} from '@react-types/shared';
import {setInteractionModality} from '../interactions/useFocusVisible';
import {useEffect} from 'react';
import {useEffectEvent} from '../utils/useEffectEvent';
import {useLayoutEffect} from '../utils/useLayoutEffect';

type ValidatableElement = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

interface FormValidationProps<T> extends Validation<T> {
  focus?: () => void;
}

interface FormResetState {
  count: number;
  isIgnoredReset: boolean;
  originalReset: HTMLFormElement['reset'];
  hadOwnReset: boolean;
  patchedReset: HTMLFormElement['reset'];
}

const formResetStates = new WeakMap<EventTarget, FormResetState>();

function patchFormReset(form: HTMLFormElement): () => void {
  let state = formResetStates.get(form);
  if (!state) {
    // A control whose name or id is "reset" shadows form.reset, and assigning to it throws.
    if (typeof form.reset !== 'function') {
      return () => {};
    }

    let originalReset = form.reset;
    let hadOwnReset = Object.prototype.hasOwnProperty.call(form, 'reset');
    let entry: FormResetState = {
      count: 0,
      isIgnoredReset: false,
      originalReset,
      hadOwnReset,
      patchedReset: () => {
        // External code may put an earlier wrapper back on the form after the fields remounted,
        // so flag the state that the current listeners read.
        let active = formResetStates.get(form) ?? entry;
        let prevIgnored = active.isIgnoredReset;
        // React uses MessageChannel for scheduling, so ignore 'message' events.
        active.isIgnoredReset =
          !window.event ||
          (window.event.type === 'message' && getEventTarget(window.event) instanceof MessagePort);
        try {
          entry.originalReset.call(form);
        } finally {
          active.isIgnoredReset = prevIgnored;
        }
      }
    };

    // Try to detect React's automatic form reset behavior so we don't clear
    // validation errors that are returned by server actions.
    // To do this, we ignore programmatic form resets that occur outside a user event.
    // This is best-effort. There may be false positives, e.g. setTimeout.
    form.reset = entry.patchedReset;
    formResetStates.set(form, entry);
    state = entry;
  }

  state.count++;
  return () => {
    state.count--;
    if (state.count === 0) {
      formResetStates.delete(form);
      if (form.reset === state.patchedReset) {
        if (state.hadOwnReset) {
          form.reset = state.originalReset;
        } else {
          Reflect.deleteProperty(form, 'reset');
        }
      }
    }
  };
}

export function useFormValidation<T>(
  props: FormValidationProps<T>,
  state: FormValidationState,
  ref: RefObject<ValidatableElement | null> | undefined
): void {
  let {validationBehavior, focus} = props;

  // This is a useLayoutEffect so that it runs before the useEffect in useFormValidationState, which commits the validation change.
  useLayoutEffect(() => {
    if (
      validationBehavior === 'native' &&
      ref?.current &&
      'setCustomValidity' in ref.current &&
      !ref.current.disabled
    ) {
      let errorMessage = state.realtimeValidation.isInvalid
        ? state.realtimeValidation.validationErrors.join(' ') || 'Invalid value.'
        : '';
      ref.current.setCustomValidity(errorMessage);

      // Prevent default tooltip for validation message.
      // https://bugzilla.mozilla.org/show_bug.cgi?id=605277
      if (!ref.current.hasAttribute('title')) {
        ref.current.title = '';
      }

      if (!state.realtimeValidation.isInvalid) {
        state.updateValidation(getNativeValidity(ref.current));
      }
    }
  });

  let onReset = useEffectEvent((e: Event) => {
    if (!(e.currentTarget && formResetStates.get(e.currentTarget)?.isIgnoredReset)) {
      state.resetValidation();
    }
  });

  let onInvalid = useEffectEvent((e: Event) => {
    // Only commit validation if we are not already displaying one.
    // This avoids clearing server errors that the user didn't actually fix.
    if (!state.displayValidation.isInvalid) {
      state.commitValidation();
    }

    // Auto focus the first invalid input in a form, unless the error already had its default prevented.
    let form = ref?.current?.form;
    if (!e.defaultPrevented && ref && form && getFirstInvalidInput(form) === ref.current) {
      if (focus) {
        focus();
      } else {
        ref.current?.focus();
      }

      // Always show focus ring.
      setInteractionModality('keyboard');
    }

    // Prevent default browser error UI from appearing.
    e.preventDefault();
  });

  let onChange = useEffectEvent(() => {
    state.commitValidation();
  });

  useEffect(() => {
    let input = ref?.current;
    if (!input) {
      return;
    }

    let form = input.form;
    let unpatchReset = form ? patchFormReset(form) : undefined;

    // 'change' and 'reset' do not compose across shadow DOM boundaries, but these listeners are
    // intentionally scoped to this specific input/form element (not a global target), so shadow
    // root propagation does not apply here.
    input.addEventListener('invalid', onInvalid);
    // oxlint-disable-next-line rsp-rules/no-non-composing-event-listener
    input.addEventListener('change', onChange);
    // oxlint-disable-next-line rsp-rules/no-non-composing-event-listener
    form?.addEventListener('reset', onReset);
    return () => {
      input!.removeEventListener('invalid', onInvalid);
      input!.removeEventListener('change', onChange);
      form?.removeEventListener('reset', onReset);
      unpatchReset?.();
    };
  }, [ref, validationBehavior]);
}

function getValidity(input: ValidatableElement) {
  // The native ValidityState object is live, meaning each property is a getter that returns the current state.
  // We need to create a snapshot of the validity state at the time this function is called to avoid unpredictable React renders.
  let validity = input.validity;
  return {
    badInput: validity.badInput,
    customError: validity.customError,
    patternMismatch: validity.patternMismatch,
    rangeOverflow: validity.rangeOverflow,
    rangeUnderflow: validity.rangeUnderflow,
    stepMismatch: validity.stepMismatch,
    tooLong: validity.tooLong,
    tooShort: validity.tooShort,
    typeMismatch: validity.typeMismatch,
    valueMissing: validity.valueMissing,
    valid: validity.valid
  };
}

function getNativeValidity(input: ValidatableElement): ValidationResult {
  return {
    isInvalid: !input.validity.valid,
    validationDetails: getValidity(input),
    validationErrors: input.validationMessage ? [input.validationMessage] : []
  };
}

function getFirstInvalidInput(form: HTMLFormElement): ValidatableElement | null {
  for (let i = 0; i < form.elements.length; i++) {
    let element = form.elements[i] as ValidatableElement;
    if (element.validity?.valid === false) {
      return element;
    }
  }

  return null;
}
