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
import React, {useCallback, useMemo, useState} from 'react';
import {ArrowRight} from 'lucide-react';
import {CalendarDate, parseDate} from '@internationalized/date';
import {SelectionIndicator, Tab, TabList, TabPanel, Tabs} from 'react-aria-components/Tabs';
import {Collection} from 'react-aria-components/Collection';
import type {Key} from '@react-types/shared';
import {useNumberFormatter} from 'react-aria/useNumberFormatter';
import {BaseLink} from '@react-spectrum/s2-docs/src/Link';
import {BezierCurveEditor} from '../examples/bezier-editor/BezierCurveEditor';
import {EventCalendar, type CalendarEvent} from '../examples/event-calendar/EventCalendar';
import {
  SeatMap,
  type SeatData,
  type SeatSectionConfig,
  type SeatTier
} from '../examples/seat-map/SeatMap';
import {Timeline, clamp, type Clip, type Track} from '../examples/timeline-editor/Timeline';
// @ts-ignore
import {scrollFade} from '../../../../../@react-spectrum/s2/style/style-macro' with {type: 'macro'};

interface BehaviorLink {
  label: string;
  href: string;
}

interface ShowcaseTab {
  id: string;
  label: string;
  exampleHref: string;
  behaviors: BehaviorLink[];
  render: () => React.ReactNode;
}

const TIMELINE_TRACKS: Track[] = [
  {id: 'video', name: 'Video', code: 'V1', kind: 'video'},
  {id: 'overlay', name: 'Overlay', code: 'T1', kind: 'overlay'},
  {id: 'audio', name: 'Audio', code: 'A1', kind: 'audio'}
];

const INITIAL_CLIPS: Clip[] = [
  {id: 'clip-intro', track: 'video', label: 'Intro Aerial', start: 0, duration: 5.5},
  {id: 'clip-broll', track: 'video', label: 'Studio B-Roll', start: 6.2, duration: 5.8},
  {id: 'clip-outro', track: 'video', label: 'Sunset Outro', start: 13, duration: 5.2},
  {id: 'clip-title', track: 'overlay', label: 'Opening Title', start: 1, duration: 4},
  {id: 'clip-lower', track: 'overlay', label: 'Lower Third', start: 7.5, duration: 4.5},
  {id: 'clip-music', track: 'audio', label: 'Ambient Synth', start: 0, duration: 11.4},
  {id: 'clip-sfx', track: 'audio', label: 'Swoosh SFX', start: 12.2, duration: 4.2}
];

function TimelineDemo() {
  let [clips, setClips] = useState<Clip[]>(INITIAL_CLIPS);
  let [playhead, setPlayhead] = useState(3.2);
  let [pxPerSecond, setPxPerSecond] = useState(40);
  let [selectedClipId, setSelectedClipId] = useState<string | null>('clip-intro');

  let handleMoveClip = useCallback((clipId: string, start: number) => {
    setClips(prev => prev.map(c => (c.id === clipId ? {...c, start} : c)));
  }, []);

  let handleTrimClip = useCallback((clipId: string, start: number, duration: number) => {
    setClips(prev => prev.map(c => (c.id === clipId ? {...c, start, duration} : c)));
  }, []);

  return (
    <div className="w-full max-w-[780px] mx-auto">
      <Timeline
        tracks={TIMELINE_TRACKS}
        clips={clips}
        duration={20}
        playhead={playhead}
        pxPerSecond={pxPerSecond}
        selectedClipId={selectedClipId}
        onPlayheadChange={t => setPlayhead(clamp(t, 0, 20))}
        onZoomChange={z => setPxPerSecond(clamp(z, 28, 96))}
        onSelectClip={setSelectedClipId}
        onMoveClip={handleMoveClip}
        onTrimClip={handleTrimClip}
      />
    </div>
  );
}

const RESERVED_SEATS = new Set<Key>(['A2', 'A3', 'B6', 'B7', 'C3', 'C4', 'C8', 'D2', 'D7', 'D8']);
const ACCESSIBLE_SEATS = new Set(['D5', 'D6']);

