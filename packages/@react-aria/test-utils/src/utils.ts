/*
 * Copyright 2023 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {act} from './act';
import {fireEvent, within} from '@testing-library/dom';
import {UserOpts} from './types';

export const DEFAULT_LONG_PRESS_TIME = 500;
function testPlatform(re: RegExp) {
  return typeof window !== 'undefined' && window.navigator != null
    ? re.test(window.navigator['userAgentData']?.platform || window.navigator.platform)
    : false;
}

function cached(fn: () => boolean) {
  if (process.env.NODE_ENV === 'test') {
    return fn;
  }

  let res: boolean | null = null;
  return () => {
    if (res == null) {
      res = fn();
    }
    return res;
  };
}

const isMac = cached(function () {
  return testPlatform(/^Mac/i);
});

export function getAltKey(): 'Alt' | 'ControlLeft' {
  return isMac() ? 'Alt' : 'ControlLeft';
}

export function getMetaKey(): 'MetaLeft' | 'ControlLeft' {
  return isMac() ? 'MetaLeft' : 'ControlLeft';
}

export function formatTargetNode(value: number | string | HTMLElement): string {
  if (typeof HTMLElement !== 'undefined' && value instanceof HTMLElement) {
    return (value.cloneNode(false) as HTMLElement).outerHTML;
  }
  return String(value);
}

export function isDisabled(element: HTMLElement): boolean {
  return element.hasAttribute('disabled') || element.getAttribute('aria-disabled') === 'true';
}

/**
 * Simulates a "long press" event on a element.
 *
 * @param opts - Options for the long press.
 * @param opts.element - Element to long press.
 * @param opts.advanceTimer - Function that when called advances the timers in your test suite by a
 *   specific amount of time(ms).
 * @param opts.pointeropts - Options to pass to the simulated event. Defaults to mouse. See
 *   https://testing-library.com/docs/dom-testing-library/api-events/#fireevent for more info.
 */
export async function triggerLongPress(opts: {
  element: HTMLElement;
  advanceTimer: (time: number) => unknown | Promise<unknown>;
  pointerOpts?: Record<string, any>;
}): Promise<void> {
  let {element, advanceTimer, pointerOpts = {}} = opts;
  let pointerType = pointerOpts.pointerType ?? 'mouse';
  let shouldFireCompatibilityEvents = false;
  act(() => {
    shouldFireCompatibilityEvents = fireEvent.pointerDown(element, {pointerType, ...pointerOpts});
  });
  let shouldFocus = true;
  if (shouldFireCompatibilityEvents) {
    if (pointerType === 'touch') {
      act(() => {
        shouldFocus = shouldFireCompatibilityEvents = fireEvent.touchStart(element, {
          targetTouches: [
            {
              identifier: pointerOpts.pointerId,
              clientX: pointerOpts.clientX,
              clientY: pointerOpts.clientY
            }
          ]
        });
      });
    } else if (pointerType === 'mouse') {
      act(() => {
        shouldFocus = fireEvent.mouseDown(element, pointerOpts);
      });
      if (shouldFocus) {
        act(() => element.focus());
      }
    }
  }
  await act(async () => await advanceTimer(DEFAULT_LONG_PRESS_TIME));
  act(() => {
    fireEvent.pointerUp(element, {pointerType, ...pointerOpts});
  });
  if (shouldFireCompatibilityEvents) {
    if (pointerType === 'touch') {
      act(() => {
        shouldFocus = fireEvent.touchEnd(element, {
          targetTouches: [
            {
              identifier: pointerOpts.pointerId,
              clientX: pointerOpts.clientX,
              clientY: pointerOpts.clientY
            }
          ]
        });
        shouldFocus = fireEvent.mouseDown(element, pointerOpts);
      });
      if (shouldFocus) {
        act(() => element.focus());
      }
      act(() => {
        fireEvent.mouseUp(element, pointerOpts);
      });
    } else if (pointerType === 'mouse') {
      act(() => {
        fireEvent.mouseUp(element, pointerOpts);
      });
    }
  }
  act(() => {
    fireEvent.click(element, {detail: 1, ...pointerOpts});
  });
}

// Docs cannot handle the types that userEvent actually declares, so hopefully this sub set is okay
export async function pressElement(
  user: {
    click: (element: Element) => Promise<void>;
    keyboard: (keys: string) => Promise<void>;
    pointer: (opts: {target: Element; keys: string; coords?: any}) => Promise<void>;
  },
  element: HTMLElement,
  interactionType: UserOpts['interactionType']
): Promise<void> {
  if (interactionType === 'mouse') {
    // Add coords with pressure so this isn't detected as a virtual click
    await user.pointer({target: element, keys: '[MouseLeft]'});
  } else if (interactionType === 'keyboard') {
    act(() => element.focus());
    await user.keyboard('[Space]');
  } else if (interactionType === 'touch') {
    await user.pointer({target: element, keys: '[TouchA]'});
  }
}

// generalized way to find the trigger button for tester.
export function findTrigger(root: HTMLElement, patternName: string): HTMLElement {
  let buttons = within(root).queryAllByRole('button');
  if (buttons.length === 0) {
    return root;
  }

  if (buttons.length === 1) {
    return buttons[0];
  }

  let trigger =
    buttons.find(button => button.hasAttribute('aria-haspopup')) ||
    buttons.find(button => button.hasAttribute('aria-expanded'));
  if (!trigger) {
    throw new Error(
      `Unable to determine the ${patternName} trigger. Found ${buttons.length} buttons but none have "aria-haspopup" or "aria-expanded". Provide the trigger button itself as the root.`
    );
  }

  return trigger;
}

// assert that a row/element/etc was found via helper methods, throw otherwise
export function assertFound(
  element: HTMLElement | null | undefined,
  kind: string,
  indexOrText: number | string
): HTMLElement {
  if (!element) {
    let query = typeof indexOrText === 'number' ? `index ${indexOrText}` : `text "${indexOrText}"`;
    throw new Error(
      `Unable to find ${/^[aeiou]/i.test(kind) ? 'an' : 'a'} ${kind} matching ${query}.`
    );
  }

  return element;
}
