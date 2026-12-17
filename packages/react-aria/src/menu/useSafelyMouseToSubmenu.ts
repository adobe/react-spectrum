import {getEventTarget, nodeContains} from '../utils/shadowdom/DOMFunctions';
import {getOwnerWindow} from '../utils/domHelpers';
import {RefObject} from '@react-types/shared';
import {useEffect, useRef} from 'react';

interface SafelyMouseToSubmenuOptions {
  /** Ref for the parent menu. */
  menuRef: RefObject<Element | null>;
  /** Ref for the submenu. */
  submenuRef: RefObject<Element | null>;
  /** Ref for the item that opens the submenu. */
  triggerRef: RefObject<Element | null>;
  /** Whether the submenu is open. */
  isOpen: boolean;
  /** Whether this feature is disabled. */
  isDisabled?: boolean;
}

interface SafeArea {
  pending?: {target: HTMLElement; start: () => void};
}

// useSubmenuTrigger doesn't receive the parent's TreeState, so the menu element is the
// identity it shares with useMenuItem. Entries exist only while crossing toward a submenu.
const safeAreas = new WeakMap<Element, SafeArea>();

export function deferMenuHover(
  menu: Element | null,
  target: HTMLElement,
  start: () => void
): boolean {
  let area = menu && safeAreas.get(menu);
  if (!area) {
    return false;
  }
  area.pending = {target, start};
  return true;
}

interface Point {
  x: number;
  y: number;
}

/**
 * Distance the pointer travels before its direction is read. Positions are whole pixels, so over
 * shorter distances the angle is mostly rounding error.
 */
const SAMPLE_DISTANCE = 10;
/** How long the pointer can rest over another item before that item is hovered. */
const REST_TIME = 100;
const ANGLE_PADDING = Math.PI / 12; // 15°

// Keep a sample from inside the trigger even if the submenu opens immediately before exit.
export function useSafelyMouseToSubmenu(options: SafelyMouseToSubmenuOptions): void {
  let {menuRef, submenuRef, triggerRef, isOpen, isDisabled} = options;
  let sample = useRef<Point | undefined>(undefined);
  let previous = useRef<Point | undefined>(undefined);

  useEffect(() => {
    let trigger = triggerRef.current as HTMLElement | null;
    if (isDisabled || !trigger) {
      return;
    }

    let track = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') {
        let point = {x: e.clientX, y: e.clientY};
        if (e.type === 'pointerenter' || !sample.current) {
          previous.current = undefined;
          sample.current = point;
        } else if (getDistance(sample.current, point) >= SAMPLE_DISTANCE) {
          previous.current = sample.current;
          sample.current = point;
        }
      }
    };
    trigger.addEventListener('pointerenter', track);
    trigger.addEventListener('pointermove', track);
    return () => {
      trigger.removeEventListener('pointerenter', track);
      trigger.removeEventListener('pointermove', track);
    };
  }, [triggerRef, isDisabled]);

  useEffect(() => {
    let menu = menuRef.current as HTMLElement | null;
    let trigger = triggerRef.current;
    if (isDisabled || !isOpen || !menu || !trigger) {
      return;
    }

    let root = trigger.getRootNode() as Document | ShadowRoot;
    let win = getOwnerWindow(trigger);
    let area: SafeArea | undefined;
    let timeout: number | undefined;
    let frame: number | undefined;

    let cancel = () => {
      win.clearTimeout(timeout);
      if (frame != null) {
        win.cancelAnimationFrame(frame);
      }
    };

    let finish = (point?: Point) => {
      cancel();
      if (!area) {
        return;
      }
      let pending = area.pending;
      area = undefined;
      safeAreas.delete(menu);
      if (
        point &&
        pending &&
        nodeContains(pending.target, root.elementFromPoint(point.x, point.y))
      ) {
        pending.start();
      }
    };

    let waitForRest = (point: Point) => {
      cancel();
      timeout = win.setTimeout(() => {
        frame = win.requestAnimationFrame(() => finish(point));
      }, REST_TIME);
    };

    let onPointerOut = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') {
        return;
      }
      let next = e.relatedTarget as Element | null;
      if (!nodeContains(menu, next) || nodeContains(trigger, next)) {
        finish();
        return;
      }

      let point = {x: e.clientX, y: e.clientY};
      if (!area) {
        if (
          !nodeContains(trigger, getEventTarget(e) as Element) ||
          !submenuRef.current ||
          !sample.current
        ) {
          return;
        }
        let from =
          getDistance(sample.current, point) < SAMPLE_DISTANCE
            ? (previous.current ?? sample.current)
            : sample.current;
        if (!isTowards(submenuRef.current.getBoundingClientRect(), from, point)) {
          return;
        }
        sample.current = point;
        area = {};
        safeAreas.set(menu, area);
      }

      waitForRest(point);
    };

    let onPointerMove = (e: PointerEvent) => {
      if (!area || e.pointerType !== 'mouse' || !sample.current || !submenuRef.current) {
        return;
      }
      let point = {x: e.clientX, y: e.clientY};
      if (getDistance(sample.current, point) >= SAMPLE_DISTANCE) {
        if (!isTowards(submenuRef.current.getBoundingClientRect(), sample.current, point)) {
          finish(point);
          return;
        }
        sample.current = point;
      }
      waitForRest(point);
    };

    menu.addEventListener('pointerout', onPointerOut, true);
    win.addEventListener('pointermove', onPointerMove, true);
    return () => {
      finish();
      menu.removeEventListener('pointerout', onPointerOut, true);
      win.removeEventListener('pointermove', onPointerMove, true);
    };
  }, [isDisabled, isOpen, menuRef, submenuRef, triggerRef]);
}

function getDistance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Whether the direction between two points falls within the triangle that goes from the first one
 * to the near corners of the submenu. Uses the 2-argument arctangent
 * (https://en.wikipedia.org/wiki/Atan2).
 */
function isTowards(submenu: DOMRect, from: Point, to: Point) {
  let isLeft = submenu.left + submenu.right < from.x * 2;
  let distance = isLeft ? from.x - submenu.right : submenu.left - from.x;
  let angleTop = Math.atan2(from.y - submenu.top, distance) + ANGLE_PADDING;
  let angleBottom = Math.atan2(from.y - submenu.bottom, distance) - ANGLE_PADDING;
  let angle = Math.atan2(from.y - to.y, isLeft ? from.x - to.x : to.x - from.x);
  return (isLeft ? to.x < from.x : to.x > from.x) && angle < angleTop && angle > angleBottom;
}