function buildSeatSection(
  id: SeatTier,
  name: string,
  price: number,
  rows: Array<{row: string; left: string[]; right: string[]}>
): SeatSectionConfig {
  return {
    id,
    name,
    price,
    rows: rows.map(row => ({
      row: row.row,
      left: row.left.map(seatId => ({
        id: seatId,
        row: row.row,
        section: name,
        tier: id,
        price,
        accessible: ACCESSIBLE_SEATS.has(seatId)
      })),
      right: row.right.map(seatId => ({
        id: seatId,
        row: row.row,
        section: name,
        tier: id,
        price,
        accessible: ACCESSIBLE_SEATS.has(seatId)
      }))
    }))
  };
}

const SEAT_SECTIONS: SeatSectionConfig[] = [
  buildSeatSection('vip', 'Orchestra VIP', 120, [
    {row: 'A', left: ['A1', 'A2', 'A3'], right: ['A4', 'A5', 'A6']},
    {row: 'B', left: ['B1', 'B2', 'B3', 'B4'], right: ['B5', 'B6', 'B7', 'B8']}
  ]),
  buildSeatSection('standard', 'Main Orchestra', 75, [
    {row: 'C', left: ['C1', 'C2', 'C3', 'C4'], right: ['C5', 'C6', 'C7', 'C8']},
    {row: 'D', left: ['D1', 'D2', 'D3', 'D4', 'D5'], right: ['D6', 'D7', 'D8', 'D9', 'D10']}
  ])
];

function SeatMapDemo() {
  let [selectedKeys, setSelectedKeys] = useState<Set<Key>>(() => new Set(['B4', 'B5']));
  let [activeSeat, setActiveSeat] = useState<SeatData | null>(null);
  let currency = useNumberFormatter({style: 'currency', currency: 'USD', maximumFractionDigits: 0});

  let seatById = useMemo(() => {
    let map = new Map<Key, SeatData>();
    for (let section of SEAT_SECTIONS) {
      for (let row of section.rows) {
        for (let seat of [...row.left, ...(row.right ?? [])]) {
          map.set(seat.id, seat);
        }
      }
    }
    return map;
  }, []);

  let total = [...selectedKeys].reduce<number>(
    (sum, key) => sum + (seatById.get(key)?.price ?? 0),
    0
  );

  return (
    <div className="w-full max-w-[680px] mx-auto flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-sm">
        <span className="font-medium text-gray-900 dark:text-gray-100">
          {activeSeat
            ? `Seat ${activeSeat.id} · ${activeSeat.section} · ${currency.format(activeSeat.price)}`
            : 'Use arrow keys or click seats to select'}
        </span>
        <span className="text-gray-600 dark:text-gray-300 tabular-nums">
          {selectedKeys.size} selected · <strong>{currency.format(total)}</strong>
        </span>
      </div>
      <SeatMap
        aria-label="Concert hall seating chart"
        sections={SEAT_SECTIONS}
        disabledKeys={RESERVED_SEATS}
        selectedKeys={selectedKeys}
        onSelectionChange={setSelectedKeys}
        onHoverSeat={setActiveSeat}
        onFocusSeat={setActiveSeat}
      />
    </div>
  );
}

const DEFAULT_MONTH = new CalendarDate(2026, 12, 1);
const TODAY = new CalendarDate(2026, 12, 9);

