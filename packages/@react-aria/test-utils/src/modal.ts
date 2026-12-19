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

import {act} from './act';
import {findTrigger} from './utils';
import {ModalTesterOpts, UserOpts} from './types';
import {waitFor} from '@testing-library/dom';

interface ModalOpenOpts {
  /**
   * What interaction type to use when opening the modal. Defaults to the interaction type set on
   * the tester.
   */
  interactionType?: UserOpts['interactionType'];
}

export class ModalTester {
  private user;
  private _interactionType: UserOpts['interactionType'];
  private _trigger: HTMLElement;
  private _modal: HTMLElement | undefined;

  constructor(opts: ModalTesterOpts) {
    let {root, user, interactionType} = opts;
    this.user = user;
    this._interactionType = interactionType || 'mouse';

    // Handle case where element provided is a wrapper of the trigger button.
    this._trigger = findTrigger(root, 'Modal');
  }

  /**
   * Set the interaction type used by the modal tester.
   */
  setInteractionType(type: UserOpts['interactionType']): void {
    this._interactionType = type;
  }

  /**
   * Opens the modal. Defaults to using the interaction type set on the modal tester.
   */
  async open(opts: ModalOpenOpts = {}): Promise<void> {
    let {interactionType = this._interactionType} = opts;
    let trigger = this.getTrigger();
    if (!trigger.hasAttribute('disabled') && trigger.getAttribute('aria-disabled') !== 'true') {
      if (interactionType === 'mouse') {
        await this.user.click(trigger);
      } else if (interactionType === 'touch') {
        await this.user.pointer({target: trigger, keys: '[TouchA]'});
      } else if (interactionType === 'keyboard') {
        act(() => trigger.focus());
        await this.user.keyboard('[Enter]');
      }

      let modal: HTMLElement | undefined;
      await waitFor(() => {
        let modalId = trigger.getAttribute('aria-controls');
        if (modalId) {
          let controlled = document.getElementById(modalId);
          if (controlled) {
            modal = controlled;
            return true;
          }
        }

        let dialogs = Array.from(
          document.querySelectorAll<HTMLElement>('[role=dialog], [role=alertdialog]')
        );
        if (dialogs.length === 0) {
          throw new Error(
            'No dialog of type role="dialog" or role="alertdialog" found after pressing the trigger.'
          );
        }

        let activeElement = document.activeElement;
        modal = dialogs.reverse().find(candidate => candidate.contains(activeElement));
        if (!modal || activeElement === trigger) {
          throw new Error(
            'No modal dialog containing the active element was found after pressing the trigger. Uncertain if the proper modal dialog was found.'
          );
        }

        return true;
      });

      this._modal = modal;
    }
  }

  /**
   * Closes the modal via the Escape key.
   */
  async close(): Promise<void> {
    let modal = this.getModal();
    if (modal) {
      await this.user.keyboard('[Escape]');
      await waitFor(() => {
        if (document.contains(modal)) {
          throw new Error('Expected the modal to not be in the document after closing it.');
        } else {
          this._modal = undefined;
          return true;
        }
      });
    }
  }

  /**
   * Returns the modal's trigger.
   */
  getTrigger(): HTMLElement {
    return this._trigger;
  }

  /**
   * Returns the modal dialog if present.
   */
  getModal(): HTMLElement | null {
    let modalId = this._trigger.getAttribute('aria-controls');
    if (modalId) {
      let controlled = document.getElementById(modalId);
      if (controlled) {
        return controlled;
      }
    }

    return this._modal && document.contains(this._modal) ? this._modal : null;
  }
}
