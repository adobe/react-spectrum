'use client';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useKeyboard} from 'react-aria/useKeyboard';
import {VisuallyHidden} from 'react-aria/VisuallyHidden';
import {useResizeObserver} from 'react-aria/useResizeObserver';
import {announce} from 'react-aria/LiveAnnouncer';
import {Group, Input, Label, NumberField} from 'react-aria-components/NumberField';
import type {Key} from 'react-aria-components/ToggleButtonGroup';
import {ToggleButtonGroup} from 'vanilla-starter/ToggleButtonGroup';
import {ToggleButton} from 'vanilla-starter/ToggleButton';
import {Button} from 'vanilla-starter/Button';
import {Check, Copy, Play, Spline} from 'lucide-react';
import {use2DSlider} from './use2DSlider';
import './BezierCurveEditor.css';

export interface CubicBezier {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export type EasingPresetId = 'ease' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'spring' | 'snap';

interface EasingPreset {
  id: EasingPresetId;
  label: string;
  curve: CubicBezier;
}

export interface BezierCurveEditorProps {
  /** Controlled cubic-bezier coordinates. */
  value?: CubicBezier;
  /** Initial uncontrolled cubic-bezier coordinates. */
  defaultValue?: CubicBezier;
  /** Called whenever the curve coordinates change. */
  onChange?: (curve: CubicBezier) => void;
  /** Preview animation duration in milliseconds. */
  duration?: number;
  /** Accessible label for the editor region. */
  'aria-label'?: string;
}

const MIN_X = 0;
const MAX_X = 1;
const MIN_Y = -0.5;
const MAX_Y = 1.5;
const Y_SPAN = MAX_Y - MIN_Y;
const STEP = 0.01;
const PAGE_STEP = 0.1;
const PAD_X = 28;
const PAD_Y = 22;

const DEFAULT_CURVE: CubicBezier = {x1: 0.34, y1: 1.4, x2: 0.64, y2: 1};

const PRESETS: EasingPreset[] = [
  {id: 'ease', label: 'Ease', curve: {x1: 0.25, y1: 0.1, x2: 0.25, y2: 1}},
  {id: 'ease-in', label: 'Ease In', curve: {x1: 0.42, y1: 0, x2: 1, y2: 1}},
  {id: 'ease-out', label: 'Ease Out', curve: {x1: 0, y1: 0, x2: 0.58, y2: 1}},
  {id: 'ease-in-out', label: 'Ease In Out', curve: {x1: 0.42, y1: 0, x2: 0.58, y2: 1}},
  {id: 'spring', label: 'Spring', curve: {x1: 0.34, y1: 1.4, x2: 0.64, y2: 1}},
  {id: 'snap', label: 'Snap', curve: {x1: 0.16, y1: 1, x2: 0.3, y2: 1}}
];

const UNIT_GRID_TICKS = [0.25, 0.5, 0.75];
const OVERSHOOT_TICKS = [-0.25, 1.25];

interface CanvasSize {
  width: number;
  height: number;
}

interface PlaybackSample {
  t: number;
  y: number;
}

export function BezierCurveEditor({
  value,
  defaultValue = DEFAULT_CURVE,
  onChange,
  duration = 900,
  'aria-label': ariaLabel = 'Easing Bezier curve editor'
}: BezierCurveEditorProps) {
  let [internalCurve, setInternalCurve] = useState<CubicBezier>(() => clampCurve(defaultValue));
  let curve = value ? clampCurve(value) : internalCurve;

  let canvasRef = useRef<HTMLDivElement>(null);
  let curveRef = useRef<CubicBezier>(curve);
  curveRef.current = curve;

  let rafRef = useRef<number | null>(null);
  let copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  let [canvasSize, setCanvasSize] = useState<CanvasSize>({width: 0, height: 0});
  let [isPlaying, setIsPlaying] = useState(false);
  let [sample, setSample] = useState<PlaybackSample>({t: 0, y: 0});
  let [copied, setCopied] = useState(false);

  useResizeObserver({
    ref: canvasRef,
    onResize() {
      let el = canvasRef.current;
      if (!el) return;
      let width = el.clientWidth;
      let height = el.clientHeight;
      if (width === 0 || height === 0) return;
      setCanvasSize(prev =>
        prev.width === width && prev.height === height ? prev : {width, height}
      );
    }
  });

  let stopPlayback = useCallback(() => {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setIsPlaying(false);
  }, []);

  let playPreview = useCallback(
    (overrideCurve?: CubicBezier) => {
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }

      if (overrideCurve) {
        curveRef.current = overrideCurve;
      }

      setIsPlaying(true);
      setSample({t: 0, y: 0});

      let startTime: number | null = null;
      let stepFrame = (timestamp: number) => {
        if (startTime == null) {
          startTime = timestamp;
        }
        let t = clamp((timestamp - startTime) / duration, 0, 1);
        let c = curveRef.current;
        let y = evaluateCubicBezier(c.x1, c.y1, c.x2, c.y2, t);
        setSample({t, y});

        if (t < 1) {
          rafRef.current = requestAnimationFrame(stepFrame);
        } else {
          rafRef.current = null;
          setIsPlaying(false);
        }
      };

      rafRef.current = requestAnimationFrame(stepFrame);
    },
    [duration]
  );

