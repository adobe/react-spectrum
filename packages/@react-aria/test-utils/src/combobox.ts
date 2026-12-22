/*
 * Copyright 2024 Adobe. All rights reserved.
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
import {assertFound, describeElement, formatAriaAttrs, formatTargetNode, isDisabled} from './utils';
import {ComboBoxTesterOpts, UserOpts} from './types';
import {waitFor, within} from '@testing-library/dom';

interface ComboBoxOpenOpts {
  /**
   * Whether the combobox opens on focus or needs to be manually opened via user action.
   *
   * @default 'manual'
   */
  triggerBehavior?: 'focus' | 'manual';
  /**
   * What interaction type to use when opening the combobox. Defaults to the interaction type set on
   * the tester.
   */
  interactionType?: UserOpts['interactionType'];
}

interface ComboBoxSelectOpts extends ComboBoxOpenOpts {
  /**
   * The index, text, or node of the option to select. Option nodes can be sourced via
   * `getOptions()`.
   */
  option: number | string | HTMLElement;
  /**
   * Whether or not the combobox closes on selection. Defaults to `true` for single select
   * comboboxes and `false` for multi-select comboboxes.
   */
  closesOnSelect?: boolean;
}

export class ComboBoxTester {
  private user;
  private _interactionType: UserOpts['interactionType'];
  private _combobox: HTMLElement;
  private _trigger: HTMLElement;

  constructor(opts: ComboBoxTesterOpts) {
    let {root, trigger, user, interactionType} = opts;
    this.user = user;
    this._interactionType = interactionType || 'mouse';

    // Handle case where element provided is a wrapper around the combobox. The expectation is that the user at least uses a ref/data attribute to
    // query their combobox/combobox wrapper (in the case of RSP) which they then pass to thhis
    this._combobox = root;
    let combobox = within(root).queryByRole('combobox');
    if (combobox) {
      this._combobox = combobox;
    }

    // This is for if user need to directly set the trigger button element (aka the element provided in setElement was the combobox input or the trigger is somewhere unexpected)
    if (trigger) {
      this._trigger = trigger;
    } else {
      let buttons = within(root).queryAllByRole('button', {hidden: true});

      if (buttons.length === 1) {
        trigger = buttons[0];
      } else if (buttons.length > 1) {
        trigger = buttons.find(button => button.hasAttribute('aria-haspopup'));
      }

      // For cases like https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-select-only/ where the combobox
      // is also the trigger button
      this._trigger = trigger || this._combobox;
    }
  }

  /**
   * Set the interaction type used by the combobox tester.
   */
  setInteractionType(type: UserOpts['interactionType']): void {
    this._interactionType = type;
  }

  /**
   * Opens the combobox dropdown. Defaults to using the interaction type set on the combobox tester.
   */
  async open(opts: ComboBoxOpenOpts = {}): Promise<void> {
    let {triggerBehavior = 'manual', interactionType = this._interactionType} = opts;
    let trigger = this.getTrigger();
    let combobox = this.getCombobox();
    let triggerDisabled = isDisabled(trigger) || isDisabled(combobox);

    if (interactionType === 'mouse') {
      if (triggerBehavior === 'focus') {
        await this.user.click(combobox);
      } else {
        await this.user.click(trigger);
      }
    } else if (interactionType === 'keyboard') {
      act(() => combobox.focus());
      if (triggerBehavior !== 'focus') {
        await this.user.keyboard('{ArrowDown}');
      }
    } else if (interactionType === 'touch') {
      if (triggerBehavior === 'focus') {
        await this.user.pointer({target: combobox, keys: '[TouchA]'});
      } else {
        await this.user.pointer({target: trigger, keys: '[TouchA]'});
      }
    }

    await waitFor(() => {
      if (!triggerDisabled && combobox.getAttribute('aria-controls') == null) {
        throw new Error(
          `No aria-controls found on combobox ${describeElement(combobox)} (${formatAriaAttrs(combobox, ['aria-expanded', 'aria-haspopup'])}).`
        );
      } else {
        return true;
      }
    });
    let listBoxId = combobox.getAttribute('aria-controls');
    await waitFor(() => {
      if (!triggerDisabled && (!listBoxId || document.getElementById(listBoxId) == null)) {
        throw new Error(
          `Listbox with id "${listBoxId}" (from aria-controls on ${describeElement(combobox)}) not found in document.`
        );
      } else {
        return true;
      }
    });
  }

  /**
   * Returns an option matching the specified index or text content.
   */
  findOption(opts: {indexOrText: number | string}): HTMLElement {
    let {indexOrText} = opts;

    let option: HTMLElement | null | undefined;
    let options = this.getOptions();
    let listbox = this.getListbox();

    if (typeof indexOrText === 'number') {
      option = options[indexOrText];
    } else if (typeof indexOrText === 'string' && listbox != null) {
      option = within(listbox)
        .queryByText(indexOrText)
        ?.closest('[role=option]') as HTMLElement | null;
    }

    return assertFound(option, 'option', indexOrText, options);
  }

