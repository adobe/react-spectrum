import {SliderState} from 'react-stately/useSliderState';

interface SliderData {
  id: string;
  'aria-describedby'?: string;
  'aria-details'?: string;
  formatAriaValueText?: (value: number) => string;
}

export const sliderData: WeakMap<SliderState, SliderData> = new WeakMap<SliderState, SliderData>();

export function getSliderThumbId(state: SliderState, index: number): string {
  let data = sliderData.get(state);
  if (!data) {
    throw new Error('Unknown slider state');
  }

  return `${data.id}-${index}`;
}