  useEffect(() => {
    return () => {
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
      }
      if (copyTimerRef.current != null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  let updateCurve = useCallback(
    (updater: CubicBezier | ((prev: CubicBezier) => CubicBezier)) => {
      let next = clampCurve(typeof updater === 'function' ? updater(curveRef.current) : updater);
      curveRef.current = next;
      if (value === undefined) {
        setInternalCurve(next);
      }
      onChange?.(next);
    },
    [onChange, value]
  );

  let activePreset = PRESETS.find(preset => matchesPreset(curve, preset.curve));

  let handlePresetChange = (keys: Set<Key>) => {
    let nextId = [...keys][0] as EasingPresetId | undefined;
    if (!nextId) {
      // Clicking the already-selected preset replays the preview.
      playPreview();
      return;
    }
    let preset = PRESETS.find(p => p.id === nextId);
    if (!preset) return;
    updateCurve(preset.curve);
    playPreview(preset.curve);
    announce(`Preset ${preset.label}: ${formatCssBezier(preset.curve)}`, 'polite');
  };

  let cssValue = formatCssBezier(curve);

  let handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(cssValue);
      }
      setCopied(true);
      if (copyTimerRef.current != null) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 1800);
      announce(`Copied ${cssValue}`, 'polite');
    } catch {
      announce('Unable to copy to clipboard', 'polite');
    }
  };

  let {keyboardProps: editorKeyboardProps} = useKeyboard({
    shortcuts: {
      Space: e => {
        if (isTextOrButtonControl(e.target)) {
          return false;
        }
        playPreview();
      }
    }
  });

  let plotWidth = Math.max(1, canvasSize.width - PAD_X * 2);
  let plotHeight = Math.max(1, canvasSize.height - PAD_Y * 2);

  let toPxX = (x: number) => PAD_X + x * plotWidth;
  let toPxY = (y: number) => PAD_Y + ((MAX_Y - y) / Y_SPAN) * plotHeight;

  let p0 = {x: toPxX(0), y: toPxY(0)};
  let p1 = {x: toPxX(curve.x1), y: toPxY(curve.y1)};
  let p2 = {x: toPxX(curve.x2), y: toPxY(curve.y2)};
  let p3 = {x: toPxX(1), y: toPxY(1)};
  let unitTop = toPxY(1);
  let unitBottom = toPxY(0);
  let unitLeft = toPxX(0);
  let unitRight = toPxX(1);

  let curvePath = `M ${p0.x} ${p0.y} C ${p1.x} ${p1.y}, ${p2.x} ${p2.y}, ${p3.x} ${p3.y}`;
  let samplePx = {x: toPxX(sample.t), y: toPxY(sample.y)};
  let showSampleDot = isPlaying || sample.t > 0;

  // Map normalized progress y ∈ [-0.25, 1.25] into [18%, 82%] so overshoot never clips.
  let puckLeftPercent = 18 + sample.y * 64;

  return (
    <div {...editorKeyboardProps} className="bezier-editor" role="region" aria-label={ariaLabel}>
      <div className="bezier-header">
        <span className="bezier-title">
          <Spline size={16} aria-hidden="true" />
          Cubic Bezier
        </span>
        <ToggleButtonGroup
          aria-label="Easing presets"
          selectionMode="single"
          selectedKeys={activePreset ? [activePreset.id] : []}
          onSelectionChange={handlePresetChange}>
          {PRESETS.map(preset => (
            <ToggleButton key={preset.id} id={preset.id}>
              {preset.label}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </div>

      <div className="bezier-workspace">
        <div ref={canvasRef} className="bezier-canvas">
          {canvasSize.width > 0 && (
            <>
              <svg
                className="bezier-svg"
                width={canvasSize.width}
                height={canvasSize.height}
                aria-hidden="true">
                {/* Overshoot and undershoot headroom bands */}
                <rect
                  x={unitLeft}
                  y={PAD_Y}
                  width={plotWidth}
                  height={unitTop - PAD_Y}
                  className="bezier-overshoot-band"
                />
                <rect
                  x={unitLeft}
                  y={unitBottom}
                  width={plotWidth}
                  height={PAD_Y + plotHeight - unitBottom}
                  className="bezier-overshoot-band"
                />

                {/* Overshoot dashed guide lines */}
                {OVERSHOOT_TICKS.map(tick => (
                  <line
                    key={tick}
                    x1={unitLeft}
                    y1={toPxY(tick)}
                    x2={unitRight}
                    y2={toPxY(tick)}
                    className="bezier-grid-line bezier-grid-line--dashed"
                  />
                ))}

                {/* Unit square interior grid */}
                {UNIT_GRID_TICKS.map(tick => (
                  <g key={tick}>
                    <line
                      x1={toPxX(tick)}
                      y1={unitTop}
                      x2={toPxX(tick)}
                      y2={unitBottom}
                      className="bezier-grid-line"
                    />
                    <line
                      x1={unitLeft}
                      y1={toPxY(tick)}
                      x2={unitRight}
                      y2={toPxY(tick)}
                      className="bezier-grid-line"
                    />
                  </g>
                ))}

                {/* Unit square [0, 1] x [0, 1] frame */}
                <rect
                  x={unitLeft}
                  y={unitTop}
                  width={plotWidth}
                  height={unitBottom - unitTop}
                  className="bezier-unit-frame"
                />

                {/* Axis annotations */}
                <text
                  x={unitLeft - 6}
                  y={unitBottom + 3}
                  textAnchor="end"
                  className="bezier-axis-label">
                  0
                </text>
                <text
                  x={unitLeft - 6}
                  y={unitTop + 3}
                  textAnchor="end"
                  className="bezier-axis-label">
                  1
                </text>
                <text
                  x={unitRight}
                  y={unitBottom + 14}
                  textAnchor="end"
                  className="bezier-axis-label">
                  1
                </text>
                <text
                  x={unitLeft + plotWidth / 2}
                  y={PAD_Y + plotHeight + 15}
                  textAnchor="middle"
                  className="bezier-axis-title">
                  Time →
                </text>

                {/* Linear diagonal reference */}
                <line x1={p0.x} y1={p0.y} x2={p3.x} y2={p3.y} className="bezier-diagonal" />

                {/* Live playback vertical time cursor */}
                {isPlaying && (
                  <line
                    x1={samplePx.x}
                    y1={PAD_Y}
                    x2={samplePx.x}
                    y2={PAD_Y + plotHeight}
                    className="bezier-time-cursor"
                  />
                )}

                {/* Tangent handle lines */}
                <line
                  x1={p0.x}
                  y1={p0.y}
                  x2={p1.x}
                  y2={p1.y}
                  className="bezier-tangent bezier-tangent--p1"
                />
                <line
                  x1={p3.x}
                  y1={p3.y}
                  x2={p2.x}
                  y2={p2.y}
                  className="bezier-tangent bezier-tangent--p2"
                />

                {/* Cubic Bezier curve */}
                <path d={curvePath} className="bezier-curve-path" />

                {/* Start and end anchor dots */}
                <circle cx={p0.x} cy={p0.y} r={4} className="bezier-anchor" />
                <circle cx={p3.x} cy={p3.y} r={4} className="bezier-anchor" />

                {/* Live progress dot tracing along the curve */}
                {showSampleDot && (
                  <circle cx={samplePx.x} cy={samplePx.y} r={5.5} className="bezier-progress-dot" />
                )}
              </svg>

              <ControlPointHandle
                point="p1"
                label="Control point 1"
                x={curve.x1}
                y={curve.y1}
                left={p1.x}
                top={p1.y}
                plotWidth={plotWidth}
                plotHeight={plotHeight}
                onDragStart={stopPlayback}
                onChange={(x1, y1) => updateCurve(prev => ({...prev, x1, y1}))}
              />
              <ControlPointHandle
                point="p2"
                label="Control point 2"
                x={curve.x2}
                y={curve.y2}
                left={p2.x}
                top={p2.y}
                plotWidth={plotWidth}
                plotHeight={plotHeight}
                onDragStart={stopPlayback}
                onChange={(x2, y2) => updateCurve(prev => ({...prev, x2, y2}))}
              />
            </>
          )}
        </div>

        <div className="bezier-panel">
          <div className="bezier-preview-card">
            <div className="bezier-preview-header">
              <span className="bezier-section-label">Motion preview</span>
              <Button variant="primary" onPress={() => playPreview()}>
                <Play size={14} aria-hidden="true" />
                <span>Preview</span>
              </Button>
            </div>
            <div className="bezier-track" aria-hidden="true">
              <span className="bezier-track-rail" />
              <span className="bezier-track-marker bezier-track-marker--start" />
              <span className="bezier-track-marker bezier-track-marker--end" />
              <span
                className="bezier-track-puck"
                data-playing={isPlaying || undefined}
                style={{left: `${puckLeftPercent}%`}}
              />
            </div>
            <div className="bezier-preview-hint">
              Press <kbd>Space</kbd> while adjusting handles to replay
            </div>
          </div>

          <div className="bezier-coords" role="group" aria-label="Control point coordinates">
            <div className="bezier-coord-row">
              <span className="bezier-point-badge bezier-point-badge--p1" aria-hidden="true">
                P1
              </span>
              <CoordinateField
                label="x1"
                ariaLabel="Control point 1 X"
                value={curve.x1}
                minValue={MIN_X}
                maxValue={MAX_X}
                onChange={x1 => updateCurve(prev => ({...prev, x1}))}
              />
              <CoordinateField
                label="y1"
                ariaLabel="Control point 1 Y"
                value={curve.y1}
                minValue={MIN_Y}
                maxValue={MAX_Y}
                onChange={y1 => updateCurve(prev => ({...prev, y1}))}
              />
            </div>
            <div className="bezier-coord-row">
              <span className="bezier-point-badge bezier-point-badge--p2" aria-hidden="true">
                P2
              </span>
              <CoordinateField
                label="x2"
                ariaLabel="Control point 2 X"
                value={curve.x2}
                minValue={MIN_X}
                maxValue={MAX_X}
                onChange={x2 => updateCurve(prev => ({...prev, x2}))}
              />
              <CoordinateField
                label="y2"
                ariaLabel="Control point 2 Y"
                value={curve.y2}
                minValue={MIN_Y}
                maxValue={MAX_Y}
                onChange={y2 => updateCurve(prev => ({...prev, y2}))}
              />
            </div>
          </div>

          <div className="bezier-output inset">
            <code className="bezier-code" aria-label="CSS timing function">
              {cssValue}
            </code>
            <Button
              variant="secondary"
              aria-label={copied ? 'Copied' : 'Copy'}
              onPress={handleCopy}>
              {copied ? (
                <Check size={14} aria-hidden="true" />
              ) : (
                <Copy size={14} aria-hidden="true" />
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface ControlPointHandleProps {
  point: 'p1' | 'p2';
  label: string;
  x: number;
  y: number;
  left: number;
  top: number;
  plotWidth: number;
  plotHeight: number;
  onDragStart: () => void;
  onChange: (x: number, y: number) => void;
}

function ControlPointHandle({
  point,
  label,
  x,
  y,
  left,
  top,
  plotWidth,
  plotHeight,
  onDragStart,
  onChange
}: ControlPointHandleProps) {
  let dragRef = useRef<{startX: number; startY: number; dx: number; dy: number} | null>(null);
  let axisSuffix = point === 'p1' ? '1' : '2';

  let {thumbProps, xInputProps, yInputProps, isDragging, isFocusVisible} = use2DSlider({
    xLabel: `${label}, X (time)`,
    yLabel: `${label}, Y (progress)`,
    xValue: x,
    minX: MIN_X,
    maxX: MAX_X,
    yValue: y,
    minY: MIN_Y,
    maxY: MAX_Y,
    step: STEP,
    pageStep: PAGE_STEP,
    invertY: true,
    getValueText(axis, changed) {
      if (changed) {
        return axis === 'x'
          ? `X${axisSuffix}: ${formatCoord(x)}`
          : `Y${axisSuffix}: ${formatCoord(y)}`;
      }
      return `X${axisSuffix}: ${formatCoord(x)}, Y${axisSuffix}: ${formatCoord(y)}`;
    },
    onDragStart() {
      dragRef.current = {startX: x, startY: y, dx: 0, dy: 0};
      onDragStart();
    },
    onDragMove(deltaX, deltaY) {
      if (!dragRef.current) return;
      dragRef.current.dx += deltaX;
      dragRef.current.dy += deltaY;
      let {startX, startY, dx, dy} = dragRef.current;
      let nextX = clampCoord(startX + dx / plotWidth, MIN_X, MAX_X);
      let nextY = clampCoord(startY + (dy / plotHeight) * Y_SPAN, MIN_Y, MAX_Y);
      onChange(nextX, nextY);
    },
    onDragEnd() {
      dragRef.current = null;
    },
    onStep(deltaX, deltaY) {
      let nextX = clampCoord(x + deltaX, MIN_X, MAX_X);
      let nextY = clampCoord(y + deltaY, MIN_Y, MAX_Y);
      onChange(nextX, nextY);
    },
    onChangeX(nextX) {
      onChange(clampCoord(nextX, MIN_X, MAX_X), y);
    },
    onChangeY(nextY) {
      onChange(x, clampCoord(nextY, MIN_Y, MAX_Y));
    }
  });

  return (
    <div
      {...thumbProps}
      className="bezier-handle"
      data-point={point}
      data-dragging={isDragging || undefined}
      data-focus-visible={isFocusVisible || undefined}
      style={{
        ...thumbProps.style,
        left,
        top
      }}>
      <input {...xInputProps} />
      <input {...yInputProps} />
    </div>
  );
}

interface CoordinateFieldProps {
  label: string;
  ariaLabel: string;
  value: number;
  minValue: number;
  maxValue: number;
  onChange: (value: number) => void;
}

function CoordinateField({
  label,
  ariaLabel,
  value,
  minValue,
  maxValue,
  onChange
}: CoordinateFieldProps) {
  return (
    <NumberField
      value={value}
      minValue={minValue}
      maxValue={maxValue}
      step={STEP}
      formatOptions={{minimumFractionDigits: 2, maximumFractionDigits: 2}}
      onChange={next => {
        if (!Number.isNaN(next)) {
          onChange(clampCoord(next, minValue, maxValue));
        }
      }}>
      <Group className="bezier-field inset">
        <Label className="bezier-field-label">
          <span aria-hidden="true">{label}</span>
          <VisuallyHidden>{ariaLabel}</VisuallyHidden>
        </Label>
        <Input className="bezier-field-input" />
      </Group>
    </NumberField>
  );
}

function isTextOrButtonControl(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.closest('button, a, textarea, select')) {
    return true;
  }
  let input = target.closest('input');
  return input != null && input.type !== 'range';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function clampCoord(value: number, min: number, max: number): number {
  let rounded = Math.round(clamp(value, min, max) * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function clampCurve(curve: CubicBezier): CubicBezier {
  return {
    x1: clampCoord(curve.x1, MIN_X, MAX_X),
    y1: clampCoord(curve.y1, MIN_Y, MAX_Y),
    x2: clampCoord(curve.x2, MIN_X, MAX_X),
    y2: clampCoord(curve.y2, MIN_Y, MAX_Y)
  };
}

function formatCoord(value: number): string {
  return (value === 0 ? 0 : value).toFixed(2);
}

function formatCssBezier(curve: CubicBezier): string {
  return `cubic-bezier(${formatCoord(curve.x1)}, ${formatCoord(curve.y1)}, ${formatCoord(curve.x2)}, ${formatCoord(curve.y2)})`;
}

function matchesPreset(a: CubicBezier, b: CubicBezier): boolean {
  const epsilon = 0.005;
  return (
    Math.abs(a.x1 - b.x1) < epsilon &&
    Math.abs(a.y1 - b.y1) < epsilon &&
    Math.abs(a.x2 - b.x2) < epsilon &&
    Math.abs(a.y2 - b.y2) < epsilon
  );
}

/**
 * Evaluates a CSS `cubic-bezier(x1, y1, x2, y2)` curve at time progress `t ∈ [0, 1]`
 * using Newton-Raphson iteration with bisection fallback.
 */
export function evaluateCubicBezier(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  t: number
): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;

  let cx = 3 * x1;
  let bx = 3 * (x2 - x1) - cx;
  let ax = 1 - cx - bx;

  let cy = 3 * y1;
  let by = 3 * (y2 - y1) - cy;
  let ay = 1 - cy - by;

  let sampleX = (u: number) => ((ax * u + bx) * u + cx) * u;
  let sampleY = (u: number) => ((ay * u + by) * u + cy) * u;
  let sampleDerivativeX = (u: number) => (3 * ax * u + 2 * bx) * u + cx;

  let u = t;
  for (let i = 0; i < 8; i++) {
    let err = sampleX(u) - t;
    if (Math.abs(err) < 1e-6) {
      return sampleY(u);
    }
    let dx = sampleDerivativeX(u);
    if (Math.abs(dx) < 1e-6) {
      break;
    }
    u = clamp(u - err / dx, 0, 1);
  }

  let lo = 0;
  let hi = 1;
  u = t;
  for (let i = 0; i < 20; i++) {
    let x = sampleX(u);
    if (Math.abs(x - t) < 1e-6) {
      break;
    }
    if (t > x) {
      lo = u;
    } else {
      hi = u;
    }
    u = (lo + hi) / 2;
  }

  return sampleY(u);
}
