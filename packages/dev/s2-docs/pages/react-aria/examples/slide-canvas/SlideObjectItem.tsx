'use client';
import React, {useEffect, useRef, useState} from 'react';
import {useMove} from 'react-aria/useMove';
import {useFocusRing} from 'react-aria/useFocusRing';
import {useHover} from 'react-aria/useHover';
import {useKeyboard} from 'react-aria/useKeyboard';
import {useVisuallyHidden} from 'react-aria/VisuallyHidden';
import {mergeProps} from 'react-aria/mergeProps';
import {announce} from 'react-aria/private/live-announcer/LiveAnnouncer';
import {focusWithoutScrolling} from 'react-aria/private/utils/focusWithoutScrolling';
import {clamp} from 'react-stately/private/utils/number';
import {use2DSlider} from './use2DSlider';
import {
  HANDLES,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
  getContrastTextColor,
  getCornerRange,
  getEdgeRange,
  getObjectName,
  isCornerHandle,
  resizeRect,
  snapPosition,
  type CornerHandleId,
  type EdgeHandleId,
  type HandleId,
  type Rect,
  type SlideObject,
  type SnapGuide
} from './geometry';

export interface SlideObjectItemProps {
  object: SlideObject;
  otherObjects: SlideObject[];
  scale: number;
  isSelected: boolean;
  focusRequestSeq: number;
  onSelect: (id: string | null) => void;
  onUpdateRect: (id: string, rect: Rect) => void;
  onUpdateText: (id: string, text: string) => void;
  onDelete: (id: string, restoreFocus?: boolean) => void;
  onDuplicate: (id: string) => void;
  onGuidesChange: (guides: SnapGuide[]) => void;
}

