import {clamp} from 'react-stately/private/utils/number';

export const SLIDE_WIDTH = 960;
export const SLIDE_HEIGHT = 540;
export const MIN_OBJECT_WIDTH = 64;
export const MIN_OBJECT_HEIGHT = 40;
export const SNAP_THRESHOLD = 6;

export type ShapeKind = 'rectangle' | 'rounded' | 'ellipse' | 'diamond';
export type TextAlign = 'left' | 'center' | 'right';
export type CornerHandleId = 'nw' | 'ne' | 'se' | 'sw';
export type EdgeHandleId = 'n' | 'e' | 's' | 'w';
export type HandleId = CornerHandleId | EdgeHandleId;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SlideObjectBase extends Rect {
  id: string;
}

export interface TextSlideObject extends SlideObjectBase {
  type: 'text';
  text: string;
  fontSize: number;
  fontWeight: 'normal' | 'bold';
  align: TextAlign;
  color: string;
}

export interface ShapeSlideObject extends SlideObjectBase {
  type: 'shape';
  shape: ShapeKind;
  fill: string;
  opacity: number;
  label: string;
}

export type SlideObject = TextSlideObject | ShapeSlideObject;

export interface SnapGuide {
  axis: 'x' | 'y';
  position: number;
}

export const SHAPE_LABELS: Record<ShapeKind, string> = {
  rectangle: 'Rectangle',
  rounded: 'Rounded rectangle',
  ellipse: 'Ellipse',
  diamond: 'Diamond'
};

export const HANDLES: {id: HandleId; name: string}[] = [
  {id: 'nw', name: 'Top-left corner'},
  {id: 'n', name: 'Top edge'},
  {id: 'ne', name: 'Top-right corner'},
  {id: 'e', name: 'Right edge'},
  {id: 'se', name: 'Bottom-right corner'},
  {id: 's', name: 'Bottom edge'},
  {id: 'sw', name: 'Bottom-left corner'},
  {id: 'w', name: 'Left edge'}
];

export function isCornerHandle(id: HandleId): id is CornerHandleId {
  return id.length === 2;
}

export function getObjectName(object: SlideObject): string {
  if (object.type === 'text') {
    let trimmed = object.text.replace(/\s+/g, ' ').trim();
    if (!trimmed) {
      return 'Empty text box';
    }
    let preview = trimmed.length > 28 ? `${trimmed.slice(0, 28)}…` : trimmed;
    return `Text: ${preview}`;
  }

  let shapeName = SHAPE_LABELS[object.shape];
  let label = object.label.trim();
  return label ? `${shapeName}: ${label}` : shapeName;
}

export function getContrastTextColor(hex: string): string {
  let clean = hex.replace('#', '');
  if (clean.length === 3) {
    clean = clean
      .split('')
      .map(c => c + c)
      .join('');
  }
  if (clean.length !== 6) {
    return '#ffffff';
  }
  let r = parseInt(clean.slice(0, 2), 16) / 255;
  let g = parseInt(clean.slice(2, 4), 16) / 255;
  let b = parseInt(clean.slice(4, 6), 16) / 255;
  let toLinear = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  let luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.42 ? '#0f172a' : '#ffffff';
}

export function clampRect(rect: Rect): Rect {
  let width = clamp(Math.round(rect.width), MIN_OBJECT_WIDTH, SLIDE_WIDTH);
  let height = clamp(Math.round(rect.height), MIN_OBJECT_HEIGHT, SLIDE_HEIGHT);
  let x = clamp(Math.round(rect.x), 0, SLIDE_WIDTH - width);
  let y = clamp(Math.round(rect.y), 0, SLIDE_HEIGHT - height);
  return {x, y, width, height};
}

export function resizeRect(
  start: Rect,
  handle: HandleId,
  dx: number,
  dy: number,
  lockAspectRatio = false
): Rect {
  if (!lockAspectRatio || !isCornerHandle(handle)) {
    let left = start.x;
    let top = start.y;
    let right = start.x + start.width;
    let bottom = start.y + start.height;

    if (handle.includes('w')) {
      left = clamp(start.x + dx, 0, right - MIN_OBJECT_WIDTH);
    }
    if (handle.includes('e')) {
      right = clamp(start.x + start.width + dx, left + MIN_OBJECT_WIDTH, SLIDE_WIDTH);
    }
    if (handle.includes('n')) {
      top = clamp(start.y + dy, 0, bottom - MIN_OBJECT_HEIGHT);
    }
    if (handle.includes('s')) {
      bottom = clamp(start.y + start.height + dy, top + MIN_OBJECT_HEIGHT, SLIDE_HEIGHT);
    }

    return {
      x: Math.round(left),
      y: Math.round(top),
      width: Math.round(right - left),
      height: Math.round(bottom - top)
    };
  }

  let ratio = start.width / start.height;
  let minW = Math.max(MIN_OBJECT_WIDTH, MIN_OBJECT_HEIGHT * ratio);
  let anchorX = handle.includes('w') ? start.x + start.width : start.x;
  let anchorY = handle.includes('n') ? start.y + start.height : start.y;
  let signX = handle.includes('w') ? -1 : 1;
  let signY = handle.includes('n') ? -1 : 1;
  let maxW = handle.includes('w') ? anchorX : SLIDE_WIDTH - anchorX;
  let maxH = handle.includes('n') ? anchorY : SLIDE_HEIGHT - anchorY;
  let wFromX = start.width + signX * dx;
  let wFromY = (start.height + signY * dy) * ratio;
  let desiredW = Math.abs(dx) >= Math.abs(dy) * ratio ? wFromX : wFromY;
  let width = clamp(desiredW, minW, Math.min(maxW, maxH * ratio));
  let height = width / ratio;

  return {
    x: Math.round(handle.includes('w') ? anchorX - width : anchorX),
    y: Math.round(handle.includes('n') ? anchorY - height : anchorY),
    width: Math.round(width),
    height: Math.round(height)
  };
}

