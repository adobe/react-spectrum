'use client';
import React, {useRef, useState} from 'react';
import {useMove} from 'react-aria/useMove';
import {useFocusRing} from 'react-aria/useFocusRing';
import {useKeyboard} from 'react-aria/useKeyboard';
import {VisuallyHidden, useVisuallyHidden} from 'react-aria/VisuallyHidden';
import {mergeProps} from 'react-aria/mergeProps';
import {useResizeObserver} from 'react-aria/private/utils/useResizeObserver';
import {announce} from 'react-aria/private/live-announcer/LiveAnnouncer';
import {focusWithoutScrolling} from 'react-aria/private/utils/focusWithoutScrolling';
import {Group, Input, Label, NumberField} from 'react-aria-components/NumberField';
import type {Key} from 'react-aria-components/ToggleButtonGroup';
import {ToggleButtonGroup} from 'vanilla-starter/ToggleButtonGroup';
import {ToggleButton} from 'vanilla-starter/ToggleButton';
import {Button} from 'vanilla-starter/Button';
import {Crop, RotateCcw} from 'lucide-react';
import {use2DSlider} from './use2DSlider';
import './ImageCropper.css';

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Size {
  width: number;
  height: number;
}

type CornerHandleId = 'nw' | 'ne' | 'se' | 'sw';
type EdgeHandleId = 'n' | 'e' | 's' | 'w';
type HandleId = CornerHandleId | EdgeHandleId;
export type AspectPresetId = 'free' | '1:1' | '4:3' | '16:9';

interface AspectPreset {
  id: AspectPresetId;
  label: string;
  ratio: number | null;
}

export interface ImageCropperProps {
  /** Image URL to crop. */
  src: string;
  /** Accessible alt text for the image. */
  alt: string;
  /** Initial aspect ratio preset. */
  defaultAspectRatio?: AspectPresetId;
}

const MIN_SIZE = 48;

const PRESETS: AspectPreset[] = [
  {id: 'free', label: 'Free', ratio: null},
  {id: '1:1', label: '1:1', ratio: 1},
  {id: '4:3', label: '4:3', ratio: 4 / 3},
  {id: '16:9', label: '16:9', ratio: 16 / 9}
];

const HANDLES: {id: HandleId; name: string}[] = [
  {id: 'nw', name: 'Top-left corner'},
  {id: 'n', name: 'Top edge'},
  {id: 'ne', name: 'Top-right corner'},
  {id: 'e', name: 'Right edge'},
  {id: 'se', name: 'Bottom-right corner'},
  {id: 's', name: 'Bottom edge'},
  {id: 'sw', name: 'Bottom-left corner'},
  {id: 'w', name: 'Left edge'}
];