const INITIAL_EVENTS: CalendarEvent[] = [
  {
    id: 'evt-1',
    title: 'Design Critique',
    startDate: '2026-12-01',
    startTime: '10:00',
    endTime: '11:00',
    category: 'design',
    location: 'Studio B / Zoom',
    notes: 'Review color contrast updates and component density tokens.'
  },
  {
    id: 'evt-2',
    title: 'API Schema Sync',
    startDate: '2026-12-03',
    startTime: '14:00',
    endTime: '15:00',
    category: 'engineering',
    location: 'Room 402',
    notes: 'Finalize pagination cursors and error payload contracts.'
  },
  {
    id: 'evt-3',
    title: 'Design Sprint',
    startDate: '2026-12-08',
    endDate: '2026-12-10',
    category: 'design',
    location: 'Workshop Hall',
    notes: 'Three-day prototype and usability testing sprint.'
  },
  {
    id: 'evt-4',
    title: 'Beta Launch',
    startDate: '2026-12-15',
    startTime: '09:30',
    endTime: '10:30',
    category: 'launch',
    location: 'All Hands',
    notes: 'Publish release notes and open beta feedback channel.'
  },
  {
    id: 'evt-5',
    title: 'Accessibility Audit',
    startDate: '2026-12-17',
    startTime: '13:00',
    endTime: '14:30',
    category: 'engineering',
    location: 'QA Lab',
    notes: 'Screen reader pass across VoiceOver, NVDA, and TalkBack.'
  },
  {
    id: 'evt-6',
    title: 'Team Retro',
    startDate: '2026-12-22',
    startTime: '15:00',
    endTime: '16:00',
    category: 'meeting',
    location: 'Main Lounge',
    notes: 'Celebrate milestones and plan Q1 priorities.'
  }
];

function EventCalendarDemo() {
  let [events, setEvents] = useState<CalendarEvent[]>(INITIAL_EVENTS);

  let handleMoveEvent = useCallback((eventId: string, nextStartDate: CalendarDate) => {
    setEvents(prev =>
      prev.map(evt => {
        if (evt.id !== eventId) {
          return evt;
        }
        let origStart = parseDate(evt.startDate);
        let origEnd = evt.endDate ? parseDate(evt.endDate) : origStart;
        let spanDays = origEnd.compare(origStart);
        let nextEndDate = spanDays > 0 ? nextStartDate.add({days: spanDays}).toString() : undefined;
        return {
          ...evt,
          startDate: nextStartDate.toString(),
          endDate: nextEndDate
        };
      })
    );
  }, []);

  return (
    <div className="w-full max-w-[920px] mx-auto">
      <EventCalendar
        events={events}
        defaultMonth={DEFAULT_MONTH}
        todayDate={TODAY}
        onMoveEvent={handleMoveEvent}
      />
    </div>
  );
}

const SHOWCASE_TABS: ShowcaseTab[] = [
  {
    id: 'timeline',
    label: 'Timeline Editor',
    exampleHref: 'examples/timeline-editor',
    behaviors: [
      {label: 'useGrid', href: 'useGrid'},
      {label: 'useMove', href: 'useMove'},
      {label: 'useScrollWheel', href: 'useScrollWheel'},
      {label: 'useKeyboard', href: 'useKeyboard'},
      {label: 'useFocusRing', href: 'useFocusRing'},
      {label: 'LiveAnnouncer', href: 'LiveAnnouncer'}
    ],
    render: () => <TimelineDemo />
  },
  {
    id: 'bezier',
    label: 'Bezier Curve Editor',
    exampleHref: 'examples/bezier-editor',
    behaviors: [
      {label: 'use2DSlider', href: 'Slider/use2DSlider'},
      {label: 'useKeyboard', href: 'useKeyboard'},
      {label: 'useResizeObserver', href: 'useResizeObserver'},
      {label: 'NumberField', href: 'NumberField'},
      {label: 'VisuallyHidden', href: 'VisuallyHidden'}
    ],
    render: () => (
      <div className="w-full max-w-[660px] mx-auto">
        <BezierCurveEditor />
      </div>
    )
  },
  {
    id: 'seat-map',
    label: 'Seat Map',
    exampleHref: 'examples/seat-map',
    behaviors: [
      {label: 'useSelectableCollection', href: 'useSelectableCollection'},
      {label: 'KeyboardDelegate', href: 'KeyboardDelegate'},
      {label: 'useHover', href: 'useHover'},
      {label: 'useFocusRing', href: 'useFocusRing'},
      {label: 'useNumberFormatter', href: 'useNumberFormatter'},
      {label: 'LiveAnnouncer', href: 'LiveAnnouncer'}
    ],
    render: () => <SeatMapDemo />
  },
  {
    id: 'calendar',
    label: 'Event Calendar',
    exampleHref: 'examples/event-calendar',
    behaviors: [
      {label: 'useGrid', href: 'useGrid'},
      {label: 'useDrag', href: 'useDrag'},
      {label: 'useDroppableCollection', href: 'useDroppableCollection'},
      {label: 'Popover', href: 'Popover'},
      {label: 'useDateFormatter', href: 'useDateFormatter'},
      {label: 'useKeyboard', href: 'useKeyboard'}
    ],
    render: () => <EventCalendarDemo />
  }
];

