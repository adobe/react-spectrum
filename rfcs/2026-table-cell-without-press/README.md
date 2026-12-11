<!-- Copyright 2026 Adobe. All rights reserved.
This file is licensed to you under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License. You may obtain a copy
of the License at http://www.apache.org/licenses/LICENSE-2.0
Unless required by applicable law or agreed to in writing, software distributed under
the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
OF ANY KIND, either express or implied. See the License for the specific language
governing permissions and limitations under the License. -->

- Start Date: 2026-12-04
- RFC PR: (leave this empty, to be filled in later)
- Authors: Dmitrii Kamenskikh

# Lighter RAC Table cells without unused press handling

## Summary

Every RAC `Cell` calls `useTableCell` → `useGridCell` → `useSelectableItem`, which sets up two `usePress` instances (one directly, one inside `useLongPress`), `useLongPress` itself and `useRouter`. In RAC and S2 tables none of their handlers are ever attached to the cell element: there is no cell selection and no `onCellAction`, so presses are handled by the row. This RFC proposes a private `useTableCellWithoutPress` hook for the RAC `Cell` that keeps all of the cell's focus, keyboard and child-interaction behavior and skips the unused press machinery.

In production React this cuts hooks per body cell from 127 to 60, retained JS heap by 8.9 KB per mounted cell (−39% for non-virtualized tables), selection-change re-renders by 34% and main-thread time while scrolling a virtualized table by 14%.

## Motivation

Large tables are dominated by cells: a 1,000 row × 10 column table mounts 10,000 cells and only 1,000 rows. Each RAC `Cell` currently carries roughly twice as many hooks as it needs, along with the closures, global listener maps and effects they allocate on every render.

`useSelectableItem` only spreads the press props on the element when one of these holds:

```ts
allowsSelection || hasPrimaryAction || (shouldUseVirtualFocus && !isDisabled)
```

For a table cell none of them can be true in RAC or S2:

- `allowsSelection` is `false`: `SelectionManager.canSelectItem` returns `false` for `type === 'cell'` unless `allowsCellSelection` is set, and nothing in the repository sets it (`useGridState` creates the `SelectionManager` without it).
- `hasPrimaryAction` is `false`: the action comes from `onCellAction` or an `href` on the cell. RAC `Table` does not type or pass `onCellAction`, S2 `TableView` and `TreeView` omit it from their props, and `CellProps` has no `href`.
- `shouldUseVirtualFocus` is never forwarded by `useGridCell`.

Since `longPressEnabled = hasAction && allowsSelection`, the long press props are not spread either. The cell's `isPressed` is therefore always `false`, and no style in S2, the starters or the Tailwind starter depends on `isPressed` or `data-pressed` on cells (they do on rows).

Yet all of these hooks still run on every render of every cell. Measured hook counts for one body cell (all function component fibers between the cell element and its row):

| | Hooks per body cell | Hooks per row |
|---|---|---|
| Today | 127 | 196 |
| Proposed | 60 | 196 |

## Detailed Design

### What the cell actually needs from `useSelectableItem`

| Part | Needed? |
|---|---|
| `usePress` (×2), `useLongPress`, `useRouter`, `onDoubleClick`, `onDragStartCapture`, link `onClick` | No. Never attached or no-ops for cells |
| `useId` (auto `id`) | Kept. Not referenced by ARIA for non-row-header cells, but removing it would change the DOM |
| Roving `tabIndex` and `onFocus` → `setFocusedKey` | Yes |
| Effect that focuses the cell when it becomes `focusedKey`, and the effect that clears `focusedKey` when the cell is disabled | Yes |
| `data-key` and `data-collection` | Yes. Used by `getItemElement`, `DOMLayoutDelegate` and the child-interaction guard |
| Child-interaction guard on `onPointerDown`/`onMouseDown` (`isChildInteraction`) | Yes. The row's own guard stops at the cell's `data-collection` and treats the press as its own, so only the cell's `stopPropagation` keeps a press on an input or a nested TagGroup from selecting the row |
| Disabled branch (no `tabIndex`, `onMouseDown` `preventDefault`) | Yes. Only reachable when the collection is empty or a cell key is in `disabledKeys`, but cheap |