export function ImageCropper({src, alt, defaultAspectRatio = 'free'}: ImageCropperProps) {
  let stageRef = useRef<HTMLDivElement>(null);
  let prevBoundsRef = useRef<Size>({width: 0, height: 0});
  let ratioRef = useRef<number | null>(null);
  let moveDragRef = useRef<{start: CropRect; dx: number; dy: number} | null>(null);

  let [bounds, setBounds] = useState<Size>({width: 0, height: 0});
  let [crop, setCrop] = useState<CropRect>({x: 0, y: 0, width: 0, height: 0});
  let [presetId, setPresetId] = useState<AspectPresetId>(defaultAspectRatio);
  let [activeHandle, setActiveHandle] = useState<HandleId | null>(null);

  let ratio = PRESETS.find(p => p.id === presetId)?.ratio ?? null;
  ratioRef.current = ratio;

  useResizeObserver({
    ref: stageRef,
    onResize() {
      let el = stageRef.current;
      if (!el) return;
      let width = el.clientWidth;
      let height = el.clientHeight;
      if (width === 0 || height === 0) return;

      let prev = prevBoundsRef.current;
      if (prev.width === width && prev.height === height) return;

      prevBoundsRef.current = {width, height};
      let nextBounds = {width, height};
      setBounds(nextBounds);

      if (prev.width === 0 || prev.height === 0) {
        let initial = getDefaultCrop(nextBounds);
        let lockedRatio = ratioRef.current;
        setCrop(lockedRatio != null ? fitAspectRatio(initial, lockedRatio, nextBounds) : initial);
      } else {
        let scaleX = width / prev.width;
        let scaleY = height / prev.height;
        setCrop(rect => {
          let scaled: CropRect = {
            x: rect.x * scaleX,
            y: rect.y * scaleY,
            width: rect.width * scaleX,
            height: rect.height * scaleY
          };
          let lockedRatio = ratioRef.current;
          if (lockedRatio != null) {
            return fitAspectRatio(scaled, lockedRatio, nextBounds);
          }
          let minW = Math.min(MIN_SIZE, width);
          let minH = Math.min(MIN_SIZE, height);
          let w = clamp(scaled.width, minW, width);
          let h = clamp(scaled.height, minH, height);
          return {
            x: clamp(scaled.x, 0, width - w),
            y: clamp(scaled.y, 0, height - h),
            width: w,
            height: h
          };
        });
      }
    }
  });

  let maxX = Math.max(0, Math.round(bounds.width - crop.width));
  let maxY = Math.max(0, Math.round(bounds.height - crop.height));
  let rx = clamp(Math.round(crop.x), 0, maxX);
  let ry = clamp(Math.round(crop.y), 0, maxY);
  let rw = Math.round(crop.width);
  let rh = Math.round(crop.height);

  let updateX = (nextX: number) => {
    setCrop(rect => ({
      ...rect,
      x: clamp(nextX, 0, bounds.width - rect.width)
    }));
  };

  let updateY = (nextY: number) => {
    setCrop(rect => ({
      ...rect,
      y: clamp(nextY, 0, bounds.height - rect.height)
    }));
  };

  let updateWidth = (nextW: number) => {
    setCrop(rect => {
      let {width: minW} = getMinDimensions(ratio, bounds);
      let maxW = ratio != null ? Math.min(bounds.width, bounds.height * ratio) : bounds.width;
      let width = clamp(nextW, minW, maxW);
      let height = ratio != null ? width / ratio : rect.height;
      return {
        x: clamp(rect.x, 0, bounds.width - width),
        y: clamp(rect.y, 0, bounds.height - height),
        width,
        height
      };
    });
  };

  let updateHeight = (nextH: number) => {
    setCrop(rect => {
      let {height: minH} = getMinDimensions(ratio, bounds);
      let maxH = ratio != null ? Math.min(bounds.height, bounds.width / ratio) : bounds.height;
      let height = clamp(nextH, minH, maxH);
      let width = ratio != null ? height * ratio : rect.width;
      return {
        x: clamp(rect.x, 0, bounds.width - width),
        y: clamp(rect.y, 0, bounds.height - height),
        width,
        height
      };
    });
  };

  let {
    thumbProps: regionThumbProps,
    xInputProps: regionXInputProps,
    yInputProps: regionYInputProps,
    isDragging: isMoving,
    isFocusVisible: isRegionFocusVisible
  } = use2DSlider({
    xLabel: 'Crop region, horizontal',
    yLabel: 'Crop region, vertical',
    xValue: rx,
    minX: 0,
    maxX,
    yValue: ry,
    minY: 0,
    maxY,
    getValueText(axis, changed) {
      if (changed) {
        return axis === 'x' ? `X: ${rx} px` : `Y: ${ry} px`;
      }
      return `X: ${rx} px, Y: ${ry} px, ${rw} by ${rh} px`;
    },
    onDragStart() {
      moveDragRef.current = {start: crop, dx: 0, dy: 0};
    },
    onDragMove(deltaX, deltaY) {
      if (!moveDragRef.current) return;
      moveDragRef.current.dx += deltaX;
      moveDragRef.current.dy += deltaY;
      let {start, dx, dy} = moveDragRef.current;
      setCrop({
        ...start,
        x: clamp(start.x + dx, 0, bounds.width - start.width),
        y: clamp(start.y + dy, 0, bounds.height - start.height)
      });
    },
    onDragEnd() {
      moveDragRef.current = null;
    },
    onStep(deltaX, deltaY) {
      setCrop(rect => ({
        ...rect,
        x: clamp(rect.x + deltaX, 0, bounds.width - rect.width),
        y: clamp(rect.y + deltaY, 0, bounds.height - rect.height)
      }));
    },
    onChangeX: updateX,
    onChangeY: updateY
  });

  let handlePresetChange = (keys: Set<Key>) => {
    let nextId = [...keys][0] as AspectPresetId | undefined;
    if (!nextId) return;
    setPresetId(nextId);
    let preset = PRESETS.find(p => p.id === nextId);
    if (!preset) return;
    if (preset.ratio != null && bounds.width > 0 && bounds.height > 0) {
      let lockedRatio = preset.ratio;
      setCrop(rect => fitAspectRatio(rect, lockedRatio, bounds));
    }
    announce(`Aspect ratio set to ${preset.label}`, 'polite');
  };

  let handleReset = () => {
    setPresetId('free');
    if (bounds.width > 0 && bounds.height > 0) {
      setCrop(getDefaultCrop(bounds));
    }
    announce('Crop reset to default', 'polite');
  };

  let minDims = getMinDimensions(ratio, bounds);
  let maxW = ratio != null ? Math.min(bounds.width, bounds.height * ratio) : bounds.width;
  let maxH = ratio != null ? Math.min(bounds.height, bounds.width / ratio) : bounds.height;

  return (
    <div className="cropper">
      <div className="cropper-toolbar">
        <span className="cropper-title">
          <Crop size={16} aria-hidden="true" />
          Aspect ratio
        </span>
        <ToggleButtonGroup
          aria-label="Aspect ratio"
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={[presetId]}
          onSelectionChange={handlePresetChange}>
          {PRESETS.map(preset => (
            <ToggleButton key={preset.id} id={preset.id}>
              {preset.label}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </div>

      <div ref={stageRef} className="cropper-stage">
        <img src={src} alt={alt} className="cropper-image" draggable={false} />
        {bounds.width > 0 && (
          <div
            role="group"
            aria-label="Crop selection"
            className="cropper-selection"
            data-dragging={isMoving || undefined}
            data-resizing={activeHandle != null || undefined}
            data-focus-visible={isRegionFocusVisible || undefined}
            style={{
              left: crop.x,
              top: crop.y,
              width: crop.width,
              height: crop.height
            }}>
            <div
              {...regionThumbProps}
              className="cropper-selection-surface"
              data-dragging={isMoving || undefined}>
              <input {...regionXInputProps} />
              <input {...regionYInputProps} />
            </div>
            <div className="cropper-grid" aria-hidden="true" />
            {HANDLES.map(({id, name}) =>
              isCornerHandle(id) ? (
                <CornerHandle
                  key={id}
                  handle={id}
                  name={name}
                  crop={crop}
                  bounds={bounds}
                  ratio={ratio}
                  onActiveChange={active => setActiveHandle(active ? id : null)}
                  onResize={setCrop}
                />
              ) : (
                <EdgeHandle
                  key={id}
                  handle={id}
                  name={name}
                  crop={crop}
                  bounds={bounds}
                  ratio={ratio}
                  onActiveChange={active => setActiveHandle(active ? id : null)}
                  onResize={setCrop}
                />
              )
            )}
          </div>
        )}
      </div>

      <div className="cropper-controls">
        <div className="cropper-fields" role="group" aria-label="Crop dimensions">
          <CropNumberField
            label="X"
            ariaLabel="Crop X position"
            value={rx}
            minValue={0}
            maxValue={maxX}
            onChange={updateX}
          />
          <CropNumberField
            label="Y"
            ariaLabel="Crop Y position"
            value={ry}
            minValue={0}
            maxValue={maxY}
            onChange={updateY}
          />
          <CropNumberField
            label="W"
            ariaLabel="Crop width"
            value={rw}
            minValue={Math.round(minDims.width)}
            maxValue={Math.round(maxW)}
            onChange={updateWidth}
          />
          <CropNumberField
            label="H"
            ariaLabel="Crop height"
            value={rh}
            minValue={Math.round(minDims.height)}
            maxValue={Math.round(maxH)}
            onChange={updateHeight}
          />
        </div>
        <Button variant="secondary" onPress={handleReset}>
          <RotateCcw size={14} aria-hidden="true" />
          <span>Reset</span>
        </Button>
      </div>
    </div>
  );
}

interface CornerHandleProps {
  handle: CornerHandleId;
  name: string;
  crop: CropRect;
  bounds: Size;
  ratio: number | null;
  onActiveChange: (active: boolean) => void;
  onResize: (rect: CropRect) => void;
}

function CornerHandle({
  handle,
  name,
  crop,
  bounds,
  ratio,
  onActiveChange,
  onResize
}: CornerHandleProps) {
  let dragRef = useRef<{start: CropRect; dx: number; dy: number} | null>(null);
  let {xValue, minX, maxX, yValue, minY, maxY, rawX, rawY} = getCornerRange(
    crop,
    handle,
    bounds,
    ratio
  );

  let {thumbProps, xInputProps, yInputProps, isDragging, isFocusVisible} = use2DSlider({
    xLabel: `${name}, horizontal`,
    yLabel: `${name}, vertical`,
    xValue,
    minX,
    maxX,
    yValue,
    minY,
    maxY,
    getValueText(axis, changed) {
      if (changed && ratio == null) {
        return axis === 'x' ? `X: ${xValue} px` : `Y: ${yValue} px`;
      }
      return `X: ${xValue} px, Y: ${yValue} px`;
    },
    onDragStart() {
      dragRef.current = {start: crop, dx: 0, dy: 0};
      onActiveChange(true);
    },
    onDragMove(deltaX, deltaY) {
      if (!dragRef.current) return;
      dragRef.current.dx += deltaX;
      dragRef.current.dy += deltaY;
      let {start, dx, dy} = dragRef.current;
      onResize(resizeRect(start, handle, dx, dy, bounds, ratio));
    },
    onDragEnd() {
      dragRef.current = null;
      onActiveChange(false);
    },
    onStep(deltaX, deltaY) {
      onResize(resizeRect(crop, handle, deltaX, deltaY, bounds, ratio));
    },
    onChangeX(nextX) {
      onResize(resizeRect(crop, handle, nextX - rawX, 0, bounds, ratio));
    },
    onChangeY(nextY) {
      onResize(resizeRect(crop, handle, 0, nextY - rawY, bounds, ratio));
    }
  });

  return (
    <div
      {...thumbProps}
      className="cropper-handle"
      data-handle={handle}
      data-active={isDragging || undefined}
      data-focus-visible={isFocusVisible || undefined}>
      <input {...xInputProps} />
      <input {...yInputProps} />
    </div>
  );
}

interface EdgeHandleProps {
  handle: EdgeHandleId;
  name: string;
  crop: CropRect;
  bounds: Size;
  ratio: number | null;
  onActiveChange: (active: boolean) => void;
  onResize: (rect: CropRect) => void;
}

function EdgeHandle({
  handle,
  name,
  crop,
  bounds,
  ratio,
  onActiveChange,
  onResize
}: EdgeHandleProps) {
  let inputRef = useRef<HTMLInputElement>(null);
  let dragRef = useRef<{start: CropRect; dx: number; dy: number} | null>(null);
  let [isDragging, setIsDragging] = useState(false);

  let isVertical = handle === 'n' || handle === 's';
  let {value, min, max, rawValue} = getEdgeRange(crop, handle, bounds, ratio);

  let focusInput = () => {
    if (inputRef.current) {
      focusWithoutScrolling(inputRef.current);
    }
  };

  let setEdgePosition = (nextPos: number) => {
    let delta = nextPos - rawValue;
    onResize(
      resizeRect(crop, handle, isVertical ? 0 : delta, isVertical ? delta : 0, bounds, ratio)
    );
  };

  let {keyboardProps} = useKeyboard({
    shortcuts: {
      PageUp: () =>
        onResize(
          resizeRect(crop, handle, isVertical ? 0 : 10, isVertical ? -10 : 0, bounds, ratio)
        ),
      PageDown: () =>
        onResize(
          resizeRect(crop, handle, isVertical ? 0 : -10, isVertical ? 10 : 0, bounds, ratio)
        ),
      Home: () => setEdgePosition(min),
      End: () => setEdgePosition(max)
    },
    allowRepeats: true
  });

  let {moveProps} = useMove({
    onMoveStart(e) {
      if (e.pointerType !== 'keyboard') {
        dragRef.current = {start: crop, dx: 0, dy: 0};
        setIsDragging(true);
        onActiveChange(true);
      }
    },
    onMove(e) {
      if (e.pointerType === 'keyboard') {
        let step = e.shiftKey ? 10 : 1;
        onResize(resizeRect(crop, handle, e.deltaX * step, e.deltaY * step, bounds, ratio));
      } else if (dragRef.current) {
        dragRef.current.dx += e.deltaX;
        dragRef.current.dy += e.deltaY;
        let {start, dx, dy} = dragRef.current;
        onResize(resizeRect(start, handle, dx, dy, bounds, ratio));
      }
    },
    onMoveEnd(e) {
      if (e.pointerType !== 'keyboard') {
        dragRef.current = null;
        setIsDragging(false);
        onActiveChange(false);
      }
      focusInput();
    }
  });

  let {focusProps, isFocusVisible} = useFocusRing({within: true});
  let {visuallyHiddenProps} = useVisuallyHidden({
    style: {
      opacity: 0.0001,
      width: '100%',
      height: '100%',
      top: 0,
      left: 0,
      pointerEvents: 'none'
    }
  });

  return (
    <div
      {...mergeProps(
        {
          onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
            if (
              e.pointerType === 'mouse' &&
              (e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey)
            ) {
              return;
            }
            focusInput();
          }
        },
        focusProps,
        keyboardProps,
        moveProps
      )}
      role="presentation"
      className="cropper-handle"
      data-handle={handle}
      data-active={isDragging || undefined}
      data-focus-visible={isFocusVisible || undefined}
      style={{touchAction: 'none'}}>
      <input
        {...visuallyHiddenProps}
        ref={inputRef}
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        aria-label={name}
        aria-orientation={isVertical ? 'vertical' : 'horizontal'}
        aria-valuetext={`${value} px, ${Math.round(crop.width)} by ${Math.round(crop.height)} px`}
        onChange={e => setEdgePosition(Number(e.target.value))}
      />
    </div>
  );
}

interface CropNumberFieldProps {
  label: string;
  ariaLabel: string;
  value: number;
  minValue: number;
  maxValue: number;
  onChange: (value: number) => void;
}

export function CropNumberField({
  label,
  ariaLabel,
  value,
  minValue,
  maxValue,
  onChange
}: CropNumberFieldProps) {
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
      <Group className="cropper-field inset">
        <Label className="cropper-field-label">
          <span aria-hidden="true">{label}</span>
          <VisuallyHidden>{ariaLabel}</VisuallyHidden>
        </Label>
        <Input className="cropper-field-input" />
        <span className="cropper-field-unit" aria-hidden="true">
          px
        </span>
      </Group>
    </NumberField>
  );
}

function isCornerHandle(id: HandleId): id is CornerHandleId {
  return id.length === 2;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function getMinDimensions(ratio: number | null, bounds: Size): Size {
  if (ratio == null) {
    return {
      width: Math.min(MIN_SIZE, bounds.width),
      height: Math.min(MIN_SIZE, bounds.height)
    };
  }
  let rawW = ratio >= 1 ? MIN_SIZE * ratio : MIN_SIZE;
  let maxW = Math.min(bounds.width, bounds.height * ratio);
  let width = Math.min(rawW, maxW);
  return {width, height: width / ratio};
}

function getDefaultCrop(bounds: Size): CropRect {
  let width = bounds.width * 0.7;
  let height = bounds.height * 0.7;
  return {
    x: (bounds.width - width) / 2,
    y: (bounds.height - height) / 2,
    width,
    height
  };
}

function fitAspectRatio(rect: CropRect, ratio: number, bounds: Size): CropRect {
  let cx = rect.x + rect.width / 2;
  let cy = rect.y + rect.height / 2;
  let {width: minW} = getMinDimensions(ratio, bounds);
  let maxW = Math.min(bounds.width, bounds.height * ratio);
  let width = clamp(rect.width, minW, maxW);
  let height = width / ratio;
  return {
    x: clamp(cx - width / 2, 0, bounds.width - width),
    y: clamp(cy - height / 2, 0, bounds.height - height),
    width,
    height
  };
}

function resizeRect(
  start: CropRect,
  handle: HandleId,
  dx: number,
  dy: number,
  bounds: Size,
  ratio: number | null
): CropRect {
  if (ratio == null) {
    let left = start.x;
    let top = start.y;
    let right = start.x + start.width;
    let bottom = start.y + start.height;
    let minW = Math.min(MIN_SIZE, bounds.width);
    let minH = Math.min(MIN_SIZE, bounds.height);

    if (handle.includes('w')) {
      left = clamp(start.x + dx, 0, right - minW);
    }
    if (handle.includes('e')) {
      right = clamp(start.x + start.width + dx, left + minW, bounds.width);
    }
    if (handle.includes('n')) {
      top = clamp(start.y + dy, 0, bottom - minH);
    }
    if (handle.includes('s')) {
      bottom = clamp(start.y + start.height + dy, top + minH, bounds.height);
    }
    return {x: left, y: top, width: right - left, height: bottom - top};
  }

  let {width: minW, height: minH} = getMinDimensions(ratio, bounds);

  // Corner handles keep the opposite corner fixed
  if (handle.length === 2) {
    let anchorX = handle.includes('w') ? start.x + start.width : start.x;
    let anchorY = handle.includes('n') ? start.y + start.height : start.y;
    let signX = handle.includes('w') ? -1 : 1;
    let signY = handle.includes('n') ? -1 : 1;
    let maxW = handle.includes('w') ? anchorX : bounds.width - anchorX;
    let maxH = handle.includes('n') ? anchorY : bounds.height - anchorY;
    let wFromX = start.width + signX * dx;
    let wFromY = (start.height + signY * dy) * ratio;
    let desiredW = Math.abs(dx) >= Math.abs(dy) * ratio ? wFromX : wFromY;
    let width = clamp(desiredW, minW, Math.min(maxW, maxH * ratio));
    let height = width / ratio;
    return {
      x: handle.includes('w') ? anchorX - width : anchorX,
      y: handle.includes('n') ? anchorY - height : anchorY,
      width,
      height
    };
  }

  // Edge handles keep the opposite edge fixed and expand symmetrically on the cross axis
  if (handle === 'e' || handle === 'w') {
    let anchorX = handle === 'w' ? start.x + start.width : start.x;
    let cy = start.y + start.height / 2;
    let maxW = Math.min(handle === 'w' ? anchorX : bounds.width - anchorX, bounds.height * ratio);
    let desiredW = handle === 'w' ? start.width - dx : start.width + dx;
    let width = clamp(desiredW, minW, maxW);
    let height = width / ratio;
    return {
      x: handle === 'w' ? anchorX - width : anchorX,
      y: clamp(cy - height / 2, 0, bounds.height - height),
      width,
      height
    };
  }

  let anchorY = handle === 'n' ? start.y + start.height : start.y;
  let cx = start.x + start.width / 2;
  let maxH = Math.min(handle === 'n' ? anchorY : bounds.height - anchorY, bounds.width / ratio);
  let desiredH = handle === 'n' ? start.height - dy : start.height + dy;
  let height = clamp(desiredH, minH, maxH);
  let width = height * ratio;
  return {
    x: clamp(cx - width / 2, 0, bounds.width - width),
    y: handle === 'n' ? anchorY - height : anchorY,
    width,
    height
  };
}

function getCornerRange(
  crop: CropRect,
  handle: CornerHandleId,
  bounds: Size,
  ratio: number | null
) {
  let {width: minW, height: minH} = getMinDimensions(ratio, bounds);
  let left = crop.x;
  let top = crop.y;
  let right = crop.x + crop.width;
  let bottom = crop.y + crop.height;
  let isWest = handle.includes('w');
  let isNorth = handle.includes('n');

  let rawX = isWest ? left : right;
  let rawY = isNorth ? top : bottom;

  let rawMinX = isWest
    ? ratio != null
      ? Math.max(0, right - Math.min(right, (isNorth ? bottom : bounds.height - top) * ratio))
      : 0
    : left + minW;
  let rawMaxX = isWest
    ? Math.max(0, right - minW)
    : ratio != null
      ? left + Math.min(bounds.width - left, (isNorth ? bottom : bounds.height - top) * ratio)
      : bounds.width;

  let rawMinY = isNorth
    ? ratio != null
      ? Math.max(0, bottom - Math.min(bottom, (isWest ? right : bounds.width - left) / ratio))
      : 0
    : top + minH;
  let rawMaxY = isNorth
    ? Math.max(0, bottom - minH)
    : ratio != null
      ? top + Math.min(bounds.height - top, (isWest ? right : bounds.width - left) / ratio)
      : bounds.height;

  let minX = Math.round(rawMinX);
  let maxX = Math.max(minX, Math.round(rawMaxX));
  let minY = Math.round(rawMinY);
  let maxY = Math.max(minY, Math.round(rawMaxY));

  return {
    xValue: clamp(Math.round(rawX), minX, maxX),
    minX,
    maxX,
    yValue: clamp(Math.round(rawY), minY, maxY),
    minY,
    maxY,
    rawX,
    rawY
  };
}

function getEdgeRange(crop: CropRect, handle: EdgeHandleId, bounds: Size, ratio: number | null) {
  let {width: minW, height: minH} = getMinDimensions(ratio, bounds);
  let left = crop.x;
  let top = crop.y;
  let right = crop.x + crop.width;
  let bottom = crop.y + crop.height;

  let rawValue: number;
  let rawMin: number;
  let rawMax: number;

  if (handle === 'w') {
    rawValue = left;
    rawMin = ratio != null ? Math.max(0, right - Math.min(right, bounds.height * ratio)) : 0;
    rawMax = Math.max(0, right - minW);
  } else if (handle === 'e') {
    rawValue = right;
    rawMin = left + minW;
    rawMax =
      ratio != null ? left + Math.min(bounds.width - left, bounds.height * ratio) : bounds.width;
  } else if (handle === 'n') {
    rawValue = top;
    rawMin = ratio != null ? Math.max(0, bottom - Math.min(bottom, bounds.width / ratio)) : 0;
    rawMax = Math.max(0, bottom - minH);
  } else {
    rawValue = bottom;
    rawMin = top + minH;
    rawMax =
      ratio != null ? top + Math.min(bounds.height - top, bounds.width / ratio) : bounds.height;
  }

  let min = Math.round(rawMin);
  let max = Math.max(min, Math.round(rawMax));
  return {
    value: clamp(Math.round(rawValue), min, max),
    min,
    max,
    rawValue
  };
}
