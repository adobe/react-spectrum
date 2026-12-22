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
'use client';
import React, {useContext, useEffect, useRef, useState} from 'react';
import {ArrowRight, Minus, MoveHorizontal, Plus} from 'lucide-react';
import {Button} from 'react-aria-components/Button';
import {
  Group,
  Input,
  Label,
  NumberField,
  NumberFieldStateContext
} from 'react-aria-components/NumberField';
import {Tab, TabList, TabPanel, Tabs} from 'react-aria-components/Tabs';
import {mergeProps} from 'react-aria/mergeProps';
import {useFocusRing} from 'react-aria/useFocusRing';
import {useHover} from 'react-aria/useHover';
import {useMove} from 'react-aria/useMove';
import {clamp} from 'react-stately/clamp';
import {snapValueToStep} from 'react-stately/snapValueToStep';
import {BaseLink} from '@react-spectrum/s2-docs/src/Link';

type LayerId = 'components' | 'contexts' | 'hooks' | 'state';

interface LiveSnapshot {
  numberValue: number;
  inputValue: string;
  minValue: number;
  maxValue: number;
  canIncrement: boolean;
  canDecrement: boolean;
}

interface ActivitySignals {
  isHovered: boolean;
  isFocused: boolean;
  isFocusVisible: boolean;
  isScrubbing: boolean;
  isStepPressed: boolean;
  activeHook: string | null;
  lastEvent: string;
}

const LAYERS: Array<{
  id: LayerId;
  badge: string;
  title: string;
  pkg: string;
  summary: string;
  activeRingClass: string;
  pillClass: string;
}> = [
  {
    id: 'components',
    badge: 'Layer 1',
    title: 'Components',
    pkg: 'react-aria-components',
    summary: 'Unstyled components with default DOM structure, slots, and data-attribute states.',
    activeRingClass: 'border-emerald-500/60 dark:border-emerald-300/50 bg-white dark:bg-zinc-900',
    pillClass: 'bg-emerald-500/12 text-emerald-800 dark:text-emerald-300'
  },
  {
    id: 'contexts',
    badge: 'Layer 2',
    title: 'Contexts & render',
    pkg: 'react-aria-components',
    summary: 'Extend or swap parts—like adding a scrubbable label—without rebuilding the widget.',
    activeRingClass: 'border-emerald-500/60 dark:border-emerald-300/50 bg-white dark:bg-zinc-900',
    pillClass: 'bg-emerald-500/12 text-emerald-800 dark:text-emerald-300'
  },
  {
    id: 'hooks',
    badge: 'Layer 3',
    title: 'Behavior Hooks',
    pkg: 'react-aria',
    summary: 'ARIA semantics, keyboard navigation, focus rings, and cross-device interactions.',
    activeRingClass: 'border-purple-500/60 dark:border-purple-300/50 bg-white dark:bg-zinc-900',
    pillClass: 'bg-purple-500/12 text-purple-800 dark:text-purple-300'
  },
  {
    id: 'state',
    badge: 'Layer 4',
    title: 'State Hooks',
    pkg: 'react-stately',
    summary:
      'Platform-agnostic state management for collections, selection, overlays, forms, and value logic.',
    activeRingClass: 'border-sky-500/60 dark:border-sky-300/50 bg-white dark:bg-zinc-900',
    pillClass: 'bg-sky-500/12 text-sky-800 dark:text-sky-300'
  }
];

