'use client';
import React from 'react';
import {VisuallyHidden} from 'react-aria/VisuallyHidden';
import {
  Group,
  Input,
  Label,
  NumberField as RACNumberField
} from 'react-aria-components/NumberField';
import {parseColor, type Color} from 'react-aria-components/ColorPicker';
import type {Key} from 'react-aria-components/ToggleButtonGroup';
import {Button} from 'vanilla-starter/Button';
import {TextArea, TextField} from 'vanilla-starter/TextField';
import {NumberField} from 'vanilla-starter/NumberField';
import {Select, SelectItem} from 'vanilla-starter/Select';
import {Slider} from 'vanilla-starter/Slider';
import {ToggleButton} from 'vanilla-starter/ToggleButton';
import {ToggleButtonGroup} from 'vanilla-starter/ToggleButtonGroup';
import {ColorPicker} from 'vanilla-starter/ColorPicker';
import {ColorSwatchPicker, ColorSwatchPickerItem} from 'vanilla-starter/ColorSwatchPicker';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  Presentation,
  Shapes,
  Trash2,
  Type
} from 'lucide-react';
import {
  MIN_OBJECT_HEIGHT,
  MIN_OBJECT_WIDTH,
  SHAPE_LABELS,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
  clampRect,
  type ShapeKind,
  type SlideObject,
  type TextAlign
} from './geometry';

const SHAPE_SWATCHES = ['#4F46E5', '#0EA5E9', '#10B981', '#F59E0B', '#EC4899', '#1E293B'];
const TEXT_SWATCHES = ['#0F172A', '#475569', '#4F46E5', '#0EA5E9', '#DC2626', '#FFFFFF'];
const SLIDE_BG_SWATCHES = ['#FFFFFF', '#F8FAFC', '#FEFCE8', '#EEF2FF', '#0F172A'];

export interface PropertiesPanelProps {
  selectedObject: SlideObject | null;
  selectedIndex: number;
  objectCount: number;
  slideBackground: string;
  onChangeSlideBackground: (color: string) => void;
  onUpdateObject: (id: string, patch: Partial<SlideObject>) => void;
  onMoveLayer: (id: string, delta: -1 | 1) => void;
  onDelete: (id: string) => void;
}

