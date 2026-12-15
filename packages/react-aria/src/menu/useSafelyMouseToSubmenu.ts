import {getEventTarget, nodeContains} from '../utils/shadowdom/DOMFunctions';
import {RefObject} from '@react-types/shared';
import {useEffect} from 'react';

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

/**
 * Allows the user to move their pointer to the submenu without it closing when their mouse leaves
 * the trigger element. Prevents pointer events from going to the underlying menu while the user is
 * moving their pointer towards the submenu.
 *
 * This is decided in the event where the pointer leaves the trigger. Any later, and the item it
 * moved onto has already been hovered, which closes the submenu. As soon as the pointer moves in
 * another direction, the item under it is hovered in that same event.
 */
export function useSafelyMouseToSubmenu(options: SafelyMouseToSubmenuOptions): void {
  let {menuRef, submenuRef, triggerRef, isOpen, isDisabled} = options;

  useEffect(() => {
    let menu = menuRef.current as HTMLElement | null;
    let trigger = triggerRef.current as HTMLElement | null;
    if (isDisabled || !isOpen || !menu || !trigger) {
      return;
    }

    // Within a shadow root, the events between two of its elements don't reach the window.
    let root = trigger.getRootNode() as Document | ShadowRoot;
    let isBlocked = false;
    let isMovingTowardsSubmenu = true;
    let lastSample: Point | undefined;
    let restTimeout: ReturnType<typeof setTimeout> | undefined;
    let restFrame: number | undefined;

    let cancelRest = () => {
      clearTimeout(restTimeout);
      if (restFrame != null) {
        cancelAnimationFrame(restFrame);
        restFrame = undefined;
      }
    };

    // Written directly rather than through state, so that it applies before the next pointer event.
    let setBlocked = (value: boolean) => {
      cancelRest();
      isBlocked = value;
      menu.style.pointerEvents = value ? 'none' : '';
      // The pointer can always come back to the trigger.
      trigger.style.pointerEvents = value ? 'auto' : '';
    };

    // Unblocks the menu, and moves the hover that was held on the trigger to the item under the
    // pointer, without waiting for the pointer to move again.
    let hoverItem = ({x, y}: Point) => {
      setBlocked(false);
      let target = root.elementFromPoint(x, y);
      if (!target || !nodeContains(menu, target)) {
        return;
      }
      let init = {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerType: 'mouse',
        clientX: x,
        clientY: y
      };
      trigger.dispatchEvent(new PointerEvent('pointerout', {...init, relatedTarget: target}));
      target.dispatchEvent(new PointerEvent('pointerover', {...init, relatedTarget: trigger}));
    };

    let waitForRest = (point: Point) => {
      restTimeout = setTimeout(() => {
        // At a low frame rate there can be a pointer event waiting, which arrives before the frame.
        restFrame = requestAnimationFrame(() => hoverItem(point));
      }, REST_TIME);
    };

    let updateDirection = (point: Point) => {
      if (!lastSample || !submenuRef.current) {
        lastSample = point;
      } else if (getDistance(lastSample, point) >= SAMPLE_DISTANCE) {
        isMovingTowardsSubmenu = isTowards(
          submenuRef.current.getBoundingClientRect(),
          lastSample,
          point
        );
        lastSample = point;
      }
    };

    let onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.pointerType === 'pen') {
        return;
      }

      let point = {x: e.clientX, y: e.clientY};
      if (!isBlocked) {
        // Keep track of the direction within the trigger, for when the pointer leaves it.
        if (nodeContains(trigger, getEventTarget(e) as Element)) {
          updateDirection(point);
        }
        return;
      }

      cancelRest();
      if (
        nodeContains(trigger, getEventTarget(e) as Element) ||
        !containsPoint(menu.getBoundingClientRect(), point)
      ) {
        setBlocked(false);
        return;
      }

      updateDirection(point);
      if (isMovingTowardsSubmenu) {
        waitForRest(point);
      } else {
        hoverItem(point);
      }
    };

    let onPointerOut = (e: PointerEvent) => {
      let point = {x: e.clientX, y: e.clientY};
      if (
        isBlocked ||
        !e.isTrusted ||
        e.pointerType !== 'mouse' ||
        !nodeContains(trigger, getEventTarget(e) as Element) ||
        nodeContains(trigger, e.relatedTarget as Element) ||
        !nodeContains(menu, e.relatedTarget as Element)
      ) {
        return;
      }

      updateDirection(point);
      if (isMovingTowardsSubmenu) {
        // React also derives the enter event of the next item from this one.
        e.stopPropagation();
        setBlocked(true);
        waitForRest(point);
      }
    };

    // The browser still reports the item that the pointer moved onto when the menu was blocked.
    let onPointerOver = (e: PointerEvent) => {
      if (
        isBlocked &&
        nodeContains(menu, getEventTarget(e) as Element) &&
        !nodeContains(trigger, getEventTarget(e) as Element)
      ) {
        e.stopPropagation();
      }
    };

    // Pressing while the menu is blocked would move focus to an element behind it.
    let onPointerDown = (e: PointerEvent) => {
      if (isBlocked && !nodeContains(trigger, getEventTarget(e) as Element)) {
        e.preventDefault();
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    root.addEventListener('pointerout', onPointerOut as EventListener, true);
    root.addEventListener('pointerover', onPointerOver as EventListener, true);
    window.addEventListener('pointerdown', onPointerDown, true);

    return () => {
      setBlocked(false);
      window.removeEventListener('pointermove', onPointerMove);
      root.removeEventListener('pointerout', onPointerOut as EventListener, true);
      root.removeEventListener('pointerover', onPointerOver as EventListener, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [isDisabled, isOpen, menuRef, submenuRef, triggerRef]);
}

function getDistance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function containsPoint(rect: DOMRect, {x, y}: Point) {
  return x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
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
  return angle < angleTop && angle > angleBottom;
}
