'use client';
import {type ReactNode, useMemo, useRef} from 'react';
import {usePreviewTrigger, type AriaPreviewTriggerProps} from 'react-aria/usePreviewTrigger';
import {useTooltipTriggerState} from 'react-stately/useTooltipTriggerState';
import type {OverlayTriggerState} from 'react-stately/useOverlayTriggerState';
import type {FocusableElement} from '@react-types/shared';
import {FocusableProvider} from 'react-aria/private/interactions/useFocusable';
import {Provider} from 'react-aria-components/slots';
import {OverlayTriggerStateContext} from 'react-aria-components/Dialog';
import {Popover, PopoverContext, type PopoverProps} from 'react-aria-components/Popover';
import './Popover.css';

export interface PreviewTriggerProps extends AriaPreviewTriggerProps {
  children: ReactNode;
  delay?: number;
  closeDelay?: number;
}

export function PreviewTrigger(props: PreviewTriggerProps) {
  let state = useTooltipTriggerState({
    ...props,
    delay: props.delay ?? 600,
    closeDelay: props.closeDelay ?? 200
  });
  let triggerRef = useRef<FocusableElement>(null);
  let popoverRef = useRef<HTMLElement>(null);
  /*- begin highlight -*/
  let {triggerProps, popoverProps} = usePreviewTrigger({...props, triggerRef, popoverRef}, state);
  /*- end highlight -*/

  let overlayState = useMemo<OverlayTriggerState>(
    () => ({
      isOpen: state.isOpen,
      open: () => state.open(),
      close: () => state.close(),
      setOpen: isOpen => (isOpen ? state.open() : state.close()),
      toggle: () => (state.isOpen ? state.close() : state.open()),
      point: null,
      setPoint: () => {}
    }),
    [state]
  );

  return (
    <Provider
      values={[
        [OverlayTriggerStateContext, overlayState],
        [
          PopoverContext,
          {
            trigger: 'PreviewTrigger',
            triggerRef,
            ref: popoverRef,
            isNonModal: true,
            shouldSkipAnimation: state.shouldSkipAnimation,
            ...popoverProps
          }
        ]
      ]}>
      <FocusableProvider {...triggerProps} ref={triggerRef}>
        {props.children}
      </FocusableProvider>
    </Provider>
  );
}

export function PreviewPopover(props: PopoverProps) {
  return <Popover className="react-aria-Popover" {...props} />;
}