export function BehaviorsShowcase() {
  return (
    <Tabs defaultSelectedKey="timeline" className="flex flex-col gap-6">
      <div className="p-1 -m-1">
        <TabList
          aria-label="Custom widget examples"
          items={SHOWCASE_TABS}
          className="inline-flex gap-1 rounded-full bg-black/5 dark:bg-white/10 p-1 overflow-x-auto no-scrollbar">
          {tab => (
            <Tab className="group relative shrink-0 cursor-default rounded-full px-4 py-1.5 text-sm sm:text-base font-medium text-slate-700 dark:text-slate-300 selected:text-slate-950 dark:selected:text-white transition outline-0 focus-visible:outline-2 focus-visible:outline-purple-600 dark:focus-visible:outline-purple-400 outline-offset-2">
              <SelectionIndicator className="absolute inset-0 rounded-full bg-white dark:bg-zinc-800 border-2 border-gray-900 dark:border-slate-200 shadow-xs transition-[translate,width] duration-200 ease-out" />
              <span className="relative z-10 block group-pressed:scale-95 transition">
                {tab.label}
              </span>
            </Tab>
          )}
        </TabList>
      </div>

      <Collection items={SHOWCASE_TABS}>
        {tab => (
          <TabPanel className="outline-0 focus-visible:outline-2 focus-visible:outline-purple-600 rounded-2xl">
            <div className="bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md rounded-2xl card-shadow overflow-hidden">
              <div className="p-4 sm:p-6 md:p-8 overflow-x-auto flex items-center justify-center bg-[#f8f8f8] dark:bg-[#1b1b1b]">
                {tab.render()}
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 border-t border-black/8 dark:border-white/10">
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 min-w-0">
                  <span className="shrink-0 text-sm font-medium text-slate-500 dark:text-slate-400">
                    Composed with
                  </span>
                  <div
                    className={`flex items-center gap-2 overflow-x-auto overflow-y-hidden grow-1 shrink-1 max-w-full no-scrollbar ${scrollFade({x: 20})}`}>
                    {tab.behaviors.map(behavior => (
                      <BaseLink
                        key={behavior.href}
                        href={behavior.href}
                        className="no-underline font-mono text-xs px-2.5 py-1 rounded-full bg-purple-500/10 dark:bg-purple-400/15 text-purple-800 dark:text-purple-200 hover:bg-purple-500/20 dark:hover:bg-purple-400/25 transition focus-ring">
                        {behavior.label}
                      </BaseLink>
                    ))}
                  </div>
                </div>
                <BaseLink
                  href={tab.exampleHref}
                  className="shrink-0 flex items-center gap-1 w-fit text-sm font-medium text-gray-900 dark:text-white hover:bg-black/10 hover:dark:bg-white/10 group no-underline rounded-full px-3 -mx-3 sm:mx-0 py-1 transition focus-ring active:scale-95">
                  View example source
                  <ArrowRight
                    aria-hidden
                    className="inline w-4 h-4 will-change-transform group-hover:translate-x-0.5 transition"
                  />
                </BaseLink>
              </div>
            </div>
          </TabPanel>
        )}
      </Collection>
    </Tabs>
  );
}