export function PropertiesPanel({
  selectedObject,
  selectedIndex,
  objectCount,
  slideBackground,
  onChangeSlideBackground,
  onUpdateObject,
  onMoveLayer,
  onDelete
}: PropertiesPanelProps) {
  if (!selectedObject) {
    let bgColor = parseColor(slideBackground);
    return (
      <aside className="slide-inspector" aria-label="Slide properties">
        <div className="slide-inspector-header">
          <span className="slide-inspector-title">
            <Presentation size={15} aria-hidden="true" />
            Slide
          </span>
        </div>

        <div className="slide-inspector-section">
          <span className="slide-inspector-section-label">Background</span>
          <ColorSwatchPicker
            aria-label="Slide background presets"
            value={bgColor}
            onChange={(color: Color) => onChangeSlideBackground(color.toString('hex'))}>
            {SLIDE_BG_SWATCHES.map(hex => (
              <ColorSwatchPickerItem key={hex} color={hex} />
            ))}
          </ColorSwatchPicker>
          <ColorPicker
            label="Custom background"
            value={bgColor}
            onChange={color => onChangeSlideBackground(color.toString('hex'))}
          />
        </div>

        <div className="slide-inspector-section slide-inspector-empty">
          <p className="slide-inspector-summary">
            {objectCount === 0
              ? 'No objects on this slide yet.'
              : `${objectCount} ${objectCount === 1 ? 'object' : 'objects'} on this slide.`}
          </p>
          <p className="slide-inspector-hint">
            Select an object to edit its style and geometry, or add text and shapes from the
            toolbar.
          </p>
        </div>
      </aside>
    );
  }

  let canSendBackward = selectedIndex > 0;
  let canBringForward = selectedIndex >= 0 && selectedIndex < objectCount - 1;

  let updateGeometry = (patch: Partial<{x: number; y: number; width: number; height: number}>) => {
    let next = clampRect({
      x: patch.x ?? selectedObject.x,
      y: patch.y ?? selectedObject.y,
      width: patch.width ?? selectedObject.width,
      height: patch.height ?? selectedObject.height
    });
    onUpdateObject(selectedObject.id, next);
  };

  return (
    <aside className="slide-inspector" aria-label="Object properties">
      <div className="slide-inspector-header">
        <span className="slide-inspector-title">
          {selectedObject.type === 'text' ? (
            <>
              <Type size={15} aria-hidden="true" />
              Text
            </>
          ) : (
            <>
              <Shapes size={15} aria-hidden="true" />
              Shape
            </>
          )}
        </span>
        <Button
          variant="quiet"
          aria-label="Delete selected object"
          onPress={() => onDelete(selectedObject.id)}>
          <Trash2 size={15} aria-hidden="true" />
        </Button>
      </div>

      {selectedObject.type === 'text' ? (
        <>
          <div className="slide-inspector-section">
            <TextArea
              label="Content"
              value={selectedObject.text}
              placeholder="Enter slide text…"
              onChange={text => onUpdateObject(selectedObject.id, {text})}
            />
          </div>

          <div className="slide-inspector-section">
            <NumberField
              label="Font size"
              value={selectedObject.fontSize}
              minValue={12}
              maxValue={96}
              step={2}
              onChange={fontSize => {
                if (!Number.isNaN(fontSize)) {
                  onUpdateObject(selectedObject.id, {fontSize});
                }
              }}
            />

            <div className="slide-inspector-row">
              <ToggleButtonGroup
                aria-label="Text alignment"
                selectionMode="single"
                disallowEmptySelection
                selectedKeys={[selectedObject.align]}
                onSelectionChange={(keys: Set<Key>) => {
                  let align = [...keys][0] as TextAlign | undefined;
                  if (align) {
                    onUpdateObject(selectedObject.id, {align});
                  }
                }}>
                <ToggleButton id="left" variant="secondary" aria-label="Align left">
                  <AlignLeft size={15} aria-hidden="true" />
                </ToggleButton>
                <ToggleButton id="center" variant="secondary" aria-label="Align center">
                  <AlignCenter size={15} aria-hidden="true" />
                </ToggleButton>
                <ToggleButton id="right" variant="secondary" aria-label="Align right">
                  <AlignRight size={15} aria-hidden="true" />
                </ToggleButton>
              </ToggleButtonGroup>

              <ToggleButton
                variant="secondary"
                aria-label="Bold"
                isSelected={selectedObject.fontWeight === 'bold'}
                onChange={isSelected =>
                  onUpdateObject(selectedObject.id, {
                    fontWeight: isSelected ? 'bold' : 'normal'
                  })
                }>
                <Bold size={15} aria-hidden="true" />
              </ToggleButton>
            </div>
          </div>

          <div className="slide-inspector-section">
            <span className="slide-inspector-section-label">Text color</span>
            <ColorSwatchPicker
              aria-label="Text color presets"
              value={parseColor(selectedObject.color)}
              onChange={(color: Color) =>
                onUpdateObject(selectedObject.id, {color: color.toString('hex')})
              }>
              {TEXT_SWATCHES.map(hex => (
                <ColorSwatchPickerItem key={hex} color={hex} />
              ))}
            </ColorSwatchPicker>
            <ColorPicker
              label="Custom color"
              value={parseColor(selectedObject.color)}
              onChange={color => onUpdateObject(selectedObject.id, {color: color.toString('hex')})}
            />
          </div>
        </>
      ) : (
        <>
          <div className="slide-inspector-section">
            <Select
              label="Shape"
              value={selectedObject.shape}
              onChange={key => {
                if (key) {
                  onUpdateObject(selectedObject.id, {shape: key as ShapeKind});
                }
              }}>
              {(Object.keys(SHAPE_LABELS) as ShapeKind[]).map(kind => (
                <SelectItem key={kind} id={kind}>
                  {SHAPE_LABELS[kind]}
                </SelectItem>
              ))}
            </Select>

            <TextField
              label="Label"
              value={selectedObject.label}
              placeholder="Optional shape label"
              onChange={label => onUpdateObject(selectedObject.id, {label})}
            />
          </div>

          <div className="slide-inspector-section">
            <span className="slide-inspector-section-label">Fill</span>
            <ColorSwatchPicker
              aria-label="Fill color presets"
              value={parseColor(selectedObject.fill)}
              onChange={(color: Color) =>
                onUpdateObject(selectedObject.id, {fill: color.toString('hex')})
              }>
              {SHAPE_SWATCHES.map(hex => (
                <ColorSwatchPickerItem key={hex} color={hex} />
              ))}
            </ColorSwatchPicker>
            <ColorPicker
              label="Custom fill"
              value={parseColor(selectedObject.fill)}
              onChange={color => onUpdateObject(selectedObject.id, {fill: color.toString('hex')})}
            />
            <Slider
              label="Opacity"
              value={selectedObject.opacity}
              minValue={0.1}
              maxValue={1}
              step={0.05}
              formatOptions={{style: 'percent'}}
              onChange={opacity => {
                if (typeof opacity === 'number') {
                  onUpdateObject(selectedObject.id, {opacity});
                }
              }}
            />
          </div>
        </>
      )}

      <div className="slide-inspector-section">
        <span className="slide-inspector-section-label">Arrange</span>
        <div className="slide-coord-grid" role="group" aria-label="Position and size">
          <CoordinateField
            label="X"
            ariaLabel="X position"
            value={Math.round(selectedObject.x)}
            minValue={0}
            maxValue={Math.max(0, SLIDE_WIDTH - Math.round(selectedObject.width))}
            onChange={x => updateGeometry({x})}
          />
          <CoordinateField
            label="Y"
            ariaLabel="Y position"
            value={Math.round(selectedObject.y)}
            minValue={0}
            maxValue={Math.max(0, SLIDE_HEIGHT - Math.round(selectedObject.height))}
            onChange={y => updateGeometry({y})}
          />
          <CoordinateField
            label="W"
            ariaLabel="Width"
            value={Math.round(selectedObject.width)}
            minValue={MIN_OBJECT_WIDTH}
            maxValue={SLIDE_WIDTH}
            onChange={width => updateGeometry({width})}
          />
          <CoordinateField
            label="H"
            ariaLabel="Height"
            value={Math.round(selectedObject.height)}
            minValue={MIN_OBJECT_HEIGHT}
            maxValue={SLIDE_HEIGHT}
            onChange={height => updateGeometry({height})}
          />
        </div>

        <div className="slide-layer-actions">
          <Button
            variant="secondary"
            isDisabled={!canSendBackward}
            onPress={() => onMoveLayer(selectedObject.id, -1)}>
            <ArrowDown size={14} aria-hidden="true" />
            <span>Back</span>
          </Button>
          <Button
            variant="secondary"
            isDisabled={!canBringForward}
            onPress={() => onMoveLayer(selectedObject.id, 1)}>
            <ArrowUp size={14} aria-hidden="true" />
            <span>Front</span>
          </Button>
        </div>
      </div>
    </aside>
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
    <RACNumberField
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
      <Group className="slide-coord-field inset">
        <Label className="slide-coord-label">
          <span aria-hidden="true">{label}</span>
          <VisuallyHidden>{ariaLabel}</VisuallyHidden>
        </Label>
        <Input className="slide-coord-input" />
      </Group>
    </RACNumberField>
  );
}
