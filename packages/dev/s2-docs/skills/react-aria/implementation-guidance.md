## Choosing an API layer

React Aria provides a three-layer continuum — start at the highest layer that fits and drop down only as far as needed:

1. **React Aria Components (`react-aria-components/*`)** — Default for standard UI patterns (buttons, forms, menus, popovers, tables, trees, sliders, color/date pickers). Style with `className` render props and `data-*` state attributes.
2. **Extend RAC via `render`, Contexts, and Slots** — When you need custom DOM or behavior inside an existing pattern without rebuilding it:
   - Pass `render={(domProps, state) => ...}` on any RAC component to intercept events or render a custom element/animation wrapper (always pass `domProps` and `ref` through).
   - Read parent state via `*StateContext` (for example, `NumberFieldStateContext` for a Figma-style scrubbable label).
   - Provide hook props to styled RAC children via `<Provider values={[...]}>` or consume a parent's context in a custom child via `useContextProps`.
3. **Compose low-level behavior hooks (`react-aria/*` + `react-stately/*`)** — For novel custom widgets that do not exist in RAC (split panes, timelines, spreadsheets, event calendars, spatial seat maps, image croppers, Bezier editors, circular dials, reorderable tabs).

See [Choosing an API & Custom Patterns]({{guidesBase}}choosing-an-api.md) for the widget-to-behaviors lookup table and [Customization]({{guidesBase}}customization.md) / [Hooks]({{guidesBase}}hooks.md) for context composition details.

## Imports

Always use subpath imports instead of legacy `@react-aria/*` / `@react-stately/*` packages or barrel imports:

```tsx
import {Button} from 'react-aria-components/Button';
import {Provider, useContextProps} from 'react-aria-components/slots';
import {usePress} from 'react-aria/usePress';
import {mergeProps} from 'react-aria/mergeProps';
import {useListState} from 'react-stately/useListState';
```

