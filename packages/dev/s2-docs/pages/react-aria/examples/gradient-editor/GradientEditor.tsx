'use client';
import React, {useEffect, useRef, useState} from 'react';
import {VisuallyHidden} from 'react-aria/VisuallyHidden';
import {useLocale} from 'react-aria/I18nProvider';
import {announce} from 'react-aria/private/live-announcer/LiveAnnouncer';
import {clamp} from 'react-stately/private/utils/number';
import {parseColor, type Color} from 'react-aria-components/ColorPicker';
import {Group, Input, Label, NumberField} from 'react-aria-components/NumberField';
import {Button} from 'vanilla-starter/Button';
import {Check, Copy, Plus, Trash2} from 'lucide-react';
import './GradientEditor.css';
import { GradientSlider } from './GradientSlider';

export interface GradientStop {
  /** Unique identifier for this color stop. */
  id: string;
  /** Position along the gradient bar as a percentage from 0 to 100. */
  position: number;
  /** Stop color value. */
  color: Color;
}

export interface GradientEditorProps {
  /** Initial gradient stops. Defaults to a three-stop indigo/pink/amber gradient. */
  defaultStops?: GradientStop[];
  /** Initial gradient angle in degrees (0–360). Defaults to 135. */
  defaultAngle?: number;
}

export const MIN_STOPS = 2;

function createDefaultStops(): GradientStop[] {
  return [
    {id: 'stop-1', position: 0, color: parseColor('#6366F1').toFormat('hsba')},
    {id: 'stop-2', position: 52, color: parseColor('#EC4899').toFormat('hsba')},
    {id: 'stop-3', position: 100, color: parseColor('#F59E0B').toFormat('hsba')}
  ];
}

