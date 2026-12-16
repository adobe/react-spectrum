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

import {afterEach, expect, it, vi} from 'vitest';
import {createPortal} from 'react-dom';
import React, {useRef, useState} from 'react';
import {render} from 'vitest-browser-react';
import {useOverlayPosition} from '../../src/overlays/useOverlayPosition';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.style.cssText = '';
  window.scrollTo(0, 0);
});

it.each(['fixed', 'absolute'] as const)(
  'positions an overlay against a %s target without modifying its rectangle',
  async position => {
    for (let rectType of ['DOMRect', 'DOMRectReadOnly', 'object', 'default']) {
      let rects: DOMRectReadOnly[] = [];
      let originalRects: string[] = [];
      function Example() {
        let targetRef = useRef<HTMLButtonElement>(null);
        let overlayRef = useRef<HTMLDivElement>(null);
        let [container, setContainer] = useState<HTMLDivElement | null>(null);
        let {overlayProps} = useOverlayPosition({
          targetRef,
          overlayRef,
          placement: 'bottom left',
          isOpen: !!container,
          getTargetRect:
            rectType === 'default'
              ? undefined
              : target => {
                  let rect: DOMRectReadOnly = target.getBoundingClientRect();
                  if (rectType === 'DOMRectReadOnly') {
                    rect = DOMRectReadOnly.fromRect(rect);
                  } else if (rectType === 'object') {
                    rect = Object.freeze(rect.toJSON());
                  }
                  rects.push(rect);
                  originalRects.push(JSON.stringify(rect));
                  return rect;
                }
        });
        return (
          <>
            <button
              ref={targetRef}
              style={{
                position,
                top: 20,
                left: 20,
                width: 80,
                height: 30,
                marginTop: 7,
                marginLeft: 11
              }}>
              Trigger
            </button>
            <div
              ref={setContainer}
              style={{position: 'absolute', top: 0, left: 0, transform: 'translateZ(0)'}}
            />
            {container &&
              createPortal(
                <div
                  ref={overlayRef}
                  data-testid="overlay"
                  {...overlayProps}
                  style={{...overlayProps.style, width: 100, height: 50}}>
                  Overlay
                </div>,
                container
              )}
          </>
        );
      }
      let result = await render(<Example />);
      let trigger = result.container.querySelector('button')!;
      let overlay = result.container.querySelector('[data-testid="overlay"]')!;
      await expect
        .poll(() => overlay.getBoundingClientRect().top)
        .toBe(trigger.getBoundingClientRect().bottom);
      expect(overlay.getBoundingClientRect().left).toBe(trigger.getBoundingClientRect().left);
      expect(rects.map(rect => JSON.stringify(rect))).toEqual(originalRects);
      await result.unmount();
    }
  }
);

it.each([
  {name: 'a portal container on a scrolled page', scrollY: 500},
  {name: 'a positioned body on a scrolled page', scrollY: 500, isBodyPositioned: true},
  {name: 'a portal container while pinch zoomed', scrollY: 0, isPinchZoomed: true}
])(
  'limits the overlay to the visible space below the target with $name',
  async ({scrollY, isBodyPositioned, isPinchZoomed}) => {
    let viewport = {offsetTop: 0, height: window.visualViewport!.height};
    if (isPinchZoomed) {
      // Tests run in an iframe, which has no pinch zoom of its own.
      viewport = {offsetTop: 150, height: viewport.height / 2};
      vi.spyOn(window, 'visualViewport', 'get').mockReturnValue({
        ...viewport,
        offsetLeft: 0,
        pageTop: viewport.offsetTop,
        pageLeft: 0,
        width: window.innerWidth / 2,
        scale: 2
      } as VisualViewport);
    }

    document.body.style.cssText = `margin: 0; height: 3000px; position: ${isBodyPositioned ? 'relative' : 'static'}`;
    window.scrollTo(0, scrollY);

    function Example() {
      let targetRef = useRef<HTMLButtonElement>(null);
      let overlayRef = useRef<HTMLDivElement>(null);
      let [portal, setPortal] = useState<HTMLDivElement | null>(null);
      let container = isBodyPositioned ? document.body : portal;
      let {overlayProps} = useOverlayPosition({
        targetRef,
        overlayRef,
        placement: 'bottom left',
        containerPadding: 12,
        isOpen: !!portal
      });
      return (
        <>
          <button
            ref={targetRef}
            style={{position: 'absolute', top: scrollY + 200, left: 20, width: 80, height: 30}}>
            Trigger
          </button>
          <div ref={setPortal} style={{position: 'absolute', top: 0, left: 0}} />
          {portal &&
            createPortal(
              <div
                ref={overlayRef}
                data-testid="overlay"
                {...overlayProps}
                style={{...overlayProps.style, width: 100, height: 50}}>
                Overlay
              </div>,
              container!
            )}
        </>
      );
    }

    let result = await render(<Example />);
    let trigger = result.container.querySelector('button')!;
    let overlay = document.querySelector<HTMLElement>('[data-testid="overlay"]')!;
    let targetBottom = trigger.getBoundingClientRect().bottom;
    expect(window.scrollY).toBe(scrollY);
    expect(targetBottom).toBe(230);
    await expect.poll(() => overlay.getBoundingClientRect().top).toBe(targetBottom);
    expect(parseFloat(overlay.style.maxHeight)).toBe(
      viewport.offsetTop + viewport.height - targetBottom - 12
    );
    await result.unmount();
  }
);
