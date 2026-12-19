/*
 * Copyright 2022 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {announce} from 'react-aria/private/live-announcer/LiveAnnouncer';

import {AriaButtonProps, useButton} from 'react-aria/useButton';
import {
  ClassNameOrFunction,
  ContextValue,
  dom,
  RenderProps,
  SlotProps,
  useContextProps,
  useRenderProps
} from './utils';
import {createHideableComponent} from 'react-aria/private/collections/Hidden';
import {filterDOMProps} from 'react-aria/filterDOMProps';
import {getEventTarget, isFocusWithin} from 'react-aria/private/utils/shadowdom/DOMFunctions';
import {GlobalDOMAttributes} from '@react-types/shared';
import {HoverEvents} from '@react-types/shared';
import {mergeProps} from 'react-aria/mergeProps';
import {ProgressBarContext} from './ProgressBar';
import React, {createContext, ForwardedRef, HTMLAttributes, useEffect, useRef} from 'react';
import {useFocusRing} from 'react-aria/useFocusRing';
import {useHover} from 'react-aria/useHover';
import {useId} from 'react-aria/useId';
import {useObjectRef} from 'react-aria/useObjectRef';

export interface ButtonRenderProps {
  /**
   * Whether the button is currently hovered with a mouse.
   *
   * @selector [data-hovered]
   */
  isHovered: boolean;
  /**
   * Whether the button is currently in a pressed state.
   *
   * @selector [data-pressed]
   */
  isPressed: boolean;
  /**
   * Whether the button is focused, either via a mouse or keyboard.
   *
   * @selector [data-focused]
   */
  isFocused: boolean;
  /**
   * Whether the button is keyboard focused.
   *
   * @selector [data-focus-visible]
   */
  isFocusVisible: boolean;
  /**
   * Whether the button is disabled.
   *
   * @selector [data-disabled]
   */
  isDisabled: boolean;
  /**
   * Whether the button is currently in a pending state.
   *
   * @selector [data-pending]
   */
  isPending: boolean;
}

export interface ButtonProps
  extends
    Omit<AriaButtonProps, 'children' | 'href' | 'target' | 'rel' | 'elementType'>,
    HoverEvents,
    SlotProps,
    RenderProps<ButtonRenderProps, 'button'>,
    Omit<GlobalDOMAttributes<HTMLButtonElement>, 'onClick'> {
  /**
   * The CSS [className](https://developer.mozilla.org/en-US/docs/Web/API/Element/className) for the
   * element. A function may be provided to compute the class based on component state.
   *
   * @default 'react-aria-Button'
   */
  className?: ClassNameOrFunction<ButtonRenderProps>;
  /**
   * Whether the button is in a pending state. This disables press and hover events
   * while retaining focusability, and announces the pending state to screen readers.
   */
  isPending?: boolean;
}

export type ButtonNativeDragProps = Pick<HTMLAttributes<HTMLElement>, 'draggable'>;

interface ButtonContextValue extends ButtonProps {
  isPressed?: boolean;
  /**
   * Native drag props, only provided via context by collection items whose drag button is the
   * native drag source (e.g. pointerDragSource="handle"). Drag event handlers remain on the item.
   */
  nativeDragProps?: ButtonNativeDragProps;
}

export const ButtonContext = createContext<ContextValue<ButtonContextValue, HTMLButtonElement>>({});

/**
 * A button allows a user to perform an action, with mouse, touch, and keyboard interactions.
 */