export function GradientEditor({defaultStops, defaultAngle = 135}: GradientEditorProps) {
  let {locale} = useLocale();
  let [stops, setStops] = useState<GradientStop[]>(() =>
    sortStops(defaultStops ?? createDefaultStops())
  );
  let [angle, setAngle] = useState<number>(() => clamp(Math.round(defaultAngle), 0, 360));
  let [selectedStopId, setSelectedStopId] = useState<string>(() => stops[0]?.id ?? '');
  let [openStopId, setOpenStopId] = useState<string | null>(null);
  let [focusStopRequest, setFocusStopRequest] = useState<{id: string; seq: number} | null>(null);
  let [copied, setCopied] = useState(false);

  let nextIdRef = useRef(stops.length + 1);
  let focusSeqRef = useRef(0);
  let copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  let selectedIndex = Math.max(
    0,
    stops.findIndex(s => s.id === selectedStopId)
  );
  let selectedStop = stops[selectedIndex];
  let minStopPosition = selectedIndex > 0 ? stops[selectedIndex - 1].position : 0;
  let maxStopPosition = selectedIndex < stops.length - 1 ? stops[selectedIndex + 1].position : 100;
  let canRemove = stops.length > MIN_STOPS;
  let cssGradient = buildGradientCss(stops, angle);

  let requestFocusStop = (id: string) => {
    focusSeqRef.current += 1;
    setFocusStopRequest({id, seq: focusSeqRef.current});
  };

  let handlePositionsChange = (positions: number[]) => {
    setStops(prev =>
      prev.map((stop, i) => ({
        ...stop,
        position: clamp(Math.round(positions[i] ?? stop.position), 0, 100)
      }))
    );
  };

  let handleMoveStop = (id: string, position: number) => {
    setStops(prev => {
      let index = prev.findIndex(s => s.id === id);
      if (index < 0) {
        return prev;
      }
      let min = index > 0 ? prev[index - 1].position : 0;
      let max = index < prev.length - 1 ? prev[index + 1].position : 100;
      let clamped = clamp(Math.round(position), min, max);
      return prev.map((s, i) => (i === index ? {...s, position: clamped} : s));
    });
  };

  let handleColorChange = (id: string, color: Color) => {
    setStops(prev => prev.map(s => (s.id === id ? {...s, color} : s)));
  };

  let handleAddStop = (position?: number, shouldFocus = false) => {
    let nextPos =
      position != null
        ? clamp(Math.round(position), 0, 100)
        : findInsertPosition(stops, selectedStop?.id);
    let color = interpolateColor(stops, nextPos);
    let newStop: GradientStop = {
      id: `stop-${nextIdRef.current++}`,
      position: nextPos,
      color
    };

    setStops(prev => sortStops([...prev, newStop]));
    setSelectedStopId(newStop.id);
    setOpenStopId(null);
    announce(`Added ${color.getColorName(locale)} stop at ${nextPos}%`, 'polite');
    if (shouldFocus) {
      requestFocusStop(newStop.id);
    }
  };

  let handleRemoveStop = (id: string, focusNeighbor: boolean) => {
    if (stops.length <= MIN_STOPS) {
      announce(`A gradient requires at least ${MIN_STOPS} stops`, 'polite');
      return;
    }

    let index = stops.findIndex(s => s.id === id);
    let target = stops[index];
    if (!target) {
      return;
    }

    let neighbor = stops[index + 1] ?? stops[index - 1];
    let remainingCount = stops.length - 1;

    setStops(prev => prev.filter(s => s.id !== id));
    if (openStopId === id) {
      setOpenStopId(null);
    }
    if (selectedStopId === id && neighbor) {
      setSelectedStopId(neighbor.id);
    }

    announce(`Removed stop at ${target.position}%. ${remainingCount} stops remaining.`, 'polite');

    if (neighbor && (focusNeighbor || remainingCount <= MIN_STOPS)) {
      requestFocusStop(neighbor.id);
    }
  };

  let handleCopyCss = async () => {
    try {
      await navigator.clipboard?.writeText(cssGradient);
    } catch {
      // Ignore clipboard permission errors in restricted contexts.
    }
    setCopied(true);
    announce('Gradient CSS copied to clipboard', 'polite');
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="gradient-editor">
      <div
        className="gradient-preview"
        role="img"
        aria-label={`Linear gradient preview at ${angle} degrees with ${stops.length} color stops`}>
        <div className="gradient-preview-fill" style={{background: cssGradient}} />
      </div>

      <div className="gradient-slider-section">
        <div className="gradient-slider-header">
          <span className="gradient-slider-title">Color stops</span>
          <span className="gradient-slider-hint">Click stop to edit · Double-click bar to add</span>
        </div>

        <GradientSlider
          stops={stops}
          selectedStopId={selectedStop?.id ?? ''}
          openStopId={openStopId}
          focusStopRequest={focusStopRequest}
          onSelectStop={setSelectedStopId}
          onPositionsChange={handlePositionsChange}
          onColorChange={handleColorChange}
          onOpenStopChange={setOpenStopId}
          onAddStop={pos => handleAddStop(pos, true)}
          onRemoveStop={id => handleRemoveStop(id, true)}
        />
      </div>

      <div className="gradient-controls">
        <div className="gradient-fields" role="group" aria-label="Gradient settings">
          {selectedStop && (
            <CompactNumberField
              label="Position"
              ariaLabel="Selected stop position"
              unit="%"
              value={selectedStop.position}
              minValue={minStopPosition}
              maxValue={maxStopPosition}
              onChange={value => handleMoveStop(selectedStop.id, value)}
            />
          )}
          <CompactNumberField
            label="Angle"
            ariaLabel="Gradient angle in degrees"
            unit="°"
            value={angle}
            minValue={0}
            maxValue={360}
            onChange={value => setAngle(clamp(Math.round(value), 0, 360))}
          />
        </div>

        <div className="gradient-actions">
          <Button variant="secondary" onPress={() => handleAddStop()}>
            <Plus size={14} aria-hidden="true" />
            <span>Add stop</span>
          </Button>
          <Button
            variant="secondary"
            isDisabled={!canRemove}
            onPress={() => {
              if (selectedStop) {
                handleRemoveStop(selectedStop.id, false);
              }
            }}>
            <Trash2 size={14} aria-hidden="true" />
            <span>Remove</span>
          </Button>
        </div>
      </div>

      <div className="gradient-footer inset">
        <code className="gradient-css-output">{cssGradient}</code>
        <Button variant="secondary" aria-label="Copy CSS" onPress={handleCopyCss}>
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
        </Button>
      </div>
    </div>
  );
}

interface CompactNumberFieldProps {
  label: string;
  ariaLabel: string;
  unit: string;
  value: number;
  minValue: number;
  maxValue: number;
  onChange: (value: number) => void;
}

