import type {Key} from '@react-types/shared';
import {
  GridKeyboardDelegate,
  type GridKeyboardDelegateOptions
} from 'react-aria/private/grid/GridKeyboardDelegate';
import {GridCollection} from 'react-stately/private/grid/GridCollection';
import {type CalendarWeekEvent, getTimeMinutes} from './utils';

/**
 * 2D spatial keyboard delegate for a vertical week calendar grid where each grid row
 * represents a day column and each grid cell is an event ordered chronologically.
 *
 * - Up/Down moves between events within the same day.
 * - Left/Right moves to the temporally closest event in an adjacent non-empty day.
 */
export class WeekCalendarKeyboardDelegate extends GridKeyboardDelegate<
  CalendarWeekEvent,
  GridCollection<CalendarWeekEvent>
> {
  constructor(options: GridKeyboardDelegateOptions<GridCollection<CalendarWeekEvent>>) {
    super(options);
  }

  private findInSameDay(key: Key, step: -1 | 1): Key | null {
    let item = this.collection.getItem(key);
    if (!item || item.type !== 'cell' || item.parentKey == null) {
      return null;
    }

    let parent = this.collection.getItem(item.parentKey);
    if (!parent) {
      return null;
    }

    let cells = [...parent.childNodes];
    let idx = cells.findIndex(c => c.key === key);
    let nextIdx = idx + step;
    if (idx !== -1 && nextIdx >= 0 && nextIdx < cells.length) {
      return cells[nextIdx].key;
    }
    return null;
  }

  private findInAdjacentDay(key: Key, step: -1 | 1): Key | null {
    let item = this.collection.getItem(key);
    if (!item || item.type !== 'cell' || !item.value) {
      return null;
    }

    let currentMid = (getTimeMinutes(item.value.start) + getTimeMinutes(item.value.end)) / 2;
    let dayIndex = this.collection.rows.findIndex(r => r.key === item.parentKey);
    if (dayIndex === -1) {
      return null;
    }

    let idx = dayIndex + step;
    while (idx >= 0 && idx < this.collection.rows.length) {
      let candidates = [...this.collection.rows[idx].childNodes];
      if (candidates.length > 0) {
        let best = candidates[0];
        let bestDist = Infinity;
        for (let cell of candidates) {
          if (!cell.value) {
            continue;
          }
          let mid = (getTimeMinutes(cell.value.start) + getTimeMinutes(cell.value.end)) / 2;
          let dist = Math.abs(mid - currentMid);
          if (dist < bestDist) {
            bestDist = dist;
            best = cell;
          }
        }
        return best.key;
      }
      idx += step;
    }

    return null;
  }

  override getKeyAbove(key: Key): Key | null {
    return this.findInSameDay(key, -1);
  }

  override getKeyBelow(key: Key): Key | null {
    return this.findInSameDay(key, 1);
  }

  override getKeyLeftOf(key: Key): Key | null {
    return this.findInAdjacentDay(key, this.direction === 'rtl' ? 1 : -1);
  }

  override getKeyRightOf(key: Key): Key | null {
    return this.findInAdjacentDay(key, this.direction === 'rtl' ? -1 : 1);
  }

  override getFirstKey(fromKey?: Key, global?: boolean): Key | null {
    if (fromKey != null && !global) {
      let item = this.collection.getItem(fromKey);
      if (item?.type === 'cell' && item.parentKey != null) {
        let parent = this.collection.getItem(item.parentKey);
        let first = parent ? [...parent.childNodes][0] : undefined;
        return first?.key ?? null;
      }
    }

    for (let row of this.collection.rows) {
      let first = [...row.childNodes][0];
      if (first) {
        return first.key;
      }
    }
    return null;
  }

  override getLastKey(fromKey?: Key, global?: boolean): Key | null {
    if (fromKey != null && !global) {
      let item = this.collection.getItem(fromKey);
      if (item?.type === 'cell' && item.parentKey != null) {
        let parent = this.collection.getItem(item.parentKey);
        let cells = parent ? [...parent.childNodes] : [];
        return cells[cells.length - 1]?.key ?? null;
      }
    }

    for (let i = this.collection.rows.length - 1; i >= 0; i--) {
      let cells = [...this.collection.rows[i].childNodes];
      if (cells.length > 0) {
        return cells[cells.length - 1].key;
      }
    }
    return null;
  }

  override getKeyForSearch(search: string, fromKey?: Key): Key | null {
    if (!this.collator) {
      return null;
    }

    let allCells = this.collection.rows.flatMap(row => [...row.childNodes]);
    if (allCells.length === 0) {
      return null;
    }

    let startIndex = 0;
    if (fromKey != null) {
      let fromIndex = allCells.findIndex(c => c.key === fromKey);
      if (fromIndex !== -1) {
        startIndex = (fromIndex + 1) % allCells.length;
      }
    }

    for (let i = 0; i < allCells.length; i++) {
      let cell = allCells[(startIndex + i) % allCells.length];
      if (
        cell.textValue &&
        this.collator.compare(cell.textValue.slice(0, search.length), search) === 0
      ) {
        return cell.key;
      }
    }
    return null;
  }
}
