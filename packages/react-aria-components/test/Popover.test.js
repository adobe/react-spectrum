/*
 * Copyright 2022 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {act, fireEvent, pointerMap, render} from '@react-spectrum/test-utils-internal';
import {Button} from '../src/Button';
import {Dialog, DialogTrigger} from '../src/Dialog';
import {ListBox, ListBoxItem} from '../src/ListBox';
import {Menu, MenuItem, MenuTrigger} from '../src/Menu';
import {OverlayArrow} from '../src/OverlayArrow';
import {Popover} from '../src/Popover';
import {Pressable} from 'react-aria/Pressable';
import React, {useRef} from 'react';
import {Select, SelectValue} from '../src/Select';
import {UNSAFE_PortalProvider} from 'react-aria/PortalProvider';
import userEvent from '@testing-library/user-event';

let TestPopover = props => (
  <DialogTrigger>
    <Button />
    <Popover {...props}>
      <OverlayArrow>
        <svg width={12} height={12}>
          <path d="M0 0,L6 6,L12 0" />
        </svg>
      </OverlayArrow>
      <Dialog>Popover</Dialog>
    </Popover>
  </DialogTrigger>
);

describe('Popover', () => {
  let user;
  beforeAll(() => {
    user = userEvent.setup({delay: null, pointerMap});
    jest.useFakeTimers();
  });
  afterEach(() => {
    act(() => jest.runAllTimers());
  });

  it('works with a dialog', async () => {
    let {getByRole, queryByRole} = render(<TestPopover />);

    let button = getByRole('button');
    expect(queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(button);

    let dialog = getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(dialog.closest('.react-aria-Popover')).toHaveAttribute('data-trigger', 'DialogTrigger');

    expect(button).toHaveAttribute('aria-controls');
    expect(dialog).toHaveAttribute('id', button.getAttribute('aria-controls'));

    await user.click(document.body);

    expect(dialog).not.toBeInTheDocument();
  });

  it('applies overlay id to standalone popover', async () => {
    let {getByRole} = render(
      <DialogTrigger>
        <Button />
        <Popover aria-label="Popover">Popover content</Popover>
      </DialogTrigger>
    );

    let button = getByRole('button');
    await user.click(button);

    let dialog = getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(button).toHaveAttribute('aria-controls');
    expect(dialog).toHaveAttribute('id', button.getAttribute('aria-controls'));
  });

  it('prefers aria-label over the trigger label on a standalone popover', async () => {
    let {getByRole} = render(
      <DialogTrigger>
        <Button>Open products menu</Button>
        <Popover aria-label="Products menu">Popover content</Popover>
      </DialogTrigger>
    );

    await user.click(getByRole('button'));

    let dialog = getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-label', 'Products menu');
    expect(dialog).not.toHaveAttribute('aria-labelledby');
    expect(dialog).toHaveAccessibleName('Products menu');
  });

  it('labels a standalone popover by its trigger when no aria-label is provided', async () => {
    let {getByRole} = render(
      <DialogTrigger>
        <Button>Open products menu</Button>
        <Popover>Popover content</Popover>
      </DialogTrigger>
    );

    await user.click(getByRole('button'));

    expect(getByRole('dialog')).toHaveAccessibleName('Open products menu');
  });

  it('should handle focus', async () => {
    let {getByRole} = render(<TestPopover />);

    let button = getByRole('button');

    await user.tab();
    expect(button).toHaveFocus();

    await user.click(button);

    let dialog = getByRole('dialog');
    expect(dialog).toHaveFocus();

    await user.click(document.body);
    act(() => jest.runAllTimers());

    expect(button).toHaveFocus();
  });

  it('should support render props', async () => {
    let {getByRole} = render(
      <DialogTrigger>
        <Button />
        <Popover placement="bottom start">
          {({placement}) => <Dialog>Popover at {placement}</Dialog>}
        </Popover>
      </DialogTrigger>
    );

    let button = getByRole('button');

    await user.click(button);

    let dialog = getByRole('dialog');
    expect(dialog).toHaveTextContent('Popover at bottom');
  });

  it('should support custom render function', async () => {
    let {getByRole} = render(
      <TestPopover render={props => <div {...props} data-custom="true" />} />
    );
    let button = getByRole('button');
    await user.click(button);
    let dialog = getByRole('dialog').parentElement;
    expect(dialog).toHaveAttribute('data-custom', 'true');
  });

  it('should support being used standalone', () => {
    let triggerRef = React.createRef();
    let onOpenChange = jest.fn();
    let {getByRole} = render(
      <>
        <span ref={triggerRef}>Trigger</span>
        <Popover isOpen triggerRef={triggerRef} onOpenChange={onOpenChange}>
          <Dialog aria-label="Popover">A popover</Dialog>
        </Popover>
      </>
    );

    let dialog = getByRole('dialog');
    expect(dialog).toHaveTextContent('A popover');

    // userEvent seems to trigger a double close event
    fireEvent.mouseDown(document.body, {button: 0});
    fireEvent.mouseUp(document.body, {button: 0});
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('should not leak PopoverContext to nested popovers', () => {
    function NestedPopover() {
      let triggerRef = useRef(null);
      return (
        <>
          <button ref={triggerRef}>anchor</button>
          <Popover triggerRef={triggerRef} isOpen isNonModal data-testid="nested">
            {({trigger}) => `nested trigger=${String(trigger)}`}
          </Popover>
        </>
      );
    }

    let {getByTestId} = render(
      <Select aria-label="Select" defaultOpen>
        <Button>
          <SelectValue />
        </Button>
        <Popover data-testid="outer">
          <ListBox>
            <ListBoxItem id="a">a</ListBoxItem>
          </ListBox>
          <NestedPopover />
        </Popover>
      </Select>
    );

    expect(getByTestId('outer')).toHaveAttribute('data-trigger', 'Select');
    let nested = getByTestId('nested');
    expect(nested).toHaveTextContent('nested trigger=null');
    expect(nested).not.toHaveAttribute('data-trigger');
    expect(nested).not.toHaveAttribute('aria-labelledby');
  });

  it('isOpen and defaultOpen should override state from context', () => {
    let onOpenChange = jest.fn();
    let {getByRole} = render(
      <>
        <DialogTrigger>
          <Button />
          <Popover isOpen onOpenChange={onOpenChange}>
            <Dialog>A popover</Dialog>
          </Popover>
        </DialogTrigger>
      </>
    );

    let dialog = getByRole('dialog');
    expect(dialog).toHaveTextContent('A popover');

    // userEvent seems to trigger a double close event
    fireEvent.mouseDown(document.body, {button: 0});
    fireEvent.mouseUp(document.body, {button: 0});
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('supports isEntering and isExiting props', async () => {
    let {getByRole, rerender} = render(<TestPopover isEntering />);

    let button = getByRole('button');
    await user.click(button);

    let popover = getByRole('dialog').closest('.react-aria-Popover');
    expect(popover).toHaveAttribute('data-entering');

    rerender(<TestPopover />);
    expect(popover).not.toHaveAttribute('data-entering');

    rerender(<TestPopover isExiting />);
    await user.click(button);

    expect(popover).toBeInTheDocument();
    expect(popover).toHaveAttribute('data-exiting');

    rerender(<TestPopover />);
    expect(popover).not.toBeInTheDocument();
  });

  it('supports overriding styles', async () => {
    let {getByRole, getByTestId} = render(
      <DialogTrigger>
        <Button />
        <Popover style={{zIndex: 5}}>
          <OverlayArrow style={{top: 5}} data-testid="arrow">
            <svg width={12} height={12}>
              <path d="M0 0,L6 6,L12 0" />
            </svg>
          </OverlayArrow>
          <Dialog>Popover</Dialog>
        </Popover>
      </DialogTrigger>
    );

    let button = getByRole('button');
    await user.click(button);

    let popover = getByRole('dialog').closest('.react-aria-Popover');
    expect(popover).toHaveAttribute('style', expect.stringContaining('z-index: 5'));
    let arrow = getByTestId('arrow');
    expect(arrow).toHaveAttribute('style', expect.stringContaining('top: 5px'));
  });

  describe('portalProvider', () => {
    function InfoPopover() {
      return (
        <DialogTrigger>
          <Button />
          <Popover>
            <OverlayArrow>
              <svg width={12} height={12}>
                <path d="M0 0,L6 6,L12 0" />
              </svg>
            </OverlayArrow>
            <Dialog>Popover</Dialog>
          </Popover>
        </DialogTrigger>
      );
    }
    function App() {
      let container = useRef(null);
      return (
        <>
          <UNSAFE_PortalProvider getContainer={() => container.current}>
            <InfoPopover container={container} />
          </UNSAFE_PortalProvider>
          <div ref={container} data-testid="custom-container" />
        </>
      );
    }
    it('should render the dialog in the portal container set by the PortalProvider', async () => {
      let {getByRole, getByTestId} = render(<App />);

      let button = getByRole('button');
      await user.click(button);

      expect(getByRole('dialog').closest('[data-testid="custom-container"]')).toBe(
        getByTestId('custom-container')
      );
    });
  });

  // TODO: delete this test when we get rid of the deprecated prop
  describe('portalContainer', () => {
    function InfoPopover(props) {
      return (
        <DialogTrigger>
          <Button />
          <Popover UNSTABLE_portalContainer={props.container}>
            <OverlayArrow>
              <svg width={12} height={12}>
                <path d="M0 0,L6 6,L12 0" />
              </svg>
            </OverlayArrow>
            <Dialog>Popover</Dialog>
          </Popover>
        </DialogTrigger>
      );
    }
    function App() {
      let [container, setContainer] = React.useState();
      return (
        <>
          <InfoPopover container={container} />
          <div ref={setContainer} data-testid="custom-container" />
        </>
      );
    }
    it('should render the dialog in the portal container', async () => {
      let {getByRole, getByTestId} = render(<App />);

      let button = getByRole('button');
      await user.click(button);

      expect(getByRole('dialog').closest('[data-testid="custom-container"]')).toBe(
        getByTestId('custom-container')
      );
    });
  });

  it('should support custom Pressable trigger', async () => {
    let {getByRole} = render(
      <DialogTrigger>
        <Pressable>
          <span role="button">Trigger</span>
        </Pressable>
        <Popover>
          <Dialog>Popover</Dialog>
        </Popover>
      </DialogTrigger>
    );

    let button = getByRole('button');

    await user.click(button);

    let dialog = getByRole('dialog');
    expect(dialog).toBeInTheDocument();
  });

  // A restoreFocus function can return false, so a non-modal popover using one
  // should not affect other overlays any differently than restoreFocus={false}.
  describe('non-modal popover with a restoreFocus function', () => {
    // No Dialog inside, otherwise the popover would contain focus.
    function HelpPopover({restoreFocus}) {
      return (
        <DialogTrigger>
          <Button>Help</Button>
          <Popover isNonModal restoreFocus={restoreFocus}>
            <Button>Learn more</Button>
          </Popover>
        </DialogTrigger>
      );
    }

    // Focuses inside the Help popover, then moves focus to the body without closing it.
    async function interactWithHelpThenClickAway(getByRole, getByText) {
      await user.click(getByRole('button', {name: 'Help'}));
      act(() => jest.runAllTimers());
      await user.click(getByRole('button', {name: 'Learn more'}));
      await user.click(getByText('Page content'));
      expect(document.activeElement).toBe(document.body);
      expect(getByRole('button', {name: 'Learn more'})).toBeInTheDocument();
    }

    it.each([
      ['false', false],
      ['a function returning false', () => false]
    ])(
      'does not become the default restore target of an unrelated menu (restoreFocus=%s)',
      async (_, restoreFocus) => {
        function Test() {
          let [rows, setRows] = React.useState(['Alpha', 'Beta']);
          let listRef = useRef(null);
          return (
            <>
              <p>Page content</p>
              <HelpPopover restoreFocus={restoreFocus} />
              <div role="group" aria-label="Rows" tabIndex={-1} ref={listRef}>
                {rows.map(row => (
                  <div key={row}>
                    {row}
                    <MenuTrigger>
                      <Button aria-label={`Actions for ${row}`}>⋯</Button>
                      <Popover restoreFocus={({defaultTarget}) => defaultTarget ?? listRef.current}>
                        <Menu onAction={() => setRows(rows => rows.filter(r => r !== row))}>
                          <MenuItem>Delete</MenuItem>
                        </Menu>
                      </Popover>
                    </MenuTrigger>
                  </div>
                ))}
              </div>
            </>
          );
        }

        let {getByRole, getByText, queryByText} = render(<Test />);
        await interactWithHelpThenClickAway(getByRole, getByText);

        await user.tab();
        expect(document.activeElement).toBe(getByRole('button', {name: 'Help'}));
        await user.tab();
        expect(document.activeElement).toBe(getByRole('button', {name: 'Actions for Alpha'}));
        await user.keyboard('{Enter}');
        act(() => jest.runAllTimers());
        expect(document.activeElement).toBe(getByRole('menuitem', {name: 'Delete'}));
        await user.keyboard('{Enter}');
        act(() => jest.runAllTimers());

        // The menu trigger was removed, so the menu has no default target and
        // falls back to the list rather than the Help popover's trigger.
        expect(queryByText('Alpha')).toBeNull();
        expect(document.activeElement).toBe(getByRole('group', {name: 'Rows'}));
      }
    );

    it.each([
      ['false', false],
      ['a function returning false', () => false]
    ])(
      'does not prevent tabbing out of another non-modal popover (restoreFocus=%s)',
      async (_, restoreFocus) => {
        let {getByRole, getByText, queryByRole} = render(
          <>
            <p>Page content</p>
            <DialogTrigger>
              <Button>Filters</Button>
              <Popover isNonModal>
                <Button>Apply filters</Button>
              </Popover>
            </DialogTrigger>
            <Button>After filters</Button>
            <HelpPopover restoreFocus={restoreFocus} />
            <Button>Save</Button>
          </>
        );

        await user.click(getByRole('button', {name: 'Filters'}));
        act(() => jest.runAllTimers());
        await interactWithHelpThenClickAway(getByRole, getByText);
        await user.click(getByRole('button', {name: 'Save'}));
        await user.click(getByRole('button', {name: 'Apply filters'}));

        // Tabbing out of the portaled Filters popover should continue after its trigger
        // and close it, rather than moving into the Help popover.
        await user.tab();
        act(() => jest.runAllTimers());
        expect(document.activeElement).toBe(getByRole('button', {name: 'After filters'}));
        expect(queryByRole('button', {name: 'Apply filters'})).toBeNull();
      }
    );
  });
});