function CompactNumberField({
  label,
  ariaLabel,
  unit,
  value,
  minValue,
  maxValue,
  onChange
}: CompactNumberFieldProps) {
  return (
    <NumberField
      value={value}
      minValue={minValue}
      maxValue={maxValue}
      step={1}
      formatOptions={{maximumFractionDigits: 0}}
      onChange={next => {
        if (!Number.isNaN(next)) {
          onChange(next);
        }
      }}>
      <Group className="gradient-field inset">
        <Label className="gradient-field-label">
          <span aria-hidden="true">{label}</span>
          <VisuallyHidden>{ariaLabel}</VisuallyHidden>
        </Label>
        <Input className="gradient-field-input" />
        <span className="gradient-field-unit" aria-hidden="true">
          {unit}
        </span>
      </Group>
    </NumberField>
  );
}

export function sortStops(stops: GradientStop[]): GradientStop[] {
  return [...stops].sort((a, b) => a.position - b.position);
}

export function formatStopColor(color: Color): string {
  let rgb = color.toFormat('rgba');
  let alpha = Math.round(rgb.getChannelValue('alpha') * 100) / 100;
  if (alpha >= 1) {
    return rgb.toString('hex');
  }
  let r = Math.round(rgb.getChannelValue('red'));
  let g = Math.round(rgb.getChannelValue('green'));
  let b = Math.round(rgb.getChannelValue('blue'));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function buildGradientCss(stops: GradientStop[], angle: number): string {
  let stopList = sortStops(stops)
    .map(stop => `${formatStopColor(stop.color)} ${stop.position}%`)
    .join(', ');
  return `linear-gradient(${angle}deg, ${stopList})`;
}

function findInsertPosition(stops: GradientStop[], selectedStopId?: string): number {
  let sorted = sortStops(stops);
  if (sorted.length < 2) {
    return 50;
  }

  let selectedIndex = selectedStopId ? sorted.findIndex(s => s.id === selectedStopId) : -1;
  if (selectedIndex >= 0) {
    let current = sorted[selectedIndex];
    let neighbor = sorted[selectedIndex + 1] ?? sorted[selectedIndex - 1];
    if (neighbor && Math.abs(neighbor.position - current.position) >= 2) {
      return Math.round((current.position + neighbor.position) / 2);
    }
  }

  let bestGap = -1;
  let bestMidpoint = 50;
  for (let i = 0; i < sorted.length - 1; i++) {
    let gap = sorted[i + 1].position - sorted[i].position;
    if (gap > bestGap) {
      bestGap = gap;
      bestMidpoint = Math.round((sorted[i].position + sorted[i + 1].position) / 2);
    }
  }
  return bestMidpoint;
}

function interpolateColor(stops: GradientStop[], position: number): Color {
  let sorted = sortStops(stops);
  if (sorted.length === 0) {
    return parseColor('#6366F1').toFormat('hsba');
  }
  if (position <= sorted[0].position) {
    return sorted[0].color.toFormat('hsba');
  }
  let last = sorted[sorted.length - 1];
  if (position >= last.position) {
    return last.color.toFormat('hsba');
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    let left = sorted[i];
    let right = sorted[i + 1];
    if (position >= left.position && position <= right.position) {
      let span = right.position - left.position;
      if (span <= 0) {
        return left.color.toFormat('hsba');
      }
      let t = (position - left.position) / span;
      let leftRgb = left.color.toFormat('rgba');
      let rightRgb = right.color.toFormat('rgba');
      let r = Math.round(
        leftRgb.getChannelValue('red') +
          (rightRgb.getChannelValue('red') - leftRgb.getChannelValue('red')) * t
      );
      let g = Math.round(
        leftRgb.getChannelValue('green') +
          (rightRgb.getChannelValue('green') - leftRgb.getChannelValue('green')) * t
      );
      let b = Math.round(
        leftRgb.getChannelValue('blue') +
          (rightRgb.getChannelValue('blue') - leftRgb.getChannelValue('blue')) * t
      );
      let a =
        Math.round(
          (leftRgb.getChannelValue('alpha') +
            (rightRgb.getChannelValue('alpha') - leftRgb.getChannelValue('alpha')) * t) *
            100
        ) / 100;
      return parseColor(`rgba(${r}, ${g}, ${b}, ${a})`).toFormat('hsba');
    }
  }

  return last.color.toFormat('hsba');
}
