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
import {describe, expect, it, vi} from 'vitest';
import React from 'react';
import {render} from 'vitest-browser-react';
import {userEvent} from 'vitest/browser';

describe('Button keyboard activation', () => {
  it.each(['button', 'submit', 'reset'] as const)(
    'should activate a %s button once per keyboard press',
    async type => {
      let onPress = vi.fn();
      let onClick = vi.fn();
      let onSubmit = vi.fn(e => e.preventDefault());
      let onReset = vi.fn();
      let {getByRole} = await render(
        <form onSubmit={onSubmit} onReset={onReset}>
          <Button type={type} onPress={onPress} onClick={onClick} autoFocus>
            Activate
          </Button>
        </form>
      );
      let button = getByRole('button');
      await expect.element(button).toHaveFocus();

      for (let [index, key] of [' ', ' ', '{Enter}'].entries()) {
        await userEvent.keyboard(key);
        expect(onPress).toHaveBeenCalledTimes(index + 1);
        expect(onClick).toHaveBeenCalledTimes(index + 1);
        expect(onPress).toHaveBeenLastCalledWith(
          expect.objectContaining({pointerType: 'keyboard'})
        );
        expect(onSubmit).toHaveBeenCalledTimes(type === 'submit' ? index + 1 : 0);
        expect(onReset).toHaveBeenCalledTimes(type === 'reset' ? index + 1 : 0);
      }

      await userEvent.click(button);
      expect(onPress).toHaveBeenCalledTimes(4);
      expect(onClick).toHaveBeenCalledTimes(4);
      (button.element() as HTMLButtonElement).click();
      expect(onPress).toHaveBeenCalledTimes(5);
      expect(onClick).toHaveBeenCalledTimes(5);
    }
  );

  it.each([false, true])(
    'calls onClick before Enter can submit the form (preventDefault=%s)',
    async preventDefault => {
      let onSubmit = vi.fn(e => e.preventDefault());
      let onClick = vi.fn(e => {
        if (preventDefault) {
          e.preventDefault();
        }
      });
      let onPress = vi.fn();
      let {getByRole} = await render(
        <form onSubmit={onSubmit}>
          <Button type="submit" autoFocus onPress={onPress} onClick={onClick}>
            Submit
          </Button>
        </form>
      );

      await expect.element(getByRole('button')).toHaveFocus();
      await userEvent.keyboard('{Enter}');

      expect(onClick).toHaveBeenCalledTimes(1);
      expect(onPress).toHaveBeenCalledTimes(1);
      // Enter submits on key down, so onPress (key up) comes last.
      expect(onClick).toHaveBeenCalledBefore(onPress);
      if (preventDefault) {
        expect(onSubmit).not.toHaveBeenCalled();
      } else {
        expect(onSubmit).toHaveBeenCalledTimes(1);
        expect(onClick).toHaveBeenCalledBefore(onSubmit);
        expect(onSubmit).toHaveBeenCalledBefore(onPress);
      }
    }
  );

  it('does not submit on repeated Enter when onClick cancels the press', async () => {
    let onSubmit = vi.fn(e => e.preventDefault());
    let onClick = vi.fn(e => e.preventDefault());
    let onPress = vi.fn();
    let {getByRole} = await render(
      <form onSubmit={onSubmit}>
        <Button type="submit" autoFocus onClick={onClick} onPress={onPress}>
          Submit
        </Button>
      </form>
    );
    let button = getByRole('button');
    let repeatedKeyDowns = 0;
    (button.element() as HTMLButtonElement).addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.repeat) {
        repeatedKeyDowns++;
      }
    });

    await expect.element(button).toHaveFocus();
    // Hold Enter for three key downs. Each repeat fires another native click, which must
    // stay canceled without calling onClick again.
    await userEvent.keyboard('{Enter>3/}');

    // Without auto-repeat key downs this test would pass without exercising the repeat path.
    expect(repeatedKeyDowns).toBe(2);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledBefore(onPress);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('should allow virtual activation after a canceled native keyboard click', async () => {
    let onPress = vi.fn();
    let onClick = vi.fn();
    let onSubmit = vi.fn(e => e.preventDefault());
    let {getByRole} = await render(
      <form onSubmit={onSubmit} onKeyUp={e => e.preventDefault()}>
        <Button type="submit" onPress={onPress} onClick={onClick} autoFocus>
          Activate
        </Button>
      </form>
    );
    let button = getByRole('button').element() as HTMLButtonElement;
    await expect.element(getByRole('button')).toHaveFocus();
    await userEvent.keyboard(' ');
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();

    button.click();
    expect(onPress).toHaveBeenCalledTimes(2);
    expect(onClick).toHaveBeenCalledTimes(2);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('should allow virtual activation after a key press that moved focus to a native element', async () => {
    let onPress = vi.fn();
    let onClick = vi.fn();
    let linkRef = React.createRef<HTMLAnchorElement>();
    let {getByRole} = await render(
      <form onSubmit={e => e.preventDefault()}>
        <Button
          type="submit"
          onPressStart={e => {
            if (e.pointerType === 'keyboard') {
              // oxlint-disable-next-line rsp-rules/act-events-test
              linkRef.current!.focus();
            }
          }}
          onPress={onPress}
          onClick={onClick}
          autoFocus>
          Activate
        </Button>
        <a href="https://example.com" ref={linkRef}>
          Link
        </a>
        <input aria-label="Implicit submission" />
      </form>
    );
    await expect.element(getByRole('button')).toHaveFocus();

    // Space key down starts the press and moves focus, so key up lands on the link. The link
    // doesn't prevent the key up's default, but it never fires a click either.
    await userEvent.keyboard(' ');
    await expect.element(getByRole('link')).toHaveFocus();
    expect(onPress).not.toHaveBeenCalled();

    // Implicit submission dispatches a trusted click with no pointerType, like a screen reader.
    // Unlike label clicks, it does not inherit the pointerType of a preceding mouse click.
    await userEvent.click(getByRole('textbox'));
    await userEvent.keyboard('{Enter}');
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenLastCalledWith(expect.objectContaining({pointerType: 'virtual'}));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenLastCalledWith(
      expect.objectContaining({
        nativeEvent: expect.objectContaining({isTrusted: true, detail: 0, pointerType: ''})
      })
    );
  });
});
