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

import {act, render, waitFor} from '@react-spectrum/test-utils-internal';
import {I18nProvider} from 'react-aria/I18nProvider';
import {installRangePolyfill} from './utils/promptFieldTestUtils';
import {
  PromptField,
  PromptFieldSubmitButton,
  PromptFieldToolbar,
  PromptFieldValue,
  PromptFieldVoiceButton,
  PromptTokenField
} from '../src/PromptField';
import type {
  PromptFieldVoiceButtonProps,
  SpeechRecognizer,
  SpeechRecognizerOptions
} from '@react-spectrum/ai';
import React, {useEffect, useState} from 'react';
import {renderToString} from 'react-dom/server.node';
import userEvent from '@testing-library/user-event';

// Suite requires React 19 (matches the rest of the PromptField suite).
const describeOrSkip = parseInt(React.version, 10) < 19 ? describe.skip : describe;

/**
 * Minimal fake of the Web Speech API's SpeechRecognition, matching the shape declared in
 * ../src/speech-recognition.d.ts. `start`/`stop` are synchronous no-ops here — tests
 * manually invoke the `on*` handlers to control the timing that matters (in particular,
 * the async gap between `stop()` being requested and the browser's `onend` actually firing).
 */
class MockSpeechRecognition extends EventTarget implements SpeechRecognition {
  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onaudiostart = null;
  onsoundstart = null;
  onspeechstart = null;
  onspeechend = null;
  onsoundend = null;
  onaudioend = null;
  onresult: SpeechRecognition['onresult'] = null;
  onnomatch = null;
  onerror: SpeechRecognition['onerror'] = null;
  onstart: SpeechRecognition['onstart'] = null;
  onend: SpeechRecognition['onend'] = null;

  start = jest.fn(() => {
    this.onstart?.call(this, new Event('start'));
  });
  stop = jest.fn();
  abort = jest.fn();
}

let instances: MockSpeechRecognition[] = [];

function makeResultEvent(
  text: string,
  isFinal = true,
  previous: SpeechRecognitionResult[] = []
): SpeechRecognitionEvent {
  let result = Object.assign([{transcript: text}], {isFinal});
  return {
    resultIndex: previous.length,
    results: [...previous, result]
  } as unknown as SpeechRecognitionEvent;
}

function mockRecognizer(options: SpeechRecognizerOptions) {
  return {
    start: jest.fn(options.onStart),
    stop: jest.fn(),
    abort: jest.fn(),
    ...options
  } satisfies SpeechRecognizer & SpeechRecognizerOptions;
}

interface Harness {
  user: ReturnType<typeof userEvent.setup>;
  micButton: () => HTMLElement;
  getText: () => string;
  getInput: () => Element | null;
  setText: (text: string) => void;
  /** Async act(): disabling the focused mic button synthesizes a blur as a microtask, so flush it. */
  setDisabled: (v: boolean) => Promise<void>;
  /** Raw setter — compose with a manual on* handler inside a single act() to land in one commit. */
  rawSetDisabled: (v: boolean) => void;
}

function renderVoiceHarness(props: PromptFieldVoiceButtonProps = {}): Harness {
  let user = userEvent.setup({delay: null});
  let valueRef = {current: new PromptFieldValue([])};
  let setDisabled: (v: boolean) => void;
  let setDraft: (value: PromptFieldValue) => void;

  function Inner() {
    let [value, setValue] = useState<PromptFieldValue>(new PromptFieldValue([]));
    let [isDisabled, setIsDisabled] = useState(false);
    useEffect(() => {
      valueRef.current = value;
    }, [value]);
    useEffect(() => {
      setDisabled = setIsDisabled;
      setDraft = setValue;
    }, [setIsDisabled, setValue]);

    return (
      <PromptField value={value} onChange={setValue}>
        <PromptTokenField />
        <PromptFieldToolbar>
          <PromptFieldVoiceButton {...props} isDisabled={isDisabled} />
        </PromptFieldToolbar>
      </PromptField>
    );
  }

  let tree = render(<Inner />);
  return {
    user,
    micButton: () => tree.getByRole('button', {name: /recording|transcription/i}),
    getText: () => valueRef.current.toString(),
    getInput: () => tree.container.querySelector('[contenteditable]'),
    setText: text => act(() => setDraft(new PromptFieldValue([{type: 'text', text}]))),
    setDisabled: v =>
      act(async () => {
        setDisabled(v);
        await Promise.resolve();
      }),
    rawSetDisabled: v => setDisabled(v)
  };
}

async function startListening(harness: {
  user: Harness['user'];
  micButton: () => HTMLElement;
}): Promise<MockSpeechRecognition> {
  await harness.user.click(harness.micButton());
  // start() resolves the requestMicrophone() promise chain before creating the recognizer.
  await waitFor(() => expect(instances.length).toBeGreaterThan(0));
  return instances[instances.length - 1];
}

interface SubmitHarness {
  user: ReturnType<typeof userEvent.setup>;
  onSubmit: jest.Mock;
  micButton: () => HTMLElement;
  submitButton: () => HTMLElement;
  getText: () => string;
  lastSubmitted: () => string | undefined;
}

/**
 * Harness for the submit path: an uncontrolled PromptField (tracks its value via onChange) with a
 * voice button, a submit button, and an onSubmit spy. Deliberately does NOT wire isDisabled, so it
 * exercises the "consumer that never disables the field on submit" case.
 */
function renderSubmitHarness(props: PromptFieldVoiceButtonProps = {}): SubmitHarness {
  let user = userEvent.setup({delay: null});
  let onSubmit = jest.fn();
  let valueRef = {current: new PromptFieldValue([])};

  function Inner() {
    return (
      <PromptField
        onChange={v => {
          valueRef.current = v as PromptFieldValue;
        }}
        onSubmit={onSubmit}>
        <PromptTokenField />
        <PromptFieldToolbar>
          <PromptFieldVoiceButton {...props} />
          <PromptFieldSubmitButton />
        </PromptFieldToolbar>
      </PromptField>
    );
  }

  let tree = render(<Inner />);
  return {
    user,
    onSubmit,
    micButton: () => tree.getByRole('button', {name: /recording|transcription/i}),
    submitButton: () => tree.getByRole('button', {name: /submit/i}),
    getText: () => valueRef.current.toString(),
    lastSubmitted: () => {
      let call = onSubmit.mock.calls.at(-1);
      return call ? (call[0] as PromptFieldValue).toString() : undefined;
    }
  };
}

