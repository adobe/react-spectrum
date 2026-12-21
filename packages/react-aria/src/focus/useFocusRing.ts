import {DOMAttributes} from '@react-types/shared';
import {isFocusVisible, useFocusVisibleListener} from '../interactions/useFocusVisible';
import {useCallback, useEffect, useState} from 'react';
import {useFocus} from '../interactions/useFocus';
import {useFocusWithin} from '../interactions/useFocusWithin';

export interface AriaFocusRingProps {
  /**
   * Whether to show the focus ring when something
   * inside the container element has focus (true), or
   * only if the container itself has focus (false).
   *
   * @default 'false'
   */
  within?: boolean;

  /** Whether the element is a text input. */
  isTextInput?: boolean;

  /** Whether the element will be auto focused. */
  autoFocus?: boolean;
}

export interface FocusRingAria {
  /** Whether the element is currently focused. */
  isFocused: boolean;

  /** Whether keyboard focus should be visible. */
  isFocusVisible: boolean;

  /** Props to apply to the container element with the focus ring. */
  focusProps: DOMAttributes;
}

/**
 * Determines whether a focus ring should be shown to indicate keyboard focus.
 * Focus rings are visible only when the user is interacting with a keyboard,
 * not with a mouse, touch, or other input methods.
 */
export function useFocusRing(props: AriaFocusRingProps = {}): FocusRingAria {
  let {isTextInput, within} = props;
  let [focusState, setFocusState] = useState<'unfocused' | 'focused' | 'focus-visible'>(
    'unfocused'
  );
  let isFocused = focusState !== 'unfocused';

  let onFocusChange = useCallback(isFocused => {
    setFocusState(isFocused ? (isFocusVisible() ? 'focus-visible' : 'focused') : 'unfocused');
  }, []);

  useFocusVisibleListener(
    isVisible => {
      setFocusState(state =>
        state === 'unfocused' ? state : isVisible ? 'focus-visible' : 'focused'
      );
    },
    [isTextInput, isFocused],
    {enabled: isFocused, isTextInput}
  );

  useEffect(() => {
    if (focusState !== 'unfocused') {
      let nextState: 'focused' | 'focus-visible' = isFocusVisible() ? 'focus-visible' : 'focused';
      if (focusState !== nextState) {
        // Re-sync with external modality state in case it changed between focus and listener subscription.
        // oxlint-disable-next-line react/react-compiler
        setFocusState(nextState);
      }
    }
  }, [focusState]);

  let {focusProps} = useFocus({
    isDisabled: within,
    onFocusChange
  });

  let {focusWithinProps} = useFocusWithin({
    isDisabled: !within,
    onFocusWithinChange: onFocusChange
  });

  return {
    isFocused,
    isFocusVisible: focusState === 'focus-visible',
    focusProps: within ? focusWithinProps : focusProps
  };
}
