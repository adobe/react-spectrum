'use client';
import React, {useCallback, useContext, useEffect, useRef, useState} from 'react';
import {
  Group,
  Input,
  Label,
  NumberField,
  NumberFieldStateContext,
  type LabelProps,
  type NumberFieldProps
} from 'react-aria-components/NumberField';
import {useMove} from 'react-aria/useMove';
import {useHover} from 'react-aria/useHover';
import {mergeProps} from 'react-aria/mergeProps';
import {useLocale} from 'react-aria/I18nProvider';
import {VisuallyHidden} from 'react-aria/VisuallyHidden';
import {announce} from 'react-aria/LiveAnnouncer';
import {clamp} from 'react-stately/clamp';
import {snapValueToStep} from 'react-stately/snapValueToStep';
import './ScrubbableNumberField.css';

const SCRUB_THRESHOLD = 3;

export interface ScrubLabelProps extends LabelProps {
  /** Base step increment used while scrubbing. @default 1. */
  step?: number;
  /**
   * Optional step size when holding Alt for fine scrubbing. Defaults to `step` at 0.1× pointer
   * speed.
   */
  fineStep?: number;
  /** Horizontal pointer distance in pixels per step increment. @default 2. */
  sensitivity?: number;
  /**
   * Whether scrubbing is disabled. Automatically inherits disabled/read-only state from
   * NumberField.
   */
  isDisabled?: boolean;
  /** Whether the parent field is read-only. */
  isReadOnly?: boolean;
  /** Optional accessible property name used in reset announcements (e.g. "Opacity"). */
  accessibleLabel?: string;
  /** Optional unit suffix used in reset announcements (e.g. "px", "°", "%"). */
  unit?: string;
  /** Called whenever active scrubbing starts or ends. */
  onScrubChange?: (isScrubbing: boolean) => void;
}

/**
 * A scrubbable `<Label>` for React Aria `NumberField`.
 * Dragging horizontally scrubs the field's numeric value (`Shift` for 10× coarse stepping,
 * `Alt` for 0.1× fine stepping), clicking without dragging focuses and selects the input,
 * and double-clicking resets the value to `defaultValue`.
 */
export function ScrubLabel({
  step = 1,
  fineStep,
  sensitivity = 2,
  isDisabled,
  isReadOnly,
  accessibleLabel,
  unit,
  onScrubChange,
  className,
  style,
  children,
  ...otherProps
}: ScrubLabelProps) {
  let state = useContext(NumberFieldStateContext);
  let {direction} = useLocale();
  let [isScrubbing, setIsScrubbing] = useState(false);

  let isInteractive =
    Boolean(state) && !isDisabled && !isReadOnly && (state!.canIncrement || state!.canDecrement);

  let scrubRef = useRef({
    didScrub: false,
    rawDeltaX: 0,
    accumulatedValue: 0,
    lastValue: NaN
  });
  let suppressNextClickRef = useRef(false);
  let clickResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  let bodyCursorActiveRef = useRef(false);
  let prevBodyCursorRef = useRef('');

  let lockBodyCursor = useCallback(() => {
    if (typeof document !== 'undefined' && !bodyCursorActiveRef.current) {
      prevBodyCursorRef.current = document.body.style.cursor;
      document.body.style.cursor = 'ew-resize';
      bodyCursorActiveRef.current = true;
    }
  }, []);

  let restoreBodyCursor = useCallback(() => {
    if (typeof document !== 'undefined' && bodyCursorActiveRef.current) {
      document.body.style.cursor = prevBodyCursorRef.current;
      bodyCursorActiveRef.current = false;
    }
  }, []);

  useEffect(() => {
    return () => {
      restoreBodyCursor();
      if (clickResetTimerRef.current != null) {
        clearTimeout(clickResetTimerRef.current);
      }
    };
  }, [restoreBodyCursor]);

  let {moveProps} = useMove({
    onMoveStart(e) {
      if (!state || !isInteractive || e.pointerType === 'keyboard') {
        return;
      }

      let startValue = Number.isFinite(state.numberValue)
        ? state.numberValue
        : Number.isFinite(state.defaultNumberValue)
          ? state.defaultNumberValue
          : (state.minValue ?? 0);

      scrubRef.current = {
        didScrub: false,
        rawDeltaX: 0,
        accumulatedValue: startValue,
        lastValue: startValue
      };
    },
    onMove(e) {
      if (!state || !isInteractive || e.pointerType === 'keyboard') {
        return;
      }

      let dir = direction === 'rtl' ? -1 : 1;
      let deltaX = e.deltaX * dir;
      let effectiveDelta: number;

      if (!scrubRef.current.didScrub) {
        scrubRef.current.rawDeltaX += deltaX;
        if (Math.abs(scrubRef.current.rawDeltaX) < SCRUB_THRESHOLD) {
          return;
        }
        scrubRef.current.didScrub = true;
        setIsScrubbing(true);
        onScrubChange?.(true);
        lockBodyCursor();
        effectiveDelta =
          scrubRef.current.rawDeltaX - Math.sign(scrubRef.current.rawDeltaX) * SCRUB_THRESHOLD;
      } else {
        effectiveDelta = deltaX;
      }

      let baseStep = Number.isFinite(step) && step > 0 ? step : 1;
      let pxPerStep = Number.isFinite(sensitivity) && sensitivity > 0 ? sensitivity : 2;
      let multiplier = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
      let snapStep = e.shiftKey
        ? baseStep * 10
        : e.altKey && fineStep !== undefined && Number.isFinite(fineStep) && fineStep > 0
          ? fineStep
          : baseStep;

      let min = state.minValue ?? -Infinity;
      let max = state.maxValue ?? Infinity;
      let rawNext =
        scrubRef.current.accumulatedValue + (effectiveDelta / pxPerStep) * baseStep * multiplier;
      let clampedRaw = clamp(rawNext, min, max);
      scrubRef.current.accumulatedValue = clampedRaw;

      let next = clamp(
        snapValueToStep(clampedRaw, state.minValue, state.maxValue, snapStep),
        min,
        max
      );
      if (state.maxValue != null && clampedRaw >= state.maxValue) {
        next = state.maxValue;
      }
      if (Object.is(next, -0)) {
        next = 0;
      }

      if (!Object.is(next, scrubRef.current.lastValue)) {
        scrubRef.current.lastValue = next;
        state.setNumberValue(next);
      }
    },
    onMoveEnd(e) {
      if (e.pointerType === 'keyboard') {
        return;
      }

      restoreBodyCursor();
      if (scrubRef.current.didScrub) {
        scrubRef.current.didScrub = false;
        setIsScrubbing(false);
        onScrubChange?.(false);
        suppressNextClickRef.current = true;
        if (clickResetTimerRef.current != null) {
          clearTimeout(clickResetTimerRef.current);
        }
        clickResetTimerRef.current = setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 0);
      }
    }
  });

  let {hoverProps, isHovered} = useHover({isDisabled: !isInteractive});

  let handleClick = (e: React.MouseEvent<HTMLLabelElement>) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      e.preventDefault();
      return;
    }

    if (e.detail === 1) {
      let control = e.currentTarget.control;
      if (control instanceof HTMLInputElement && !control.disabled) {
        e.preventDefault();
        control.focus();
        control.select();
      }
    }
  };

  let handleDoubleClick = (e: React.MouseEvent<HTMLLabelElement>) => {
    if (!state || !isInteractive) {
      return;
    }

    if (Number.isFinite(state.defaultNumberValue)) {
      e.preventDefault();
      let defaultVal = Object.is(state.defaultNumberValue, -0) ? 0 : state.defaultNumberValue;
      state.setNumberValue(defaultVal);
      let name = accessibleLabel || e.currentTarget.textContent?.trim();
      let formatted = `${defaultVal}${unit ?? ''}`;
      announce(name ? `${name} reset to ${formatted}` : `Reset to ${formatted}`, 'polite');
    }
  };

  let labelClassName = className ? `scrub-label ${className}` : 'scrub-label';

  return (
    <Label
      {...mergeProps(otherProps, isInteractive ? moveProps : {}, hoverProps, {
        onClick: handleClick,
        onDoubleClick: handleDoubleClick
      })}
      className={labelClassName}
      style={{touchAction: isInteractive ? 'none' : undefined, ...style}}
      data-hovered={isHovered || undefined}
      data-scrubbing={isScrubbing || undefined}
      data-disabled={!isInteractive || undefined}>
      {children}
    </Label>
  );
}

