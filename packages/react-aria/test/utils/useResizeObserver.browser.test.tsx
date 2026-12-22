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

import {expect, it} from 'vitest';
import {flushSync} from 'react-dom';
import React, {useRef, useState} from 'react';
import {render} from 'vitest-browser-react';
import {useResizeObserver} from '../../src/utils/useResizeObserver';

function Observed({element, onResize}: {element: HTMLElement; onResize: () => void}) {
  let ref = useRef<HTMLElement | null>(element);
  useResizeObserver({ref, onResize});
  return null;
}

it('stops observing when onResize synchronously unmounts the component', async () => {
  let element = document.createElement('div');
  element.style.height = '10px';
  document.body.append(element);
  let nextFrames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

  let calls = 0;
  let callsAtUnmount = 0;
  function Example() {
    let [isMounted, setMounted] = useState(true);
    let onResize = () => {
      calls++;
      if (element.offsetHeight === 20) {
        element.style.height = '30px';
        flushSync(() => setMounted(false));
        callsAtUnmount = calls;
      }
    };
    return isMounted ? <Observed element={element} onResize={onResize} /> : null;
  }

  try {
    await render(<Example />);
    await nextFrames();
    element.style.height = '20px';
    await nextFrames();
    element.style.height = '40px';
    await nextFrames();

    expect(callsAtUnmount).toBeGreaterThan(0);
    expect(calls).toBe(callsAtUnmount);
  } finally {
    element.remove();
  }
});

it('does not cause a ResizeObserver loop when onResize changes the padding', async () => {
  let resizeObserverErrors: string[] = [];
  let onError = (e: ErrorEvent) => {
    if (e.message.includes('ResizeObserver loop')) {
      resizeObserverErrors.push(e.message);
    }
  };
  window.addEventListener('error', onError);
  let element = document.createElement('div');
  element.style.cssText = 'box-sizing: border-box; width: 100px; height: 50px';
  document.body.append(element);
  let nextFrames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

  let widths: number[] = [];
  let onResize = () => {
    element.style.padding = element.offsetWidth === 200 ? '10px' : '0px';
    widths.push(element.clientWidth - 2 * parseFloat(element.style.padding));
  };

  try {
    await render(<Observed element={element} onResize={onResize} />);
    await nextFrames();
    widths = [];
    element.style.width = '200px';
    await nextFrames();
    await nextFrames();

    expect(resizeObserverErrors).toEqual([]);
    expect(widths).toEqual([180, 180]);
  } finally {
    window.removeEventListener('error', onError);
    element.remove();
  }
});
