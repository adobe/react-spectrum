import type {
  Collection,
  Direction,
  Key,
  KeyboardDelegate,
  Node,
  RefObject
} from '@react-types/shared';

export interface ColumnCollection<T> extends Collection<Node<T>> {
  getLastRootKey(): Key | null;
  getSiblings(parentKey: Key | null): Node<T>[];
}

export interface ColumnViewKeyboardDelegateOptions<T> {
  collection: ColumnCollection<T>;
  disabledKeys: Set<Key>;
  direction: Direction;
  collator: Intl.Collator;
  ref: RefObject<HTMLElement | null>;
  getFocusedKey: () => Key | null;
}

/**
 * Keyboard delegate for a horizontally oriented Miller-columns tree:
 * - Up/Down move between sibling items in the current column
 * - Right/Left (mirrored in RTL) drill into a folder's child column or step back to its parent
 * - Home/End and PageUp/PageDown stay within the current column
 * - Typeahead searches items within the active column.
 */
export class ColumnViewKeyboardDelegate<T> implements KeyboardDelegate {
  private collection: ColumnCollection<T>;
  private disabledKeys: Set<Key>;
  private direction: Direction;
  private collator: Intl.Collator;
  private ref: RefObject<HTMLElement | null>;
  private getFocusedKey: () => Key | null;

  constructor(options: ColumnViewKeyboardDelegateOptions<T>) {
    this.collection = options.collection;
    this.disabledKeys = options.disabledKeys;
    this.direction = options.direction;
    this.collator = options.collator;
    this.ref = options.ref;
    this.getFocusedKey = options.getFocusedKey;
  }

  private isDisabled(key: Key): boolean {
    if (this.disabledKeys.has(key)) {
      return true;
    }
    return Boolean(this.collection.getItem(key)?.props?.isDisabled);
  }

  private getFirstEnabled(startKey: Key | null): Key | null {
    let key = startKey;
    while (key != null) {
      if (!this.isDisabled(key)) {
        return key;
      }
      key = this.collection.getItem(key)?.nextKey ?? null;
    }
    return null;
  }

  private getLastEnabled(startKey: Key | null): Key | null {
    let key = startKey;
    while (key != null) {
      if (!this.isDisabled(key)) {
        return key;
      }
      key = this.collection.getItem(key)?.prevKey ?? null;
    }
    return null;
  }

  private getParentKey(key: Key): Key | null {
    let parentKey = this.collection.getItem(key)?.parentKey ?? null;
    if (parentKey != null && !this.isDisabled(parentKey)) {
      return parentKey;
    }
    return null;
  }

  private getFirstChildKey(key: Key): Key | null {
    let item = this.collection.getItem(key);
    if (!item || item.firstChildKey == null) {
      return null;
    }
    return this.getFirstEnabled(item.firstChildKey);
  }

  getKeyAbove(key: Key): Key | null {
    let item = this.collection.getItem(key);
    if (!item) {
      return null;
    }
    return this.getLastEnabled(item.prevKey ?? null);
  }

  getKeyBelow(key: Key): Key | null {
    let item = this.collection.getItem(key);
    if (!item) {
      return null;
    }
    return this.getFirstEnabled(item.nextKey ?? null);
  }

  getKeyLeftOf(key: Key): Key | null {
    return this.direction === 'rtl' ? this.getFirstChildKey(key) : this.getParentKey(key);
  }

  getKeyRightOf(key: Key): Key | null {
    return this.direction === 'rtl' ? this.getParentKey(key) : this.getFirstChildKey(key);
  }

  getFirstKey(key?: Key | null, global?: boolean): Key | null {
    if (key != null && !global) {
      let item = this.collection.getItem(key);
      if (item?.parentKey != null) {
        let parent = this.collection.getItem(item.parentKey);
        return this.getFirstEnabled(parent?.firstChildKey ?? null);
      }
    }
    return this.getFirstEnabled(this.collection.getFirstKey());
  }

  getLastKey(key?: Key | null, global?: boolean): Key | null {
    if (key != null && !global) {
      let item = this.collection.getItem(key);
      if (item?.parentKey != null) {
        let parent = this.collection.getItem(item.parentKey);
        return this.getLastEnabled(parent?.lastChildKey ?? null);
      }
    }
    return this.getLastEnabled(this.collection.getLastRootKey());
  }

  private getPageStep(key: Key): number {
    let root = this.ref.current;
    if (!root) {
      return 8;
    }
    let itemEl = root.querySelector<HTMLElement>(`[data-key="${CSS.escape(String(key))}"]`);
    let columnEl = itemEl?.closest<HTMLElement>('.column-view-column');
    if (!itemEl || !columnEl || itemEl.offsetHeight === 0) {
      return 8;
    }
    return Math.max(1, Math.floor(columnEl.clientHeight / itemEl.offsetHeight) - 1);
  }

  getKeyPageAbove(key: Key): Key | null {
    let steps = this.getPageStep(key);
    let current: Key = key;
    for (let i = 0; i < steps; i++) {
      let prev = this.getKeyAbove(current);
      if (prev == null) {
        break;
      }
      current = prev;
    }
    return current === key ? null : current;
  }

  getKeyPageBelow(key: Key): Key | null {
    let steps = this.getPageStep(key);
    let current: Key = key;
    for (let i = 0; i < steps; i++) {
      let next = this.getKeyBelow(current);
      if (next == null) {
        break;
      }
      current = next;
    }
    return current === key ? null : current;
  }

  getKeyForSearch(search: string, fromKey?: Key | null): Key | null {
    let anchorKey = fromKey ?? this.getFocusedKey();
    let parentKey =
      anchorKey != null ? (this.collection.getItem(anchorKey)?.parentKey ?? null) : null;
    let siblings = this.collection.getSiblings(parentKey);
    if (siblings.length === 0) {
      return null;
    }

    let startIndex = 0;
    if (fromKey != null) {
      let fromIndex = siblings.findIndex(item => item.key === fromKey);
      if (fromIndex >= 0) {
        startIndex = (fromIndex + 1) % siblings.length;
      }
    }

    for (let offset = 0; offset < siblings.length; offset++) {
      let item = siblings[(startIndex + offset) % siblings.length];
      if (this.isDisabled(item.key)) {
        continue;
      }
      let prefix = item.textValue.slice(0, search.length);
      if (this.collator.compare(prefix, search) === 0) {
        return item.key;
      }
    }

    return null;
  }
}