export function SlideObjectItem({
  object,
  otherObjects,
  scale,
  isSelected,
  focusRequestSeq,
  onSelect,
  onUpdateRect,
  onUpdateText,
  onDelete,
  onDuplicate,
  onGuidesChange
}: SlideObjectItemProps) {
  let dragRef = useRef<{start: Rect; dx: number; dy: number} | null>(null);
  let textareaRef = useRef<HTMLTextAreaElement>(null);
  let lastFocusSeqRef = useRef(0);
  let [activeHandle, setActiveHandle] = useState<HandleId | null>(null);
  let [isEditing, setIsEditing] = useState(false);

  let objectName = getObjectName(object);
  let maxX = Math.max(0, Math.round(SLIDE_WIDTH - object.width));
  let maxY = Math.max(0, Math.round(SLIDE_HEIGHT - object.height));
  let rx = clamp(Math.round(object.x), 0, maxX);
  let ry = clamp(Math.round(object.y), 0, maxY);
  let rw = Math.round(object.width);
  let rh = Math.round(object.height);

  let commitRect = (next: Rect) => {
    onUpdateRect(object.id, next);
  };

  let {
    thumbProps: surfaceThumbProps,
    xInputProps: surfaceXInputProps,
    yInputProps: surfaceYInputProps,
    focus: focusSurface,
    isDragging: isMoving,
    isFocusVisible: isSurfaceFocusVisible
  } = use2DSlider({
    xLabel: `${objectName}, horizontal position`,
    yLabel: `${objectName}, vertical position`,
    xValue: rx,
    minX: 0,
    maxX,
    yValue: ry,
    minY: 0,
    maxY,
    getValueText(axis, changed) {
      if (changed) {
        return axis === 'x' ? `X: ${rx}` : `Y: ${ry}`;
      }
      return `X: ${rx}, Y: ${ry}, ${rw} by ${rh}`;
    },
    onDragStart() {
      onSelect(object.id);
      dragRef.current = {
        start: {x: object.x, y: object.y, width: object.width, height: object.height},
        dx: 0,
        dy: 0
      };
    },
    onDragMove(deltaX, deltaY) {
      if (!dragRef.current) return;
      let safeScale = scale > 0 ? scale : 1;
      dragRef.current.dx += deltaX / safeScale;
      dragRef.current.dy += deltaY / safeScale;
      let {start, dx, dy} = dragRef.current;
      let proposed: Rect = {
        ...start,
        x: clamp(start.x + dx, 0, SLIDE_WIDTH - start.width),
        y: clamp(start.y + dy, 0, SLIDE_HEIGHT - start.height)
      };
      let snapped = snapPosition(proposed, otherObjects);
      onGuidesChange(snapped.guides);
      commitRect({...start, x: snapped.x, y: snapped.y});
    },
    onDragEnd() {
      dragRef.current = null;
      onGuidesChange([]);
    },
    onStep(deltaX, deltaY) {
      if (!isSelected) {
        onSelect(object.id);
      }
      commitRect({
        x: clamp(object.x + deltaX, 0, SLIDE_WIDTH - object.width),
        y: clamp(object.y + deltaY, 0, SLIDE_HEIGHT - object.height),
        width: object.width,
        height: object.height
      });
    },
    onChangeX(nextX) {
      if (!isSelected) {
        onSelect(object.id);
      }
      commitRect({
        x: clamp(nextX, 0, SLIDE_WIDTH - object.width),
        y: object.y,
        width: object.width,
        height: object.height
      });
    },
    onChangeY(nextY) {
      if (!isSelected) {
        onSelect(object.id);
      }
      commitRect({
        x: object.x,
        y: clamp(nextY, 0, SLIDE_HEIGHT - object.height),
        width: object.width,
        height: object.height
      });
    }
  });

  useEffect(() => {
    if (focusRequestSeq > 0 && focusRequestSeq !== lastFocusSeqRef.current) {
      lastFocusSeqRef.current = focusRequestSeq;
      focusSurface();
    }
  }, [focusRequestSeq, focusSurface]);

  useEffect(() => {
    if (!isSelected && isEditing) {
      setIsEditing(false);
    }
  }, [isSelected, isEditing]);

  useEffect(() => {
    if (isEditing && textareaRef.current) {
      textareaRef.current.focus();
      textareaRef.current.select();
    }
  }, [isEditing]);

  let {hoverProps, isHovered} = useHover({});

  let {keyboardProps: objectKeyboardProps} = useKeyboard({
    shortcuts: {
      Enter() {
        if (!isSelected) {
          onSelect(object.id);
          announce(`Selected ${objectName}`, 'polite');
        } else if (object.type === 'text') {
          setIsEditing(true);
        }
      },
      ' '() {
        if (!isSelected) {
          onSelect(object.id);
          announce(`Selected ${objectName}`, 'polite');
        }
      },
      Escape() {
        if (isSelected) {
          onSelect(null);
          announce('Selection cleared', 'polite');
        }
      },
      Backspace() {
        onDelete(object.id, true);
      },
      Delete() {
        onDelete(object.id, true);
      },
      'Mod+d'() {
        onDuplicate(object.id);
      }
    }
  });

  let {keyboardProps: editorKeyboardProps} = useKeyboard({
    shortcuts: {
      Escape() {
        setIsEditing(false);
        requestAnimationFrame(() => focusSurface());
      }
    }
  });

  let surfaceProps = mergeProps(
    {
      onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
        if (e.pointerType === 'mouse' && e.button !== 0) {
          return;
        }
        if (!isSelected) {
          onSelect(object.id);
        }
      },
      onDoubleClick() {
        if (object.type === 'text') {
          onSelect(object.id);
          setIsEditing(true);
        }
      }
    },
    surfaceThumbProps,
    objectKeyboardProps,
    hoverProps
  );

  let rect: Rect = {
    x: object.x,
    y: object.y,
    width: object.width,
    height: object.height
  };

  return (
    <div
      role="group"
      aria-label={objectName}
      className="slide-object"
      data-type={object.type}
      data-selected={isSelected || undefined}
      data-hovered={isHovered || undefined}
      data-dragging={isMoving || undefined}
      data-resizing={activeHandle != null || undefined}
      data-editing={isEditing || undefined}
      data-focus-visible={isSurfaceFocusVisible || undefined}
      style={{
        left: `${(object.x / SLIDE_WIDTH) * 100}%`,
        top: `${(object.y / SLIDE_HEIGHT) * 100}%`,
        width: `${(object.width / SLIDE_WIDTH) * 100}%`,
        height: `${(object.height / SLIDE_HEIGHT) * 100}%`
      }}>
      {object.type === 'shape' ? (
        <div className="slide-shape" style={{opacity: object.opacity}}>
          <svg
            className="slide-shape-svg"
            viewBox={`0 0 ${object.width} ${object.height}`}
            preserveAspectRatio="none"
            aria-hidden="true">
            {object.shape === 'rectangle' && (
              <rect x={0} y={0} width={object.width} height={object.height} fill={object.fill} />
            )}
            {object.shape === 'rounded' && (
              <rect
                x={0}
                y={0}
                width={object.width}
                height={object.height}
                rx={Math.min(20, object.width / 4, object.height / 4)}
                fill={object.fill}
              />
            )}
            {object.shape === 'ellipse' && (
              <ellipse
                cx={object.width / 2}
                cy={object.height / 2}
                rx={object.width / 2}
                ry={object.height / 2}
                fill={object.fill}
              />
            )}
            {object.shape === 'diamond' && (
              <polygon
                points={`${object.width / 2},0 ${object.width},${object.height / 2} ${object.width / 2},${object.height} 0,${object.height / 2}`}
                fill={object.fill}
              />
            )}
          </svg>
          {object.label && (
            <div className="slide-shape-label" style={{color: getContrastTextColor(object.fill)}}>
              {object.label}
            </div>
          )}
        </div>
      ) : isEditing ? (
        <textarea
          {...editorKeyboardProps}
          ref={textareaRef}
          aria-label="Edit slide text"
          className="slide-text-editor"
          value={object.text}
          onChange={e => onUpdateText(object.id, e.target.value)}
          onBlur={() => setIsEditing(false)}
          style={{
            fontSize: `calc(${object.fontSize} * var(--slide-unit))`,
            fontWeight: object.fontWeight === 'bold' ? 700 : 400,
            textAlign: object.align,
            color: object.color
          }}
        />
      ) : (
        <div
          className="slide-text-content"
          style={{
            fontSize: `calc(${object.fontSize} * var(--slide-unit))`,
            fontWeight: object.fontWeight === 'bold' ? 700 : 400,
            textAlign: object.align,
            color: object.color
          }}>
          {object.text || 'Double-click to edit'}
        </div>
      )}

      {!isEditing && (
        <div
          {...surfaceProps}
          className="slide-object-surface"
          data-dragging={isMoving || undefined}
          style={{touchAction: 'none'}}>
          <input {...surfaceXInputProps} />
          <input {...surfaceYInputProps} />
        </div>
      )}

      {isSelected &&
        !isEditing &&
        HANDLES.map(({id, name}) =>
          isCornerHandle(id) ? (
            <CornerHandle
              key={id}
              handle={id}
              name={`${objectName}, ${name}`}
              rect={rect}
              scale={scale}
              onActiveChange={active => setActiveHandle(active ? id : null)}
              onResize={commitRect}
            />
          ) : (
            <EdgeHandle
              key={id}
              handle={id}
              name={`${objectName}, ${name}`}
              rect={rect}
              scale={scale}
              onActiveChange={active => setActiveHandle(active ? id : null)}
              onResize={commitRect}
            />
          )
        )}
    </div>
  );
}

