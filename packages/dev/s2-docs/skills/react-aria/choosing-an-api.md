# Choosing an API & Custom Patterns

Use this guide to decide whether to use a **React Aria Component**, extend one with **`render` / Contexts**, or compose **low-level behavior hooks**, and to find the closest runnable example in `references/examples/`.

## 1. Use a React Aria Component first

Start with `react-aria-components/*` whenever a built-in ARIA pattern matches the widget: buttons, inputs, forms, selects, comboboxes, menus, popovers, modals, sheets, tables, trees, tabs, sliders, color pickers, date pickers, token fields, or virtualized lists.

Even seemingly custom widgets often map cleanly to a built-in component:
- **Star rating (with half stars, drag, and hover preview)** → RAC [Slider]({{componentsBase}}Slider.md) (`minValue={0}`, `maxValue={5}`, `step={0.5}`) + `useHover` + `useKeyboard`. See [Star Rating]({{examplesBase}}star-rating.md).
- **Multi-stop gradient slider** → Multi-thumb RAC [Slider]({{componentsBase}}Slider.md) + [Popover]({{componentsBase}}Popover.md) + [ColorPicker]({{componentsBase}}ColorPicker.md). See [Gradient Editor]({{examplesBase}}gradient-editor.md).
- **Mention / AI prompt input** → RAC [TokenField]({{componentsBase}}TokenField.md) + [Autocomplete]({{componentsBase}}Autocomplete.md).
- **Emoji picker** → RAC [Select]({{componentsBase}}Select.md) + [Autocomplete]({{componentsBase}}Autocomplete.md) + [Virtualizer]({{componentsBase}}Virtualizer.md). See [Emoji Picker]({{examplesBase}}emoji-picker.md).

## 2. Extend RAC with `render`, Contexts, and Slots

Before dropping down to raw hooks, check whether one of these hybrid techniques solves your requirement while preserving RAC's accessibility and styling:

### Override DOM behavior with `render`

Every RAC component accepts `render={(domProps, state) => ...}`. Use it to add `useKeyboard` shortcuts, wrap with animation libraries, or customize specific event handlers (for example, stripping track-press snapping on `SliderTrack` so double-clicking adds a gradient stop):

```tsx
<SliderTrack
  ref={trackRef}
  render={({onMouseDown, onPointerDown, onTouchStart, ...domProps}) => (
    <div {...domProps} />
  )}>
  ...
</SliderTrack>
```

### Read parent state via `*StateContext`

Stateful RAC components expose their React Stately state via context so custom subcomponents can drive interactions directly. For example, a Figma-style scrubbable label reads `NumberFieldStateContext` and updates `state.setNumberValue(...)` from `useMove`:

```tsx
import {NumberFieldStateContext} from 'react-aria-components/NumberField';
import {useMove} from 'react-aria/useMove';

let state = useContext(NumberFieldStateContext)!;
let {moveProps} = useMove({
  onMove(e) {
    state.setNumberValue(nextValue);
  }
});
```

See [Scrubbable NumberField]({{examplesBase}}scrubbable-number-field.md) for the complete implementation.

### Bridge a hook to RAC children with `Provider`

When implementing a parent with a React Aria hook (or customizing a composite component), pass the hook's prop objects and state into styled RAC children via `Provider` from `react-aria-components/slots` (and check the **Composing with React Aria Components** table on any hook page in `references/hooks/`):

```tsx
<Provider
  values={[
    [AutocompleteStateContext, state],
    [FieldInputContext, {...inputProps, ref: inputRef}],
    [SelectableCollectionContext, {...collectionProps, filter: filterFn, ref: mergedCollectionRef}]
  ]}>
  {children}
</Provider>
```

## 3. Compose low-level behavior hooks for novel widgets

When no RAC component fits — or when you need custom spatial geometry, direct manipulation, or non-standard composition — start with the relevant architecture overview:

- **Interactions & direct manipulation:** [Building Interactions]({{interactionsBase}}index.md)
- **Custom modals, drawers, popovers & animations:** [Building Overlays]({{overlaysBase}}index.md)
- **Custom lists, grids, spatial selection & JSX collections:** [Building Collections]({{selectionBase}}building-collections/index.md)

### Widget & behavior lookup table

