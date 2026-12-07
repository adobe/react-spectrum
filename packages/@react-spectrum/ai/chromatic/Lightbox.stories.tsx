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

import {Attachment, AttachmentList, AttachmentPreview} from '../src/AttachmentList';
import {expect, userEvent, waitFor, within} from 'storybook/test';
import {Image} from '@react-spectrum/s2/Image';
import {
  LightboxCarousel,
  LightboxItem,
  LightboxItems,
  LightboxPicker,
  LightboxPickerItem
} from '../src/Lightbox';
import {LightboxTrigger} from '../src/LightboxTrigger';
import type {Meta, StoryObj} from '@storybook/react';
import {style} from '@react-spectrum/s2/style' with {type: 'macro'};

const meta: Meta = {
  title: 'S2 Chromatic/Lightbox',
  parameters: {
    chromaticProvider: {
      disableAnimations: true,
      colorSchemes: ['light', 'dark'],
      locales: ['en-US', 'ar-AE']
    }
  }
};

export default meta;

type Story = StoryObj<typeof meta>;

const imageSrc = new URL('../../s2/stories/assets/placeholder.png', import.meta.url).toString();

function LightboxExample({itemCount}: {itemCount: number}) {
  let items = Array.from({length: itemCount}, (_, index) => ({
    id: `photo-${index + 1}`,
    name: `Photo ${index + 1}`
  }));

  return (
    <div className={style({width: 600, height: 400, maxWidth: 'full', minWidth: 0, minHeight: 0})}>
      <LightboxCarousel aria-label="Photos">
        <LightboxPicker aria-label="Choose photo" items={items}>
          {item => (
            <LightboxPickerItem id={item.id} aria-label={item.name}>
              <Image src={imageSrc} alt="" />
            </LightboxPickerItem>
          )}
        </LightboxPicker>
        <LightboxItems>
          {items.map(item => (
            <LightboxItem key={item.id} id={item.id}>
              <Image src={imageSrc} alt={item.name} />
            </LightboxItem>
          ))}
        </LightboxItems>
      </LightboxCarousel>
    </div>
  );
}

export const Basic: Story = {
  render: () => <LightboxExample itemCount={3} />
};

export const SingleItem: Story = {
  render: () => <LightboxExample itemCount={1} />
};

export const OverflowingPicker: Story = {
  render: () => <LightboxExample itemCount={12} />
};

export const Dialog: Story = {
  parameters: {
    chromaticProvider: {
      colorSchemes: ['light'],
      locales: ['en-US']
    },
    chromatic: {delay: 300}
  },
  render: () => (
    <LightboxTrigger>
      <AttachmentList aria-label="Attachments">
        {[1, 2, 3].map(number => (
          <Attachment
            key={number}
            id={`photo-${number}`}
            aria-label={`Photo ${number}`}
            textValue={`Photo ${number}`}>
            <AttachmentPreview slot="thumbnail" mimeType="image/png" src={imageSrc} />
          </Attachment>
        ))}
      </AttachmentList>
      <LightboxExample itemCount={3} />
    </LightboxTrigger>
  ),
  play: async ({canvasElement}) => {
    await userEvent.click(within(canvasElement).getByLabelText('Photo 2'));
    let dialog = await within(canvasElement.ownerDocument.body).findByRole('dialog');
    await waitFor(() => expect(dialog).toBeVisible());
    await within(dialog).findByRole('img', {name: 'Photo 2'});
  }
};
