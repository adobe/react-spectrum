import {RefObject} from '@react-types/shared';
import {useEffect} from 'react';
import {useEffectEvent} from './useEffectEvent';

function hasResizeObserver() {
  return typeof window.ResizeObserver !== 'undefined';
}

type useResizeObserverOptionsType<T> = {
  ref: RefObject<T | undefined | null> | undefined;
  box?: ResizeObserverBoxOptions;
  onResize: () => void;
};

function getObservedSize(element: Element, box: ResizeObserverBoxOptions | undefined): string {
  let {width, height} = element.getBoundingClientRect();
  if (box === 'border-box') {
    return `${width} ${height}`;
  }

  // Scrollbars and padding resize the content box without resizing the border box.
  let {clientWidth, clientHeight} = element;
  let {padding} = getComputedStyle(element);
  return `${width} ${height} ${clientWidth} ${clientHeight} ${padding}`;
}

export function useResizeObserver<T extends Element>(
  options: useResizeObserverOptionsType<T>
): void {
  // Only call onResize from inside the effect, otherwise we'll void our assumption that
  // useEffectEvents are safe to pass in.
  const {ref, box, onResize} = options;
  let onResizeEvent = useEffectEvent(onResize);

  useEffect(() => {
    let element = ref?.current;
    if (!element) {
      return;
    }

    if (!hasResizeObserver()) {
      window.addEventListener('resize', onResizeEvent, false);
      return () => {
        window.removeEventListener('resize', onResizeEvent, false);
      };
    } else {
      let isActive = true;
      let frame: number | null = null;
      let observe = () => resizeObserverInstance.observe(element, {box});
      const resizeObserverInstance = new window.ResizeObserver(entries => {
        if (!entries.length) {
          return;
        }

        let before = getObservedSize(element, box);
        onResizeEvent();
        // onResize can clean up this effect synchronously, e.g. by unmounting inside flushSync.
        if (!isActive) {
          return;
        }

        let after = getObservedSize(element, box);

        // The browser reports a "ResizeObserver loop" error if onResize resizes the observed element.
        // Observing it again in the next frame still notifies about the new size, without the error.
        if (before !== after) {
          resizeObserverInstance.unobserve(element);
          frame = requestAnimationFrame(observe);
        }
      });
      observe();

      return () => {
        isActive = false;
        resizeObserverInstance.disconnect();
        if (frame != null) {
          cancelAnimationFrame(frame);
        }
      };
    }
  }, [ref, box]);
}