interface CornerHandleProps {
  handle: CornerHandleId;
  name: string;
  rect: Rect;
  scale: number;
  onActiveChange: (active: boolean) => void;
  onResize: (rect: Rect) => void;
}

function CornerHandle({handle, name, rect, scale, onActiveChange, onResize}: CornerHandleProps) {
  let dragRef = useRef<{start: Rect; dx: number; dy: number} | null>(null);
  let {xValue, minX, maxX, yValue, minY, maxY, rawX, rawY} = getCornerRange(rect, handle);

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
      if (changed) {
        return axis === 'x' ? `X: ${xValue}` : `Y: ${yValue}`;
      }
      return `X: ${xValue}, Y: ${yValue}, ${Math.round(rect.width)} by ${Math.round(rect.height)}`;
    },
    onDragStart() {
      dragRef.current = {start: rect, dx: 0, dy: 0};
      onActiveChange(true);
    },
    onDragMove(deltaX, deltaY, shiftKey) {
      if (!dragRef.current) return;
      let safeScale = scale > 0 ? scale : 1;
      dragRef.current.dx += deltaX / safeScale;
      dragRef.current.dy += deltaY / safeScale;
      let {start, dx, dy} = dragRef.current;
      onResize(resizeRect(start, handle, dx, dy, shiftKey));
    },
    onDragEnd() {
      dragRef.current = null;
      onActiveChange(false);
    },
    onStep(deltaX, deltaY) {
      onResize(resizeRect(rect, handle, deltaX, deltaY));
    },
    onChangeX(nextX) {
      onResize(resizeRect(rect, handle, nextX - rawX, 0));
    },
    onChangeY(nextY) {
      onResize(resizeRect(rect, handle, 0, nextY - rawY));
    }
  });

  return (
    <div
      {...thumbProps}
      className="slide-handle"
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
  rect: Rect;
  scale: number;
  onActiveChange: (active: boolean) => void;
  onResize: (rect: Rect) => void;
}