function StateBridge({
  onSnapshot,
  stateActionsRef
}: {
  onSnapshot: (snap: LiveSnapshot) => void;
  stateActionsRef: React.MutableRefObject<{
    increment: () => void;
    decrement: () => void;
    setValue: (v: number) => void;
  } | null>;
}) {
  let state = useContext(NumberFieldStateContext);
  let numberValue = state?.numberValue ?? 12;
  let inputValue = state?.inputValue ?? '12°';
  let minValue = state?.minValue ?? -180;
  let maxValue = state?.maxValue ?? 180;
  let canIncrement = state?.canIncrement ?? true;
  let canDecrement = state?.canDecrement ?? true;

  if (state) {
    stateActionsRef.current = {
      increment: () => state.increment(),
      decrement: () => state.decrement(),
      setValue: (v: number) => {
        state.setNumberValue(v);
      }
    };
  }

  useEffect(() => {
    onSnapshot({
      numberValue,
      inputValue,
      minValue,
      maxValue,
      canIncrement,
      canDecrement
    });
  }, [numberValue, inputValue, minValue, maxValue, canIncrement, canDecrement, onSnapshot]);

  return null;
}

function DemoScrubLabel({
  highlight,
  onScrubChange,
  onHookEvent
}: {
  highlight: boolean;
  onScrubChange: (scrubbing: boolean) => void;
  onHookEvent: (hook: string, detail: string) => void;
}) {
  let state = useContext(NumberFieldStateContext);
  let [isScrubbing, setScrubbing] = useState(false);
  let rawRef = useRef({accumulated: 12, moved: false});

  let {moveProps} = useMove({
    onMoveStart(e) {
      if (!state || e.pointerType === 'keyboard') {
        return;
      }
      rawRef.current = {
        accumulated: Number.isFinite(state.numberValue) ? state.numberValue : 12,
        moved: false
      };
    },
    onMove(e) {
      if (!state || e.pointerType === 'keyboard') {
        return;
      }
      if (!rawRef.current.moved) {
        rawRef.current.moved = true;
        setScrubbing(true);
        onScrubChange(true);
      }
      let mult = e.shiftKey ? 2 : 0.5;
      rawRef.current.accumulated = clamp(rawRef.current.accumulated + e.deltaX * mult, -180, 180);
      let snapped = snapValueToStep(rawRef.current.accumulated, -180, 180, 1);
      if (snapped !== state.numberValue) {
        state.setNumberValue(snapped);
      }
      onHookEvent('useMove', `onMove({deltaX: ${e.deltaX > 0 ? '+' : ''}${Math.round(e.deltaX)}})`);
    },
    onMoveEnd() {
      if (rawRef.current.moved) {
        setScrubbing(false);
        onScrubChange(false);
        state?.commit();
      }
    }
  });

  let {hoverProps, isHovered} = useHover({
    onHoverChange: isHovered => onHookEvent('useHover', `onHoverChange(${isHovered})`)
  });

  return (
    <Label
      {...mergeProps(moveProps, hoverProps)}
      onDoubleClick={() => {
        if (state) {
          state.setNumberValue(12);
          onHookEvent('useNumberField', 'onChange(12)');
        }
      }}
      style={{touchAction: 'none'}}
      className={`inline-flex items-center gap-1.5 text-sm font-semibold select-none cursor-ew-resize rounded-md px-1.5 -ms-1.5 transition ${
        isScrubbing
          ? `bg-teal-500/20 text-teal-800 dark:text-teal-200 ${highlight ? 'ring-1 ring-teal-500/40' : ''}`
          : highlight
            ? 'bg-teal-500/15 text-teal-800 dark:text-teal-200 ring-1 ring-teal-500/40'
            : isHovered
              ? 'bg-black/5 dark:bg-white/10 text-slate-800 dark:text-slate-100'
              : 'text-slate-600 dark:text-slate-300'
      }`}>
      <MoveHorizontal className="w-3.5 h-3.5 opacity-75" aria-hidden />
      Rotation
    </Label>
  );
}

const HOOK_PILLS = [
  {name: 'useNumberField', href: 'NumberField/useNumberField'},
  {name: 'useSpinButton', href: 'useSpinButton'},
  {name: 'useMove', href: 'useMove'},
  {name: 'usePress', href: 'usePress'},
  {name: 'useFocusRing', href: 'useFocusRing'},
  {name: 'useHover', href: 'useHover'},
  {name: 'useLocale', href: 'useLocale'}
];

