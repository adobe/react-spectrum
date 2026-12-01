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

import {Button} from '../src/Button';
import {Dialog, DialogTrigger} from '../src/Dialog';
import {enableShadowDOM} from 'react-stately/private/flags/flags';
import {pointerMap, render, within} from '@react-spectrum/test-utils-internal';
import {Popover} from '../src/Popover';
import React from 'react';
import {UNSAFE_PortalProvider} from 'react-aria/PortalProvider';
import userEvent from '@testing-library/user-event';

// React 16 is not supported with shadow DOM.
const describeOrSkip = parseInt(React.version, 10) < 17 ? describe.skip : describe;

describeOrSkip('Popover in shadow DOM', () => {
  beforeAll(() => {
    enableShadowDOM();
  });

  it('keeps a nested modal popover interactive when both popovers portal into the same shadow root', async () => {
    let user = userEvent.setup({delay: null, pointerMap});
    let onPress = jest.fn();
    let host = document.body.appendChild(document.createElement('div'));
    let shadowRoot = host.attachShadow({mode: 'open'});
    let appContainer = shadowRoot.appendChild(document.createElement('div'));
    let portalContainer = shadowRoot.appendChild(document.createElement('div'));
    let {getByRole, unmount} = render(
      <UNSAFE_PortalProvider getContainer={() => portalContainer}>
        <DialogTrigger>
          <Button>Open outer</Button>
          <Popover>
            <Dialog aria-label="Outer">
              <DialogTrigger>
                <Button>Open inner</Button>
                <Popover>
                  <Dialog aria-label="Inner">
                    <Button onPress={onPress}>Inner action</Button>
                  </Dialog>
                </Popover>
              </DialogTrigger>
            </Dialog>
          </Popover>
        </DialogTrigger>
      </UNSAFE_PortalProvider>,
      {container: appContainer}
    );

    try {
      await user.click(getByRole('button', {name: 'Open outer'}));
      let portal = within(portalContainer);
      await user.click(portal.getByRole('button', {name: 'Open inner'}));

      let action = portal.getByText('Inner action');
      expect(action.closest('[inert], [aria-hidden="true"]')).toBeNull();
      await user.click(action);
      expect(onPress).toHaveBeenCalledTimes(1);
    } finally {
      unmount();
      host.remove();
    }
  });
});
