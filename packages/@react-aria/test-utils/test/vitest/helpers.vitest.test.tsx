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

import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';
import {cleanup, fireEvent, render} from '@testing-library/react';
import {installMouseEvent, installPointerEvent, triggerLongPress} from '../../src';
import React, {useState} from 'react';
import {useLongPress} from 'react-aria';

let consoleErrors: string[] = [];
let origError = console.error;

beforeEach(() => {
  consoleErrors = [];
  console.error = (...args: any[]) => {
    consoleErrors.push(args.map(String).join(' '));
    origError(...args);
  };
});

afterEach(() => {
  console.error = origError;
  cleanup();
});

function LongPressButton({onLongPress}: {onLongPress: (e: any) => void}) {
  let [pressed, setPressed] = useState(false);
  let {longPressProps} = useLongPress({
    onLongPress: e => {
      setPressed(true);
      onLongPress(e);
    }
  });
  return (
    <button {...longPressProps} data-long-pressed={String(pressed)}>
      Press me
    </button>
  );
}

describe('installPointerEvent', () => {
  let originalPointerEvent = globalThis.PointerEvent;

  describe('inner suite', () => {
    if (typeof (globalThis as any).beforeAll === 'function') {
      installPointerEvent();
    } else {
      beforeAll(() => installPointerEvent() as () => void);
    }

    it('exposes pointerType, pointerId, pageX, pageY, width, height', () => {
      let ev = new PointerEvent('pointerdown', {
        pointerType: 'touch',
        pointerId: 3,
        // @ts-ignore
        pageX: 120,
        // @ts-ignore
        pageY: 240,
        width: 10,
        height: 20
      });
      expect(ev.pointerType).toBe('touch');
      expect(ev.pointerId).toBe(3);
      expect(ev.pageX).toBe(120);
      expect(ev.pageY).toBe(240);
      expect(ev.width).toBe(10);
      expect(ev.height).toBe(20);
    });

    it('handles PointerEvent constructor with no init object', () => {
      let ev = new PointerEvent('pointerdown');
      expect(ev.pointerType).toBe('mouse');
      expect(ev.pointerId).toBeUndefined();
    });
  });

  it('restores original PointerEvent after suite', () => {
    expect(globalThis.PointerEvent).toBe(originalPointerEvent);
  });
});

describe('installMouseEvent', () => {
  let originalMouseEvent = globalThis.MouseEvent;

  describe('inner suite', () => {
    if (typeof (globalThis as any).beforeAll === 'function') {
      installMouseEvent();
    } else {
      beforeAll(() => installMouseEvent() as () => void);
    }

    it('exposes pageX and pageY on MouseEvent and fireEvent.mouseMove', () => {
      let ev = new MouseEvent('mousedown', {
        // @ts-ignore
        pageX: 55,
        // @ts-ignore
        pageY: 88
      });
      expect(ev.pageX).toBe(55);
      expect(ev.pageY).toBe(88);

      let observed: {pageX: number; pageY: number} | null = null;
      let {getByRole} = render(
        <button
          onMouseMove={e => {
            observed = {pageX: e.pageX, pageY: e.pageY};
          }}>
          Target
        </button>
      );
      fireEvent.mouseMove(getByRole('button'), {pageX: 50, pageY: 75});
      expect(observed).toEqual({pageX: 50, pageY: 75});
    });

    it('handles MouseEvent constructor with no init object', () => {
      let ev = new MouseEvent('mousedown');
      expect(ev.pageX === undefined || ev.pageX === 0).toBe(true);
    });
  });

  it('restores original MouseEvent after suite', () => {
    expect(globalThis.MouseEvent).toBe(originalMouseEvent);
  });
});

describe('triggerLongPress (with installPointerEvent)', () => {
  if (typeof (globalThis as any).beforeAll === 'function') {
    installPointerEvent();
  } else {
    beforeAll(() => installPointerEvent() as () => void);
  }

  it('triggers useLongPress and flushes React state with real timers (mouse & touch)', async () => {
    let onLongPress = vi.fn();
    let {getByRole} = render(<LongPressButton onLongPress={onLongPress} />);
    let btn = getByRole('button');
    let advanceTimer = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

    await triggerLongPress({element: btn, advanceTimer, pointerOpts: {pointerType: 'mouse'}});
    expect(onLongPress).toHaveBeenCalledTimes(1);
    expect(btn.getAttribute('data-long-pressed')).toBe('true');

    await triggerLongPress({element: btn, advanceTimer, pointerOpts: {pointerType: 'touch'}});
    expect(onLongPress).toHaveBeenCalledTimes(2);
    expect(consoleErrors).toEqual([]);
  });

  it('triggers useLongPress and flushes React state with vi.useFakeTimers() + vi.advanceTimersByTime', async () => {
    vi.useFakeTimers();
    try {
      let onLongPress = vi.fn();
      let {getByRole} = render(<LongPressButton onLongPress={onLongPress} />);
      let btn = getByRole('button');

      await triggerLongPress({
        element: btn,
        advanceTimer: vi.advanceTimersByTime,
        pointerOpts: {pointerType: 'mouse'}
      });
      expect(onLongPress).toHaveBeenCalledTimes(1);
      expect(btn.getAttribute('data-long-pressed')).toBe('true');

      await triggerLongPress({
        element: btn,
        advanceTimer: vi.advanceTimersByTime,
        pointerOpts: {pointerType: 'touch'}
      });
      expect(onLongPress).toHaveBeenCalledTimes(2);
      expect(consoleErrors).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});