export function LayeredArchitecture({
  numberFieldCodeBlock,
  scrubLabelCodeBlock
}: {
  numberFieldCodeBlock: React.ReactNode;
  scrubLabelCodeBlock: React.ReactNode;
}) {
  let [selectedLayer, setSelectedLayer] = useState<LayerId>('components');
  let [value, setValue] = useState(12);
  let [snapshot, setSnapshot] = useState<LiveSnapshot>({
    numberValue: 12,
    inputValue: '12°',
    minValue: -180,
    maxValue: 180,
    canIncrement: true,
    canDecrement: true
  });
  let [activity, setActivity] = useState<ActivitySignals>({
    isHovered: false,
    isFocused: false,
    isFocusVisible: false,
    isScrubbing: false,
    isStepPressed: false,
    activeHook: null,
    lastEvent: 'Interact with the field above'
  });

  let stateActionsRef = useRef<{
    increment: () => void;
    decrement: () => void;
    setValue: (v: number) => void;
  } | null>(null);
  let hookTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (hookTimerRef.current) {
        clearTimeout(hookTimerRef.current);
      }
    };
  }, []);

  let handleSnapshot = React.useCallback((next: LiveSnapshot) => {
    setSnapshot(prev =>
      prev.numberValue === next.numberValue &&
      prev.inputValue === next.inputValue &&
      prev.minValue === next.minValue &&
      prev.maxValue === next.maxValue &&
      prev.canIncrement === next.canIncrement &&
      prev.canDecrement === next.canDecrement
        ? prev
        : next
    );
  }, []);

  let recordHookEvent = (hook: string, detail: string) => {
    setActivity(prev => ({...prev, activeHook: hook, lastEvent: `${hook} → ${detail}`}));
    if (hookTimerRef.current) {
      clearTimeout(hookTimerRef.current);
    }
    hookTimerRef.current = setTimeout(() => {
      setActivity(prev => (prev.activeHook === hook ? {...prev, activeHook: null} : prev));
    }, 900);
  };

  let {hoverProps: groupHoverProps} = useHover({
    onHoverChange: isHovered => {
      setActivity(prev => ({...prev, isHovered}));
      recordHookEvent('useHover', `onHoverChange(${isHovered})`);
    }
  });

  let {focusProps: groupFocusProps, isFocused, isFocusVisible} = useFocusRing({within: true});

  useEffect(() => {
    setActivity(prev => ({...prev, isFocused, isFocusVisible}));
    if (isFocusVisible) {
      recordHookEvent('useFocusRing', 'isFocusVisible: true');
    }
  }, [isFocused, isFocusVisible]);

  let safeAngle = Number.isFinite(snapshot.numberValue)
    ? clamp(snapshot.numberValue, -180, 180)
    : value;

  return (
    <Tabs
      orientation="vertical"
      selectedKey={selectedLayer}
      onSelectionChange={key => setSelectedLayer(key as LayerId)}
      className="grid grid-cols-1 lg:grid-cols-[minmax(0,350px)_1fr] gap-6 items-stretch">
      {/* Left: Stacked layer selector */}
      <TabList aria-label="React Aria architecture layers" className="flex flex-col gap-3">
        {LAYERS.map(layer => {
          let isActive = selectedLayer === layer.id;
          return (
            <Tab
              key={layer.id}
              id={layer.id}
              className={`group text-start cursor-default rounded-2xl p-4 border outline-0 outline-solid focus-visible:outline-2 focus-visible:outline-green-600 dark:focus-visible:outline-green-400 outline-offset-2 ${
                isActive
                  ? `${layer.activeRingClass} border-2 p-[calc(--spacing(4)-1px)] card-shadow-only`
                  : 'border-black/8 dark:border-white/10 bg-white/60 dark:bg-zinc-800/45 hover:bg-white/90 dark:hover:bg-zinc-800/75'
              }`}>
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="flex items-center gap-2">
                  <span className="text-base font-semibold text-gray-900 dark:text-gray-100">
                    {layer.title}
                  </span>
                </span>
                <code
                  className={`text-[11px] font-mono px-2 py-0.5 rounded-full ${layer.pillClass}`}>
                  {layer.pkg}
                </code>
              </div>
              <p className="m-0 text-sm text-gray-600 dark:text-gray-400 leading-snug">
                {layer.summary}
              </p>
            </Tab>
          );
        })}
      </TabList>

      {/* Right: Live NumberField stage + Layer inspector */}
      <div className="flex flex-col bg-white dark:bg-zinc-800/85 dark:backdrop-saturate-200 rounded-2xl card-shadow overflow-hidden">
        {/* Live interactive stage */}
        <div className="p-6 bg-zinc-50/90 dark:bg-zinc-900/60 border-b border-black/8 dark:border-white/10 flex flex-col gap-1">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <NumberField
              aria-label="Rotation"
              value={value}
              onChange={v => {
                setValue(v);
                recordHookEvent('useNumberField', `onChange(${v})`);
              }}
              minValue={-180}
              maxValue={180}
              step={1}
              formatOptions={{style: 'unit', unit: 'degree', unitDisplay: 'narrow'}}
              className="flex flex-col items-start gap-1">
              <StateBridge onSnapshot={handleSnapshot} stateActionsRef={stateActionsRef} />
              <DemoScrubLabel
                highlight={selectedLayer === 'contexts'}
                onScrubChange={isScrubbing => setActivity(prev => ({...prev, isScrubbing}))}
                onHookEvent={recordHookEvent}
              />
              <Group
                render={domProps => (
                  <div {...mergeProps(domProps, groupHoverProps, groupFocusProps)} />
                )}
                className={`inline-flex items-center rounded-lg bg-white dark:bg-zinc-800 border transition shadow-xs overflow-hidden ${
                  isFocusVisible
                    ? 'border-green-600 ring-2 ring-green-500/30'
                    : selectedLayer === 'components'
                      ? 'border-emerald-500/50 dark:border-emerald-400/40'
                      : 'border-black/15 dark:border-white/15'
                }`}>
                <Button
                  slot="decrement"
                  onPressStart={() => {
                    setActivity(prev => ({...prev, isStepPressed: true}));
                    recordHookEvent('useSpinButton', 'onDecrement()');
                  }}
                  onPressEnd={() => setActivity(prev => ({...prev, isStepPressed: false}))}
                  className="inline-flex items-center justify-center w-9 h-9 border-0 border-e border-black/10 dark:border-white/10 bg-transparent text-slate-700 dark:text-slate-200 hover:bg-black/5 dark:hover:bg-white/10 pressed:bg-black/10 dark:pressed:bg-white/15 disabled:opacity-35 transition cursor-default outline-0">
                  <Minus className="w-4 h-4" aria-hidden />
                </Button>
                <Input
                  onKeyDown={e => {
                    if (e.key === 'ArrowUp') {
                      recordHookEvent('useSpinButton', `onIncrement()`);
                    } else if (e.key === 'ArrowDown') {
                      recordHookEvent('useSpinButton', `onDecrement()`);
                    }
                  }}
                  className="w-24 h-9 py-0 px-3 text-center text-sm font-mono font-medium bg-transparent border-0 text-slate-900 dark:text-white outline-0 tabular-nums"
                />
                <Button
                  slot="increment"
                  onPressStart={() => {
                    setActivity(prev => ({...prev, isStepPressed: true}));
                    recordHookEvent('useSpinButton', 'onIncrement()');
                  }}
                  onPressEnd={() => setActivity(prev => ({...prev, isStepPressed: false}))}
                  className="inline-flex items-center justify-center w-9 h-9 border-0 border-s border-black/10 dark:border-white/10 bg-transparent text-slate-700 dark:text-slate-200 hover:bg-black/5 dark:hover:bg-white/10 pressed:bg-black/10 dark:pressed:bg-white/15 disabled:opacity-35 transition cursor-default outline-0">
                  <Plus className="w-4 h-4" aria-hidden />
                </Button>
              </Group>
            </NumberField>

            {/* Live visual preview bound to the NumberField */}
            <div className="flex items-center justify-center px-3 py-1">
              <div
                aria-hidden
                style={{transform: `rotate(${safeAngle}deg)`}}
                className="w-16 h-16 rounded-2xl bg-linear-to-br from-emerald-400 via-teal-500 to-sky-500 shadow-md transition-transform duration-75 flex items-center justify-center text-white text-xs font-mono font-semibold tabular-nums">
                {safeAngle}°
              </div>
            </div>
          </div>

          <p className="m-0 text-xs text-slate-500 dark:text-slate-300">
            Try typing, pressing{' '}
            <kbd className="font-mono px-1 py-0.5 rounded bg-black/6 dark:bg-white/10">↑</kbd> /{' '}
            <kbd className="font-mono px-1 py-0.5 rounded bg-black/6 dark:bg-white/10">↓</kbd>,
            clicking ±, or dragging the <strong>Rotation</strong> label horizontally.
          </p>
        </div>

        {/* Layer-specific live inspector */}
        <div className="p-6 flex-1 flex flex-col justify-between">
          <TabPanel id="components" className="outline-0 flex flex-col gap-4">
            <div>
              <div className="text-sm font-semibold text-slate-500 dark:text-slate-300 mb-1">
                Live styling states
              </div>
              <div className="flex flex-wrap gap-2">
                {[
                  ['data-hovered', activity.isHovered],
                  ['data-focused', activity.isFocused],
                  ['data-focus-visible', activity.isFocusVisible],
                  ['data-pressed', activity.isStepPressed]
                ].map(([attr, active]) => (
                  <span
                    key={attr as string}
                    className={`font-mono text-xs px-2.5 py-1 rounded-full transition ${
                      active
                        ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 font-semibold'
                        : 'bg-zinc-100 dark:bg-zinc-900/60 text-slate-600 dark:text-slate-300'
                    }`}>
                    {attr as string}
                  </span>
                ))}
              </div>
            </div>

            <pre className="rounded-lg bg-zinc-100 dark:bg-zinc-900/80 p-2 text-xs leading-relaxed overflow-x-auto text-slate-800 dark:text-slate-200 border border-black/6 dark:border-white/8">
              {numberFieldCodeBlock}
            </pre>
          </TabPanel>

          <TabPanel id="contexts" className="outline-0 flex flex-col gap-4 h-full">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-500 dark:text-slate-300">
                Custom child reading parent context
              </span>
              <span
                className={`font-mono text-xs px-2.5 py-0.5 rounded-full transition ${
                  activity.isScrubbing
                    ? 'bg-teal-500/20 text-teal-800 dark:text-teal-200 font-semibold'
                    : 'bg-zinc-100 dark:bg-zinc-900/60 text-slate-600 dark:text-slate-300'
                }`}>
                state.setNumberValue({safeAngle})
              </span>
            </div>

            <pre className="rounded-lg bg-zinc-100 dark:bg-zinc-900/80 p-2 text-xs leading-relaxed overflow-x-auto text-slate-800 dark:text-slate-200 border border-black/6 dark:border-white/8">
              {scrubLabelCodeBlock}
            </pre>

            <div className="flex-1" />
            <BaseLink
              href="customization"
              className="inline-flex items-center gap-1 text-sm font-medium text-teal-700 dark:text-teal-400 no-underline hover:underline focus-ring rounded-sm">
              Customization &amp; contexts
              <ArrowRight className="w-4 h-4" aria-hidden />
            </BaseLink>
          </TabPanel>

          <TabPanel id="hooks" className="outline-0 flex flex-col gap-6 h-full">
            <div>
              <div className="text-sm font-semibold text-slate-500 dark:text-slate-300 mb-2">
                Hooks powering this component
              </div>
              <div className="flex flex-wrap gap-2">
                {HOOK_PILLS.map(hook => {
                  let active = activity.activeHook === hook.name;
                  return (
                    <BaseLink
                      key={hook.name}
                      href={hook.href}
                      className={`no-underline font-mono text-xs px-2.5 py-1 rounded-full bg-purple-500/10 dark:bg-purple-400/15 text-purple-800 dark:text-purple-200 hover:bg-purple-500/20 dark:hover:bg-purple-400/25 transition border border-1 focus-ring ${
                        active
                          ? 'font-semibold border-purple-500 dark:border-purple-400'
                          : 'border-transparent'
                      }`}>
                      {hook.name}
                    </BaseLink>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-sm font-semibold text-slate-500 dark:text-slate-300 shrink-0">
                Last event
              </span>
              <code className="text-xs sm:text-[13px] font-mono text-purple-800 dark:text-purple-300 truncate">
                {activity.lastEvent}
              </code>
            </div>
            <div className="flex-1" />
            <BaseLink
              href="hooks"
              className="inline-flex items-center gap-1 text-sm font-medium text-purple-700 dark:text-purple-400 no-underline hover:underline focus-ring rounded-sm">
              Hooks
              <ArrowRight className="w-4 h-4" aria-hidden />
            </BaseLink>
          </TabPanel>

          <TabPanel id="state" className="outline-0 flex flex-col gap-4 h-full">
            <span className="text-sm font-semibold text-slate-500 dark:text-slate-300">
              useNumberFieldState
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {[
                ['numberValue', String(snapshot.numberValue)],
                ['inputValue', JSON.stringify(snapshot.inputValue)],
                ['minValue', String(snapshot.minValue)],
                ['canDecrement', String(snapshot.canDecrement)],
                ['canIncrement', String(snapshot.canIncrement)],
                ['maxValue', String(snapshot.maxValue)]
              ].map(([key, val]) => (
                <div
                  key={key}
                  className="rounded-lg bg-zinc-100 dark:bg-zinc-900/80 px-3 py-2 border border-black/6 dark:border-white/8">
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-300">
                    {key}
                  </div>
                  <div className="text-sm font-mono font-semibold text-sky-800 dark:text-sky-300 tabular-nums">
                    {val}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                onPress={() => {
                  stateActionsRef.current?.decrement();
                  recordHookEvent('useNumberFieldState', 'state.decrement()');
                }}
                isDisabled={!snapshot.canDecrement}
                className="font-mono text-xs px-2.5 py-1 rounded-full bg-sky-500/12 text-sky-800 dark:text-sky-200 hover:bg-sky-500/20 pressed:scale-95 disabled:opacity-40 border-0 cursor-default transition focus-ring">
                state.decrement()
              </Button>
              <Button
                onPress={() => {
                  stateActionsRef.current?.increment();
                  recordHookEvent('useNumberFieldState', 'state.increment()');
                }}
                isDisabled={!snapshot.canIncrement}
                className="font-mono text-xs px-2.5 py-1 rounded-full bg-sky-500/12 text-sky-800 dark:text-sky-200 hover:bg-sky-500/20 pressed:scale-95 disabled:opacity-40 border-0 cursor-default transition focus-ring">
                state.increment()
              </Button>
              <Button
                onPress={() => {
                  stateActionsRef.current?.setValue(12);
                  recordHookEvent('useNumberFieldState', 'state.setNumberValue(12)');
                }}
                className="font-mono text-xs px-2.5 py-1 rounded-full bg-sky-500/12 text-sky-800 dark:text-sky-200 hover:bg-sky-500/20 pressed:scale-95 disabled:opacity-40 border-0 cursor-default transition focus-ring">
                state.setNumberValue(12)
              </Button>
            </div>

            <div className="flex-1" />
            <BaseLink
              href="hooks#architecture"
              className="inline-flex items-center gap-1 w-fit text-sm font-medium text-sky-700 dark:text-sky-400 no-underline hover:underline focus-ring rounded-sm">
              Layered architecture
              <ArrowRight className="w-4 h-4" aria-hidden />
            </BaseLink>
          </TabPanel>
        </div>
      </div>
    </Tabs>
  );
}
