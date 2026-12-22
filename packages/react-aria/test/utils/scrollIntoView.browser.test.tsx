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

import {afterEach, describe, expect, it} from 'vitest';
import {cleanup, render} from 'vitest-browser-react';
import React from 'react';
import {
  scrollIntoView,
  scrollIntoViewport,
  scrollRectIntoView
} from '../../src/utils/scrollIntoView';

function waitForScrollEnd(el: Element | Window, timeout = 1500): Promise<void> {
  return new Promise(resolve => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout>;
    let finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      el.removeEventListener('scrollend', finish);
      resolve();
    };
    el.addEventListener('scrollend', finish, {once: true});
    // Fallback for engines/cases where scrollend doesn't fire (e.g. no movement or WebKit).
    timer = setTimeout(finish, timeout);
  });
}

describe('scrollIntoView', () => {
  afterEach(() => {
    cleanup();
    document.documentElement.style.cssText = '';
    document.body.style.cssText = '';
    window.scrollTo(0, 0);
  });

  describe('alignments and bounds', () => {
    it('supports nearest, start, center, and end alignments', async () => {
      let {getByTestId} = await render(
        <div
          data-testid="scroll"
          style={{width: 200, height: 200, overflow: 'auto', position: 'relative'}}>
          <div style={{width: 1000, height: 1000, position: 'relative'}}>
            <div
              data-testid="target"
              style={{position: 'absolute', top: 400, left: 400, width: 50, height: 50}}
            />
          </div>
        </div>
      );

      let scroll = getByTestId('scroll').element() as HTMLElement;
      let target = getByTestId('target').element() as HTMLElement;
      let gutterX = scroll.offsetWidth - scroll.clientWidth;
      let gutterY = scroll.offsetHeight - scroll.clientHeight;

      // nearest from (0, 0): aligns bottom/right edge of target with scrollport end
      scrollIntoView(scroll, target, {block: 'nearest', inline: 'nearest'});
      expect(scroll.scrollTop).toBeCloseTo(450 - (200 - gutterY), 0);
      expect(scroll.scrollLeft).toBeCloseTo(450 - (200 - gutterX), 0);

      // already visible -> no-op
      let prevTop = scroll.scrollTop;
      let prevLeft = scroll.scrollLeft;
      scrollIntoView(scroll, target, {block: 'nearest', inline: 'nearest'});
      expect(scroll.scrollTop).toBe(prevTop);
      expect(scroll.scrollLeft).toBe(prevLeft);

      // start (from 0, 0)
      scroll.scrollTo(0, 0);
      scrollIntoView(scroll, target, {block: 'start', inline: 'start'});
      expect(scroll.scrollTop).toBeCloseTo(400, 0);
      expect(scroll.scrollLeft).toBeCloseTo(400, 0);

      // center (from 0, 0)
      scroll.scrollTo(0, 0);
      scrollIntoView(scroll, target, {block: 'center', inline: 'center'});
      expect(scroll.scrollTop).toBeCloseTo(425 - (200 - gutterY) / 2, 0);
      expect(scroll.scrollLeft).toBeCloseTo(425 - (200 - gutterX) / 2, 0);

      // end (from 0, 0)
      scroll.scrollTo(0, 0);
      scrollIntoView(scroll, target, {block: 'end', inline: 'end'});
      expect(scroll.scrollTop).toBeCloseTo(450 - (200 - gutterY), 0);
      expect(scroll.scrollLeft).toBeCloseTo(450 - (200 - gutterX), 0);
    });

    it('does not jump when target spans across both edges of scrollport with nearest', async () => {
      let {getByTestId} = await render(
        <div
          data-testid="scroll"
          style={{width: 200, height: 100, overflow: 'auto', position: 'relative'}}>
          <div style={{height: 1000, position: 'relative'}}>
            <div
              data-testid="target"
              style={{position: 'absolute', top: 100, left: 0, width: 100, height: 400}}
            />
          </div>
        </div>
      );

      let scroll = getByTestId('scroll').element() as HTMLElement;
      let target = getByTestId('target').element() as HTMLElement;

      // Scroll into the middle of the oversized target so it covers both edges.
      scroll.scrollTop = 250;
      scrollIntoView(scroll, target, {block: 'nearest', inline: 'nearest'});
      expect(scroll.scrollTop).toBe(250);
    });

    it('respects borders, scroll-padding, and scroll-margin', async () => {
      let {getByTestId} = await render(
        <div
          data-testid="scroll"
          style={{
            width: 200,
            height: 200,
            boxSizing: 'border-box',
            border: '10px solid black',
            scrollPadding: '15px 20px',
            overflow: 'auto',
            position: 'relative'
          }}>
          <div style={{width: 1000, height: 1000, position: 'relative'}}>
            <div
              data-testid="target"
              style={{
                position: 'absolute',
                top: 500,
                left: 500,
                width: 40,
                height: 40,
                scrollMargin: '8px 12px'
              }}
            />
          </div>
        </div>
      );

      let scroll = getByTestId('scroll').element() as HTMLElement;
      let target = getByTestId('target').element() as HTMLElement;

      scrollIntoView(scroll, target, {block: 'start', inline: 'start'});
      // Target top (500) - scrollMarginTop (8) aligns with scrollport top + scrollPaddingTop (15)
      expect(scroll.scrollTop).toBeCloseTo(500 - 8 - 15, 0);
      expect(scroll.scrollLeft).toBeCloseTo(500 - 12 - 20, 0);
    });
  });

  describe('scrollbar gutters and RTL', () => {
    it('accounts for scrollbar-gutter: stable both-edges', async () => {
      let {getByTestId} = await render(
        <div
          data-testid="scroll"
          style={{
            width: 200,
            height: 200,
            overflow: 'auto',
            scrollbarGutter: 'stable both-edges',
            position: 'relative'
          }}>
          <div style={{width: 800, height: 800, position: 'relative'}}>
            <div
              data-testid="target"
              style={{position: 'absolute', top: 300, left: 300, width: 40, height: 40}}
            />
          </div>
        </div>
      );

      let scroll = getByTestId('scroll').element() as HTMLElement;
      let target = getByTestId('target').element() as HTMLElement;

      scrollIntoView(scroll, target, {block: 'end', inline: 'end'});
      let scrollRect = scroll.getBoundingClientRect();
      let targetRect = target.getBoundingClientRect();

      // Target must sit completely inside the scrollport (not obscured by gutter).
      expect(targetRect.left).toBeGreaterThanOrEqual(scrollRect.left - 1);
      expect(targetRect.right).toBeLessThanOrEqual(scrollRect.right + 1);
      expect(targetRect.top).toBeGreaterThanOrEqual(scrollRect.top - 1);
      expect(targetRect.bottom).toBeLessThanOrEqual(scrollRect.bottom + 1);
    });

    it('scrolls accurately in RTL containers', async () => {
      let {getByTestId} = await render(
        <div
          data-testid="scroll"
          dir="rtl"
          style={{
            width: 200,
            height: 150,
            overflow: 'auto',
            position: 'relative'
          }}>
          <div style={{width: 800, height: 400, position: 'relative'}}>
            <div
              data-testid="target"
              style={{position: 'absolute', top: 200, right: 500, width: 40, height: 40}}
            />
          </div>
        </div>
      );

      let scroll = getByTestId('scroll').element() as HTMLElement;
      let target = getByTestId('target').element() as HTMLElement;

      scrollIntoView(scroll, target, {block: 'nearest', inline: 'nearest'});
      let scrollRect = scroll.getBoundingClientRect();
      let targetRect = target.getBoundingClientRect();

      expect(targetRect.left).toBeGreaterThanOrEqual(scrollRect.left - 1);
      expect(targetRect.right).toBeLessThanOrEqual(scrollRect.right + 1);
      expect(targetRect.top).toBeGreaterThanOrEqual(scrollRect.top - 1);
      expect(targetRect.bottom).toBeLessThanOrEqual(scrollRect.bottom + 1);
    });
  });

  describe('transforms', () => {
    it('accounts for scale transforms on the scroll container', async () => {
      let {getByTestId} = await render(
        <div
          data-testid="scroll"
          style={{
            width: 200,
            height: 200,
            overflow: 'auto',
            transform: 'scale(1.5)',
            transformOrigin: 'top left',
            position: 'relative'
          }}>
          <div style={{width: 1000, height: 1000, position: 'relative'}}>
            <div
              data-testid="target"
              style={{position: 'absolute', top: 400, left: 300, width: 50, height: 50}}
            />
          </div>
        </div>
      );

      let scroll = getByTestId('scroll').element() as HTMLElement;
      let target = getByTestId('target').element() as HTMLElement;

      scrollIntoView(scroll, target, {block: 'start', inline: 'start'});
      // Local scroll offsets must be 400 / 300 (not 1.5x = 600 / 450).
      expect(scroll.scrollTop).toBeCloseTo(400, 0);
      expect(scroll.scrollLeft).toBeCloseTo(300, 0);
    });
  });

  describe('iframe / document root scrolling', () => {
    it('scrolls an iframe root even when the root has a thick border', async () => {
      let iframe = document.createElement('iframe');
      iframe.style.width = '300px';
      iframe.style.height = '300px';
      iframe.style.border = '0';
      document.body.appendChild(iframe);

      try {
        let doc = iframe.contentDocument!;
        doc.open();
        doc.write('<!doctype html><html><head></head><body></body></html>');
        doc.close();

        doc.documentElement.style.border = '40px solid black';
        doc.body.style.margin = '0';
        let spacer = doc.createElement('div');
        spacer.style.height = '1200px';
        spacer.style.width = '1200px';
        spacer.style.position = 'relative';

        let target = doc.createElement('div');
        target.style.position = 'absolute';
        target.style.top = '600px';
        target.style.left = '500px';
        target.style.width = '50px';
        target.style.height = '50px';
        spacer.appendChild(target);
        doc.body.appendChild(spacer);

        let root = (doc.scrollingElement || doc.documentElement) as HTMLElement;
        scrollIntoView(root, target, {block: 'start', inline: 'start'});

        let rect = target.getBoundingClientRect();
        expect(rect.top).toBeCloseTo(0, 0);
        expect(rect.left).toBeCloseTo(0, 0);
      } finally {
        iframe.remove();
      }
    });
  });

  describe('scrollRectIntoView', () => {
    it('scrolls an arbitrary sub-rect into view without aligning the whole element', async () => {
      let {getByTestId} = await render(
        <div
          data-testid="scroll"
          style={{width: 200, height: 100, overflow: 'auto', position: 'relative'}}>
          <div data-testid="content" style={{width: 200, height: 600}} />
        </div>
      );

      let scroll = getByTestId('scroll').element() as HTMLElement;
      let content = getByTestId('content').element() as HTMLElement;
      let scrollRect = scroll.getBoundingClientRect();

      // Simulate a caret rect at y = 350..370 inside `content`.
      let caretRect = new DOMRect(scrollRect.left + 10, scrollRect.top + 350, 2, 20);
      scrollRectIntoView(scroll, content, caretRect, {block: 'nearest', inline: 'nearest'});

      let gutterY = scroll.offsetHeight - scroll.clientHeight;
      expect(scroll.scrollTop).toBeCloseTo(370 - (100 - gutterY), 0);
    });
  });

  describe('scrollIntoViewport', () => {
    it('does not vertically scroll the outer container when only horizontal inner scrolling is needed (#10196 / #11032)', async () => {
      let {getByTestId} = await render(
        <div
          data-testid="outer"
          style={{width: 500, height: 400, overflow: 'auto', position: 'relative'}}>
          <div style={{height: 1500, paddingTop: 100}}>
            <div
              data-testid="table"
              style={{
                width: 300,
                height: 200,
                overflow: 'auto',
                scrollPaddingTop: 40,
                position: 'relative'
              }}>
              <div style={{width: 1000, height: 400, position: 'relative'}}>
                <div
                  data-testid="cell"
                  style={{position: 'absolute', top: 50, left: 600, width: 80, height: 30}}
                />
              </div>
            </div>
          </div>
        </div>
      );

      let outer = getByTestId('outer').element() as HTMLElement;
      let table = getByTestId('table').element() as HTMLElement;
      let cell = getByTestId('cell').element() as HTMLElement;

      // Table is already vertically visible in `outer`; only `cell` is clipped horizontally inside `table`.
      outer.scrollTop = 50;
      scrollIntoViewport(cell, {containingElement: table});

      // Outer vertical scroll must not jump!
      expect(outer.scrollTop).toBe(50);
      // Inner table scrolled horizontally so cell is in view.
      expect(table.scrollLeft).toBeGreaterThan(300);
      let tableRect = table.getBoundingClientRect();
      let cellRect = cell.getBoundingClientRect();
      expect(cellRect.right).toBeLessThanOrEqual(tableRect.right + 1);
    });

    it('centers containingElement in an outer scroll container when target is offscreen', async () => {
      let {getByTestId} = await render(
        <div
          data-testid="outer"
          style={{width: 400, height: 300, overflow: 'auto', position: 'relative'}}>
          <div style={{height: 2000, position: 'relative'}}>
            <div
              data-testid="widget"
              style={{position: 'absolute', top: 1000, left: 0, width: 200, height: 100}}>
              <div data-testid="target" style={{width: 50, height: 30}} />
            </div>
          </div>
        </div>
      );

      let outer = getByTestId('outer').element() as HTMLElement;
      let widget = getByTestId('widget').element() as HTMLElement;
      let target = getByTestId('target').element() as HTMLElement;

      scrollIntoViewport(target, {containingElement: widget});

      // Widget center is at y = 1050; viewport height is 300 (minus any horizontal gutter) -> scrollTop ~ 900.
      let gutterY = outer.offsetHeight - outer.clientHeight;
      expect(outer.scrollTop).toBeCloseTo(1050 - (300 - gutterY) / 2, 0);
    });

    it('does not scroll the page root when root overflow is hidden', async () => {
      document.documentElement.style.overflow = 'hidden';

      let {getByTestId} = await render(
        <div style={{height: 3000, paddingTop: 1500}}>
          <div
            data-testid="inner"
            style={{width: 200, height: 100, overflow: 'auto', position: 'relative'}}>
            <div style={{height: 500, position: 'relative'}}>
              <div
                data-testid="target"
                style={{position: 'absolute', top: 350, left: 0, width: 50, height: 30}}
              />
            </div>
          </div>
        </div>
      );

      let inner = getByTestId('inner').element() as HTMLElement;
      let target = getByTestId('target').element() as HTMLElement;

      expect(window.scrollY).toBe(0);
      scrollIntoViewport(target, {containingElement: inner});

      // Root stays at 0 because overflow: hidden prevents root scrolling.
      expect(window.scrollY).toBe(0);
      // Inner container still scrolled to reveal target.
      expect(inner.scrollTop).toBeGreaterThan(200);
    });

    it('works with scroll-behavior: smooth on nested and outer containers', async () => {
      let {getByTestId} = await render(
        <div
          data-testid="outer"
          style={{
            width: 400,
            height: 300,
            overflow: 'auto',
            scrollBehavior: 'smooth',
            position: 'relative'
          }}>
          <div style={{height: 2000, position: 'relative'}}>
            <div
              data-testid="widget"
              style={{
                position: 'absolute',
                top: 900,
                left: 0,
                width: 250,
                height: 120,
                overflow: 'auto',
                scrollBehavior: 'smooth'
              }}>
              <div style={{height: 600, position: 'relative'}}>
                <div
                  data-testid="target"
                  style={{position: 'absolute', top: 400, left: 0, width: 50, height: 30}}
                />
              </div>
            </div>
          </div>
        </div>
      );

      let outer = getByTestId('outer').element() as HTMLElement;
      let widget = getByTestId('widget').element() as HTMLElement;
      let target = getByTestId('target').element() as HTMLElement;

      let outerDone = waitForScrollEnd(outer);
      let widgetDone = waitForScrollEnd(widget);

      scrollIntoViewport(target, {containingElement: widget});
      await Promise.all([outerDone, widgetDone]);

      let outerRect = outer.getBoundingClientRect();
      let widgetRect = widget.getBoundingClientRect();
      let targetRect = target.getBoundingClientRect();

      // Widget was centered in outer, and target is visible inside both widget and outer.
      expect(targetRect.top).toBeGreaterThanOrEqual(widgetRect.top - 1);
      expect(targetRect.bottom).toBeLessThanOrEqual(widgetRect.bottom + 1);
      expect(widgetRect.top).toBeGreaterThanOrEqual(outerRect.top - 1);
      expect(widgetRect.bottom).toBeLessThanOrEqual(outerRect.bottom + 1);
    });
  });
});
