'use client';
import React, {useRef, useState} from 'react';
import {useMove} from 'react-aria/useMove';
import {useHover} from 'react-aria/useHover';
import {useFocusRing} from 'react-aria/useFocusRing';
import {useKeyboard} from 'react-aria/useKeyboard';
import {useLandmark, type AriaLandmarkRole} from 'react-aria/useLandmark';
import {mergeProps} from 'react-aria/mergeProps';
import {useResizeObserver} from 'react-aria/private/utils/useResizeObserver';
import {announce} from 'react-aria/private/live-announcer/LiveAnnouncer';
import './SplitPane.css';

const DEFAULT_COLLAPSE_THRESHOLD = 68;

const LANDMARK_TAGS: Partial<Record<AriaLandmarkRole, React.ElementType>> = {
  navigation: 'nav',
  main: 'main',
  complementary: 'aside',
  region: 'section',
  banner: 'header',
  contentinfo: 'footer',
  form: 'form'
};

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

export interface SplitPaneProps {
  children: React.ReactNode;
  className?: string;
  onResize?: (width: number) => void;
}

export function SplitPane({children, className, onResize}: SplitPaneProps) {
  let ref = useRef<HTMLDivElement>(null);

  useResizeObserver({
    ref,
    box: 'border-box',
    onResize() {
      let el = ref.current;
      if (el) {
        onResize?.(Math.round(el.clientWidth));
      }
    }
  });

  return (
    <div ref={ref} className={className ? `split-body ${className}` : 'split-body'}>
      {children}
    </div>
  );
}

export interface SplitPanePanelProps {
  id?: string;
  role?: AriaLandmarkRole;
  'aria-label': string;
  width?: number;
  className?: string;
  children: React.ReactNode;
}

export function SplitPanePanel(props: SplitPanePanelProps) {
  if (props.width === 0) {
    return null;
  }

  return <SplitPanePanelInner {...props} />;
}

function SplitPanePanelInner({
  id,
  role = 'region',
  'aria-label': ariaLabel,
  width,
  className,
  children
}: SplitPanePanelProps) {
  let ref = useRef<HTMLElement>(null);
  let {landmarkProps} = useLandmark({role, 'aria-label': ariaLabel}, ref);
  let {focusProps, isFocusVisible} = useFocusRing({within: true});
  let Tag = LANDMARK_TAGS[role] ?? 'div';

  return (
    <Tag
      {...mergeProps(landmarkProps, focusProps)}
      ref={ref}
      id={id}
      className={className ? `split-pane ${className}` : 'split-pane'}
      data-focus-visible={isFocusVisible || undefined}
      style={width !== undefined ? {width} : undefined}>
      {children}
    </Tag>
  );
}

export interface SplitterProps {
  'aria-label': string;
  'aria-controls'?: string;
  paneLabel: string;
  value: number;
  percent: number;
  maxPercent: number;
  min: number;
  max: number;
  direction?: 1 | -1;
  collapseThreshold?: number;
  onChange: (nextWidth: number) => void;
  onToggleCollapse?: () => void;
}

export function Splitter({
  'aria-label': ariaLabel,
  'aria-controls': ariaControls,
  paneLabel,
  value,
  percent,
  maxPercent,
  min,
  max,
  direction = 1,
  collapseThreshold = DEFAULT_COLLAPSE_THRESHOLD,
  onChange,
  onToggleCollapse
}: SplitterProps) {
  let [isDragging, setDragging] = useState(false);
  let dragWidthRef = useRef(value);
  let wasCollapsedRef = useRef(value === 0);

  let {moveProps} = useMove({
    onMoveStart(e) {
      dragWidthRef.current = value;
      wasCollapsedRef.current = value === 0;
      if (e.pointerType !== 'keyboard') {
        setDragging(true);
      }
    },
    onMove(e) {
      if (e.deltaX === 0) {
        return;
      }
      if (e.pointerType === 'keyboard') {
        let step = e.shiftKey ? 40 : 12;
        let delta = e.deltaX * direction * step;
        if (value === 0) {
          if (delta > 0) {
            onChange(min);
            announce(`${paneLabel} expanded`, 'polite');
          }
          return;
        }
        onChange(clamp(value + delta, min, max));
        return;
      }

      dragWidthRef.current += e.deltaX * direction;
      let raw = dragWidthRef.current;
      let threshold = wasCollapsedRef.current ? 24 : collapseThreshold;
      onChange(raw < threshold ? 0 : clamp(raw, min, max));
    },
    onMoveEnd(e) {
      setDragging(false);
      if (e.pointerType !== 'keyboard') {
        let threshold = wasCollapsedRef.current ? 24 : collapseThreshold;
        let isNowCollapsed = dragWidthRef.current < threshold;
        if (!wasCollapsedRef.current && isNowCollapsed) {
          announce(`${paneLabel} collapsed`, 'polite');
        } else if (wasCollapsedRef.current && !isNowCollapsed) {
          announce(`${paneLabel} expanded`, 'polite');
        }
      }
    }
  });

  let {keyboardProps} = useKeyboard({
    shortcuts: {
      Home: () => {
        onChange(min);
        announce(`${paneLabel} snapped to minimum width`, 'polite');
      },
      End: () => {
        onChange(max);
        announce(`${paneLabel} snapped to maximum width`, 'polite');
      },
      Enter: () => {
        if (!onToggleCollapse) {
          return false;
        }
        onToggleCollapse();
      }
    }
  });

  let {hoverProps, isHovered} = useHover({});
  let {focusProps, isFocusVisible} = useFocusRing();

  return (
    <div
      {...mergeProps(moveProps, keyboardProps, hoverProps, focusProps)}
      role="separator"
      aria-orientation="vertical"
      aria-label={ariaLabel}
      aria-controls={ariaControls}
      aria-valuemin={0}
      aria-valuemax={maxPercent}
      aria-valuenow={percent}
      aria-valuetext={value === 0 ? 'Collapsed' : `${value} pixels (${percent}%)`}
      tabIndex={0}
      onDoubleClick={onToggleCollapse}
      className="split-divider"
      data-hovered={isHovered || undefined}
      data-dragging={isDragging || undefined}
      data-focus-visible={isFocusVisible || undefined}
      data-collapsed={value === 0 || undefined}
      style={{touchAction: 'none'}}>
      <span className="split-divider-grip" aria-hidden="true" />
    </div>
  );
}