export interface ScrubbableNumberFieldProps extends Omit<
  NumberFieldProps,
  'children' | 'className'
> {
  /** Short visible prefix inside the field (e.g. "X", "Y", "W", "H", or an icon). */
  prefix: React.ReactNode;
  /** Accessible label for the field (announced to screen readers and used on reset). */
  label: string;
  /** Optional unit suffix displayed inside the field (e.g. "px", "°", "%"). */
  unit?: string;
  /** Horizontal pointer distance in pixels per step increment. @default 2. */
  sensitivity?: number;
  /** Optional step size when holding Alt for fine scrubbing. */
  fineStep?: number;
  /** Optional tooltip shown when hovering the scrubbable label. */
  scrubHint?: string;
  /** Optional CSS class name for the root `NumberField` element. */
  className?: string;
}

/**
 * A compact Figma-style `NumberField` with a scrubbable prefix label.
 */
export function ScrubbableNumberField({
  prefix,
  label,
  unit,
  step = 1,
  sensitivity = 2,
  fineStep,
  scrubHint,
  className,
  formatOptions = {maximumFractionDigits: 0},
  ...props
}: ScrubbableNumberFieldProps) {
  let [isScrubbing, setIsScrubbing] = useState(false);

  return (
    <NumberField
      {...props}
      step={step}
      formatOptions={formatOptions}
      className={className ? `scrub-number-field ${className}` : 'scrub-number-field'}>
      {({isDisabled, isReadOnly}) => (
        <Group className="scrub-field-group inset" data-scrubbing={isScrubbing || undefined}>
          <ScrubLabel
            className="scrub-field-label"
            step={step}
            fineStep={fineStep}
            sensitivity={sensitivity}
            isDisabled={isDisabled}
            isReadOnly={isReadOnly}
            accessibleLabel={label}
            unit={unit}
            title={
              scrubHint ??
              `${label}: drag to scrub (Shift ×10, Alt ×0.1), click to edit, double-click to reset`
            }
            onScrubChange={setIsScrubbing}>
            <span className="scrub-field-prefix" aria-hidden="true">
              {prefix}
            </span>
            <VisuallyHidden>{label}</VisuallyHidden>
          </ScrubLabel>
          <Input className="scrub-field-input" />
          {unit && (
            <span className="scrub-field-unit" aria-hidden="true">
              {unit}
            </span>
          )}
        </Group>
      )}
    </NumberField>
  );
}
