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

import {ContextValue} from 'react-aria-components/slots';
import {createContext, forwardRef, ReactNode, Ref} from 'react';
import {DOMRef, DOMRefValue, GlobalDOMAttributes} from '@react-types/shared';
import {
  Wizard as RACWizard,
  WizardPanel as RACWizardPanel,
  WizardPanelProps as RACWizardPanelProps,
  WizardPanels as RACWizardPanels,
  WizardPanelsProps as RACWizardPanelsProps,
  WizardProps as RACWizardProps,
  WizardRenderProps as RACWizardRenderProps,
  WizardStep as RACWizardStep,
  WizardStepList as RACWizardStepList,
  WizardStepListProps as RACWizardStepListProps,
  WizardStepProps as RACWizardStepProps
} from 'react-aria-components/Wizard';
import {style} from '../style' with {type: 'macro'};
import {StyleProps} from './style-utils' with {type: 'macro'};
import {useDOMRef} from './useDOMRef';
import {useSpectrumContextProps} from './useSpectrumContextProps';

export interface SteplistProps
  extends
    Omit<RACWizardProps, 'className' | 'style' | 'render' | 'children' | keyof GlobalDOMAttributes>,
    StyleProps {
  /**
   * The children of the component (a SteplistSteps and optional SteplistPanels). Buttons with
   * `slot="previous"` and `slot="next"` move to the previous and next steps.
   */
  children?: ReactNode;
}

export type SteplistRenderProps = RACWizardRenderProps;

export const SteplistContext =
  createContext<ContextValue<Partial<SteplistProps>, DOMRefValue<HTMLDivElement>>>(null);

const steplist = style({});

/**
 * A steplist is a way to break a multi-step flow into discrete steps. It is composed of a step list
 * and optional panels. It renders the step list and panels as a tab list, where each step is a tab.
 */
export const Steplist = forwardRef(function Steplist(
  props: SteplistProps,
  ref: DOMRef<HTMLDivElement>
) {
  [props, ref] = useSpectrumContextProps(props, ref, SteplistContext);
  let domRef = useDOMRef(ref);
  let {UNSAFE_style, UNSAFE_className = ''} = props;

  return (
    <RACWizard
      {...props}
      ref={domRef}
      style={UNSAFE_style}
      className={(UNSAFE_className ?? '') + steplist}>
      {props.children}
    </RACWizard>
  );
});

export interface SteplistStepProps
  extends
    Omit<RACWizardStepProps, 'style' | 'render' | 'onClick' | keyof GlobalDOMAttributes | 'ref'>,
    StyleProps {
  /** The ref to the step element. */
  ref?: Ref<HTMLDivElement>;
}

/**
 * A single step within a Steplist. Renders as a tab.
 */
export function SteplistStep(props: SteplistStepProps) {
  let {UNSAFE_style, UNSAFE_className = '', className, children, ...otherProps} = props;

  return (
    <RACWizardStep
      {...otherProps}
      style={UNSAFE_style}
      className={
        className
          ? renderProps =>
              (UNSAFE_className || '') +
              (typeof className === 'function' ? className(renderProps) : className)
          : undefined
      }>
      {children}
    </RACWizardStep>
  );
}

export interface SteplistPanelProps
  extends
    Omit<RACWizardPanelProps, 'style' | 'render' | 'onClick' | keyof GlobalDOMAttributes | 'ref'>,
    StyleProps {
  /** The ref to the panel element. */
  ref?: Ref<HTMLDivElement>;
}

/**
 * A panel within a Steplist. Renders the content for a single step.
 */
export function SteplistPanel(props: SteplistPanelProps) {
  let {UNSAFE_style, UNSAFE_className = '', className, children, ...otherProps} = props;

  return (
    <RACWizardPanel
      {...otherProps}
      style={UNSAFE_style}
      className={
        className
          ? renderProps =>
              (UNSAFE_className || '') +
              (typeof className === 'function' ? className(renderProps) : className)
          : undefined
      }>
      {children}
    </RACWizardPanel>
  );
}

export interface SteplistPanelsProps<T extends object>
  extends
    Omit<
      RACWizardPanelsProps<T>,
      'style' | 'render' | 'onClick' | keyof GlobalDOMAttributes | 'ref'
    >,
    StyleProps {
  /** The ref to the panels element. */
  ref?: Ref<HTMLDivElement>;
}

/**
 * Groups multiple SteplistPanel elements.
 */
export function SteplistPanels<T extends object>(props: SteplistPanelsProps<T>) {
  let {UNSAFE_style, UNSAFE_className = '', className} = props;

  return (
    <RACWizardPanels
      {...props}
      style={UNSAFE_style}
      className={className ? (UNSAFE_className || '') + className : undefined}
    />
  );
}

export interface SteplistStepsProps<T extends object>
  extends
    Omit<
      RACWizardStepListProps<T>,
      'style' | 'render' | 'onClick' | keyof GlobalDOMAttributes | 'ref'
    >,
    StyleProps {
  /** The ref to the step list element. */
  ref?: Ref<HTMLDivElement>;
}

/**
 * A list of steps within a Steplist. Renders the step list.
 */
export function SteplistSteps<T extends object>(props: SteplistStepsProps<T>) {
  let {UNSAFE_style, UNSAFE_className = '', className, ...otherProps} = props;

  return (
    <RACWizardStepList
      {...otherProps}
      style={UNSAFE_style}
      className={
        className
          ? renderProps =>
              (UNSAFE_className || '') +
              (typeof className === 'function' ? className(renderProps) : className)
          : undefined
      }
    />
  );
}

export {WizardStateContext as SteplistStateContext} from 'react-aria-components/Wizard';

export type {
  WizardStepListRenderProps as SteplistStepsRenderProps,
  WizardStepRenderProps as SteplistStepRenderProps,
  WizardPanelRenderProps as SteplistPanelRenderProps,
  WizardState as SteplistState
} from 'react-aria-components/Wizard';

export type {Key} from '@react-types/shared';
