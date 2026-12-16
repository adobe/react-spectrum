import {Collection, DropTarget, Key, KeyboardDelegate, Node} from '@react-types/shared';
import {getChildNodes} from 'react-stately/private/collections/getChildNodes';

export function navigate(
  keyboardDelegate: KeyboardDelegate,
  collection: Collection<Node<unknown>>,
  target: DropTarget | null | undefined,
  direction: 'left' | 'right' | 'up' | 'down' | 'next' | 'previous',
  rtl = false,
  wrap = false,
  isValidTargetNode = (node: Node<unknown>) => node.type === 'item'
): DropTarget | null {
  switch (direction) {
    case 'left':
      return rtl
        ? nextDropTarget(keyboardDelegate, collection, target, wrap, 'left', isValidTargetNode)
        : previousDropTarget(keyboardDelegate, collection, target, wrap, 'left', isValidTargetNode);
    case 'right':
      return rtl
        ? previousDropTarget(keyboardDelegate, collection, target, wrap, 'right', isValidTargetNode)
        : nextDropTarget(keyboardDelegate, collection, target, wrap, 'right', isValidTargetNode);
    case 'up':
      return previousDropTarget(
        keyboardDelegate,
        collection,
        target,
        wrap,
        'up',
        isValidTargetNode
      );
    case 'down':
      return nextDropTarget(keyboardDelegate, collection, target, wrap, 'down', isValidTargetNode);
    case 'previous':
      return previousDropTarget(
        keyboardDelegate,
        collection,
        target,
        wrap,
        null,
        isValidTargetNode
      );
    case 'next':
      return nextDropTarget(keyboardDelegate, collection, target, wrap, null, isValidTargetNode);
  }
}

function nextDropTarget(
  keyboardDelegate: KeyboardDelegate,
  collection: Collection<Node<unknown>>,
  target: DropTarget | null | undefined,
  wrap = false,
  direction: 'left' | 'right' | 'up' | 'down' | null = null,
  isValidTargetNode = (node: Node<unknown>) => node.type === 'item'
): DropTarget | null {
  if (!target) {
    return {
      type: 'root'
    };
  }

  if (target.type === 'root') {
    let nextKey = keyboardDelegate.getFirstKey?.() ?? null;
    if (nextKey != null) {
      return {
        type: 'item',
        key: nextKey,
        dropPosition: 'before'
      };
    }

    return null;
  }

  if (target.type === 'item') {
    let nextCollectionKey = getNextItem(collection, target.key, 'next', isValidTargetNode);
    let nextKey: Key | null | undefined = nextCollectionKey;
    if (direction === 'right') {
      nextKey = keyboardDelegate.getKeyRightOf?.(target.key, {includeDisabled: true});
    } else if (direction === 'left') {
      nextKey = keyboardDelegate.getKeyLeftOf?.(target.key, {includeDisabled: true});
    } else if (direction === 'down') {
      nextKey = keyboardDelegate.getKeyBelow?.(target.key, {includeDisabled: true});
    } else if (direction === 'up') {
      nextKey = keyboardDelegate.getKeyAbove?.(target.key, {includeDisabled: true});
    }

    if (nextKey === target.key) {
      nextKey = null;
    }

    // If the keyboard delegate did not move to the next key in the collection,
    // jump to that key with the same drop position. Otherwise, try the other
    // drop positions on the current key first.
    if (nextKey != null && nextKey !== nextCollectionKey) {
      return {
        type: 'item',
        key: nextKey,
        dropPosition: target.dropPosition
      };
    }

    switch (target.dropPosition) {
      case 'before': {
        return {
          type: 'item',
          key: target.key,
          dropPosition: 'on'
        };
      }
      case 'on': {
        // If there are nested items, traverse to them prior to the "after" position of this target.
        // If the next key is on the same level, then its "before" position is equivalent to this item's "after" position.
        let targetNode = collection.getItem(target.key);
        let nextNode = nextKey != null ? collection.getItem(nextKey) : null;
        if (targetNode && nextNode && nextNode.level >= targetNode.level) {
          return {
            type: 'item',
            key: nextNode.key,
            dropPosition: 'before'
          };
        }

        return {
          type: 'item',
          key: target.key,
          dropPosition: 'after'
        };
      }
      case 'after': {
        // If this is the last sibling in a level, traverse to the parent.
        let targetNode = collection.getItem(target.key);
        let nextItemInSameLevel =
          targetNode?.nextKey != null ? collection.getItem(targetNode.nextKey) : null;
        while (nextItemInSameLevel != null && !isValidTargetNode(nextItemInSameLevel)) {
          nextItemInSameLevel =
            nextItemInSameLevel.nextKey != null
              ? collection.getItem(nextItemInSameLevel.nextKey)
              : null;
        }

        if (targetNode && nextItemInSameLevel == null && targetNode.parentKey != null) {
          // If the parent item has an item after it, use the "before" position.
          let parentNode = collection.getItem(targetNode.parentKey);
          const nextNode =
            parentNode?.nextKey != null ? collection.getItem(parentNode.nextKey) : null;
          if (nextNode && isValidTargetNode(nextNode)) {
            return {
              type: 'item',
              key: nextNode.key,
              dropPosition: 'before'
            };
          }

          if (parentNode && isValidTargetNode(parentNode)) {
            return {
              type: 'item',
              key: parentNode.key,
              dropPosition: 'after'
            };
          }

          if (nextKey != null) {
            return {
              type: 'item',
              key: nextKey,
              dropPosition: 'before'
            };
          }
        }

        if (nextItemInSameLevel) {
          return {
            type: 'item',
            key: nextItemInSameLevel.key,
            dropPosition: 'on'
          };
        }
      }
    }
  }

  if (wrap) {
    return {
      type: 'root'
    };
  }

  return null;
}

