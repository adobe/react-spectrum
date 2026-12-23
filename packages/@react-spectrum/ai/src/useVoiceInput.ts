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

/// <reference path="./speech-recognition.d.ts" />

import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useIsSSR} from 'react-aria/SSRProvider';
import {useLayoutEffect} from 'react-aria/private/utils/useLayoutEffect';

/**
 * Chromium brands whose Web Speech backend is known to work. Other Chromium
 * forks (Arc, Brave, Edge) expose the API but route to a backend that does not
 * return results, so they are excluded. Safari has no `userAgentData` and is
 * trusted directly. Add a brand here to enable another Chromium fork.
 */
const VOICE_INPUT_CHROMIUM_BROWSERS = new Set<string>(['Google Chrome']);

/** Normalised voice-recognition error. `null` is never surfaced (e.g. aborts). */
export type VoiceInputErrorCode =
  | 'not-allowed'
  | 'network'
  | 'no-speech'
  | 'audio-capture'
  | 'language-not-supported'
  | 'phrases-not-supported'
  | 'unknown';

/** Callbacks for a single speech recognition session. */
export interface SpeechRecognizerOptions {
  /** The language to recognize, defaulting to the current locale. */
  lang: string;
  /** Call when recording begins. */
  onStart: () => void;
  /**
   * Report newly finalized text to append and the complete interim text to display.
   * Omit interim to clear the previous interim text.
   */
  onResult: (result: {final?: string; interim?: string}) => void;
  /** End the session with a recognition error. */
  onError: (code: VoiceInputErrorCode) => void;
  /** End the session after delivering all final results. */
  onEnd: () => void;
}

/**
 * A recognizer for one recording. Manages audio capture and releases resources on completion.
 * Signal lifecycle changes through the callbacks, even when returning promises.
 */
export interface SpeechRecognizer {
  /** Begin recording and call onStart when ready. */
  start(): void | Promise<void>;
  /** Stop capture, deliver any remaining results, then call onEnd or onError. */
  stop(): void | Promise<void>;
  /** Cancel initialization or recognition and release resources without delivering further results. */
  abort(): void | Promise<void>;
}

interface VoiceInputProps {
  createSpeechRecognizer?: (options: SpeechRecognizerOptions) => SpeechRecognizer;
  lang: string;
  onError?: (code: VoiceInputErrorCode) => void;
  onSessionStart: () => void;
  onListeningChange: (isListening: boolean) => void;
}

interface VoiceInputState {
  phase: 'starting' | 'listening' | 'stopping' | 'ended';
  transcript: string;
}

/** Resolves the recognizer constructor, applying the Chromium brand allowlist. */
const getRecognitionCtor = (): SpeechRecognitionConstructor | null => {
  if (typeof window === 'undefined') {
    return null;
  }
  const ctor = window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null;
  if (!ctor) {
    return null;
  }
  const brands = navigator.userAgentData?.brands;
  if (brands && !brands.some(b => VOICE_INPUT_CHROMIUM_BROWSERS.has(b.brand))) {
    return null;
  }
  return ctor;
};

/** SpeechRecognition requires a secure context (HTTPS / localhost). */
const isSecureVoiceContext = (): boolean =>
  typeof window !== 'undefined' && window.isSecureContext === true;

/** Maps a raw recognition error to a normalised code, or `null` to ignore it. */
const mapErrorCode = (error: string): VoiceInputErrorCode | null => {
  switch (error) {
    case 'aborted':
      return null;
    case 'not-allowed':
    case 'service-not-allowed':
      return 'not-allowed';
    case 'network':
      return 'network';
    case 'no-speech':
      return 'no-speech';
    case 'audio-capture':
      return 'audio-capture';
    case 'language-not-supported':
      return 'language-not-supported';
    case 'phrases-not-supported':
      return 'phrases-not-supported';
    default:
      return 'unknown';
  }
};

/** Maps a getUserMedia rejection to a normalised error code. */
const mapMediaError = (err: unknown): VoiceInputErrorCode => {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'not-allowed';
  }
  if (name === 'NotFoundError' || name === 'NotReadableError') {
    return 'audio-capture';
  }
  return 'unknown';
};

/**
 * Requests microphone access so the browser permission prompt reliably opens and
 * a denial is detected before recognition starts. Returns `null` on success (or
 * when getUserMedia is unavailable, deferring to the recognizer's own prompt),
 * or an error code on failure. The granted stream is released immediately —
 * SpeechRecognition opens its own.
 */
const requestMicrophone = async (): Promise<VoiceInputErrorCode | null> => {
  const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
  if (!media?.getUserMedia) {
    return null;
  }
  try {
    const stream = await media.getUserMedia({audio: true});
    stream.getTracks().forEach(track => track.stop());
    return null;
  } catch (err) {
    return mapMediaError(err);
  }
};

/** Accumulates interim vs final transcripts from a recognition result event. */
const readTranscript = (event: SpeechRecognitionEvent): {interim: string; final: string} => {
  let interim = '';
  let final = '';
  // resultIndex marks the first change, but onResult expects the entire interim text.
  let start = event.resultIndex;
  while (start > 0 && !event.results[start - 1].isFinal) {
    start--;
  }
  for (let i = start; i < event.results.length; i++) {
    const result = event.results[i];
    const alternative = result?.[0];
    if (result && alternative) {
      if (result.isFinal) {
        final += alternative.transcript;
      } else {
        interim += alternative.transcript;
      }
    }
  }
  return {interim, final};
};

