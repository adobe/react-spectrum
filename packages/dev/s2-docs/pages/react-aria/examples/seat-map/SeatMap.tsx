'use client';
import React, {useEffect, useId, useMemo, useRef} from 'react';
import {useMultipleSelectionState} from 'react-stately/useMultipleSelectionState';
import {SelectionManager} from 'react-stately/private/selection/SelectionManager';
import {ListCollection} from 'react-stately/private/list/ListCollection';
import {useSelectableCollection} from 'react-aria/private/selection/useSelectableCollection';
import {useSelectableItem} from 'react-aria/private/selection/useSelectableItem';
import {DOMLayoutDelegate} from 'react-aria/private/selection/DOMLayoutDelegate';
import {announce} from 'react-aria/private/live-announcer/LiveAnnouncer';
import {useCollator} from 'react-aria/useCollator';
import {useFocusRing} from 'react-aria/useFocusRing';
import {useHover} from 'react-aria/useHover';
import {useNumberFormatter} from 'react-aria/useNumberFormatter';
import {mergeProps} from 'react-aria/mergeProps';
import {Accessibility} from 'lucide-react';
import type {Key, Node, Selection} from '@react-types/shared';
import {SpatialKeyboardDelegate} from './SpatialKeyboardDelegate';
import './SeatMap.css';

export type SeatTier = 'vip' | 'standard' | 'balcony';

export interface SeatData {
  id: string;
  row: string;
  section: string;
  tier: SeatTier;
  price: number;
  viewQuality?: string;
  accessible?: boolean;
}

export interface SeatRowConfig {
  row: string;
  left: SeatData[];
  right?: SeatData[];
  aisleGap?: number;
}

export interface SeatSectionConfig {
  id: string;
  name: string;
  price: number;
  rows: SeatRowConfig[];
}

export interface SeatMapProps {
  /** Seating sections rendered from front (stage) to back. */
  sections: SeatSectionConfig[];
  /** Seat IDs that are already reserved or unavailable. */
  disabledKeys?: Iterable<Key>;
  /** Currently selected seat IDs (controlled). */
  selectedKeys?: Selection;
  /** Initial selected seat IDs (uncontrolled). */
  defaultSelectedKeys?: Selection;
  /** Called when the set of selected seats changes. */
  onSelectionChange?: (keys: Set<Key>) => void;
  /** Called when the pointer enters or leaves a seat. */
  onHoverSeat?: (seat: SeatData | null) => void;
  /** Called when keyboard focus moves to or leaves a seat. */
  onFocusSeat?: (seat: SeatData | null) => void;
  /** Accessible label for the seating chart listbox. */
  'aria-label'?: string;
  /** Label displayed on the decorative stage banner above the seats. */
  stageLabel?: string;
  /** ISO 4217 currency code for formatting seat prices. */
  currency?: string;
}