function previousDropTarget(
  keyboardDelegate: KeyboardDelegate,
  collection: Collection<Node<unknown>>,
  target: DropTarget | null | undefined,
  wrap = false,
  direction: 'left' | 'right' | 'up' | 'down' | null = null,
  isValidTargetNode = (node: Node<unknown>) => node.type === 'item'
): DropTarget | null {
  // Start after the last root-level item.
  if (!target || (wrap && target.type === 'root')) {
    // Keyboard delegate gets the deepest item but we want the shallowest.
    let prevKey: Key | null = null;
    let lastKey = keyboardDelegate.getLastKey?.();
    while (lastKey != null) {
      let node = collection.getItem(lastKey);
      if (node && !isValidTargetNode(node)) {
        break;
      }
      prevKey = lastKey;
      lastKey = node?.parentKey;
    }

    if (prevKey != null) {
      return {
        type: 'item',
        key: prevKey,
        dropPosition: 'after'
      };
    }

    return null;
  }

  if (target.type === 'item') {
    let prevCollectionKey = getNextItem(collection, target.key, 'previous', isValidTargetNode);
    let prevKey: Key | null | undefined = prevCollectionKey;
    if (direction === 'left') {
      prevKey = keyboardDelegate.getKeyLeftOf?.(target.key, {includeDisabled: true});
    } else if (direction === 'right') {
      prevKey = keyboardDelegate.getKeyRightOf?.(target.key, {includeDisabled: true});
    } else if (direction === 'up') {
      prevKey = keyboardDelegate.getKeyAbove?.(target.key, {includeDisabled: true});
    } else if (direction === 'down') {
      prevKey = keyboardDelegate.getKeyBelow?.(target.key, {includeDisabled: true});
    }

    if (prevKey === target.key) {
      prevKey = null;
    }

    // If the keyboard delegate did not move to the next key in the collection,
    // jump to that key with the same drop position. Otherwise, try the other
    // drop positions on the current key first.
    if (prevKey != null && prevKey !== prevCollectionKey) {
      return {
        type: 'item',
        key: prevKey,
        dropPosition: target.dropPosition
      };
    }

    switch (target.dropPosition) {
      case 'before': {
        // Move after the last child of the previous item.
        let targetNode = collection.getItem(target.key);
        if (targetNode && targetNode.prevKey != null) {
          let lastChild = getLastChild(collection, targetNode.prevKey, isValidTargetNode);
          if (lastChild) {
            return lastChild;
          }
        }

        if (prevKey != null) {
          return {
            type: 'item',
            key: prevKey,
            dropPosition: 'on'
          };
        }

        return {
          type: 'root'
        };
      }
      case 'on': {
        return {
          type: 'item',
          key: target.key,
          dropPosition: 'before'
        };
      }
      case 'after': {
        // Move after the last child of this item.
        let lastChild = getLastChild(collection, target.key, isValidTargetNode);
        if (lastChild) {
          return lastChild;
        }

        return {
          type: 'item',
          key: target.key,
          dropPosition: 'on'
        };
      }
    }
  }

  if (target.type !== 'root') {
    return {
      type: 'root'
    };
  }

  return null;
}

