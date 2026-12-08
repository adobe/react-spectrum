import type {Collection, Key, KeyboardDelegate, LayoutDelegate, Node} from '@react-types/shared';

export class SpatialKeyboardDelegate<T> implements KeyboardDelegate {
  constructor(
    private collection: Collection<Node<T>>,
    private disabledKeys: Set<Key>,
    private layoutDelegate: LayoutDelegate,
    private collator: Intl.Collator
  ) {}

  private findNearest(
    fromKey: Key,
    direction: 'up' | 'down' | 'left' | 'right',
    includeDisabled = false
  ): Key | null {
    let origin = this.layoutDelegate.getItemRect(fromKey);
    if (!origin) {
      return null;
    }

    let ox = origin.x + origin.width / 2;
    let oy = origin.y + origin.height / 2;
    // Allow subtle row curvature within the same row while separating adjacent rows vertically.
    let rowBand = origin.height * 0.6;
    let bestKey: Key | null = null;
    let bestScore = Infinity;

    for (let key of this.collection.getKeys()) {
      if (key === fromKey || (!includeDisabled && this.disabledKeys.has(key))) {
        continue;
      }

      let rect = this.layoutDelegate.getItemRect(key);
      if (!rect) {
        continue;
      }

      let dx = rect.x + rect.width / 2 - ox;
      let dy = rect.y + rect.height / 2 - oy;
      let primary = 0;
      let cross = 0;

      if (direction === 'up' && dy < -rowBand) {
        primary = -dy;
        cross = Math.abs(dx);
      } else if (direction === 'down' && dy > rowBand) {
        primary = dy;
        cross = Math.abs(dx);
      } else if (direction === 'left' && dx < -4 && Math.abs(dy) <= rowBand) {
        primary = -dx;
        cross = Math.abs(dy);
      } else if (direction === 'right' && dx > 4 && Math.abs(dy) <= rowBand) {
        primary = dx;
        cross = Math.abs(dy);
      } else {
        continue;
      }

      let score = primary + cross * 2.5;
      if (score < bestScore) {
        bestScore = score;
        bestKey = key;
      }
    }

    return bestKey;
  }

  private findRowEdge(fromKey: Key, edge: 'start' | 'end'): Key | null {
    let origin = this.layoutDelegate.getItemRect(fromKey);
    if (!origin) {
      return null;
    }

    let oy = origin.y + origin.height / 2;
    let rowBand = origin.height * 0.6;
    let bestKey: Key | null = null;
    let bestX = edge === 'start' ? Infinity : -Infinity;

    for (let key of this.collection.getKeys()) {
      if (this.disabledKeys.has(key)) {
        continue;
      }
      let rect = this.layoutDelegate.getItemRect(key);
      if (!rect) {
        continue;
      }
      let cy = rect.y + rect.height / 2;
      if (Math.abs(cy - oy) <= rowBand) {
        if ((edge === 'start' && rect.x < bestX) || (edge === 'end' && rect.x > bestX)) {
          bestX = rect.x;
          bestKey = key;
        }
      }
    }

    return bestKey;
  }

  getKeyAbove(key: Key, options?: {includeDisabled?: boolean}): Key | null {
    return this.findNearest(key, 'up', options?.includeDisabled);
  }

  getKeyBelow(key: Key, options?: {includeDisabled?: boolean}): Key | null {
    return this.findNearest(key, 'down', options?.includeDisabled);
  }

  getKeyLeftOf(key: Key, options?: {includeDisabled?: boolean}): Key | null {
    return this.findNearest(key, 'left', options?.includeDisabled);
  }

  getKeyRightOf(key: Key, options?: {includeDisabled?: boolean}): Key | null {
    return this.findNearest(key, 'right', options?.includeDisabled);
  }

  getFirstKey(key?: Key | null, global?: boolean): Key | null {
    if (key != null && !global) {
      return this.findRowEdge(key, 'start');
    }
    let first = this.collection.getFirstKey();
    while (first != null && this.disabledKeys.has(first)) {
      first = this.collection.getKeyAfter(first);
    }
    return first;
  }

  getLastKey(key?: Key | null, global?: boolean): Key | null {
    if (key != null && !global) {
      return this.findRowEdge(key, 'end');
    }
    let last = this.collection.getLastKey();
    while (last != null && this.disabledKeys.has(last)) {
      last = this.collection.getKeyBefore(last);
    }
    return last;
  }

  getKeyForSearch(search: string, fromKey?: Key | null): Key | null {
    let key = fromKey != null ? this.collection.getKeyAfter(fromKey) : this.getFirstKey(null, true);
    while (key != null) {
      let item = this.collection.getItem(key);
      if (item && !this.disabledKeys.has(key)) {
        let prefix = item.textValue.slice(0, search.length);
        if (this.collator.compare(prefix, search) === 0) {
          return key;
        }
      }
      key = this.collection.getKeyAfter(key);
    }
    return null;
  }
}