function EdgeHandle({handle, name, rect, scale, onActiveChange, onResize}: EdgeHandleProps) {
  let inputRef = useRef<HTMLInputElement>(null);
  let dragRef = useRef<{start: Rect; dx: number; dy: number} | null>(null);
  let [isDragging, setIsDragging] = useState(false);

  let isVertical = handle === 'n' || handle === 's';
  let {value, min, max, rawValue} = getEdgeRange(rect, handle);

  let focusInput = () => {
    if (inputRef.current) {
      focusWithoutScrolling(inputRef.current);
    }
  };

  let setEdgePosition = (nextPos: number) => {
    let delta = nextPos - rawValue;
    onResize(resizeRect(rect, handle, isVertical ? 0 : delta, isVertical ? delta : 0));
  };

  let {keyboardProps} = useKeyboard({
    shortcuts: {
      PageUp: () => onResize(resizeRect(rect, handle, isVertical ? 0 : 10, isVertical ? -10 : 0)),
      PageDown: () => onResize(resizeRect(rect, handle, isVertical ? 0 : -10, isVertical ? 10 : 0)),
      Home: () => setEdgePosition(min),
      End: () => setEdgePosition(max)
    },
    allowRepeats: true
  });

  let {moveProps} = useMove({
    onMoveStart(e) {
      if (e.pointerType !== 'keyboard') {
        dragRef.current = {start: rect, dx: 0, dy: 0};
        setIsDragging(true);
        onActiveChange(true);
      }
    },
    onMove(e) {
      if (e.pointerType === 'keyboard') {
        let step = e.shiftKey ? 10 : 1;
        onResize(resizeRect(rect, handle, e.deltaX * step, e.deltaY * step));
      } else if (dragRef.current) {
        let safeScale = scale > 0 ? scale : 1;
        dragRef.current.dx += e.deltaX / safeScale;
        dragRef.current.dy += e.deltaY / safeScale;
        let {start, dx, dy} = dragRef.current;
        onResize(resizeRect(start, handle, dx, dy));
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
      className="slide-handle"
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
        aria-valuetext={`${value}, ${Math.round(rect.width)} by ${Math.round(rect.height)}`}
        onChange={e => setEdgePosition(Number(e.target.value))}
      />
    </div>
  );
}
