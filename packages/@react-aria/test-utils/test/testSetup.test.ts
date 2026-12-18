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

import {installPointerEvent} from '../src/testSetup';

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
        let event = new PointerEvent('pointerdown', {pointerType: 'touch', pointerId: 2});
        expect(event.pointerType).toBe('touch');
        expect(event.pointerId).toBe(2);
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
});
