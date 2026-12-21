'use client';
import './StarRating.css';
import {announce} from 'react-aria/LiveAnnouncer';
import {clamp} from 'react-stately/clamp';
import {snapValueToStep} from 'react-stately/snapValueToStep';
import {
  Label,
  Slider,
  SliderOutput,
  SliderStateContext,
  SliderThumb,
  SliderTrack
} from 'react-aria-components/Slider';
import {mergeProps} from 'react-aria/mergeProps';
import React, {
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import {useHover} from 'react-aria/useHover';
import {useKeyboard} from 'react-aria/useKeyboard';
import {useLocale} from 'react-aria/I18nProvider';

const STAR_PATH =
  'M12 2.25l2.92 5.91 6.53.95-4.72 4.6 1.11 6.5L12 17.15l-5.84 3.06 1.11-6.5-4.72-4.6 6.53-.95L12 2.25z';

const useIsomorphicLayoutEffect = typeof document !== 'undefined' ? useLayoutEffect : useEffect;

export interface StarRatingProps {
  /** Visible label displayed above the star rating control. */
  label?: string;
  /** Accessible label when no visible label is provided. */
  'aria-label'?: string;
  /** Controlled rating value (0 to maxStars). */
  value?: number;
  /** Initial uncontrolled rating value. @default 0. */
  defaultValue?: number;
  /** Called whenever the rating changes during dragging, clicking, or keyboard navigation. */
  onChange?: (value: number) => void;
  /** Called when the user finishes changing the rating. */
  onChangeEnd?: (value: number) => void;
  /** Called when the pointer hover preview value changes, or null when not hovering. */
  onHoverChange?: (value: number | null) => void;
  /** Total number of stars. @default 5. */
  maxStars?: number;
  /** Whether half-star (0.5) increments are allowed. @default true. */
  allowHalf?: boolean;
  /** Disables interaction with the star rating. */
  isDisabled?: boolean;
  /** Visual size of the star icons. @default 'md' */
  size?: 'sm' | 'md' | 'lg';
  /** Whether to show the numeric rating readout. @default true. */
  showValue?: boolean;
  /** Custom formatter for the accessible aria-valuetext announcement. */
  formatValueText?: (value: number, maxStars: number) => string;
  /** Optional CSS class name for the root element. */
  className?: string;
}

export function formatRatingValueText(value: number, maxStars: number): string {
  if (value <= 0) {
    return 'No rating';
  }
  let formatted = Number.isInteger(value) ? String(value) : value.toFixed(1);
  return `${formatted} out of ${maxStars} ${maxStars === 1 ? 'star' : 'stars'}`;
}

function formatReadout(value: number, allowHalf: boolean): string {
  if (allowHalf) {
    return value.toFixed(1);
  }
  return String(Math.round(value));
}

export function StarRating({
  label,
  'aria-label': ariaLabel,
  value,
  defaultValue = 0,
  onChange,
  onChangeEnd,
  onHoverChange,
  maxStars = 5,
  allowHalf = true,
  isDisabled = false,
  size = 'md',
  showValue = true,
  formatValueText = formatRatingValueText,
  className
}: StarRatingProps) {
  let step = allowHalf ? 0.5 : 1;
  let [hoverValue, setHoverValue] = useState<number | null>(null);
  let hoverValueRef = useRef<number | null>(null);

  let updateHoverValue = useCallback(
    (next: number | null) => {
      if (hoverValueRef.current === next) {
        return;
      }
      hoverValueRef.current = next;
      setHoverValue(next);
      onHoverChange?.(next);
    },
    [onHoverChange]
  );

  return (
    <Slider
      className={className ? `star-rating ${className}` : 'star-rating'}
      aria-label={!label ? (ariaLabel ?? 'Star rating') : ariaLabel}
      minValue={0}
      maxValue={maxStars}
      step={step}
      value={value}
      defaultValue={value === undefined ? defaultValue : undefined}
      onChange={onChange}
      onChangeEnd={onChangeEnd}
      isDisabled={isDisabled}
      data-size={size}>
      {(label || showValue) && (
        <div className="star-rating-header">
          {label && <Label className="star-rating-label">{label}</Label>}
          {showValue && (
            <SliderOutput className="star-rating-output">
              {({state}) => {
                let committed = state.getThumbValue(0);
                let isDragging = state.isThumbDragging(0);
                let shown = !isDragging && hoverValue != null ? hoverValue : committed;
                let isPreview = !isDragging && hoverValue != null && hoverValue !== committed;
                return (
                  <span
                    className="star-rating-value"
                    data-empty={shown === 0 || undefined}
                    data-preview={isPreview || undefined}>
                    {formatReadout(shown, allowHalf)}
                    <span className="star-rating-max">/{maxStars}</span>
                  </span>
                );
              }}
            </SliderOutput>
          )}
        </div>
      )}

      <StarRatingTrack
        maxStars={maxStars}
        step={step}
        isDisabled={isDisabled}
        hoverValue={hoverValue}
        onHoverValueChange={updateHoverValue}
        formatValueText={formatValueText}
      />
    </Slider>
  );
}

interface StarRatingTrackProps {
  maxStars: number;
  step: number;
  isDisabled: boolean;
  hoverValue: number | null;
  onHoverValueChange: (value: number | null) => void;
  formatValueText: (value: number, maxStars: number) => string;
}

function StarRatingTrack({
  maxStars,
  step,
  isDisabled,
  hoverValue,
  onHoverValueChange,
  formatValueText
}: StarRatingTrackProps) {
  let state = useContext(SliderStateContext)!;
  let {direction} = useLocale();
  let trackRef = useRef<HTMLDivElement>(null);
  let inputRef = useRef<HTMLInputElement>(null);
  let isHoveredRef = useRef(false);

  let value = state.getThumbValue(0);
  let isDragging = state.isThumbDragging(0);
  let valueText = formatValueText(value, maxStars);

  // Keep the hidden range input's aria-valuetext descriptive (e.g. "3.5 out of 5 stars" or "No rating").
  useIsomorphicLayoutEffect(() => {
    let input = inputRef.current;
    if (input && input.getAttribute('aria-valuetext') !== valueText) {
      input.setAttribute('aria-valuetext', valueText);
    }
  });

  // Clear hover preview while dragging or when disabled.
  useEffect(() => {
    if (isDragging || isDisabled) {
      onHoverValueChange(null);
    }
  }, [isDragging, isDisabled, onHoverValueChange]);

  let {hoverProps, isHovered} = useHover({
    isDisabled,
    onHoverStart() {
      isHoveredRef.current = true;
    },
    onHoverEnd() {
      isHoveredRef.current = false;
      onHoverValueChange(null);
    }
  });

  let updateHoverFromPointer = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (
        isDisabled ||
        isDragging ||
        e.pointerType === 'touch' ||
        (!isHovered && !isHoveredRef.current)
      ) {
        return;
      }
      let track = trackRef.current;
      if (!track) {
        return;
      }
      let rect = track.getBoundingClientRect();
      if (rect.width <= 0) {
        return;
      }
      let ratio = (e.clientX - rect.left) / rect.width;
      if (direction === 'rtl') {
        ratio = 1 - ratio;
      }
      let snapped = snapValueToStep(clamp(ratio * maxStars, 0, maxStars), 0, maxStars, step);
      onHoverValueChange(snapped);
    },
    [isDisabled, isDragging, isHovered, direction, maxStars, step, onHoverValueChange]
  );

  let commitShortcutValue = useCallback(
    (nextValue: number) => {
      let clamped = snapValueToStep(clamp(nextValue, 0, maxStars), 0, maxStars, step);
      state.setThumbDragging(0, true);
      state.setThumbValue(0, clamped);
      state.setThumbDragging(0, false);
      announce(formatValueText(clamped, maxStars), 'polite');
    },
    [state, maxStars, step, formatValueText]
  );

  let shortcuts = useMemo(() => {
    let bindings: Record<string, () => void> = {
      Backspace: () => commitShortcutValue(0),
      Delete: () => commitShortcutValue(0),
      '0': () => commitShortcutValue(0)
    };
    let maxDigit = Math.min(maxStars, 9);
    for (let digit = 1; digit <= maxDigit; digit++) {
      let rating = digit;
      bindings[String(digit)] = () => commitShortcutValue(rating);
    }
    return bindings;
  }, [commitShortcutValue, maxStars]);

  let {keyboardProps: shortcutKeyboardProps} = useKeyboard({
    isDisabled,
    shortcuts
  });

  let isPreviewing = !isDragging && hoverValue != null && hoverValue !== value;
  let displayValue = !isDragging && hoverValue != null ? hoverValue : value;
  let isRtl = direction === 'rtl';

  return (
    <SliderTrack
      ref={trackRef}
      className="star-rating-track"
      data-dragging={isDragging || undefined}
      data-previewing={isPreviewing || undefined}
      render={domProps => (
        <div
          {...mergeProps(domProps, hoverProps, {
            onPointerEnter: updateHoverFromPointer,
            onPointerMove: updateHoverFromPointer
          })}
        />
      )}>
      <div className="star-rating-stars" aria-hidden="true">
        {Array.from({length: maxStars}, (_, index) => {
          let committedFill = clamp(value - index, 0, 1);
          let displayFill = clamp(displayValue - index, 0, 1);
          let isActive =
            (isDragging || isHovered) && displayValue > index && displayValue <= index + 1;

          return (
            <StarIcon
              key={index}
              committedFill={committedFill}
              displayFill={displayFill}
              isPreviewing={isPreviewing}
              isActive={isActive}
              isRtl={isRtl}
            />
          );
        })}
      </div>

      <SliderThumb
        index={0}
        inputRef={inputRef}
        className="star-rating-thumb"
        style={{
          inset: '-4px',
          left: '-4px',
          top: '-4px',
          transform: 'none'
        }}
        render={domProps => <div {...mergeProps(domProps, shortcutKeyboardProps)} />}
      />
    </SliderTrack>
  );
}

