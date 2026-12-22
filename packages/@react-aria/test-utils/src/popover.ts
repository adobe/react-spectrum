/*
 * Copyright 2025 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {act} from './act';
import {describeElement, findTrigger, formatAriaAttrs, isDisabled} from './utils';
import {PopoverTesterOpts, UserOpts} from './types';
import {waitFor} from '@testing-library/dom';

interface PopoverOpenOpts {
  /**
   * What interaction type to use when opening the popover. Defaults to the interaction type set on
   * the tester.
   */
  interactionType?: UserOpts['interactionType'];
}

export class PopoverTester {
  private user;
  private _interactionType: UserOpts['interactionType'];
  private _trigger: HTMLElement;

  constructor(opts: PopoverTesterOpts) {
    let {root, user, interactionType} = opts;
    this.user = user;
    this._interactionType = interactionType || 'mouse';

    // Handle case where element provided is a wrapper of the trigger button.
    this._trigger = findTrigger(root, 'Popover');
  }

  /**
   * Set the interaction type used by the popover tester.
   */
  setInteractionType(type: UserOpts['interactionType']): void {
    this._interactionType = type;
  }

  /**
   * Opens the popover. Defaults to using the interaction type set on the popover tester.
   */
  async open(opts: PopoverOpenOpts = {}): Promise<void> {
    let {interactionType = this._interactionType} = opts;
    let trigger = this.getTrigger();
    if (!isDisabled(trigger)) {
      if (interactionType === 'mouse') {
        await this.user.click(trigger);
      } else if (interactionType === 'touch') {
        await this.user.pointer({target: trigger, keys: '[TouchA]'});
      } else if (interactionType === 'keyboard') {
        act(() => trigger.focus());
        await this.user.keyboard('[Enter]');
      }

      await waitFor(() => {
        if (trigger.getAttribute('aria-controls') == null) {
          throw new Error(
            `No aria-controls found on popover trigger ${describeElement(trigger)} (${formatAriaAttrs(trigger, ['aria-expanded', 'aria-haspopup'])}).`
          );
        } else {
          return true;
        }
      });

      let popoverId = trigger.getAttribute('aria-controls');
      await waitFor(() => {
        if (!popoverId || document.getElementById(popoverId) == null) {
          throw new Error(
            `Popover with id "${popoverId}" (from aria-controls on ${describeElement(trigger)}) not found in document.`
          );
        } else {
          return true;
        }
      });
    }
  }

  /**
   * Closes the popover via the Escape key.
   */
  async close(): Promise<void> {
    let popover = this.getPopover();
    if (popover) {
      await this.user.keyboard('[Escape]');
      await waitFor(() => {
        if (document.contains(popover)) {
          throw new Error('Expected the popover to not be in the document after closing it.');
        } else {
          return true;
        }
      });
    }
  }

  /**
   * Returns the popover's trigger.
   */
  getTrigger(): HTMLElement {
    return this._trigger;
  }

  /**
   * Returns the popover if present.
   */
  getPopover(): HTMLElement | null {
    let popoverId = this._trigger.getAttribute('aria-controls');
    return popoverId ? document.getElementById(popoverId) : null;
  }
}
