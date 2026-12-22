/*
 * Copyright 2026 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {installMouseEvent, installPointerEvent} from '../src/testSetup';

describe('installPointerEvent', () => {
  describe('when PointerEvent already exists', () => {
    let originalPointerEvent = global.PointerEvent;
    class CustomPointerEvent extends MouseEvent {}

    beforeAll(() => {
      // @ts-ignore
      global.PointerEvent = CustomPointerEvent;
    });

    afterAll(() => {
      if (originalPointerEvent === undefined) {
        // @ts-ignore
        delete global.PointerEvent;
      } else {
        global.PointerEvent = originalPointerEvent;
      }
    });

    describe('inner suite using installPointerEvent', () => {
      installPointerEvent();

      it('installs FakePointerEvent during the suite', () => {
        expect(global.PointerEvent).not.toBe(CustomPointerEvent);
        let event = new PointerEvent('pointerdown', {
          pointerType: 'touch',
          pointerId: 2,
          // @ts-ignore
          pageX: 120,
          // @ts-ignore
          pageY: 240
        });
        expect(event.pointerType).toBe('touch');
        expect(event.pointerId).toBe(2);
        expect(event.pageX).toBe(120);
        expect(event.pageY).toBe(240);
      });

      it('handles missing init argument without throwing', () => {
        let event = new PointerEvent('pointerdown');
        expect(event.pointerType).toBe('mouse');
        expect(event.pointerId).toBeUndefined();
      });
    });

    it('restores the previous PointerEvent after the suite finishes', () => {
      expect(global.PointerEvent).toBe(CustomPointerEvent);
    });
  });

  describe('when PointerEvent does not exist', () => {
    let originalPointerEvent = global.PointerEvent;

    beforeAll(() => {
      // @ts-ignore
      delete global.PointerEvent;
    });

    afterAll(() => {
      if (originalPointerEvent === undefined) {
        // @ts-ignore
        delete global.PointerEvent;
      } else {
        global.PointerEvent = originalPointerEvent;
      }
    });

    describe('inner suite using installPointerEvent', () => {
      installPointerEvent();

      it('installs FakePointerEvent during the suite', () => {
        expect(global.PointerEvent).toBeDefined();
      });
    });

    it('deletes PointerEvent after the suite finishes', () => {
      expect('PointerEvent' in global).toBe(false);
    });
  });

  it('overrides own pageX/pageY properties set by MouseEvent (e.g. happy-dom)', () => {
    let originalMouseEvent = globalThis.MouseEvent;
    let originalPointerEvent = globalThis.PointerEvent;
    let origBeforeAll = globalThis.beforeAll;
    let origAfterAll = globalThis.afterAll;

    class OwnPropMouseEvent extends originalMouseEvent {
      constructor(type: string, init?: MouseEventInit) {
        super(type, init);
        Object.defineProperty(this, 'pageX', {value: 0, writable: true, configurable: true});
        Object.defineProperty(this, 'pageY', {value: 0, writable: true, configurable: true});
      }
    }

    try {
      globalThis.MouseEvent = OwnPropMouseEvent as typeof MouseEvent;
      // @ts-ignore
      delete globalThis.beforeAll;
      // @ts-ignore
      delete globalThis.afterAll;

      let cleanup = installPointerEvent();
      expect(typeof cleanup).toBe('function');

      // @ts-ignore
      let event = new PointerEvent('pointerdown', {pointerType: 'touch', pageX: 42, pageY: 84});
      expect(event.pageX).toBe(42);
      expect(event.pageY).toBe(84);

      (cleanup as () => void)();
      expect(globalThis.PointerEvent).toBe(originalPointerEvent);
    } finally {
      globalThis.MouseEvent = originalMouseEvent;
      if (originalPointerEvent === undefined) {
        // @ts-ignore
        delete globalThis.PointerEvent;
      } else {
        globalThis.PointerEvent = originalPointerEvent;
      }
      globalThis.beforeAll = origBeforeAll;
      globalThis.afterAll = origAfterAll;
    }
  });
});

describe('installMouseEvent', () => {
  let originalMouseEvent = globalThis.MouseEvent;

  describe('inner suite using installMouseEvent', () => {
    installMouseEvent();

    it('exposes pageX/pageY and handles missing init', () => {
      // @ts-ignore
      let event = new MouseEvent('mousedown', {pageX: 55, pageY: 99});
      expect(event.pageX).toBe(55);
      expect(event.pageY).toBe(99);

      let noInitEvent = new MouseEvent('mousedown');
      expect(noInitEvent.pageX).toBe(0);
    });
  });

  it('restores MouseEvent after the suite finishes', () => {
    expect(globalThis.MouseEvent).toBe(originalMouseEvent);
  });

  it('overrides own pageX/pageY properties and returns cleanup when global hooks are absent', () => {
    let origBeforeAll = globalThis.beforeAll;
    let origAfterAll = globalThis.afterAll;

    class OwnPropMouseEvent extends originalMouseEvent {
      constructor(type: string, init?: MouseEventInit) {
        super(type, init);
        Object.defineProperty(this, 'pageX', {value: 0, writable: true, configurable: true});
        Object.defineProperty(this, 'pageY', {value: 0, writable: true, configurable: true});
      }
    }

    try {
      globalThis.MouseEvent = OwnPropMouseEvent as typeof MouseEvent;
      // @ts-ignore
      delete globalThis.beforeAll;
      // @ts-ignore
      delete globalThis.afterAll;

      let cleanup = installMouseEvent();
      expect(typeof cleanup).toBe('function');

      // @ts-ignore
      let event = new MouseEvent('mousemove', {pageX: 60, pageY: 75});
      expect(event.pageX).toBe(60);
      expect(event.pageY).toBe(75);

      let noInit = new MouseEvent('mousemove');
      expect(noInit.pageX).toBe(0);

      (cleanup as () => void)();
      expect(globalThis.MouseEvent).toBe(OwnPropMouseEvent);
    } finally {
      globalThis.MouseEvent = originalMouseEvent;
      globalThis.beforeAll = origBeforeAll;
      globalThis.afterAll = origAfterAll;
    }
  });
});
