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
import {Form} from '../src/Form';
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

describe('Button pending form submission', () => {
  function PendingForm({
    onSubmit,
    onDraft,
    draftBefore = false,
    draftAfter = false,
    fields = 1,
    wrapper = 'form'
  }: {
    onSubmit: (e: React.SubmitEvent<HTMLFormElement>) => void;
    onDraft?: () => void;
    draftBefore?: boolean;
    draftAfter?: boolean;
    fields?: number;
    wrapper?: 'form' | 'Form';
  }) {
    let [isPending, setPending] = React.useState(false);
    let Wrapper: any = wrapper === 'Form' ? Form : 'form';
    return (
      <Wrapper
        onSubmit={(e: React.SubmitEvent<HTMLFormElement>) => {
          onSubmit(e);
          let submitter = (e.nativeEvent as SubmitEvent).submitter;
          if (!submitter || submitter.textContent === 'Send') {
            setPending(true);
          }
        }}>
        <input aria-label="Name" />
        {fields > 1 && <input aria-label="City" />}
        {draftBefore && (
          <Button type="submit" onPress={onDraft}>
            Save draft
          </Button>
        )}
        <Button type="submit" isPending={isPending}>
          Send
        </Button>
        {draftAfter && (
          <Button type="submit" onPress={onDraft}>
            Save draft
          </Button>
        )}
      </Wrapper>
    );
  }

  it.each([
    {name: 'a form with one text field', fields: 1},
    {name: 'a form with two text fields', fields: 2},
    {name: 'another submit button after the pending button', draftAfter: true}
  ])(
    'should not submit on Enter in a field while the submit button is pending: $name',
    async ({fields, draftAfter}) => {
      let onSubmit = vi.fn(e => e.preventDefault());
      let onDraft = vi.fn();
      let {getByRole} = await render(
        <PendingForm
          onSubmit={onSubmit}
          onDraft={onDraft}
          fields={fields}
          draftAfter={draftAfter}
        />
      );
      await userEvent.click(getByRole('button', {name: 'Send'}));
      expect(onSubmit).toHaveBeenCalledTimes(1);
      await expect.element(getByRole('button', {name: 'Send'})).toHaveAttribute('data-pending');

      await userEvent.click(getByRole('textbox', {name: 'Name'}));
      await userEvent.keyboard('{Enter}');
      expect(onSubmit).toHaveBeenCalledTimes(1);
      expect(onDraft).not.toHaveBeenCalled();

      // Clicking the pending button itself still submits nothing.
      await userEvent.click(getByRole('button', {name: 'Send'}), {force: true});
      expect(onSubmit).toHaveBeenCalledTimes(1);
    }
  );

  it('should not submit on Enter in a field while the submit button is pending inside RAC Form', async () => {
    let onSubmit = vi.fn(e => e.preventDefault());
    let onDraft = vi.fn();
    let {getByRole} = await render(
      <PendingForm onSubmit={onSubmit} onDraft={onDraft} draftAfter wrapper="Form" />
    );
    await userEvent.click(getByRole('button', {name: 'Send'}));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await userEvent.click(getByRole('textbox', {name: 'Name'}));
    await userEvent.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onDraft).not.toHaveBeenCalled();
  });

  it('should still allow another submit button to be activated directly while a submit button is pending', async () => {
    let onSubmit = vi.fn(e => e.preventDefault());
    let onDraft = vi.fn();
    let {getByRole} = await render(
      <PendingForm onSubmit={onSubmit} onDraft={onDraft} draftBefore />
    );
    await userEvent.click(getByRole('button', {name: 'Send'}));
    expect(onSubmit).toHaveBeenCalledTimes(1);

    let draft = getByRole('button', {name: 'Save draft'});
    await userEvent.click(draft);
    expect(onDraft).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledTimes(2);

    await expect.element(draft).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(onDraft).toHaveBeenCalledTimes(2);
    expect(onSubmit).toHaveBeenCalledTimes(3);
  });

  it('should let Enter in a field activate another submit button before the pending button', async () => {
    // The other submit button comes first, so it is the form's default button.
    // Submitting through it while this button is pending is left to the app.
    let onSubmit = vi.fn(e => e.preventDefault());
    let onDraft = vi.fn();
    let {getByRole} = await render(
      <PendingForm onSubmit={onSubmit} onDraft={onDraft} draftBefore />
    );
    await userEvent.click(getByRole('button', {name: 'Send'}));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await expect.element(getByRole('button', {name: 'Send'})).toHaveAttribute('data-pending');

    await userEvent.click(getByRole('textbox', {name: 'Name'}));
    await userEvent.keyboard('{Enter}');
    expect(onDraft).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });
});