interface StarIconProps {
  committedFill: number;
  displayFill: number;
  isPreviewing: boolean;
  isActive: boolean;
  isRtl: boolean;
}

function StarIcon({committedFill, displayFill, isPreviewing, isActive, isRtl}: StarIconProps) {
  let clipId = useId();
  let committedClipId = `${clipId}-committed`;
  let previewClipId = `${clipId}-preview`;
  let ghostClipId = `${clipId}-ghost`;

  let hasPreviewGain = isPreviewing && displayFill > committedFill;
  let hasPreviewDrop = isPreviewing && displayFill < committedFill;
  let solidFill = isPreviewing ? Math.min(committedFill, displayFill) : committedFill;

  let getClipX = (fill: number) => (isRtl ? 24 * (1 - fill) : 0);

  return (
    <span
      className="star-rating-star"
      data-filled={solidFill >= 1 || undefined}
      data-half={solidFill > 0 && solidFill < 1 ? 'true' : undefined}
      data-preview={hasPreviewGain || undefined}
      data-dimmed={hasPreviewDrop || undefined}
      data-active={isActive || undefined}>
      <svg className="star-rating-svg" viewBox="0 0 24 24" focusable="false">
        <defs>
          {solidFill > 0 && (
            <clipPath id={committedClipId}>
              <rect x={getClipX(solidFill)} y={0} width={24 * solidFill} height={24} />
            </clipPath>
          )}
          {hasPreviewGain && (
            <clipPath id={previewClipId}>
              <rect x={getClipX(displayFill)} y={0} width={24 * displayFill} height={24} />
            </clipPath>
          )}
          {hasPreviewDrop && (
            <clipPath id={ghostClipId}>
              <rect x={getClipX(committedFill)} y={0} width={24 * committedFill} height={24} />
            </clipPath>
          )}
        </defs>

        {/* Empty star base */}
        <path className="star-rating-path-empty" d={STAR_PATH} />

        {/* Faint ghost of previously committed fill when previewing a lower rating */}
        {hasPreviewDrop && (
          <path
            className="star-rating-path-ghost"
            d={STAR_PATH}
            clipPath={`url(#${ghostClipId})`}
          />
        )}

        {/* Hover preview fill when previewing a higher rating */}
        {hasPreviewGain && (
          <path
            className="star-rating-path-preview"
            d={STAR_PATH}
            clipPath={`url(#${previewClipId})`}
          />
        )}

        {/* Committed / active gold fill */}
        {solidFill > 0 && (
          <path
            className="star-rating-path-filled"
            d={STAR_PATH}
            clipPath={`url(#${committedClipId})`}
          />
        )}
      </svg>
    </span>
  );
}