export function SeatMap({
  sections,
  disabledKeys,
  selectedKeys,
  defaultSelectedKeys,
  onSelectionChange,
  onHoverSeat,
  onFocusSeat,
  'aria-label': ariaLabel = 'Seating chart',
  stageLabel = 'Stage',
  currency = 'USD'
}: SeatMapProps) {
  let seats = useMemo(
    () =>
      sections.flatMap(section => section.rows.flatMap(row => [...row.left, ...(row.right ?? [])])),
    [sections]
  );

  let collection = useMemo(
    () =>
      new ListCollection<SeatData>(
        seats.map(
          (seat, index): Node<SeatData> => ({
            type: 'item',
            key: seat.id,
            value: seat,
            level: 0,
            hasChildNodes: false,
            childNodes: [],
            rendered: seat.id,
            textValue: seat.id,
            index
          })
        )
      ),
    [seats]
  );

  let disabledKeySet = useMemo(() => new Set(disabledKeys), [disabledKeys]);

  let currencyFormatter = useNumberFormatter({
    style: 'currency',
    currency,
    maximumFractionDigits: 0
  });

  let prevSelectionRef = useRef<Set<Key>>(new Set());

  let handleSelectionChange = (nextKeys: Selection) => {
    let next = new Set<Key>();
    if (nextKeys === 'all') {
      for (let seat of seats) {
        if (!disabledKeySet.has(seat.id)) {
          next.add(seat.id);
        }
      }
    } else {
      for (let key of nextKeys) {
        if (!disabledKeySet.has(key)) {
          next.add(key);
        }
      }
    }

    let prev = prevSelectionRef.current;
    let added = [...next].filter(k => !prev.has(k));
    let removed = [...prev].filter(k => !next.has(k));
    let nextTotal = [...next].reduce(
      (sum, key) => sum + (collection.getItem(key)?.value?.price ?? 0),
      0
    );

    if (next.size === 0 && prev.size > 0) {
      announce('Selection cleared. 0 seats selected.', 'polite');
    } else if (added.length === 1 && removed.length === 0) {
      let seat = collection.getItem(added[0])?.value;
      if (seat) {
        announce(
          `Added seat ${seat.id}, ${seat.section}, ${currencyFormatter.format(seat.price)}. ${next.size} selected, total ${currencyFormatter.format(nextTotal)}.`,
          'polite'
        );
      }
    } else if (removed.length === 1 && added.length === 0) {
      let seat = collection.getItem(removed[0])?.value;
      if (seat) {
        announce(
          `Removed seat ${seat.id}. ${next.size} selected, total ${currencyFormatter.format(nextTotal)}.`,
          'polite'
        );
      }
    } else if (added.length > 0 || removed.length > 0) {
      announce(
        `${next.size} ${next.size === 1 ? 'seat' : 'seats'} selected, total ${currencyFormatter.format(nextTotal)}.`,
        'polite'
      );
    }

    onSelectionChange?.(next);
  };

  let selectionState = useMultipleSelectionState({
    selectionMode: 'multiple',
    selectedKeys,
    defaultSelectedKeys,
    onSelectionChange: handleSelectionChange,
    disabledKeys: disabledKeySet
  });

  let currentSelected = useMemo(() => {
    if (selectionState.selectedKeys === 'all') {
      return new Set<Key>(seats.filter(s => !disabledKeySet.has(s.id)).map(s => s.id));
    }
    return new Set<Key>(selectionState.selectedKeys);
  }, [selectionState.selectedKeys, seats, disabledKeySet]);
  prevSelectionRef.current = currentSelected;

  let manager = useMemo(
    () => new SelectionManager(collection, selectionState),
    [collection, selectionState]
  );

  let ref = useRef<HTMLDivElement>(null);
  let stageGradientId = useId();
  let collator = useCollator({usage: 'search', sensitivity: 'base'});
  let layoutDelegate = useMemo(() => new DOMLayoutDelegate(ref), []);
  let keyboardDelegate = useMemo(
    () => new SpatialKeyboardDelegate(collection, manager.disabledKeys, layoutDelegate, collator),
    [collection, manager.disabledKeys, layoutDelegate, collator]
  );

  let {collectionProps} = useSelectableCollection({
    ref,
    selectionManager: manager,
    keyboardDelegate,
    disallowSelectAll: true
  });

  let hoveredKeyRef = useRef<Key | null>(null);
  let handleHoverChange = (seat: SeatData, isHovered: boolean) => {
    if (isHovered) {
      hoveredKeyRef.current = seat.id;
      onHoverSeat?.(seat);
    } else if (hoveredKeyRef.current === seat.id) {
      hoveredKeyRef.current = null;
      onHoverSeat?.(null);
    }
  };

  let onFocusSeatRef = useRef(onFocusSeat);
  onFocusSeatRef.current = onFocusSeat;
  let focusedKey = manager.isFocused ? manager.focusedKey : null;
  useEffect(() => {
    let seat = focusedKey != null ? (collection.getItem(focusedKey)?.value ?? null) : null;
    onFocusSeatRef.current?.(seat);
  }, [focusedKey, collection]);

  return (
    <div className="seat-map-auditorium">
      <div className="seat-map-stage" aria-hidden="true">
        <svg className="seat-map-stage-arc" viewBox="0 0 440 36" preserveAspectRatio="none">
          <defs>
            <linearGradient id={stageGradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--tint-700)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--tint-700)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d="M 16 10 Q 220 34 424 10 L 424 36 L 16 36 Z" fill={`url(#${stageGradientId})`} />
          <path d="M 16 10 Q 220 34 424 10" className="seat-map-stage-curve" />
        </svg>
        <span className="seat-map-stage-label">{stageLabel}</span>
      </div>

      <div
        {...collectionProps}
        ref={ref}
        role="listbox"
        aria-label={ariaLabel}
        aria-multiselectable="true"
        className="seat-map-sections">
        {sections.map(section => (
          <SeatSection
            key={section.id}
            section={section}
            collection={collection}
            manager={manager}
            currencyFormatter={currencyFormatter}
            onHoverChange={handleHoverChange}
          />
        ))}
      </div>
    </div>
  );
}

