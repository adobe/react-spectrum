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

import {AriaModalOverlayProps, useModalOverlay} from 'react-aria/useModalOverlay';
import {
  ClassNameOrFunction,
  ContextValue,
  dom,
  Provider,
  RenderProps,
  SlotProps,
  useContextProps,
  useRenderProps
} from './utils';
import {
  DialogContext,
  DialogProps,
  InternalDialogTriggerRefContext,
  OverlayTriggerStateContext
} from './Dialog';
import {DismissButton, Overlay} from 'react-aria/Overlay';
import {
  DOMAttributes,
  FocusableElement,
  forwardRefType,
  GlobalDOMAttributes,
  RefObject
} from '@react-types/shared';
import {filterDOMProps} from 'react-aria/filterDOMProps';
import {isScrollable} from 'react-aria/private/utils/isScrollable';
import {mergeProps} from 'react-aria/mergeProps';
import {mergeRefs} from 'react-aria/mergeRefs';
import {Modality} from 'react-aria/useFocusVisible';
import {
  OverlayTriggerProps,
  OverlayTriggerState,
  useOverlayTriggerState
} from 'react-stately/useOverlayTriggerState';
import React, {
  createContext,
  ForwardedRef,
  forwardRef,
  useContext,
  useMemo,
  useRef,
  useState
} from 'react';
import {runAfterKeyboard} from 'react-aria/private/utils/runAfterKeyboard';
import {useEnterAnimation, useExitAnimation} from 'react-aria/private/utils/animation';
import {useIsSSR} from 'react-aria/SSRProvider';
import {useLayoutEffect} from 'react-aria/private/utils/useLayoutEffect';
import {useObjectRef} from 'react-aria/useObjectRef';
import {useViewportSize} from 'react-aria/private/utils/useViewportSize';

export interface ModalOverlayProps
  extends
    AriaModalOverlayProps,
    OverlayTriggerProps,
    RenderProps<ModalRenderProps>,
    SlotProps,
    GlobalDOMAttributes<HTMLDivElement> {
  /**
   * The CSS [className](https://developer.mozilla.org/en-US/docs/Web/API/Element/className) for the
   * element. A function may be provided to compute the class based on component state.
   *
   * @default 'react-aria-ModalOverlay'
   */
  className?: ClassNameOrFunction<ModalRenderProps>;
  /**
   * Whether the modal is currently performing an entry animation.
   */
  isEntering?: boolean;
  /**
   * Whether the modal is currently performing an exit animation.
   */
  isExiting?: boolean;
  /**
   * Callback when the modal starts entering. Return a promise to indicate when the entry animation
   * has completed.
   */
  onEnter?: (element: HTMLElement) => void | Promise<void>;
  /**
   * Callback when the modal starts exiting. Return a promise to indicate when the exit animation
   * has completed.
   */
  onExit?: (element: HTMLElement) => void | Promise<void>;
  /**
   * The container element in which the overlay portal will be placed. This may have unknown
   * behavior depending on where it is portalled to.
   *
   * @deprecated - Use a parent UNSAFE_PortalProvider to set your portal container instead.
   * @default document.body
   */
  UNSTABLE_portalContainer?: Element;
  /**
   * Where focus goes when the modal closes. By default, focus returns to the element that was
   * focused when the modal opened. Pass a ref or a function to choose another element, for
   * example when that element was removed while the modal was open. A function receives the
   * current interaction modality and the element focus is about to return to by default, or
   * `null` if there is none. If not provided and there is nowhere else to return focus to, such
   * as when the modal was open on mount, focus returns to the DialogTrigger's trigger.
   */
  restoreFocus?:
    | RefObject<FocusableElement | null>
    | ((details: {
        modality: Modality | null;
        defaultTarget: FocusableElement | null;
      }) => FocusableElement | null);
  /**
   * Whether to wait until the entry animation completes before hiding content outside the modal
   * and moving focus into it.
   *
   * @private
   */
  UNSTABLE_deferUntilEntered?: boolean;
}

interface InternalModalContextValue {
  modalProps: DOMAttributes;
  modalRef: RefObject<HTMLDivElement | null>;
  isOpen: boolean;
  isExiting: boolean;
  isDismissable?: boolean;
  onExitRef?: RefObject<ModalOverlayProps['onExit'] | null>;
}

export const ModalContext = createContext<ContextValue<ModalOverlayProps, HTMLDivElement>>(null);
export const InternalModalContext = createContext<InternalModalContextValue | null>(null);

export interface ModalRenderProps {
  /**
   * Whether the modal is currently entering. Use this to apply animations.
   *
   * @selector [data-entering]
   */
  isEntering: boolean;
  /**
   * Whether the modal is currently exiting. Use this to apply animations.
   *
   * @selector [data-exiting]
   */
  isExiting: boolean;
  /**
   * State of the modal.
   */
  state: OverlayTriggerState;
}

/**
 * A modal is an overlay element which blocks interaction with elements outside it.
 */
