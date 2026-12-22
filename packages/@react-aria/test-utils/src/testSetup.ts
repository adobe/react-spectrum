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

// Use defineProperty rather than prototype getters because happy-dom defines
// pageX/pageY as own instance properties on MouseEvent.
function definePageCoords(event: MouseEvent, init: {pageX?: number; pageY?: number}) {
  let defaultPageX = event.pageX;
  let defaultPageY = event.pageY;
  Object.defineProperty(event, 'pageX', {
    get: () => init.pageX ?? defaultPageX,
    configurable: true
  });
  Object.defineProperty(event, 'pageY', {
    get: () => init.pageY ?? defaultPageY,
    configurable: true
  });
}

function registerSetup(setup: () => void, teardown: () => void): (() => void) | void {
  if (typeof beforeAll === 'function' && typeof afterAll === 'function') {
    beforeAll(setup);
    afterAll(teardown);
  } else {
    setup();
    return teardown;
  }
}

/**
 * Enables reading pageX/pageY from fireEvent.mouse*(..., {pageX: ..., pageY: ...}).
 *
 * Registers `beforeAll`/`afterAll` automatically when global hooks exist; otherwise installs
 * immediately and returns a cleanup function (e.g. `beforeAll(() => installMouseEvent())` in Vitest
 * with `globals: false`).
 */
export function installMouseEvent(): (() => void) | void {
  let oldMouseEvent: typeof globalThis.MouseEvent;
  return registerSetup(
    () => {
      oldMouseEvent = globalThis.MouseEvent;
      globalThis.MouseEvent = class FakeMouseEvent extends oldMouseEvent {
        constructor(name: string, init?: MouseEventInit & {pageX?: number; pageY?: number}) {
          super(name, init);
          definePageCoords(this, init ?? {});
        }
      };
    },
    () => {
      globalThis.MouseEvent = oldMouseEvent;
    }
  );
}

export function definePointerEvent(): void {
  let BaseMouseEvent = globalThis.MouseEvent;
  // @ts-ignore
  globalThis.PointerEvent = class FakePointerEvent extends BaseMouseEvent {
    _init: {
      pageX?: number;
      pageY?: number;
      pointerType?: string;
      pointerId?: number;
      width?: number;
      height?: number;
    };
    constructor(name: string, init?: PointerEventInit & {pageX?: number; pageY?: number}) {
      super(name, init);
      this._init = init ?? {};
      definePageCoords(this, this._init);
    }
    get pointerType() {
      return this._init.pointerType ?? 'mouse';
    }
    get pointerId() {
      return this._init.pointerId;
    }
    get width() {
      return this._init.width;
    }
    get height() {
      return this._init.height;
    }
  };
}

/**
 * Installs a `PointerEvent` polyfill for environments like jsdom and exposes `pageX`/`pageY`.
 *
 * Registers `beforeAll`/`afterAll` automatically when global hooks exist; otherwise installs
 * immediately and returns a cleanup function (e.g. `beforeAll(() => installPointerEvent())` in
 * Vitest with `globals: false`).
 */
export function installPointerEvent(): (() => void) | void {
  let oldPointerEvent: typeof globalThis.PointerEvent | undefined;
  return registerSetup(
    () => {
      oldPointerEvent = globalThis.PointerEvent;
      definePointerEvent();
    },
    () => {
      if (oldPointerEvent === undefined) {
        // @ts-ignore
        delete globalThis.PointerEvent;
      } else {
        globalThis.PointerEvent = oldPointerEvent;
      }
    }
  );
}