describeOrSkip('PromptFieldVoiceButton', () => {
  let restore: (() => void)[] = [];
  function mockProperty(target: object, key: string, value: unknown) {
    let original = Object.getOwnPropertyDescriptor(target, key);
    Object.defineProperty(target, key, {value, configurable: true});
    restore.push(() => {
      if (original) {
        Object.defineProperty(target, key, original);
      } else {
        Reflect.deleteProperty(target, key);
      }
    });
  }

  beforeAll(() => {
    installRangePolyfill();
  });

  beforeEach(() => {
    instances = [];
    mockProperty(window, 'isSecureContext', true);
    mockProperty(
      window,
      'SpeechRecognition',
      class extends MockSpeechRecognition {
        constructor() {
          super();
          instances.push(this);
        }
      }
    );
  });

  afterEach(() => {
    restore.reverse().forEach(reset => reset());
    restore = [];
  });

  it.each(['custom', 'native', 'unsupported'])(
    'hydrates a %s voice button without starting it',
    async mode => {
      let {hydrateRoot} = await import('react-dom/client');
      let factory = jest.fn(mockRecognizer);
      let element = (
        <div>
          <PromptFieldVoiceButton
            createSpeechRecognizer={mode === 'custom' ? factory : undefined}
          />
        </div>
      );
      let container = document.createElement('div');
      let onRecoverableError = jest.fn();
      mockProperty(window, 'isSecureContext', false);
      container.innerHTML = renderToString(element);
      expect(!!container.querySelector('button')).toBe(mode === 'custom');
      mockProperty(window, 'isSecureContext', mode !== 'unsupported');
      let root: ReturnType<typeof hydrateRoot> | undefined;
      try {
        await act(async () => {
          root = hydrateRoot(container, element, {onRecoverableError});
        });
        expect(onRecoverableError).not.toHaveBeenCalled();
        expect(!!container.querySelector('button')).toBe(mode !== 'unsupported');
        expect(instances).toHaveLength(0);
        expect(factory).not.toHaveBeenCalled();
      } finally {
        act(() => root?.unmount());
      }
    }
  );

  describe('Web Speech', () => {
    it.each([
      ['recognition is unavailable', window, 'SpeechRecognition', undefined],
      ['the context is insecure', window, 'isSecureContext', false],
      ['the browser is unsupported', navigator, 'userAgentData', {brands: [{brand: 'Chromium'}]}]
    ] as const)('hides the button when %s', (_, target, key, value) => {
      mockProperty(target, key, value);
      let {queryByRole} = render(<PromptFieldVoiceButton />);
      expect(queryByRole('button')).toBeNull();
    });

    it('releases the permission stream and uses the WebKit recognizer for live dictation', async () => {
      let stop = jest.fn();
      let getUserMedia = jest.fn().mockResolvedValue({getTracks: () => [{stop}]});
      mockProperty(navigator, 'mediaDevices', {getUserMedia});
      mockProperty(window, 'webkitSpeechRecognition', window.SpeechRecognition);
      mockProperty(window, 'SpeechRecognition', undefined);
      let harness = renderVoiceHarness({lang: 'fr-FR'});
      let recognizer = await startListening(harness);
      expect(getUserMedia).toHaveBeenCalledWith({audio: true});
      expect(stop).toHaveBeenCalledTimes(1);
      expect(recognizer).toMatchObject({lang: 'fr-FR', continuous: true, interimResults: true});
      act(() => recognizer.onresult?.call(recognizer, makeResultEvent('bon', false)));
      expect(harness.getText()).toBe('bon');
      act(() => recognizer.onresult?.call(recognizer, makeResultEvent('bonjour')));
      expect(harness.getText()).toBe('bonjour');
    });

    it('protects an external draft replacement from live and final Web Speech results', async () => {
      let harness = renderVoiceHarness();
      harness.setText('before');
      let recognizer = await startListening(harness);
      act(() => recognizer.onresult?.call(recognizer, makeResultEvent('first', false)));
      expect(harness.getText()).toBe('firstbefore');
      harness.setText('new draft');
      act(() => recognizer.onresult?.call(recognizer, makeResultEvent('next', false)));
      expect(harness.getText()).toBe('new draft');
      await harness.user.click(harness.micButton());
      act(() => {
        recognizer.onresult?.call(recognizer, makeResultEvent('later'));
        recognizer.onend?.call(recognizer, new Event('end'));
      });
      expect(harness.getText()).toBe('new draft');
    });

    it('retains unchanged Web Speech interim words without repeating previous finals', async () => {
      let harness = renderVoiceHarness();
      let recognizer = await startListening(harness);
      let final = makeResultEvent('Say ');
      let interim = makeResultEvent('hello ', false, [final.results[0]]);
      let next = makeResultEvent('there', false, [final.results[0], interim.results[1]]);
      for (let event of [final, interim, next]) {
        act(() => recognizer.onresult?.call(recognizer, event));
      }
      expect(harness.getText()).toBe('Say hello there');
    });

    it.each(['toggle', 'draft replacement'])(
      'releases a late permission grant after %s cancels startup',
      async action => {
        let grant = Promise.withResolvers<{getTracks(): {stop(): void}[]}>();
        let stop = jest.fn();
        mockProperty(navigator, 'mediaDevices', {getUserMedia: () => grant.promise});
        let harness = renderVoiceHarness();
        await harness.user.click(harness.micButton());
        if (action === 'toggle') {
          await harness.user.click(harness.micButton());
        } else {
          harness.setText('new draft');
        }
        await act(async () => grant.resolve({getTracks: () => [{stop}]}));
        expect(stop).toHaveBeenCalledTimes(1);
        expect(instances).toHaveLength(0);
      }
    );

    it('delivers the last Web Speech result before notifying the consumer that recording ended', async () => {
      let onStop = jest.fn();
      let harness = renderSubmitHarness({
        onToggle: listening => {
          if (!listening) {
            onStop(harness.getText());
          }
        }
      });
      let recognizer = await startListening(harness);
      act(() => {
        recognizer.onresult?.call(recognizer, makeResultEvent('finished'));
        recognizer.onend?.call(recognizer, new Event('end'));
      });
      expect(onStop).toHaveBeenCalledWith('finished');
    });

    it('reports microphone denial without starting recognition', async () => {
      let onError = jest.fn();
      let getUserMedia = jest.fn().mockRejectedValue(new DOMException('', 'NotAllowedError'));
      mockProperty(navigator, 'mediaDevices', {getUserMedia});
      let harness = renderVoiceHarness({onError});
      await harness.user.click(harness.micButton());
      await waitFor(() => expect(onError).toHaveBeenCalledWith('not-allowed'));
      expect(instances).toHaveLength(0);
    });
  });

  describe('custom recognition', () => {
    let sessions: ReturnType<typeof mockRecognizer>[];
    let createSpeechRecognizer = (options: SpeechRecognizerOptions) => {
      let recognizer = mockRecognizer(options);
      sessions.push(recognizer);
      return recognizer;
    };

    beforeEach(() => {
      sessions = [];
    });

    function DictationField({
      onToggle,
      ...props
    }: Pick<React.ComponentProps<typeof PromptField>, 'defaultValue' | 'value' | 'onChange'> &
      Pick<PromptFieldVoiceButtonProps, 'onToggle'>) {
      return (
        <PromptField {...props}>
          <PromptTokenField />
          <PromptFieldVoiceButton
            createSpeechRecognizer={createSpeechRecognizer}
            onToggle={onToggle}
          />
        </PromptField>
      );
    }

    it.each(['available', 'unavailable'])(
      'uses the supplied engine without native microphone preflight when Web Speech is %s',
      async availability => {
        let getUserMedia = jest.fn().mockResolvedValue({getTracks: () => []});
        mockProperty(navigator, 'mediaDevices', {getUserMedia});
        if (availability === 'unavailable') {
          mockProperty(window, 'SpeechRecognition', undefined);
          mockProperty(window, 'isSecureContext', false);
        }
        let factory = jest.fn(createSpeechRecognizer);
        let harness = renderVoiceHarness({createSpeechRecognizer: factory, lang: 'de-DE'});
        expect(factory).not.toHaveBeenCalled();
        await harness.user.click(harness.micButton());
        expect(factory).toHaveBeenCalledWith(expect.objectContaining({lang: 'de-DE'}));
        expect(harness.micButton()).toHaveAttribute('aria-pressed', 'true');
        act(() => sessions[0].onResult({final: 'Hallo'}));
        expect(harness.getText()).toBe('Hallo');
        expect(instances).toHaveLength(0);
        expect(getUserMedia).not.toHaveBeenCalled();
      }
    );

    it('replaces interim text and appends final text at the original caret without losing tokens', async () => {
      let token = {
        type: 'token',
        text: 'example',
        value: {type: 'url', url: 'https://example.org'}
      } as const;
      let initial = new PromptFieldValue([
        {type: 'text', text: 'Say  to '},
        token
      ]).withCaretPosition({index: 0, offset: 4});
      let onChange = jest.fn();
      let tree = render(<DictationField defaultValue={initial} onChange={onChange} />);
      let user = userEvent.setup({delay: null});
      let input = tree.getByRole('textbox');
      let button = tree.getByRole('button', {name: 'Start recording'});
      act(() => button.focus());
      await user.keyboard(' ');
      expect(button).toHaveAccessibleName('Stop recording');
      expect(input).toHaveAttribute('aria-readonly', 'true');
      let session = sessions[0];
      act(() => session.onResult({interim: 'hel'}));
      expect(input).toHaveTextContent('Say hel to');
      act(() => session.onResult({interim: 'hello'}));
      expect(input).toHaveTextContent('Say hello to');
      act(() => session.onResult({}));
      expect(input).toHaveTextContent('Say to');
      act(() => session.onResult({final: 'hello', interim: ' w'}));
      expect(input).toHaveTextContent('Say hello w to');
      act(() => session.onResult({final: ' world'}));
      act(() => session.onEnd());
      expect(onChange).toHaveBeenLastCalledWith(
        expect.objectContaining({
          segments: [{type: 'text', text: 'Say hello world to '}, token],
          caretPosition: {index: 0, offset: 15}
        })
      );
      expect(input).toHaveFocus();
      expect(input).toHaveAttribute('aria-readonly', 'false');
    });

    it('waits for a delayed final after stop without restarting or moving focus back', async () => {
      let user = userEvent.setup({delay: null});
      let tree = render(
        <PromptField>
          <PromptTokenField />
          <PromptFieldVoiceButton createSpeechRecognizer={createSpeechRecognizer} />
          <button>Other</button>
        </PromptField>
      );
      let input = tree.getByRole('textbox');
      let button = tree.getByRole('button', {name: 'Start recording'});
      await user.click(button);
      let session = sessions[0];
      session.stop.mockResolvedValue(undefined);
      await user.keyboard(' ');
      expect(button).toHaveAttribute('aria-pressed', 'false');
      expect(button).toHaveAccessibleName('Finishing transcription');
      expect(button).toBeDisabled();
      expect(input).toHaveFocus();
      await user.click(button);
      expect(session.stop).toHaveBeenCalledTimes(1);
      expect(sessions).toHaveLength(1);
      let other = tree.getByRole('button', {name: 'Other'});
      await user.click(other);
      act(() => session.onResult({final: 'delayed'}));
      act(() => session.onEnd());
      expect(input).toHaveTextContent('delayed');
      expect(other).toHaveFocus();
      expect(button).toBeEnabled();
      expect(button).toHaveAccessibleName('Start recording');
    });

    it.each(['none', 'interim', 'final', 'reset'])(
      'keeps a replacement draft during dictation and after stop (next result: %s)',
      async next => {
        let harness = renderVoiceHarness({createSpeechRecognizer});
        harness.setText('before');
        await harness.user.click(harness.micButton());
        let session = sessions[0];
        act(() => session.onResult({interim: 'first'}));
        expect(harness.getText()).toBe('firstbefore');
        let draft = next === 'reset' ? 'before' : 'new draft';
        harness.setText(draft);
        expect(harness.getText()).toBe(draft);
        if (next === 'interim' || next === 'final') {
          act(() => session.onResult({[next]: 'next'}));
          expect(harness.getText()).toBe(draft);
        }
        await harness.user.click(harness.micButton());
        act(() => {
          session.onResult({final: 'later'});
          session.onEnd();
        });
        expect(harness.getText()).toBe(draft);
      }
    );

    it('keeps accepted final text when the parent declines a later preview', async () => {
      function FinalOnly() {
        let [value, setValue] = useState(new PromptFieldValue([]));
        return (
          <DictationField
            value={value}
            onChange={v => {
              if (!v.toString().includes('preview')) {
                setValue(v);
              }
            }}
          />
        );
      }
      let user = userEvent.setup({delay: null});
      let {getByRole} = render(<FinalOnly />);
      await user.click(getByRole('button'));
      act(() => sessions[0].onResult({final: 'one'}));
      act(() => sessions[0].onResult({interim: ' preview'}));
      expect(getByRole('textbox')).toHaveTextContent('one');
      await user.click(getByRole('button'));
      act(() => {
        sessions[0].onResult({final: ' two'});
        sessions[0].onEnd();
      });
      expect(getByRole('textbox')).toHaveTextContent('one two');
    });

    it('does not send an already displayed final result through onChange again at end', async () => {
      let onChange = jest.fn();
      let tree = render(<DictationField onChange={onChange} />);
      await userEvent.setup({delay: null}).click(tree.getByRole('button'));
      act(() => sessions[0].onResult({final: 'done'}));
      expect(onChange).toHaveBeenCalledTimes(1);
      act(() => sessions[0].onEnd());
      expect(onChange).toHaveBeenCalledTimes(1);
    });

    it('keeps dictating when a controlled field copies the segments on change', async () => {
      function Controlled() {
        let [value, setValue] = useState(new PromptFieldValue([]));
        return (
          <DictationField
            value={value}
            onChange={v => setValue(new PromptFieldValue([...v.segments]))}
          />
        );
      }
      let tree = render(<Controlled />);
      await userEvent.setup({delay: null}).click(tree.getByRole('button'));
      act(() => sessions[0].onResult({interim: 'preview'}));
      act(() => sessions[0].onResult({final: 'finished'}));
      act(() => sessions[0].onEnd());
      expect(tree.getByRole('textbox')).toHaveTextContent('finished');
    });

    it('keeps dictating when a controlled field accepts a preview after an intervening render', async () => {
      let onChange = jest.fn();
      let field = (value: PromptFieldValue) => <DictationField value={value} onChange={onChange} />;
      let tree = render(field(new PromptFieldValue([])));
      let input = tree.getByRole('textbox');
      await userEvent.setup({delay: null}).click(tree.getByRole('button'));
      let session = sessions[0];
      act(() => session.onResult({interim: 'hel'}));
      expect(input).toBeEmptyDOMElement();
      tree.rerender(field(new PromptFieldValue([])));
      tree.rerender(field(onChange.mock.calls[0][0]));
      expect(input).toHaveTextContent('hel');

      act(() => session.onResult({final: 'hello', interim: ' wor'}));
      expect(onChange).toHaveBeenCalledTimes(2);
      tree.rerender(field(onChange.mock.calls[1][0]));
      expect(input).toHaveTextContent('hello wor');

      act(() => {
        session.onResult({final: ' world'});
        session.onEnd();
      });
      expect(onChange).toHaveBeenCalledTimes(3);
      tree.rerender(field(onChange.mock.calls[2][0]));
      expect(input).toHaveTextContent('hello world');
    });

    it('commits final dictation when a controlled field accepts the preceding preview', async () => {
      let onChange = jest.fn();
      let field = (value: PromptFieldValue) => <DictationField value={value} onChange={onChange} />;
      let tree = render(field(new PromptFieldValue([])));
      let input = tree.getByRole('textbox');
      await userEvent.setup({delay: null}).click(tree.getByRole('button'));
      let session = sessions[0];
      act(() => session.onResult({interim: 'hel'}));
      act(() => session.onResult({interim: 'hello'}));
      expect(onChange).toHaveBeenCalledTimes(2);
      expect(input).toBeEmptyDOMElement();

      tree.rerender(field(onChange.mock.calls[0][0]));
      expect(input).toHaveTextContent('hel');
      act(() => {
        session.onResult({final: 'hello world'});
        session.onEnd();
      });
      expect(onChange).toHaveBeenCalledTimes(3);
      expect(onChange).toHaveBeenLastCalledWith(
        expect.objectContaining({
          segments: [{type: 'text', text: 'hello world'}],
          caretPosition: {index: 0, offset: 11}
        })
      );
    });

    async function stopControlledRecording(initial: PromptFieldValue, interim?: string) {
      let onChange = jest.fn();
      let field = (value: PromptFieldValue) => <DictationField value={value} onChange={onChange} />;
      let tree = render(field(initial));
      let user = userEvent.setup({delay: null});
      let button = tree.getByRole('button', {name: 'Start recording'});
      await user.click(button);
      if (interim) {
        act(() => sessions[0].onResult({interim}));
      }
      await user.click(button);
      return {
        onChange,
        input: tree.getByRole('textbox'),
        rerender: (value: PromptFieldValue) => tree.rerender(field(value)),
        finish: (final: string) =>
          act(() => {
            sessions[0].onResult({final});
            sessions[0].onEnd();
          })
      };
    }

    it('commits a delayed transcript once after an equivalent controlled rerender', async () => {
      let prompt = () =>
        new PromptFieldValue([{type: 'text', text: 'before'}]).withCaretPosition({
          index: 0,
          offset: 6
        });
      let {rerender, finish, onChange} = await stopControlledRecording(prompt());
      rerender(prompt());
      finish(' delayed');
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith(
        expect.objectContaining({
          segments: [{type: 'text', text: 'before delayed'}],
          caretPosition: {index: 0, offset: 14}
        })
      );
    });

    it('delivers a delayed final when the controlled parent declined the interim text', async () => {
      let {rerender, finish, onChange} = await stopControlledRecording(
        new PromptFieldValue([]),
        'preview'
      );
      rerender(new PromptFieldValue([]));
      finish('finished');
      expect(onChange).toHaveBeenLastCalledWith(
        expect.objectContaining({
          segments: [{type: 'text', text: 'finished'}]
        })
      );
    });

    it('does not emit a change when recording toggles rerender an empty controlled prompt', async () => {
      let onChange = jest.fn();
      function Controlled() {
        let [, setListening] = useState(false);
        return (
          <DictationField
            value={new PromptFieldValue([])}
            onChange={onChange}
            onToggle={setListening}
          />
        );
      }
      let tree = render(
        <React.StrictMode>
          <Controlled />
        </React.StrictMode>
      );
      let user = userEvent.setup({delay: null});
      await user.click(tree.getByRole('button'));
      await user.click(tree.getByRole('button'));
      act(() => sessions[0].onEnd());
      expect(onChange).not.toHaveBeenCalled();
    });

    it('preserves a newer controlled value when delayed results arrive', async () => {
      let {rerender, finish, onChange, input} = await stopControlledRecording(
        new PromptFieldValue([{type: 'text', text: 'before'}])
      );
      rerender(new PromptFieldValue([{type: 'text', text: 'edited'}]));
      finish('late');
      expect(onChange).not.toHaveBeenCalled();
      expect(input).toHaveTextContent('edited');
    });

    it.each([
      ['start', 'delayed'],
      ['stop', 'delayed'],
      ['stop', 'synchronous']
    ])(
      'protects a controlled draft replaced at %s with a %s final result',
      async (replaceAt, timing) => {
        function Controlled() {
          let [value, setValue] = useState(new PromptFieldValue([{type: 'text', text: 'before'}]));
          return (
            <DictationField
              value={value}
              onChange={setValue}
              onToggle={listening => {
                if ((listening ? 'start' : 'stop') === replaceAt) {
                  setValue(new PromptFieldValue([{type: 'text', text: 'new draft'}]));
                }
              }}
            />
          );
        }
        let tree = render(<Controlled />);
        let user = userEvent.setup({delay: null});
        let button = tree.getByRole('button');
        await user.click(button);
        let complete = () => {
          sessions[0].onResult({final: 'late'});
          sessions[0].onEnd();
        };
        if (timing === 'synchronous') {
          sessions[0].stop.mockImplementation(complete);
        }
        await user.click(button);
        if (timing === 'delayed') {
          expect(tree.getByRole('textbox')).toHaveTextContent('new draft');
          act(complete);
        }
        expect(tree.getByRole('textbox')).toHaveTextContent('new draft');
      }
    );

    it('keeps the original insertion point across copied segments and selection changes', async () => {
      let initial = new PromptFieldValue([{type: 'text', text: 'one three'}]).withCaretPosition({
        index: 0,
        offset: 4
      });
      let {rerender, finish, onChange} = await stopControlledRecording(initial);
      let copy = new PromptFieldValue([...initial.segments]);
      rerender(copy);
      rerender(
        copy.withSelectedRange(
          new PromptFieldValue.SelectedRange({index: 0, offset: 0}, {index: 0, offset: 3})
        )
      );
      finish('two ');
      expect(onChange).toHaveBeenCalledWith(
        expect.objectContaining({
          segments: [{type: 'text', text: 'one two three'}],
          caretPosition: {index: 0, offset: 8}
        })
      );
    });

    it('preserves equivalent recreated tokens when committing a delayed transcript', async () => {
      let data = {id: 1};
      let prompt = () =>
        new PromptFieldValue([
          {type: 'text', text: 'Visit '},
          {type: 'token', text: 'site', value: {type: 'url', url: 'https://example.org'}},
          {type: 'token', text: 'date', value: {type: 'placeholder', placeholderType: 'text'}},
          {
            type: 'token',
            text: 'Sam',
            value: {type: 'custom', anchor: '@', valueType: 'user', data}
          }
        ]).withCaretPosition({index: 0, offset: 6});
      let initial = prompt();
      let {rerender, finish, onChange} = await stopControlledRecording(initial);
      rerender(prompt());
      finish('the ');
      expect(onChange).toHaveBeenCalledWith(
        expect.objectContaining({
          segments: [{type: 'text', text: 'Visit the '}, ...initial.segments.slice(1)]
        })
      );
    });

    it.each([{id: 2}, {id: 1}])(
      'protects a replacement custom token with the same label and data %j',
      async data => {
        let prompt = (data: object) =>
          new PromptFieldValue([
            {
              type: 'token',
              text: 'Sam',
              value: {type: 'custom', anchor: '@', valueType: 'user', data}
            }
          ]);
        let {rerender, finish, onChange} = await stopControlledRecording(prompt({id: 1}));
        rerender(prompt(data));
        finish('late');
        expect(onChange).not.toHaveBeenCalled();
      }
    );

    it.each([
      {phase: 'recording', when: 'during recording'},
      {phase: 'finalizing', when: 'while waiting for the final transcript'},
      {phase: 'stopping', when: 'in the same batch as requesting stop'},
      {phase: 'ending', when: 'in the same batch as recognition ends'}
    ])('submits $when and ignores obsolete callbacks', async ({phase}) => {
      let onError = jest.fn();
      let onToggle = jest.fn();
      let harness = renderSubmitHarness({createSpeechRecognizer, onError, onToggle});
      await harness.user.click(harness.micButton());
      let first = sessions[0];
      act(() => first.onResult({interim: 'send me'}));
      if (phase === 'finalizing') {
        await harness.user.click(harness.micButton());
      }
      if (phase === 'stopping' || phase === 'ending') {
        act(() => {
          if (phase === 'ending') {
            first.onEnd();
          } else {
            harness.micButton().click();
          }
          harness.submitButton().click();
        });
      } else {
        await harness.user.click(harness.submitButton());
      }
      expect(harness.lastSubmitted()).toBe('send me');
      expect(first.stop).toHaveBeenCalledTimes(phase === 'ending' ? 0 : 1);
      act(() => {
        first.onResult({final: 'late'});
        first.onEnd();
      });
      expect(harness.getText()).toBe('');
      expect(onToggle.mock.calls).toEqual([[true], [false]]);
      await harness.user.click(harness.micButton());
      act(() => {
        first.onStart();
        first.onResult({final: 'stale'});
        first.onError('network');
        first.onEnd();
        sessions[1].onResult({final: 'fresh'});
      });
      expect(onError).not.toHaveBeenCalled();
      expect(harness.getText()).toBe('fresh');
      expect(harness.micButton()).toHaveAttribute('aria-pressed', 'true');
    });

    it.each(['keyboard toggle', 'disable', 'submit', 'unmount'])(
      'cancels pending initialization on %s',
      async action => {
        let start = Promise.withResolvers<void>();
        let onToggle = jest.fn();
        let onError = jest.fn();
        let user = userEvent.setup({delay: null});
        let field = (disabled = false) => (
          <PromptField defaultValue={new PromptFieldValue([{type: 'text', text: 'before'}])}>
            <PromptTokenField />
            <PromptFieldVoiceButton
              isDisabled={disabled}
              onError={onError}
              onToggle={onToggle}
              createSpeechRecognizer={options => {
                let session = createSpeechRecognizer(options);
                session.start.mockImplementation(() => start.promise.then(session.onStart));
                session.abort.mockRejectedValue(new Error('cleanup'));
                return session;
              }}
            />
            <PromptFieldSubmitButton />
          </PromptField>
        );
        let tree = render(field());
        let button = tree.getByRole('button', {name: 'Start recording'});
        if (action === 'keyboard toggle') {
          act(() => button.focus());
          await user.keyboard(' ');
          expect(button).toHaveAccessibleName('Cancel recording');
          await user.keyboard(' ');
        } else {
          await user.click(button);
        }
        if (action === 'disable') {
          await act(async () => {
            tree.rerender(field(true));
          });
        } else if (action === 'submit') {
          await user.click(tree.getByRole('button', {name: /submit/i}));
        } else if (action === 'unmount') {
          tree.unmount();
        }
        expect(sessions).toHaveLength(1);
        let session = sessions[0];
        expect(session.abort).toHaveBeenCalledTimes(1);
        await act(async () => start.resolve());
        act(() => {
          session.onResult({final: 'late'});
          session.onError('network');
          session.onEnd();
        });
        expect(onToggle).not.toHaveBeenCalled();
        expect(onError).not.toHaveBeenCalled();
        if (action !== 'unmount') {
          expect(tree.getByRole('textbox').textContent).toBe(action === 'submit' ? '' : 'before');
        }
      }
    );

    it.each(['synchronous', 'asynchronous'])(
      'commits a %s result before allowing a new recording in the same batch',
      async timing => {
        let onToggle = jest.fn();
        function finish(session: SpeechRecognizerOptions) {
          session.onResult({final: 'done'});
          session.onEnd();
        }
        let harness = renderVoiceHarness({
          onToggle,
          createSpeechRecognizer(options) {
            let session = createSpeechRecognizer(options);
            if (timing === 'synchronous') {
              session.start.mockImplementation(() => {
                options.onStart();
                finish(options);
              });
            }
            return session;
          }
        });
        if (timing === 'asynchronous') {
          await harness.user.click(harness.micButton());
        }
        act(() => {
          if (timing === 'asynchronous') {
            finish(sessions[0]);
          } else {
            harness.micButton().click();
          }
          harness.micButton().click();
        });
        expect(sessions).toHaveLength(1);
        expect(harness.getText()).toBe('done');
        expect(onToggle.mock.calls).toEqual([[true], [false]]);
        if (timing === 'synchronous') {
          expect(harness.getInput()).toHaveFocus();
        }
      }
    );

    it.each(['cancellation', 'start failure', 'draft replacement'])(
      'waits for %s to release the microphone before retrying',
      async reason => {
        let start = Promise.withResolvers<void>();
        let cleanup = Promise.withResolvers<void>();
        let factory = jest.fn(createSpeechRecognizer).mockImplementationOnce(options => {
          let session = createSpeechRecognizer(options);
          session.start.mockImplementation(() => start.promise.then(session.onStart));
          session.abort.mockReturnValue(cleanup.promise);
          return session;
        });
        let harness = renderVoiceHarness({
          createSpeechRecognizer: factory,
          onError: () => harness.micButton().click()
        });
        await harness.user.click(harness.micButton());
        if (reason === 'cancellation') {
          await harness.user.click(harness.micButton());
          await harness.user.click(harness.micButton());
        } else if (reason === 'draft replacement') {
          harness.setText('new draft');
          await act(async () => start.resolve());
          act(() => {
            sessions[0].onResult({final: 'late'});
            sessions[0].onEnd();
          });
          expect(harness.getText()).toBe('new draft');
        } else {
          await act(async () => start.reject(new Error('start')));
        }
        expect(sessions[0].abort).toHaveBeenCalledTimes(1);
        expect(sessions).toHaveLength(1);
        expect(harness.micButton()).toBeDisabled();
        await act(async () => cleanup.resolve());
        expect(harness.micButton()).toBeEnabled();
        await harness.user.click(harness.micButton());
        expect(sessions).toHaveLength(2);
        expect(harness.micButton()).toHaveAttribute('aria-pressed', 'true');
      }
    );

    it('releases a stopped recording when Suspense hides and restores the field', async () => {
      let cleanup = Promise.withResolvers<void>();
      let pending = new Promise<void>(() => {});
      function Field({hidden}: {hidden: boolean}) {
        if (hidden) {
          throw pending;
        }
        return <PromptFieldVoiceButton createSpeechRecognizer={createSpeechRecognizer} />;
      }
      let field = (hidden: boolean) => (
        <React.Suspense fallback={null}>
          <Field hidden={hidden} />
        </React.Suspense>
      );
      let tree = render(field(false));
      let user = userEvent.setup({delay: null});
      let button = tree.getByRole('button');
      await user.click(button);
      sessions[0].abort.mockReturnValue(cleanup.promise);
      await user.click(button);
      tree.rerender(field(true));
      tree.rerender(field(false));
      expect(sessions[0].abort).toHaveBeenCalledTimes(1);
      expect(button).toBeDisabled();
      await act(async () => cleanup.resolve());
      expect(button).toBeEnabled();
      await user.click(button);
      expect(sessions).toHaveLength(2);
    });

    it('finishes gracefully when disabled and does not start while disabled', async () => {
      let harness = renderVoiceHarness({createSpeechRecognizer});
      await harness.setDisabled(true);
      await harness.user.click(harness.micButton());
      expect(sessions).toHaveLength(0);
      await harness.setDisabled(false);
      await harness.user.click(harness.micButton());
      await harness.setDisabled(true);
      expect(sessions[0].stop).toHaveBeenCalledTimes(1);
      act(() => {
        sessions[0].onResult({final: 'kept'});
        sessions[0].onEnd();
      });
      expect(harness.getText()).toBe('kept');
      expect(harness.getInput()).toHaveFocus();
    });

    it('aborts and releases the field when only the voice button unmounts', async () => {
      let field = (show: boolean) => (
        <PromptField>
          <PromptTokenField />
          {show && <PromptFieldVoiceButton createSpeechRecognizer={createSpeechRecognizer} />}
        </PromptField>
      );
      let tree = render(field(true));
      let user = userEvent.setup({delay: null});
      await user.click(tree.getByRole('button'));
      tree.rerender(field(false));
      expect(sessions[0].abort).toHaveBeenCalledTimes(1);
      expect(tree.getByRole('textbox')).toHaveAttribute('aria-readonly', 'false');
    });

    it('uses the latest factory and language on the next recording only', async () => {
      let next = jest.fn(mockRecognizer);
      let field = (lang?: string) => (
        <I18nProvider locale="fr-FR">
          <PromptField>
            <PromptTokenField />
            <PromptFieldVoiceButton
              lang={lang}
              createSpeechRecognizer={lang ? next : createSpeechRecognizer}
            />
          </PromptField>
        </I18nProvider>
      );
      let tree = render(field());
      let user = userEvent.setup({delay: null});
      let button = tree.getByRole('button');
      await user.click(button);
      tree.rerender(field('it-IT'));
      expect(sessions[0].lang).toBe('fr-FR');
      expect(next).not.toHaveBeenCalled();
      await user.click(button);
      expect(sessions[0].stop).toHaveBeenCalledTimes(1);
      expect(button).toHaveAccessibleName('Traitement en cours…');
      act(() => sessions[0].onEnd());
      await user.click(button);
      expect(next).toHaveBeenCalledWith(expect.objectContaining({lang: 'it-IT'}));
    });

    it('keeps asynchronous recordings in separate fields independent', async () => {
      let start = Promise.withResolvers<void>();
      let tree = render(
        <>
          <PromptField>
            <PromptTokenField />
            <PromptFieldVoiceButton
              createSpeechRecognizer={options => ({
                ...createSpeechRecognizer(options),
                start: () => start.promise.then(options.onStart)
              })}
            />
          </PromptField>
          <PromptField>
            <PromptTokenField />
            <PromptFieldVoiceButton createSpeechRecognizer={createSpeechRecognizer} />
          </PromptField>
        </>
      );
      let [first, second] = tree.getAllByRole('button');
      let [firstInput, secondInput] = tree.getAllByRole('textbox');
      let user = userEvent.setup({delay: null});
      await user.click(first);
      await user.click(second);
      expect(first).toHaveAttribute('aria-pressed', 'false');
      expect(second).toHaveAttribute('aria-pressed', 'true');
      await act(async () => start.resolve());
      act(() => {
        sessions[0].onResult({final: 'one'});
        sessions[0].onEnd();
        sessions[1].onResult({interim: 'two'});
      });
      expect(firstInput).toHaveTextContent('one');
      expect(secondInput).toHaveTextContent('two');
      expect(secondInput).toHaveAttribute('aria-readonly', 'true');
      expect(second).toHaveFocus();
    });

    it('does not start a recognizer that failed during construction', async () => {
      let onError = jest.fn();
      let harness = renderVoiceHarness({
        onError,
        createSpeechRecognizer: options => {
          options.onError('audio-capture');
          return createSpeechRecognizer(options);
        }
      });
      await harness.user.click(harness.micButton());
      expect(onError).toHaveBeenCalledWith('audio-capture');
      expect(sessions[0].start).not.toHaveBeenCalled();
      expect(sessions[0].abort).toHaveBeenCalledTimes(1);
    });

    it.each(['factory', 'start', 'stop', 'async stop', 'onError'])(
      'recovers after %s fails without falling back to Web Speech',
      async failure => {
        let onError = jest.fn();
        let factory = jest.fn(createSpeechRecognizer).mockImplementationOnce(options => {
          if (failure === 'factory') {
            throw new Error('factory');
          }
          let session = createSpeechRecognizer(options);
          if (failure === 'start') {
            session.start.mockImplementation(async () => {
              throw new Error('start');
            });
          } else if (failure === 'async stop') {
            session.stop.mockRejectedValue(new Error('stop'));
          } else if (failure === 'stop') {
            session.stop.mockImplementation(() => {
              throw new Error('stop');
            });
          }
          return session;
        });
        let harness = renderVoiceHarness({createSpeechRecognizer: factory, onError});
        await harness.user.click(harness.micButton());
        if (failure.endsWith('stop')) {
          await harness.user.click(harness.micButton());
        } else if (failure === 'onError') {
          act(() => {
            sessions[0].onError('network');
            sessions[0].onError('unknown');
            sessions[0].onEnd();
          });
        }
        expect(onError).toHaveBeenCalledTimes(1);
        expect(onError).toHaveBeenCalledWith(failure === 'onError' ? 'network' : 'unknown');
        expect(instances).toHaveLength(0);
        await harness.user.click(harness.micButton());
        expect(factory).toHaveBeenCalledTimes(2);
        expect(harness.micButton()).toHaveAttribute('aria-pressed', 'true');
      }
    );
  });

  describe('dictation', () => {
    it('writes the transcript into the field while recording', async () => {
      let harness = renderVoiceHarness();
      let recognizer = await startListening(harness);

      act(() => {
        recognizer.onresult?.call(recognizer, makeResultEvent('hello'));
      });
      expect(harness.getText()).toBe('hello');
    });

    it('commits the dictated text and focuses the input on a manual stop', async () => {
      let harness = renderVoiceHarness();
      let recognizer = await startListening(harness);

      act(() => {
        recognizer.onresult?.call(recognizer, makeResultEvent('final words'));
      });

      // Toggle the mic off; isVoiceListening only flips once the browser's onend fires.
      await harness.user.click(harness.micButton());
      act(() => {
        recognizer.onend?.call(recognizer, new Event('end'));
      });

      expect(harness.getText()).toBe('final words');
      expect(document.activeElement).toBe(harness.getInput());
    });
  });

  describe('submit while dictating', () => {
    it('submits the displayed text, stops the recognizer, and clears the field', async () => {
      let harness = renderSubmitHarness();
      let recognizer = await startListening(harness);

      act(() => {
        recognizer.onresult?.call(recognizer, makeResultEvent('hello world'));
      });
      expect(harness.getText()).toBe('hello world');

      await harness.user.click(harness.submitButton());

      expect(harness.onSubmit).toHaveBeenCalledTimes(1);
      expect(harness.lastSubmitted()).toBe('hello world');
      expect(recognizer.stop).toHaveBeenCalled();
      expect(harness.getText()).toBe('');
    });

    it('does not repopulate the cleared field from the still-running recognizer', async () => {
      let harness = renderSubmitHarness();
      let recognizer = await startListening(harness);

      act(() => {
        recognizer.onresult?.call(recognizer, makeResultEvent('hello'));
      });

      await harness.user.click(harness.submitButton());
      expect(harness.getText()).toBe('');

      // Still-running recognizer emits more transcript: suppressed, field stays cleared.
      act(() => {
        recognizer.onresult?.call(recognizer, makeResultEvent('hello world'));
      });
      expect(harness.getText()).toBe('');

      // restoreFocus on the eventual onend must not repopulate it either.
      act(() => {
        recognizer.onend?.call(recognizer, new Event('end'));
      });
      expect(harness.getText()).toBe('');
    });

    it('starts a fresh session after submit without repopulating the old prompt', async () => {
      let harness = renderSubmitHarness();
      let recognizer = await startListening(harness);

      act(() => {
        recognizer.onresult?.call(recognizer, makeResultEvent('hello'));
      });
      await harness.user.click(harness.submitButton());
      act(() => {
        recognizer.onend?.call(recognizer, new Event('end'));
      });
      expect(harness.getText()).toBe('');

      // New dictation session builds on the cleared prompt, not the submitted text.
      let next = await startListening(harness);
      act(() => {
        next.onresult?.call(next, makeResultEvent('new prompt'));
      });
      expect(harness.getText()).toBe('new prompt');
    });
  });

  describe('isDisabled stops recording and hands off to the input', () => {
    it('stops the recognizer when disabled while recording', async () => {
      let harness = renderVoiceHarness();
      let recognizer = await startListening(harness);

      await harness.setDisabled(true);
      expect(recognizer.stop).toHaveBeenCalled();
    });

    it('commits the dictated text and focuses the input when disabled while recording', async () => {
      let harness = renderVoiceHarness();
      let recognizer = await startListening(harness);

      act(() => {
        recognizer.onresult?.call(recognizer, makeResultEvent('hello'));
      });

      await harness.setDisabled(true);
      act(() => {
        recognizer.onend?.call(recognizer, new Event('end'));
      });

      // Disabling stops recording but keeps the dictation and returns focus to the input.
      expect(harness.getText()).toBe('hello');
      expect(document.activeElement).toBe(harness.getInput());
    });

    it('pauses live writes while disabled, then commits the full transcript on stop', async () => {
      let harness = renderVoiceHarness();
      let recognizer = await startListening(harness);

      act(() => {
        recognizer.onresult?.call(recognizer, makeResultEvent('hello'));
      });
      expect(harness.getText()).toBe('hello');

      // Disable and a stray transcript in the same commit: the live write is suppressed.
      await act(async () => {
        harness.rawSetDisabled(true);
        recognizer.onresult?.call(recognizer, makeResultEvent(' world'));
        await Promise.resolve();
      });
      expect(harness.getText()).toBe('hello');

      // On stop, the final commit includes everything dictated up to the stop.
      act(() => {
        recognizer.onend?.call(recognizer, new Event('end'));
      });
      expect(harness.getText()).toBe('hello world');
    });
  });
});
