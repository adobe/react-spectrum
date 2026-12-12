'use client';
import React, {useRef, useState} from 'react';
import {useResizeObserver} from 'react-aria/private/utils/useResizeObserver';
import {announce} from 'react-aria/private/live-announcer/LiveAnnouncer';
import {clamp} from 'react-stately/private/utils/number';
import {Button} from 'vanilla-starter/Button';
import {Toolbar} from 'vanilla-starter/Toolbar';
import {Menu, MenuItem, MenuTrigger, Text} from 'vanilla-starter/Menu';
import {Separator} from 'vanilla-starter/Separator';
import {
  ChevronDown,
  Circle,
  Copy,
  Diamond,
  RectangleHorizontal,
  RotateCcw,
  Shapes,
  Square,
  Trash2,
  Type
} from 'lucide-react';
import {SlideObjectItem} from './SlideObjectItem';
import {PropertiesPanel} from './PropertiesPanel';
import {
  SHAPE_LABELS,
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
  getObjectName,
  type Rect,
  type ShapeKind,
  type SlideObject,
  type SnapGuide
} from './geometry';
import './SlideCanvas.css';

export interface SlideCanvasProps {
  /** Initial objects placed on the slide. */
  defaultObjects?: SlideObject[];
  /** Initial slide background hex color. */
  defaultBackground?: string;
  /** Initial selected object ID. */
  defaultSelectedId?: string | null;
}

const NEW_SHAPE_FILLS = ['#4F46E5', '#0EA5E9', '#10B981', '#F59E0B', '#EC4899'];