export function getCornerRange(rect: Rect, handle: CornerHandleId) {
  let left = rect.x;
  let top = rect.y;
  let right = rect.x + rect.width;
  let bottom = rect.y + rect.height;
  let isWest = handle.includes('w');
  let isNorth = handle.includes('n');

  let rawX = isWest ? left : right;
  let rawY = isNorth ? top : bottom;
  let minX = isWest ? 0 : Math.round(left + MIN_OBJECT_WIDTH);
  let maxX = isWest ? Math.max(0, Math.round(right - MIN_OBJECT_WIDTH)) : SLIDE_WIDTH;
  let minY = isNorth ? 0 : Math.round(top + MIN_OBJECT_HEIGHT);
  let maxY = isNorth ? Math.max(0, Math.round(bottom - MIN_OBJECT_HEIGHT)) : SLIDE_HEIGHT;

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

export function getEdgeRange(rect: Rect, handle: EdgeHandleId) {
  let left = rect.x;
  let top = rect.y;
  let right = rect.x + rect.width;
  let bottom = rect.y + rect.height;

  let rawValue: number;
  let min: number;
  let max: number;

  if (handle === 'w') {
    rawValue = left;
    min = 0;
    max = Math.max(0, Math.round(right - MIN_OBJECT_WIDTH));
  } else if (handle === 'e') {
    rawValue = right;
    min = Math.round(left + MIN_OBJECT_WIDTH);
    max = SLIDE_WIDTH;
  } else if (handle === 'n') {
    rawValue = top;
    min = 0;
    max = Math.max(0, Math.round(bottom - MIN_OBJECT_HEIGHT));
  } else {
    rawValue = bottom;
    min = Math.round(top + MIN_OBJECT_HEIGHT);
    max = SLIDE_HEIGHT;
  }

  return {
    value: clamp(Math.round(rawValue), min, max),
    min,
    max,
    rawValue
  };
}

export function snapPosition(
  proposed: Rect,
  others: SlideObject[]
): {x: number; y: number; guides: SnapGuide[]} {
  let xTargets: number[] = [SLIDE_WIDTH / 2];
  let yTargets: number[] = [SLIDE_HEIGHT / 2];

  for (let other of others) {
    xTargets.push(other.x, other.x + other.width / 2, other.x + other.width);
    yTargets.push(other.y, other.y + other.height / 2, other.y + other.height);
  }

  let bestDx = Infinity;
  let guideX: number | null = null;
  let xPoints = [proposed.x, proposed.x + proposed.width / 2, proposed.x + proposed.width];
  for (let pt of xPoints) {
    for (let target of xTargets) {
      let diff = target - pt;
      if (Math.abs(diff) <= SNAP_THRESHOLD && Math.abs(diff) < Math.abs(bestDx)) {
        bestDx = diff;
        guideX = target;
      }
    }
  }

  let bestDy = Infinity;
  let guideY: number | null = null;
  let yPoints = [proposed.y, proposed.y + proposed.height / 2, proposed.y + proposed.height];
  for (let pt of yPoints) {
    for (let target of yTargets) {
      let diff = target - pt;
      if (Math.abs(diff) <= SNAP_THRESHOLD && Math.abs(diff) < Math.abs(bestDy)) {
        bestDy = diff;
        guideY = target;
      }
    }
  }

  let x = clamp(
    Math.round(guideX != null ? proposed.x + bestDx : proposed.x),
    0,
    SLIDE_WIDTH - proposed.width
  );
  let y = clamp(
    Math.round(guideY != null ? proposed.y + bestDy : proposed.y),
    0,
    SLIDE_HEIGHT - proposed.height
  );

  let guides: SnapGuide[] = [];
  if (guideX != null) {
    guides.push({axis: 'x', position: guideX});
  }
  if (guideY != null) {
    guides.push({axis: 'y', position: guideY});
  }

  return {x, y, guides};
}