  private async keyboardNavigateToOption(opts: {option: HTMLElement}) {
    let {option} = opts;
    let combobox = this.getCombobox();
    let options = this.getOptions();
    let targetIndex = options.findIndex(opt => opt === option || opt.contains(option));
    if (targetIndex === -1) {
      throw new Error(`Option ${describeElement(option)} is not in the combobox listbox.`);
    }

    let getCurrentIndex = () => {
      let id = combobox.getAttribute('aria-activedescendant');
      if (!id) {
        return -1;
      }
      return options.findIndex(opt => opt.id === id);
    };

    if (getCurrentIndex() === -1) {
      await this.user.keyboard('[ArrowDown]');
    }

    let currIndex = getCurrentIndex();
    if (currIndex === -1) {
      let activeDescendant = combobox.getAttribute('aria-activedescendant');
      if (!activeDescendant) {
        throw new Error(
          `No aria-activedescendant on combobox ${describeElement(combobox)} after ArrowDown.`
        );
      }
      let maxShown = 10;
      let optionIds = options
        .slice(0, maxShown)
        .map(opt => (opt.id ? `"${opt.id}"` : '<no id>'))
        .join(', ');
      let more = options.length > maxShown ? `, ... (+${options.length - maxShown} more)` : '';
      let availableSummary = options.length > 0 ? `${optionIds}${more}` : 'none';
      throw new Error(
        `aria-activedescendant="${activeDescendant}" on combobox ${describeElement(combobox)} does not match any option id (${availableSummary}).`
      );
    }

    let direction = targetIndex > currIndex ? 'down' : 'up';
    for (let i = 0; i < Math.abs(targetIndex - currIndex); i++) {
      await this.user.keyboard(`[${direction === 'down' ? 'ArrowDown' : 'ArrowUp'}]`);
    }
  }

  /**
   * Toggles the selection of the desired combobox option if possible. Defaults to using the
   * interaction type set on the combobox tester. If necessary, will open the combobox dropdown
   * beforehand. The desired option can be targeted via the option's node, the option's text, or the
   * option's index.
   */
  async toggleOptionSelection(opts: ComboBoxSelectOpts): Promise<void> {
    let {option, triggerBehavior, interactionType = this._interactionType, closesOnSelect} = opts;
    if (!this.getCombobox().getAttribute('aria-controls')) {
      await this.open({triggerBehavior});
    }

    let listbox = this.getListbox();
    if (!listbox) {
      throw new Error("Combobox's listbox not found.");
    }

    if (typeof option === 'string' || typeof option === 'number') {
      option = this.findOption({indexOrText: option});
    }

    if (!option) {
      throw new Error(`Target option "${formatTargetNode(opts.option)}" not found in the listbox.`);
    }

    if (isDisabled(option)) {
      throw new Error(`Cannot select disabled option "${formatTargetNode(opts.option)}".`);
    }

    let isMultiSelect = listbox.getAttribute('aria-multiselectable') === 'true';
    closesOnSelect = closesOnSelect ?? !isMultiSelect;

    if (interactionType === 'keyboard') {
      await this.keyboardNavigateToOption({option});
      await this.user.keyboard('[Enter]');
    } else if (interactionType === 'mouse') {
      await this.user.click(option);
    } else {
      await this.user.pointer({target: option, keys: '[TouchA]'});
    }

    if (closesOnSelect && option.getAttribute('href') == null) {
      await waitFor(() => {
        if (document.contains(listbox)) {
          throw new Error(
            'Expected listbox element to not be in the document after selecting an option'
          );
        } else {
          return true;
        }
      });
    }
  }

  /**
   * Closes the combobox dropdown.
   */
  async close(): Promise<void> {
    let listbox = this.getListbox();
    if (listbox) {
      act(() => this.getCombobox().focus());
      await this.user.keyboard('[Escape]');

      await waitFor(() => {
        if (document.contains(listbox)) {
          throw new Error('Expected listbox element to not be in the document after closing.');
        } else {
          return true;
        }
      });
    }
  }

  /**
   * Returns the combobox.
   */
  getCombobox(): HTMLElement {
    return this._combobox;
  }

  /**
   * Returns the combobox trigger button.
   */
  getTrigger(): HTMLElement {
    return this._trigger;
  }

  /**
   * Returns the combobox's listbox if present.
   */
  getListbox(): HTMLElement | null {
    let listBoxId = this.getCombobox().getAttribute('aria-controls');
    return listBoxId ? document.getElementById(listBoxId) || null : null;
  }

  /**
   * Returns the combobox's sections if present.
   */
  getSections(): HTMLElement[] {
    let listbox = this.getListbox();
    return listbox ? within(listbox).queryAllByRole('group') : [];
  }

  /**
   * Returns the combobox's options if present. Can be filtered to a subsection of the listbox if
   * provided via `element`.
   */
  getOptions(opts: {element?: HTMLElement} = {}): HTMLElement[] {
    let {element = this.getListbox()} = opts;
    let options = [];
    if (element) {
      options = within(element).queryAllByRole('option');
    }

    return options;
  }

  /**
   * Returns the currently focused option in the combobox's dropdown if any.
   */
  getFocusedOption(): HTMLElement | null {
    let focusedOptionId = this.getCombobox().getAttribute('aria-activedescendant');
    return focusedOptionId ? document.getElementById(focusedOptionId) : null;
  }
}