interface SeatSectionProps {
  section: SeatSectionConfig;
  collection: ListCollection<SeatData>;
  manager: SelectionManager;
  currencyFormatter: Intl.NumberFormat;
  onHoverChange: (seat: SeatData, isHovered: boolean) => void;
}

function SeatSection({
  section,
  collection,
  manager,
  currencyFormatter,
  onHoverChange
}: SeatSectionProps) {
  let headingId = useId();

  return (
    <div role="group" aria-labelledby={headingId} className="seat-map-section">
      <div
        id={headingId}
        role="presentation"
        className="seat-section-label"
        onMouseDown={e => e.preventDefault()}>
        <span>{section.name}</span>
        <span aria-hidden="true">·</span>
        <span className="seat-map-section-price">{currencyFormatter.format(section.price)}</span>
      </div>

      {section.rows.map(row => {
        let right = row.right ?? [];
        let aisleGap = row.aisleGap ?? 0;
        let seatCount = row.left.length + right.length;
        let getCurve = (slotIndex: number) => {
          let normalized = (slotIndex - (seatCount - 1) / 2) / Math.max((seatCount - 1) / 2, 1);
          return Math.round((1 - normalized * normalized) * 10);
        };

        return (
          <div key={row.row} role="presentation" className="seat-map-row">
            <span className="seat-map-row-label" aria-hidden="true">
              {row.row}
            </span>

            <div role="presentation" className="seat-map-row-seats">
              {row.left.map((seat, i) => (
                <SeatOption
                  key={seat.id}
                  item={collection.getItem(seat.id)!}
                  manager={manager}
                  curveOffset={getCurve(i)}
                  priceLabel={currencyFormatter.format(seat.price)}
                  onHoverChange={hovered => onHoverChange(seat, hovered)}
                />
              ))}

              {aisleGap > 0 && (
                <div className="seat-map-aisle" style={{width: aisleGap}} aria-hidden="true" />
              )}

              {right.map((seat, i) => (
                <SeatOption
                  key={seat.id}
                  item={collection.getItem(seat.id)!}
                  manager={manager}
                  curveOffset={getCurve(row.left.length + i)}
                  priceLabel={currencyFormatter.format(seat.price)}
                  onHoverChange={hovered => onHoverChange(seat, hovered)}
                />
              ))}
            </div>

            <span className="seat-map-row-label" aria-hidden="true">
              {row.row}
            </span>
          </div>
        );
      })}
    </div>
  );
}

interface SeatOptionProps {
  item: Node<SeatData>;
  manager: SelectionManager;
  curveOffset: number;
  priceLabel: string;
  onHoverChange: (isHovered: boolean) => void;
}

function SeatOption({item, manager, curveOffset, priceLabel, onHoverChange}: SeatOptionProps) {
  let ref = useRef<HTMLDivElement>(null);
  let {itemProps, isSelected, isDisabled, isPressed} = useSelectableItem({
    selectionManager: manager,
    key: item.key,
    ref
  });
  let {hoverProps, isHovered} = useHover({onHoverChange});
  let {isFocusVisible, focusProps} = useFocusRing();
  let seat = item.value!;

  let accessibleLabel = [
    `Seat ${seat.id}`,
    seat.section,
    seat.accessible ? 'wheelchair accessible' : null,
    isDisabled ? 'reserved' : priceLabel
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div
      {...mergeProps(itemProps, hoverProps, focusProps)}
      ref={ref}
      role="option"
      aria-label={accessibleLabel}
      aria-selected={isSelected}
      aria-disabled={isDisabled || undefined}
      className="seat"
      style={{'--seat-curve': `${curveOffset}px`} as React.CSSProperties}
      data-tier={seat.tier}
      data-accessible={seat.accessible || undefined}
      data-selected={isSelected || undefined}
      data-disabled={isDisabled || undefined}
      data-hovered={isHovered || undefined}
      data-pressed={isPressed || undefined}
      data-focus-visible={isFocusVisible || undefined}>
      <span>{seat.id}</span>
      {seat.accessible && (
        <span className="seat-accessible-icon" aria-hidden="true">
          <Accessibility size={9} />
        </span>
      )}
    </div>
  );
}