Key lower-level building blocks and their public subpaths (check the hook's reference doc for full exports):

- **Grid & selection:** `react-aria/useGrid` (`useGrid`, `useGridRow`, `useGridCell`, `useGridSelectionCheckbox`, `GridKeyboardDelegate`); `react-aria/GridKeyboardDelegate`; `react-aria/useSelectableCollection` (`useSelectableCollection`, `useSelectableItem`, `DOMLayoutDelegate`); `react-aria/useSelectableList` (`useSelectableList`, `useSelectableItem`, `DOMLayoutDelegate`); `react-aria/useTypeSelect`; `react-aria/CollectionBuilder` (`CollectionBuilder`, `BaseCollection`, `ItemNode`, `SectionNode`); `react-stately/useGridState` (`useGridState`, `GridCollection`); `react-stately/useMultipleSelectionState` (`useMultipleSelectionState`, `SelectionManager`); `react-stately/useListState` (`useListState`, `ListCollection`)
- **Interactions, overlays, forms & virtualization:** `react-aria/use2DSlider`; `react-aria/useScrollWheel`; `react-aria/useFocusable` (`useFocusable`, `FocusableProvider`); `react-aria/useSpinButton`; `react-aria/ariaHideOutside`; `react-aria/useFormValidation` (`useFormValidation`, `useFormReset`); `react-stately/useFormValidationState`; `react-stately/useAutocompleteState`; `react-aria/Virtualizer` (`Virtualizer`, `ScrollView`, `useScrollView`, `VirtualizerItem`, `useVirtualizerItem`, `layoutInfoToStyle`)
- **Utilities & live regions:** `react-aria/LiveAnnouncer` (`announce`, `clearAnnouncer`); `react-aria/animations` (`useEnterAnimation`, `useExitAnimation`); `react-aria/useResizeObserver`; `react-aria/useViewportSize`; `react-aria/useDescription`; `react-stately/clamp`; `react-stately/snapValueToStep`

## Composing hooks safely

- **Always combine multiple hook prop objects with `mergeProps`:** Never spread `{...a} {...b}` directly when hooks can return overlapping handlers (`onKeyDown`, `onPointerDown`, `onFocus`, `onBlur`). `mergeProps` chains `on*` handlers, concatenates `className`, links `id`s, and combines `ref`s. It does **not** deep-merge `style` objects — merge inline `style` explicitly when more than one source provides one.
- **Merge refs properly:** Use `mergeRefs` to combine a local ref with a forwarded ref, or `useObjectRef` when a hook requires a `RefObject` with `.current`.
- **Prefer React Aria interaction hooks over native DOM events:** Use `usePress`, `useMove`, `useHover`, `useFocusRing`, and `useKeyboard` instead of raw `onClick`, `onPointerDown`, or manual `Enter`/`Space` key handlers. Never mix raw `onClick` with `usePress` or `useButton` — handle activation in `onPress` so mouse, touch, keyboard, and screen reader virtual clicks stay consistent.
- **Use `useKeyboard({shortcuts})` over manual `onKeyDown`:** Declare key bindings with the `shortcuts` option (including `Mod+...` for Cmd/Ctrl). Return `false` from a shortcut handler when an event should keep its default browser action and continue propagating (for example, `Space` when focus is inside a nested `<input>` or `<button>`, or checking `e.target !== ref.current` on grid cells with interactive children).
- **Use `SelectionManager` and collection state as the source of truth:** Do not mirror `state.selectionManager.focusedKey` or `isFocused` in extra `useState` + `useEffect` hooks, and do not hand-roll `useEffect` focus restoration (`querySelector('[data-key]')` / manual `onPointerDown` `.focus()`) — `useGridState`, `useListState`, and `useSelectableCollection` already manage focus restoration when items are deleted or moved between parents. Use `state.collection.getItem(key)` for lookups instead of scanning rows, and keep item-scoped UI state (such as a detail popover's `isOpen`) local to the item.
- **Don't manually override ARIA attributes owned by hooks:** Let `useGridCell` / `useSelectableItem` manage attributes like `aria-selected` based on `selectionMode` (for example, don't manually set `aria-selected` when `selectionMode: 'none'`). Use `data-*` attributes for visual focus or active styling.
- **Prefer built-in primitives over hand-rolled code:** Use RAC `NumberField` for typed numeric inputs (prevents typing letters and handles locale formatting), `Slider` for slider-like controls (such as star ratings or multi-stop gradient sliders), `@internationalized/date` for calendar/date math, and `clamp` (`react-stately/clamp`) / `snapValueToStep` (`react-stately/snapValueToStep`).

## Accessibility and DOM invariants for custom widgets

- **Don't over-use `announce` (`LiveAnnouncer`):** Standard ARIA widget roles that expose live values — such as `role="slider"` (`aria-valuenow`/`aria-valuetext`), `role="spinbutton"`, and native inputs — are already announced by screen readers on change. Reserve `announce()` for actions without native screen reader feedback (for example, moving an event to a new day/time or deleting an item).
- **Never put interactive children inside `role="option"` or `role="tab"`:** If items contain nested buttons, drag handles, or resize sliders (such as timeline clips or event calendar days), use `useGrid` / `useGridRow` / `useGridCell` (`role="grid"`) instead of `listbox`. Keep add/close controls outside `role="tab"`.
- **Group sections inside `role="listbox"`:** Wrap section items in `<div role="group" aria-labelledby={headingId}>` with `role="presentation"` headings rather than putting plain text headers directly inside a listbox.
- **Support mobile screen readers on pointer-dragged sliders and 2D handles:** Always set `touchAction: 'none'` on elements using `useMove`, and pair custom 1D sliders with a visually hidden native `<input type="range">` (`useVisuallyHidden`). For 2D handles, XY pads, crop corners, or Bezier control points, use `use2DSlider` (`react-aria/use2DSlider`) with `use2DSliderState` (`react-stately/use2DSliderState`) instead of hand-rolling dual range inputs — it manages the horizontal and vertical visually hidden `<input type="range" aria-roledescription="2D slider">` elements, desktop single-tab-stop axis switching, iOS VoiceOver / Android TalkBack dual-axis access, RTL and `yDirection` mapping, and `onChangeStart`/`onChange`/`onChangeEnd` modifier details.
- **Avoid drag vs. click/selection conflicts:**
  - With `useDrag`, pass `hasDragButton: true` when the draggable element is also a clickable `<button>` (so `Enter` activates the button while a sibling button wired with `dragButtonProps` handles keyboard drag-and-drop). Pass `shouldSelectOnPressUp: true` to `useSelectableItem`, `useGridCell`, or `useTab` on draggable items.
  - When pairing `useMove` with `useGrid` and `usePress` on the same element, omit `onKeyDown` from `moveProps` so plain arrow keys remain with `useGrid` (use `useKeyboard` for modifier-key nudging like `Alt+Arrow`), and gate `onPress` behind a drag-threshold ref reset on `requestAnimationFrame` in `onMoveEnd` so finishing a drag doesn't trigger a press.
- **Respect low-level hook DOM contracts:**
  - Do not overwrite `data-key` or `data-collection` set by `useSelectableCollection` / `useSelectableItem` (`DOMLayoutDelegate` and scroll-into-view query by them).
  - In `GridCollection`, row nodes must have `type: 'item'` (not `'row'`) so `GridKeyboardDelegate` and `SelectionManager` recognize them.
  - When pairing `useTreeState` with `useTree`/`useTreeItem`, attach `getChildren: key => collection.getItem(key)?.childNodes ?? []` onto the collection.
  - Mount `<FocusScope>` *inside* `<Overlay>` so focus containment and restoration work properly.
  - Keep SSR output deterministic: round floating-point SVG trig coordinates, avoid unseeded `Date.now()` / `today()` calls during initial render, and normalize ICU thin/narrow spaces (`\u2009`/`\u202f`) when rendering `Intl.DateTimeFormat` / `useDateFormatter` output if Node and browser ICU versions may differ.