### Changes

1. `useSelectableItem.ts`: extract three helpers without changing behavior or hook order:
   - `useCollectionItemFocusEffects`: the focus-on-`focusedKey` effect and the clear-`focusedKey`-when-disabled effect.
   - `getCollectionItemFocusProps`: roving `tabIndex`, `onFocus`, the disabled `onMouseDown`, `data-collection` and `data-key`.
   - `addChildInteractionGuard`: the `isChildInteraction` wrapper around `onPointerDown`/`onMouseDown`.

   `useSelectableItem` calls them in the same places as before. A new private `useCollectionItemFocus` composes `useId` with those helpers and nothing else.
2. `useGridCell.ts`: split into a shared internal `useGridCellBehavior` (locale, focus refs, `focus()`, keyboard handlers, `onFocus`, `aria-*`) plus:
   - the public `useGridCell`, unchanged in behavior and hook order, which still uses `useSelectableItem`;
   - a private `useGridCellWithoutPress`, which uses `useCollectionItemFocus` and always returns `isPressed: false`.
3. `useTableCell.ts`: the row-header logic moves into a shared `applyRowHeaderProps`, and a private `useTableCellWithoutPress` is added, exported as `react-aria/private/table/useTableCellWithoutPress`.
4. RAC `Table.tsx`: `Cell` uses `useTableCellWithoutPress` instead of `useTableCell`.

The public `useTableCell`, `useGridCell` and `useSelectableItem` keep their current behavior, so v3 `TableView`, `CardView`, `starters/hooks` and third-party users of the hooks are unaffected.

### Behavior that is preserved exactly