export const Modal = /*#__PURE__*/ (forwardRef as forwardRefType)(function Modal(
  props: ModalOverlayProps,
  ref: ForwardedRef<HTMLDivElement>
) {
  let ctx = useContext(InternalModalContext);

  if (ctx) {
    if (
      process.env.NODE_ENV !== 'production' &&
      (props.onOpenChange || props.defaultOpen !== undefined || props.isOpen !== undefined)
    ) {
      // create a list of props that are passed in but not allowed when using an external ModalOverlay
      const invalidSet = new Set([
        'isDismissable',
        'isKeyboardDismissDisabled',
        'isOpen',
        'defaultOpen',
        'onOpenChange',
        'isEntering',
        'isExiting',
        'UNSTABLE_portalContainer',
        'shouldCloseOnInteractOutside',
        'restoreFocus'
      ]);
      const invalidProps = Object.keys(props).filter(key => invalidSet.has(key));
      console.warn(
        `This modal is already wrapped in a ModalOverlay, props [${invalidProps.join(', ')}] should be placed on the ModalOverlay instead.`
      );
    }
    return (
      <ModalContent {...props} modalRef={ref}>
        {props.children}
      </ModalContent>
    );
  }

  let {
    isDismissable,
    isKeyboardDismissDisabled,
    isOpen,
    defaultOpen,
    onOpenChange,
    children,
    isEntering,
    isExiting,
    UNSTABLE_portalContainer,
    shouldCloseOnInteractOutside,
    restoreFocus,
    ...otherProps
  } = props;

  return (
    <ModalOverlay
      isDismissable={isDismissable}
      isKeyboardDismissDisabled={isKeyboardDismissDisabled}
      isOpen={isOpen}
      defaultOpen={defaultOpen}
      onOpenChange={onOpenChange}
      isEntering={isEntering}
      isExiting={isExiting}
      UNSTABLE_portalContainer={UNSTABLE_portalContainer}
      shouldCloseOnInteractOutside={shouldCloseOnInteractOutside}
      restoreFocus={restoreFocus}>
      <ModalContent {...otherProps} modalRef={ref}>
        {children}
      </ModalContent>
    </ModalOverlay>
  );
});

interface ModalOverlayInnerProps extends ModalOverlayProps {
  overlayRef: RefObject<HTMLDivElement | null>;
  modalRef: RefObject<HTMLDivElement | null>;
  state: OverlayTriggerState;
  isExiting: boolean;
  onExitRef?: RefObject<ModalOverlayProps['onExit'] | null>;
}

function ModalOverlayWithForwardRef(props: ModalOverlayProps, ref: ForwardedRef<HTMLDivElement>) {
  [props, ref] = useContextProps(props, ref, ModalContext);
  let contextState = useContext(OverlayTriggerStateContext);
  let triggerRef = useContext(InternalDialogTriggerRefContext);
  let localState = useOverlayTriggerState(props);
  let state =
    props.isOpen != null || props.defaultOpen != null || !contextState ? localState : contextState;
  if (state === contextState) {
    if (
      process.env.NODE_ENV !== 'production' &&
      (props.onOpenChange || props.defaultOpen !== undefined || props.isOpen !== undefined)
    ) {
      console.warn(
        'This modals state is controlled by a trigger, place onOpenChange on the trigger instead.'
      );
    }
  }

  let objectRef = useObjectRef(ref);
  let modalRef = useRef<HTMLDivElement>(null);
  let isOverlayExiting = useExitAnimation(objectRef, state.isOpen, props.onExit);
  let onExitRef = useRef<ModalOverlayProps['onExit'] | null>(null);
  let isModalExiting = useExitAnimation(modalRef, state.isOpen, element =>
    onExitRef.current?.(element)
  );
  let isExiting = isOverlayExiting || isModalExiting || props.isExiting || false;
  let isSSR = useIsSSR();

  if ((!state.isOpen && !isExiting) || isSSR) {
    return null;
  }

  // Fall back to the trigger when there is nothing else to restore focus to,
  // e.g. when the modal was open on mount.
  let restoreFocus = props.restoreFocus;
  if (restoreFocus == null && triggerRef && state === contextState) {
    restoreFocus = ({defaultTarget}) => defaultTarget ?? triggerRef.current;
  }

  return (
    <ModalOverlayInner
      {...props}
      restoreFocus={restoreFocus}
      state={state}
      isExiting={isExiting}
      overlayRef={objectRef}
      modalRef={modalRef}
      onExitRef={onExitRef}
    />
  );
}

/**
 * A ModalOverlay is a wrapper for a Modal which allows customizing the backdrop element.
 */
export const ModalOverlay = /*#__PURE__*/ (forwardRef as forwardRefType)(
  ModalOverlayWithForwardRef
);