export function SlideCanvas({
  defaultObjects = [],
  defaultBackground = '#FFFFFF',
  defaultSelectedId = null
}: SlideCanvasProps) {
  let stageRef = useRef<HTMLDivElement>(null);
  let nextIdRef = useRef(defaultObjects.length + 1);
  let cascadeRef = useRef(0);
  let focusSeqRef = useRef(0);

  let [objects, setObjects] = useState<SlideObject[]>(defaultObjects);
  let [slideBackground, setSlideBackground] = useState<string>(defaultBackground);
  let [selectedId, setSelectedId] = useState<string | null>(defaultSelectedId);
  let [stageWidth, setStageWidth] = useState<number>(0);
  let [snapGuides, setSnapGuides] = useState<SnapGuide[]>([]);
  let [focusRequest, setFocusRequest] = useState<{id: string; seq: number} | null>(null);

  useResizeObserver({
    ref: stageRef,
    onResize() {
      let el = stageRef.current;
      if (el && el.clientWidth > 0) {
        setStageWidth(el.clientWidth);
      }
    }
  });

  let scale = stageWidth > 0 ? stageWidth / SLIDE_WIDTH : 0.62;
  let selectedIndex = selectedId ? objects.findIndex(o => o.id === selectedId) : -1;
  let selectedObject = selectedIndex >= 0 ? objects[selectedIndex] : null;

  let requestFocusObject = (id: string) => {
    focusSeqRef.current += 1;
    setFocusRequest({id, seq: focusSeqRef.current});
  };

  let handleUpdateRect = (id: string, rect: Rect) => {
    setObjects(prev =>
      prev.map(obj =>
        obj.id === id ? {...obj, x: rect.x, y: rect.y, width: rect.width, height: rect.height} : obj
      )
    );
  };

  let handleUpdateObject = (id: string, patch: Partial<SlideObject>) => {
    setObjects(prev =>
      prev.map(obj => (obj.id === id ? ({...obj, ...patch} as SlideObject) : obj))
    );
  };

  let handleAddText = () => {
    let id = `obj-${nextIdRef.current++}`;
    let offset = (cascadeRef.current++ % 5) * 24;
    let width = 280;
    let height = 84;
    let x = clamp(Math.round((SLIDE_WIDTH - width) / 2) + offset - 48, 0, SLIDE_WIDTH - width);
    let y = clamp(Math.round((SLIDE_HEIGHT - height) / 2) + offset - 48, 0, SLIDE_HEIGHT - height);
    let isDarkSlide = slideBackground.toLowerCase() === '#0f172a';
    let next: SlideObject = {
      id,
      type: 'text',
      x,
      y,
      width,
      height,
      text: 'New heading',
      fontSize: 32,
      fontWeight: 'bold',
      align: 'center',
      color: isDarkSlide ? '#FFFFFF' : '#0F172A'
    };
    setObjects(prev => [...prev, next]);
    setSelectedId(id);
    requestFocusObject(id);
    announce('Added text box', 'polite');
  };

  let handleAddShape = (shape: ShapeKind) => {
    let id = `obj-${nextIdRef.current++}`;
    let count = cascadeRef.current++;
    let offset = (count % 5) * 24;
    let width = shape === 'ellipse' || shape === 'diamond' ? 168 : 220;
    let height = shape === 'ellipse' || shape === 'diamond' ? 168 : 140;
    let x = clamp(Math.round((SLIDE_WIDTH - width) / 2) + offset - 48, 0, SLIDE_WIDTH - width);
    let y = clamp(Math.round((SLIDE_HEIGHT - height) / 2) + offset - 48, 0, SLIDE_HEIGHT - height);
    let fill = NEW_SHAPE_FILLS[count % NEW_SHAPE_FILLS.length];
    let next: SlideObject = {
      id,
      type: 'shape',
      shape,
      x,
      y,
      width,
      height,
      fill,
      opacity: 1,
      label: ''
    };
    setObjects(prev => [...prev, next]);
    setSelectedId(id);
    requestFocusObject(id);
    announce(`Added ${SHAPE_LABELS[shape].toLowerCase()}`, 'polite');
  };

  let handleDuplicate = (id: string) => {
    let target = objects.find(o => o.id === id);
    if (!target) return;
    let nextId = `obj-${nextIdRef.current++}`;
    let clone: SlideObject = {
      ...target,
      id: nextId,
      x: clamp(target.x + 24, 0, SLIDE_WIDTH - target.width),
      y: clamp(target.y + 24, 0, SLIDE_HEIGHT - target.height)
    };
    setObjects(prev => [...prev, clone]);
    setSelectedId(nextId);
    requestFocusObject(nextId);
    announce(`Duplicated ${getObjectName(target)}`, 'polite');
  };

  let handleDelete = (id: string, restoreFocus = false) => {
    let index = objects.findIndex(o => o.id === id);
    if (index < 0) return;
    let removed = objects[index];
    let nextObjects = objects.filter(o => o.id !== id);
    setObjects(nextObjects);
    setSnapGuides([]);

    let nextSelected =
      nextObjects.length > 0 ? nextObjects[Math.min(index, nextObjects.length - 1)].id : null;
    setSelectedId(nextSelected);
    if (restoreFocus && nextSelected) {
      requestFocusObject(nextSelected);
    }
    announce(`Deleted ${getObjectName(removed)}`, 'polite');
  };

  let handleMoveLayer = (id: string, delta: -1 | 1) => {
    setObjects(prev => {
      let index = prev.findIndex(o => o.id === id);
      let nextIndex = index + delta;
      if (index < 0 || nextIndex < 0 || nextIndex >= prev.length) {
        return prev;
      }
      let next = [...prev];
      let [item] = next.splice(index, 1);
      next.splice(nextIndex, 0, item);
      announce(delta > 0 ? 'Moved forward' : 'Moved backward', 'polite');
      return next;
    });
  };

  let handleReset = () => {
    setObjects(defaultObjects);
    setSlideBackground(defaultBackground);
    setSelectedId(defaultSelectedId);
    setSnapGuides([]);
    cascadeRef.current = 0;
    announce('Slide reset to default', 'polite');
  };

  return (
    <div className="slide-editor">
      <div className="slide-editor-header">
        <Toolbar aria-label="Slide tools" className="react-aria-Toolbar slide-toolbar">
          <Button variant="secondary" onPress={handleAddText}>
            <Type size={15} aria-hidden="true" />
            <span>Text</span>
          </Button>
          <MenuTrigger>
            <Button variant="secondary">
              <Shapes size={15} aria-hidden="true" />
              <span>Shape</span>
              <ChevronDown size={14} aria-hidden="true" />
            </Button>
            <Menu onAction={key => handleAddShape(key as ShapeKind)}>
              <MenuItem id="rectangle" textValue="Rectangle">
                <Square size={15} aria-hidden="true" />
                <Text slot="label">Rectangle</Text>
              </MenuItem>
              <MenuItem id="rounded" textValue="Rounded rectangle">
                <RectangleHorizontal size={15} aria-hidden="true" />
                <Text slot="label">Rounded</Text>
              </MenuItem>
              <MenuItem id="ellipse" textValue="Ellipse">
                <Circle size={15} aria-hidden="true" />
                <Text slot="label">Ellipse</Text>
              </MenuItem>
              <MenuItem id="diamond" textValue="Diamond">
                <Diamond size={15} aria-hidden="true" />
                <Text slot="label">Diamond</Text>
              </MenuItem>
            </Menu>
          </MenuTrigger>
          <Separator orientation="vertical" />
          <Button
            variant="secondary"
            isDisabled={!selectedObject}
            onPress={() => selectedObject && handleDuplicate(selectedObject.id)}>
            <Copy size={15} aria-hidden="true" />
            <span>Duplicate</span>
          </Button>
          <Button
            variant="secondary"
            isDisabled={!selectedObject}
            onPress={() => selectedObject && handleDelete(selectedObject.id)}>
            <Trash2 size={15} aria-hidden="true" />
            <span>Delete</span>
          </Button>
        </Toolbar>

        <Button variant="quiet" onPress={handleReset}>
          <RotateCcw size={14} aria-hidden="true" />
          <span>Reset</span>
        </Button>
      </div>

      <div className="slide-editor-body">
        <div
          className="slide-stage-viewport"
          onPointerDown={e => {
            if (e.target === e.currentTarget) {
              setSelectedId(null);
            }
          }}>
          <div
            ref={stageRef}
            className="slide-stage"
            role="region"
            aria-label="Slide canvas"
            style={{backgroundColor: slideBackground}}
            onPointerDown={e => {
              if (e.target === e.currentTarget) {
                setSelectedId(null);
              }
            }}>
            {objects.map(obj => (
              <SlideObjectItem
                key={obj.id}
                object={obj}
                otherObjects={objects.filter(o => o.id !== obj.id)}
                scale={scale}
                isSelected={obj.id === selectedId}
                focusRequestSeq={focusRequest?.id === obj.id ? focusRequest.seq : 0}
                onSelect={setSelectedId}
                onUpdateRect={handleUpdateRect}
                onUpdateText={(id, text) => handleUpdateObject(id, {text})}
                onDelete={handleDelete}
                onDuplicate={handleDuplicate}
                onGuidesChange={setSnapGuides}
              />
            ))}

            {snapGuides.map((guide, index) => (
              <div
                key={`${guide.axis}-${guide.position}-${index}`}
                className="slide-snap-guide"
                data-axis={guide.axis}
                aria-hidden="true"
                style={
                  guide.axis === 'x'
                    ? {left: `${(guide.position / SLIDE_WIDTH) * 100}%`}
                    : {top: `${(guide.position / SLIDE_HEIGHT) * 100}%`}
                }
              />
            ))}
          </div>

          <div className="slide-stage-footer">
            <span className="slide-stage-hint">
              Arrow keys to move · Shift+Drag corner to lock aspect ratio · Double-click text to
              edit
            </span>
            <span className="slide-stage-meta">
              {selectedObject
                ? `${Math.round(selectedObject.x)}, ${Math.round(selectedObject.y)} · ${Math.round(selectedObject.width)} × ${Math.round(selectedObject.height)}`
                : `${SLIDE_WIDTH} × ${SLIDE_HEIGHT}`}
            </span>
          </div>
        </div>

        <PropertiesPanel
          selectedObject={selectedObject}
          selectedIndex={selectedIndex}
          objectCount={objects.length}
          slideBackground={slideBackground}
          onChangeSlideBackground={setSlideBackground}
          onUpdateObject={handleUpdateObject}
          onMoveLayer={handleMoveLayer}
          onDelete={id => handleDelete(id)}
        />
      </div>
    </div>
  );
}
