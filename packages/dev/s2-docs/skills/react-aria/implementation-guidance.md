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

Several lower-level building blocks currently live under internal `private/` subpaths. Check the hook's reference doc for its exact path rather than guessing package names:

- **Grid & selection:** `react-aria/private/grid/useGrid`, `useGridRow`, `useGridCell`, `GridKeyboardDelegate`; `react-aria/private/selection/useSelectableCollection`, `useSelectableItem`, `useSelectableList`, `useTypeSelect`, `DOMLayoutDelegate`; `react-stately/private/grid/GridCollection`, `useGridState`; `react-stately/private/selection/SelectionManager`; `react-stately/private/list/ListCollection`
- **Interactions & overlays:** `react-aria/private/interactions/useScrollWheel`, `useFocusable` (`FocusableProvider`); `react-aria/private/spinbutton/useSpinButton`; `react-aria/private/overlays/ariaHideOutside`
- **Utilities & live regions:** `react-aria/private/live-announcer/LiveAnnouncer` (`announce`); `react-aria/private/utils/animation` (`useEnterAnimation`, `useExitAnimation`), `useResizeObserver`, `useViewportSize`, `useDescription`, `focusWithoutScrolling`; `react-stately/private/utils/number` (`clamp`, `snapValueToStep`)

## Composing hooks safely

- **Always combine multiple hook prop objects with `mergeProps`:** Never spread `{...a} {...b}` directly when hooks can return overlapping handlers (`onKeyDown`, `onPointerDown`, `onFocus`, `onBlur`). `mergeProps` chains `on*` handlers, concatenates `className`, links `id`s, and combines `ref`s. It does **not** deep-merge `style` objects — merge inline `style` explicitly when more than one source provides one.
- **Merge refs properly:** Use `mergeRefs` to combine a local ref with a forwarded ref, or `useObjectRef` when a hook requires a `RefObject` with `.current`.
- **Never mix raw `onClick` with `usePress` or `useButton`:** Handle activation in `onPress` so mouse, touch, keyboard, and screen reader virtual clicks stay consistent.
- **Use `useKeyboard({shortcuts})` over manual `onKeyDown`:** Declare key bindings with the `shortcuts` option (including `Mod+...` for Cmd/Ctrl). Return `false` from a shortcut handler when an event should keep its default browser action and continue propagating (for example, `Space` when focus is inside a nested `<input>` or `<button>`).
- **Prefer built-in primitives over hand-rolled code:** Use RAC `NumberField` for typed numeric inputs (prevents typing letters and handles locale formatting), `Slider` for slider-like controls (such as star ratings or multi-stop gradient sliders), `@internationalized/date` for calendar/date math, and `clamp`/`snapValueToStep` from `react-stately/private/utils/number`.

## Accessibility and DOM invariants for custom widgets

- **Never put interactive children inside `role="option"` or `role="tab"`:** If items contain nested buttons, drag handles, or resize sliders (such as timeline clips or event calendar days), use `useGrid` / `useGridRow` / `useGridCell` (`role="grid"`) instead of `listbox`. Keep add/close controls outside `role="tab"`.
- **Group sections inside `role="listbox"`:** Wrap section items in `<div role="group" aria-labelledby={headingId}>` with `role="presentation"` headings rather than putting plain text headers directly inside a listbox.
- **Support mobile screen readers on pointer-dragged sliders and 2D handles:** Always set `touchAction: 'none'` on elements using `useMove`, and pair custom sliders with a visually hidden native `<input type="range">` (`useVisuallyHidden`). For 2D handles (such as crop corners or Bezier control points), render **two** visually hidden `<input type="range" aria-roledescription="2D slider">` inputs (horizontal and vertical, following `useColorArea`) so iOS VoiceOver and TalkBack can adjust either axis without a keyboard.
- **Avoid drag vs. click/selection conflicts:** Pass `hasDragButton: true` to `useDrag` when the draggable element is also a clickable `<button>` (so `Enter` activates the button while a sibling button wired with `dragButtonProps` handles keyboard drag-and-drop). Pass `shouldSelectOnPressUp: true` to `useSelectableItem` or `useTab` on draggable items.
- **Respect low-level hook DOM contracts:**
  - Do not overwrite `data-key` or `data-collection` set by `useSelectableCollection` / `useSelectableItem` (`DOMLayoutDelegate` and scroll-into-view query by them).
  - In `GridCollection`, row nodes must have `type: 'item'` (not `'row'`) so `GridKeyboardDelegate` and `SelectionManager` recognize them.
  - When pairing `useTreeState` with `useTree`/`useTreeItem`, attach `getChildren: key => collection.getItem(key)?.childNodes ?? []` onto the collection.
  - Mount `<FocusScope>` *inside* `<Overlay>` so focus containment and restoration work properly.
  - Keep SSR output deterministic: round floating-point SVG trig coordinates and avoid unseeded `Date.now()` / `today()` calls during initial render.