- All of `useGridCell`'s focus and keyboard logic: child focus mode, `keyWhenFocused` for reused virtualizer nodes, `lastFocusedChild` restoration (#10228), the focus-trap guards, arrow keys within cells, Tab handling and `tabIndex: -1` in tab navigation with child focus.
- The order of the merged `onFocus` handlers (the `setFocusedKey` handler first, then `useGridCell`'s).
- The tabindex removal on pointer down for draggable rows in `useGridCell` stays inactive. It has been unreachable since #10159, because `useSelectableItem` always sets `onPointerDown`, and the guard in the new hook keeps that true.

## Benchmarks

Production React 19.3.0, minified bundles built with esbuild from source (`NODE_ENV=production`), headless Chromium (Playwright 1.57), Apple M3 Pro. A RAC `Table` with `selectionMode="multiple"`, controlled `selectedKeys` and N rows × 10 columns. Medians of 10 iterations alternating base (current `main`) and proposed, with p25–p75 in brackets. Retained heap is the JS heap after mount minus before mount, each after forced GC. Scripts and raw results are in [`bench/`](./bench).

| Scenario | Metric | Today | Proposed | Δ |
|---|---|---|---|---|
| 100 × 10 (1,000 cells) | mount | 59.4 ms [57.3–59.5] | 46.3 ms [45.0–48.8] | −22% |
| | selection update | 77.9 ms [75.5–82.6] | 51.5 ms [49.5–52.2] | −34% |
| | retained heap | 23.1 MB | 14.2 MB | −38% |
| 500 × 10 (5,000 cells) | mount | 236 ms [234–239] | 185 ms [184–189] | −22% |
| | selection update | 315 ms [312–320] | 210 ms [207–214] | −33% |
| | retained heap | 113.3 MB | 68.9 MB | −39% |
| 1,000 × 10 (10,000 cells) | mount | 422 ms [415–457] | 340 ms [327–346] | −19% |
| | selection update | 657 ms [642–680] | 434 ms [418–448] | −34% |
| | retained heap | 226.0 MB | 137.2 MB | −39% |
| 10,000 × 10, `Virtualizer` (~300 mounted cells) | mount | 230 ms [225–266] | 229 ms [225–247] | ≈0 |
| | selection update | 230 ms [222–248] | 224 ms [216–244] | ≈0 |
| | retained heap | 110.8 MB | 108.2 MB | −2.4% |
| | scroll, main thread (40 × 1600px) | 800 ms [751–858] | 685 ms [608–747] | −14% |
| | scroll, script | 657 ms [622–712] | 551 ms [489–603] | −16% |

The saving per mounted cell is the same in every scenario: 8.9 KB of retained heap, about 8 µs of mount time and 22 µs of re-render time. In the virtualized scenario only about 300 cells are mounted, while mount and update time and most of the memory go to the collection built for all 10,000 rows. Multiplying the per-cell saving by 300 predicts the measured −2.4% heap and about −1% / −3% for mount / update. The saving stays visible where cells churn: scrolling a virtualized table mounts and unmounts cells continuously.

## Documentation

None. The new hooks are private, and the public API and documented behavior do not change.

## Drawbacks

- A second code path for grid cells (`useGridCell` and `useGridCellWithoutPress`). Most of it is shared through `useGridCellBehavior` and the extracted helpers, so the duplication is limited to the two entry hooks.
- If RAC Table ever adds cell selection or `onCellAction`, `Cell` has to go back to `useTableCell` (or choose the hook per table).

## Backwards Compatibility Analysis

- Public hooks and types are unchanged. `CellRenderProps.isPressed` stays in the type and keeps its effective value of `false`.
- RAC `Table` spreads unknown props into `useTable`, so from untyped JavaScript it is possible today to pass `onCellAction` to `Table`, or an `href` to `Cell`, and get pressable cells. Neither prop is typed or documented, and nothing in the repository does it. With this change those presses stop working, and a one-time development warning points to `onRowAction` and links on rows.
- The cell DOM is unchanged: same attributes, same auto-generated `id`, same event handlers except the `onDragStartCapture` and `onDoubleClick` no-ops.

## Alternatives

- **Do nothing.** Cells keep paying for press handling they never use.
- **Make `useSelectableItem` cheaper when presses are not needed.** Hooks cannot be called conditionally, so `usePress` and `useLongPress` would still run. At best their internals could allocate less when disabled.
- **Event delegation at the table root.** Move press, hover and focus-ring handling for all cells and rows to listeners on the table root, with cells only subscribing to their own state. This would remove much more than this RFC, including `useHover` and `useFocusRing` per cell and the press handling per row, but it requires rewriting `usePress` as a hook-free state machine and carries a much larger regression risk. This RFC is a low-risk first step that does not block it.

## Open Questions

- Should `useHover` and `useFocusRing` in `Cell` be next? They only feed `isHovered`, `isFocused` and `isFocusVisible` render props and `data-*` attributes, and could be derived from row or table-level state.
- Should the per-row press handling get the same treatment where it is provably unused (for example `useLongPress` when there is no row action)?
- Large virtualized tables are dominated by building the collection for all rows. Is that worth a separate investigation?

## Help Needed

- A manual pass in Storybook: draggable rows, cells with text fields in both focus modes, focus restoration in virtualized tables, touch long press on rows.
- Benchmarks on other machines and in Firefox and Safari.

## Frequently Asked Questions

**Does pressing a cell still select the row?** Yes. Presses on a cell bubble to the row's `usePress`, exactly as today, because the cell's press props were never attached.

**Do test utilities that press cells still work?** Yes. `@react-aria/test-utils` presses or long-presses a gridcell and relies on the event bubbling to the row.

## Related Discussions

- #10159: interactive components in Table (introduced the child-interaction guard)
- #10228: fix for focus restoration loops in `useGridCell`