function createWebSpeechRecognizer(
  ctor: SpeechRecognitionConstructor,
  options: SpeechRecognizerOptions
): SpeechRecognizer {
  let recognition: SpeechRecognition | undefined;
  let aborted = false;
  return {
    async start() {
      let error = await requestMicrophone();
      if (aborted) {
        return;
      }
      if (error) {
        options.onError(error);
        return;
      }

      recognition = new ctor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = options.lang;
      recognition.onstart = options.onStart;
      recognition.onresult = event => options.onResult(readTranscript(event));
      recognition.onerror = event => {
        let code = mapErrorCode(event.error);
        if (code) {
          options.onError(code);
        } else {
          options.onEnd();
        }
      };
      recognition.onend = options.onEnd;
      recognition.start();
    },
    stop() {
      recognition?.stop();
    },
    abort() {
      aborted = true;
      recognition?.abort();
    }
  };
}

export function useVoiceInput(options: VoiceInputProps) {
  let {createSpeechRecognizer, lang} = options;
  let isSSR = useIsSSR();
  let factory = useMemo(() => {
    if (createSpeechRecognizer) {
      return createSpeechRecognizer;
    }
    let ctor = !isSSR && isSecureVoiceContext() ? getRecognitionCtor() : null;
    return (
      ctor && ((handlers: SpeechRecognizerOptions) => createWebSpeechRecognizer(ctor, handlers))
    );
  }, [createSpeechRecognizer, isSSR]);
  let [state, setState] = useState<VoiceInputState | null>(null);
  let sessionRef = useRef<{stop(): void; dispose(): void} | null>(null);
  let [isAborting, setAborting] = useState(false);
  let aborting = useRef(false);
  let ending = useRef(false);
  useEffect(() => {
    if (state?.phase === 'ended') {
      ending.current = false;
    }
  }, [state]);
  let callbacks = useRef(options);
  useLayoutEffect(() => {
    callbacks.current = options;
  });

  let stop = useCallback(() => sessionRef.current?.stop(), []);
  let mounted = useRef(false);
  useLayoutEffect(() => {
    // Suspense can restore the button's state after disposing its recognizer.
    mounted.current = true;
    setState(null);
    setAborting(aborting.current);
    return () => {
      mounted.current = false;
      sessionRef.current?.dispose();
      ending.current = false;
    };
  }, []);

  function toggle() {
    if (sessionRef.current) {
      stop();
      return;
    }

    if (!factory || aborting.current || ending.current) {
      return;
    }

    let recognizer: SpeechRecognizer;
    let phase: VoiceInputState['phase'] = 'starting';
    let finalText = '';

    function finish(code?: VoiceInputErrorCode, cancel = false) {
      if (sessionRef.current !== session) {
        return;
      }
      session.dispose(cancel);
      if (phase === 'starting') {
        setState(null);
      } else {
        // A second press in the same batch must not replace the pending final result.
        ending.current = true;
        setState({phase: 'ended', transcript: finalText});
        if (phase === 'listening' || !createSpeechRecognizer) {
          callbacks.current.onListeningChange(false);
        }
      }
      if (code) {
        callbacks.current.onError?.(code);
      }
    }

    async function abort() {
      // Block reentrant retries immediately. Only show a disabled button for async cleanup.
      aborting.current = true;
      try {
        let cleanup = recognizer.abort();
        if (cleanup) {
          if (mounted.current) {
            setAborting(true);
          }
          await cleanup;
        }
      } catch {
        // The session has already been discarded. Cleanup cannot affect a later recording.
      } finally {
        aborting.current = false;
        if (mounted.current) {
          setAborting(false);
        }
      }
    }

    async function run(method: 'start' | 'stop') {
      try {
        await recognizer[method]();
      } catch (error) {
        finish(mapMediaError(error), true);
      }
    }

    let session = {
      stop() {
        if (phase === 'starting') {
          finish(undefined, true);
        } else if (phase === 'listening') {
          phase = 'stopping';
          // Keep Web Speech visibly listening until its end event for compatibility.
          if (createSpeechRecognizer) {
            setState({phase, transcript: finalText});
          }
          void run('stop');
          if (createSpeechRecognizer) {
            callbacks.current.onListeningChange(false);
          }
        }
      },
      dispose(cancel = true) {
        sessionRef.current = null;
        if (cancel && recognizer) {
          void abort();
        }
      }
    };

    let handlers: SpeechRecognizerOptions = {
      lang,
      onStart() {
        if (sessionRef.current === session && phase === 'starting') {
          phase = 'listening';
          setState({phase, transcript: ''});
          callbacks.current.onListeningChange(true);
        }
      },
      onResult({final = '', interim = ''}) {
        if (sessionRef.current !== session || phase === 'starting') {
          return;
        }
        finalText += final;
        if (phase === 'listening' || !createSpeechRecognizer) {
          setState({phase: 'listening', transcript: finalText + interim});
        }
      },
      onError: code => finish(code),
      onEnd: () => finish()
    };

    // Establish ownership before calling application code, even for synchronous recognizers.
    sessionRef.current = session;
    options.onSessionStart();
    setState({phase, transcript: ''});
    try {
      recognizer = factory(handlers);
    } catch (error) {
      finish(mapMediaError(error));
      return;
    }
    if (sessionRef.current === session) {
      void run('start');
    } else {
      void abort();
    }
  }

  return {
    isSupported: !!factory || (state != null && state.phase !== 'ended'),
    isAborting,
    state,
    toggle,
    stop
  };
}