function ModalOverlayInner({
  UNSTABLE_portalContainer,
  UNSTABLE_deferUntilEntered,
  ...props
}: ModalOverlayInnerProps) {
  let modalRef = props.modalRef;
  let {state} = props;

  let [isOpen, setIsOpen] = useState(false);
  let entering =
    useEnterAnimation(props.overlayRef, isOpen, props.onEnter) || props.isEntering || false;
  let isDeferred = !!UNSTABLE_deferUntilEntered && (!isOpen || entering);
  let {modalProps, underlayProps} = useModalOverlay(
    {...props, isEntering: isDeferred},
    state,
    modalRef
  );

  // Pass the entering state to the dialog so it waits to move focus until the modal has entered.
  let dialogContext = useContext(DialogContext);
  let mergedDialogContext = UNSTABLE_deferUntilEntered
    ? mergeDialogContext(dialogContext, {isEntering: isDeferred})
    : dialogContext;

  let renderProps = useRenderProps({
    ...props,
    defaultClassName: 'react-aria-ModalOverlay',
    values: {
      isEntering: entering,
      isExiting: props.isExiting,
      state
    }
  });

  let viewport = useViewportSize();
  let pageWidth: number | undefined = undefined;
  let pageHeight: number | undefined = undefined;
  if (typeof document !== 'undefined') {
    let scrollingElement = isScrollable(document.body)
      ? document.body
      : document.scrollingElement || document.documentElement;
    // Prevent Firefox from adding scrollbars when the page has a fractional width/height.
    let fractionalWidthDifference = scrollingElement.getBoundingClientRect().width % 1;
    let fractionalHeightDifference = scrollingElement.getBoundingClientRect().height % 1;
    pageWidth = scrollingElement.scrollWidth - fractionalWidthDifference;
    pageHeight = scrollingElement.scrollHeight - fractionalHeightDifference;
  }

  let style = {
    ...renderProps.style,
    '--visual-viewport-width': viewport.width + 'px',
    '--visual-viewport-height': viewport.height + 'px',
    '--page-width': pageWidth !== undefined ? pageWidth + 'px' : undefined,
    '--page-height': pageHeight !== undefined ? pageHeight + 'px' : undefined
  };

  // Since an auto-focused input may open the OSK, we defer the reveal, as a courtesy, to avoid layout shift.
  useLayoutEffect(() => runAfterKeyboard(() => setIsOpen(true)), []);

  // oxlint-disable react/react-compiler
  return (
    <Overlay
      isExiting={props.isExiting}
      portalContainer={UNSTABLE_portalContainer}
      restoreFocus={props.restoreFocus}>
      <dom.div
        {...mergeProps(filterDOMProps(props, {global: true}), underlayProps)}
        {...renderProps}
        style={style}
        ref={props.overlayRef}
        data-entering={entering || undefined}
        data-exiting={props.isExiting || undefined}>
        <Provider
          values={[
            [
              InternalModalContext,
              {
                modalProps,
                modalRef,
                isExiting: props.isExiting,
                onExitRef: props.onExitRef,
                isOpen,
                isDismissable: props.isDismissable
              }
            ],
            [OverlayTriggerStateContext, state],
            [DialogContext, mergedDialogContext]
          ]}>
          {renderProps.children}
        </Provider>
      </dom.div>
    </Overlay>
  );
  // oxlint-enable react/react-compiler
}

function mergeDialogContext(
  context: ContextValue<DialogProps, HTMLElement>,
  props: Partial<DialogProps>
): ContextValue<DialogProps, HTMLElement> {
  if (context && 'slots' in context && context.slots) {
    let slots = {};
    for (let key in context.slots) {
      slots[key] = {...context.slots[key], ...props};
    }
    return {...context, slots};
  }
  return {...context, ...props};
}

interface ModalContentProps
  extends RenderProps<ModalRenderProps>, GlobalDOMAttributes<HTMLDivElement> {
  /**
   * The CSS [className](https://developer.mozilla.org/en-US/docs/Web/API/Element/className) for the
   * element. A function may be provided to compute the class based on component state.
   *
   * @default 'react-aria-ModalContent'
   */
  className?: ClassNameOrFunction<ModalRenderProps>;
  modalRef: ForwardedRef<HTMLDivElement>;
  onEnter?: (element: HTMLElement) => void;
  onExit?: (element: HTMLElement) => void;
}

function ModalContent(props: ModalContentProps) {
  let {modalProps, modalRef, isExiting, onExitRef, isDismissable, isOpen} =
    useContext(InternalModalContext)!;
  let state = useContext(OverlayTriggerStateContext)!;
  let mergedRefs = useMemo(() => mergeRefs(props.modalRef, modalRef), [props.modalRef, modalRef]);

  let ref = useObjectRef(mergedRefs);
  let entering = useEnterAnimation(ref, isOpen, props.onEnter);
  let renderProps = useRenderProps({
    ...props,
    defaultClassName: 'react-aria-Modal',
    values: {
      isEntering: entering,
      isExiting,
      state
    }
  });

  useLayoutEffect(() => {
    if (onExitRef) {
      onExitRef.current = props.onExit;
    }
  });

  return (
    <dom.div
      {...mergeProps(filterDOMProps(props, {global: true}), modalProps)}
      {...renderProps}
      ref={ref}
      data-entering={entering || undefined}
      data-exiting={isExiting || undefined}>
      {isDismissable && <DismissButton onDismiss={state.close} />}
      {renderProps.children}
    </dom.div>
  );
}