export const Button = /*#__PURE__*/ createHideableComponent(function Button(
  props: ButtonProps,
  ref: ForwardedRef<HTMLButtonElement>
) {
  [props, ref] = useContextProps(props, ref, ButtonContext);
  let buttonRef = useObjectRef(ref);
  let ctx = props as ButtonContextValue;
  let {isPending} = ctx;
  let {buttonProps, isPressed} = useButton(props, buttonRef);
  buttonProps = useDisableInteractions(buttonProps, isPending);
  let {focusProps, isFocused, isFocusVisible} = useFocusRing(props);
  let {hoverProps, isHovered} = useHover({
    ...props,
    isDisabled: props.isDisabled || isPending
  });
  let renderValues = {
    isHovered,
    isPressed: (ctx.isPressed || isPressed) && !isPending,
    isFocused,
    isFocusVisible,
    isDisabled: props.isDisabled || false,
    isPending: isPending ?? false
  };

  let renderProps = useRenderProps({
    ...props,
    values: renderValues,
    defaultClassName: 'react-aria-Button'
  });

  let buttonId = useId(buttonProps.id);
  let progressId = useId();

  let ariaLabelledby = buttonProps['aria-labelledby'];
  if (isPending) {
    // aria-labelledby wins over aria-label
    // https://www.w3.org/TR/accname-1.2/#computation-steps
    if (ariaLabelledby) {
      ariaLabelledby = `${ariaLabelledby} ${progressId}`;
    } else if (buttonProps['aria-label']) {
      ariaLabelledby = `${buttonId} ${progressId}`;
    }
  }

  let wasPending = useRef(isPending);
  useEffect(() => {
    let message = {'aria-labelledby': ariaLabelledby || buttonId};
    if (!wasPending.current && isFocused && isPending) {
      announce(message, 'assertive');
    } else if (wasPending.current && isFocused && !isPending) {
      announce(message, 'assertive');
    }
    wasPending.current = isPending;
  }, [isPending, isFocused, ariaLabelledby, buttonId]);

  // A pending submit button keeps type="submit" so it stays a submit button for implicit submission.
  // Its own activation is canceled below, and while it is pending, Enter in a field that would
  // activate another submit button in the same form (one that comes before it) is canceled too.
  let isSubmit = buttonProps.type === 'submit';
  useEffect(() => {
    let button = buttonRef.current;
    let form = button?.form;
    if (!isPending || !isSubmit || !button || !form) {
      return;
    }
    let onClick = (e: MouseEvent) => {
      // Implicit submission dispatches a click with detail 0 on the form's default button.
      // Only cancel it when that button is another submit button and focus is in a field,
      // so activating that button directly (click, or Enter/Space while it is focused) still works.
      let submitter = getSubmitButton(getEventTarget(e));
      if (
        e.detail !== 0 ||
        !submitter ||
        submitter === button ||
        submitter.form !== form ||
        isFocusWithin(submitter)
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
    };
    form.addEventListener('click', onClick, true);
    return () => form.removeEventListener('click', onClick, true);
  }, [isPending, isSubmit, buttonRef]);

  let DOMProps = filterDOMProps(props, {global: true});
  delete DOMProps.onClick;

  return (
    <dom.button
      {...mergeProps(
        DOMProps,
        ctx.nativeDragProps,
        renderProps,
        buttonProps,
        focusProps,
        hoverProps,
        isPending && isSubmit
          ? {
              onClick: (e: React.MouseEvent) => {
                // Cancel activation of the pending button itself, including implicit submission.
                e.preventDefault();
              }
            }
          : null
      )}
      type={buttonProps.type}
      ref={buttonRef}
      id={buttonId}
      aria-labelledby={ariaLabelledby}
      slot={props.slot || undefined}
      aria-disabled={isPending ? 'true' : buttonProps['aria-disabled']}
      data-disabled={props.isDisabled || undefined}
      data-pressed={renderValues.isPressed || undefined}
      data-hovered={isHovered || undefined}
      data-focused={isFocused || undefined}
      data-pending={isPending || undefined}
      data-focus-visible={isFocusVisible || undefined}>
      <ProgressBarContext.Provider value={{id: progressId}}>
        {renderProps.children}
      </ProgressBarContext.Provider>
    </dom.button>
  );
});

function getSubmitButton(target: EventTarget | null): HTMLButtonElement | HTMLInputElement | null {
  let el =
    target instanceof Element
      ? target.closest('button, input[type="submit"], input[type="image"]')
      : null;
  if (el instanceof HTMLButtonElement) {
    return el.type === 'submit' ? el : null;
  }
  if (el instanceof HTMLInputElement) {
    return el.type === 'submit' || el.type === 'image' ? el : null;
  }
  return null;
}

// Events to preserve when isPending is true (for tooltips and other overlays)
const PRESERVED_EVENT_PATTERN =
  /Focus|Blur|Hover|Pointer(Enter|Leave|Over|Out)|Mouse(Enter|Leave|Over|Out)/;

function useDisableInteractions(props, isPending) {
  if (isPending) {
    for (const key in props) {
      if (key.startsWith('on') && !PRESERVED_EVENT_PATTERN.test(key)) {
        props[key] = undefined;
      }
    }
    props.href = undefined;
    props.target = undefined;
  }
  return props;
}