| Need / Custom Widget | Key Hooks & Primitives | Reference Example |
|---|---|---|
| Resizable split panes / IDE workbench | `useMove`, `useHover`, `useFocusRing`, `useKeyboard`, `useLandmark`, `useResizeObserver`, `announce` | [Resizable Split Pane]({{examplesBase}}split-pane.md) |
| Multi-track video / audio timeline | `useGrid`, `useGridRow`, `useGridCell`, `useMove`, `useScrollWheel`, `useKeyboard`, `announce` | [Timeline Editor]({{examplesBase}}timeline-editor.md) |
| Editable spreadsheet with TSV copy/paste | `useGrid`, `GridKeyboardDelegate` (`focusMode: 'cell'`), `useClipboard`, `useInteractOutside`, `useKeyboard` | [Spreadsheet Grid]({{examplesBase}}spreadsheet.md) |
| Month event calendar with drag-and-drop | `useGrid`, `useDrag` (`hasDragButton`), `useDrop`, `Popover`, `@internationalized/date`, `useDateFormatter` | [Event Calendar]({{examplesBase}}event-calendar.md) |
| Week / time-grid calendar with drag & resize | `useGrid`, `useGridRow`, `useGridCell`, `useMove`, `usePress`, `useKeyboard`, `Popover`, `@internationalized/date`, `useDateFormatter` | [Week Calendar]({{examplesBase}}week-calendar.md) |
| Irregular / curved spatial seat map | Custom `KeyboardDelegate`, `DOMLayoutDelegate`, `useSelectableCollection`, `useSelectableItem`, `useNumberFormatter` | [Interactive Seat Map]({{examplesBase}}seat-map.md) |
| Finder-style column view file browser | `CollectionBuilder`, custom `BaseCollection`, custom `KeyboardDelegate`, `useSelectableCollection`, `useSelectableItem`, `useTypeSelect`, ARIA `tree` | [Column View File Browser]({{examplesBase}}column-view.md) |
| Image cropper with 8 resize handles | `use2DSlider`, `use2DSliderState`, `useMove`, `useFocusRing`, `NumberField`, `useResizeObserver` | [Image Cropper]({{examplesBase}}image-cropper.md) |
| Slide canvas with movable/resizable objects | `use2DSlider`, `use2DSliderState`, `useMove`, `useKeyboard`, `useResizeObserver`, `Toolbar`, `Menu`, `TextField`, `ColorPicker`, `NumberField` | [Slide Canvas]({{examplesBase}}slide-canvas.md) |
| Easing Bezier curve editor | `use2DSlider`, `use2DSliderState`, `NumberField`, `ToggleButtonGroup`, `useResizeObserver` | [Easing Bezier Curve Editor]({{examplesBase}}bezier-editor.md) |
| 2D slider / XY pad / focal point picker | `use2DSlider`, `use2DSliderState`, `useFocusRing` | [use2DSlider]({{hooksBase}}Slider/use2DSlider.md) |
| Rotary / circular dial slider | `useMove`, `useKeyboard`, `useScrollWheel`, `useControlledState`, `useVisuallyHidden`, `clamp`/`snapValueToStep` | [Circular Dial Slider]({{examplesBase}}circular-dial.md) |
| Gradient stop editor | `Slider` (`render` prop), `Popover`, `ColorPicker`, `NumberField`, `useKeyboard`, `announce` | [Gradient Editor]({{examplesBase}}gradient-editor.md) |
| Figma-style scrubbable input | `NumberField` + `NumberFieldStateContext`, `useMove`, `useHover`, `VisuallyHidden` | [Scrubbable NumberField]({{examplesBase}}scrubbable-number-field.md) |
| Half-star rating control | `Slider`, `useHover`, `useKeyboard`, `snapValueToStep`, `announce` | [Star Rating]({{examplesBase}}star-rating.md) |
| Drag-and-drop reorderable tabs | `useTabList`, `useTab`, `useTabPanel`, `useDraggableCollection`, `useDroppableCollection`, `useListData` | [Reorderable Tabs]({{examplesBase}}reorderable-tabs.md) |
| Custom JSX collection components | `CollectionBuilder`, `Collection`, `createLeafComponent`, `createBranchComponent`, `BaseCollection` | [CollectionBuilder]({{selectionBase}}CollectionBuilder.md) |
| Custom virtualizer geometry | `Layout`, `LayoutInfo`, `Rect`, `Size`, `useVirtualizerState`, `useVirtualizerItem` | [useVirtualizer & Custom Layouts]({{hooksBase}}Virtualizer/useVirtualizer.md) |
| Custom animated drawers / popups | `useOverlay`, `Overlay`, `DismissButton`, `useOverlayPosition`, `ariaHideOutside`, `usePreventScroll`, `useEnterAnimation`, `useExitAnimation` | [Building Overlays]({{overlaysBase}}index.md) |