function getLastChild(
  collection: Collection<Node<unknown>>,
  key: Key,
  isValidTargetNode: (node: Node<unknown>) => boolean
): DropTarget | null {
  // getChildNodes still returns child tree items even when the item is collapsed.
  // Checking if the next item has a greater level is a silly way to determine if the item is expanded.
  let targetNode = collection.getItem(key);
  let nextKey = getNextItem(collection, key, 'next', isValidTargetNode);
  let nextNode = nextKey != null ? collection.getItem(nextKey) : null;
  if (targetNode && nextNode && nextNode.level > targetNode.level) {
    let lastChild: Node<unknown> | null = null;
    if ('lastChildKey' in targetNode) {
      lastChild =
        targetNode.lastChildKey != null ? collection.getItem(targetNode.lastChildKey) : null;
      while (lastChild && !isValidTargetNode(lastChild) && lastChild.prevKey != null) {
        lastChild = collection.getItem(lastChild.prevKey)!;
      }
    } else {
      lastChild =
        Array.from(targetNode.childNodes).findLast(item => isValidTargetNode(item)) || null;
    }

    if (lastChild) {
      return {
        type: 'item',
        key: lastChild.key,
        dropPosition: 'after'
      };
    }
  }

  return null;
}

function findFirstValidDescendant(
  collection: Collection<Node<unknown>>,
  node: Node<unknown>,
  isValidTargetNode: (node: Node<unknown>) => boolean
): Key | null {
  if (!node.hasChildNodes) {
    return null;
  }

  for (let child of getChildNodes(node, collection)) {
    if (isValidTargetNode(child)) {
      return child.key;
    }

    let descendant = findFirstValidDescendant(collection, child, isValidTargetNode);
    if (descendant != null) {
      return descendant;
    }
  }

  return null;
}

function findLastValidDescendant(
  collection: Collection<Node<unknown>>,
  node: Node<unknown>,
  isValidTargetNode: (node: Node<unknown>) => boolean
): Key | null {
  if (!node.hasChildNodes) {
    return null;
  }

  let children = Array.from(getChildNodes(node, collection));
  for (let i = children.length - 1; i >= 0; i--) {
    let child = children[i];
    if (isValidTargetNode(child)) {
      return child.key;
    }

    let descendant = findLastValidDescendant(collection, child, isValidTargetNode);
    if (descendant != null) {
      return descendant;
    }
  }

  return null;
}

// Find the next or previous valid target node in a collection, skipping over other types of nodes (e.g. content).
function getNextItem(
  collection: Collection<Node<unknown>>,
  key: Key,
  direction: 'next' | 'previous',
  isValidTargetNode: (node: Node<unknown>) => boolean
): Key | null {
  let getAdjacentKey =
    direction === 'next'
      ? (k: Key) => collection.getKeyAfter(k)
      : (k: Key) => collection.getKeyBefore(k);

  let nextCollectionKey = getAdjacentKey(key);
  let nextCollectionNode = nextCollectionKey != null ? collection.getItem(nextCollectionKey) : null;
  while (nextCollectionNode && !isValidTargetNode(nextCollectionNode)) {
    nextCollectionKey = getAdjacentKey(nextCollectionNode.key);
    nextCollectionNode = nextCollectionKey != null ? collection.getItem(nextCollectionKey) : null;
  }

  if (nextCollectionKey != null) {
    return nextCollectionKey;
  }

  // In collections like GridCollection, getKeyAfter/getKeyBefore on child nodes (e.g. cells)
  // stops at the row boundary. Walk up through non-valid parent containers to find the next
  // valid node in sibling containers.
  let findDescendant = direction === 'next' ? findFirstValidDescendant : findLastValidDescendant;
  let node = collection.getItem(key);
  let parent = node?.parentKey != null ? collection.getItem(node.parentKey) : null;
  while (parent && !isValidTargetNode(parent)) {
    let siblingKey = direction === 'next' ? parent.nextKey : parent.prevKey;
    while (siblingKey != null) {
      let sibling = collection.getItem(siblingKey);
      if (!sibling || sibling.parentKey !== parent.parentKey) {
        break;
      }
      if (isValidTargetNode(sibling)) {
        return sibling.key;
      }
      let descendant = findDescendant(collection, sibling, isValidTargetNode);
      if (descendant != null) {
        return descendant;
      }
      siblingKey = direction === 'next' ? sibling.nextKey : sibling.prevKey;
    }
    parent = parent.parentKey != null ? collection.getItem(parent.parentKey) : null;
  }

  return null;
}
