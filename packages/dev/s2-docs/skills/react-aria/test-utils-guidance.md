## Test utilities

`@react-aria/test-utils` provides ARIA pattern testers that simulate mouse, keyboard, and touch interactions for **React Aria Components**, **custom components built with `react-aria/*` hooks** (e.g. `useRadioGroup`, `useMenu`, `useSelect`, `useComboBox`, `useTabs`, `useTable`), and **any WAI-ARIA APG–compliant widget**.

### Installation

```bash
npm install @react-aria/test-utils --save-dev
```

A compact API reference also ships inside the installed package at `node_modules/@react-aria/test-utils/docs/llms.txt`.

### Core pattern (multi-modality default)

External consumers should import from `@react-aria/test-utils`.

Initialize a `User` per modality (or override `interactionType` per tester/call), call `createTester` with the ARIA pattern name, and test across `'mouse'`, `'keyboard'`, and `'touch'` by default so pointer, touch, and keyboard flows are all verified:

```tsx
import {act, render} from '@testing-library/react';
import {installPointerEvent, User} from '@react-aria/test-utils';

installPointerEvent();

describe('ProjectTable', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    act(() => jest.runAllTimers());
    jest.useRealTimers();
  });

  test.each(['mouse', 'keyboard', 'touch'] as const)(
    'selects rows via %s',
    async (interactionType) => {
      let testUtilUser = new User({interactionType, advanceTimer: jest.advanceTimersByTime});
      let {getByRole} = render(<ProjectTable />);
      let tableTester = testUtilUser.createTester('Table', {
        root: getByRole('grid', {name: 'Projects'})
      });

      expect(tableTester.getSelectedRows()).toHaveLength(0);
      await tableTester.toggleRowSelection({row: 'Alpha'});
      expect(tableTester.getSelectedRows()).toHaveLength(1);
    }
  );
});
```

Override `interactionType` (`'mouse'`, `'keyboard'`, or `'touch'`) per `User`, per `createTester(..., {interactionType})`, or per method call.

### Runner setup recipes

#### Jest (`jsdom`)
- Call `installPointerEvent()` at top level for touch/long-press tests (registers `beforeAll`/`afterAll` automatically).
- If using fake timers, call `jest.useFakeTimers()`, pass `advanceTimer: jest.advanceTimersByTime` to `new User(...)`, and flush in `afterEach(() => { act(() => jest.runAllTimers()); })`.

#### Vitest (`globals: false`, `jsdom` or `happy-dom`)
Do **not** reference `jest.*` globals in Vitest tests. Import hooks explicitly from `'vitest'`, register cleanup explicitly, and configure fake timers safely for `@testing-library/user-event`:

```tsx
import '@testing-library/jest-dom/vitest';
import {act, cleanup, render} from '@testing-library/react';
import {installPointerEvent, User} from '@react-aria/test-utils';
import {afterEach, beforeAll, beforeEach, describe, expect, test, vi} from 'vitest';

// When globals: false, installPointerEvent() installs immediately and returns a cleanup fn.
// Vitest runs the returned cleanup automatically in afterAll.
beforeAll(() => installPointerEvent());

beforeEach(() => {
  // CRITICAL: bare vi.useFakeTimers() hangs userEvent/waitFor.
  // Use {shouldAdvanceTime: true} OR vi.stubGlobal('jest', {advanceTimersByTime: vi.advanceTimersByTime.bind(vi)}).
  vi.useFakeTimers({shouldAdvanceTime: true});
});

afterEach(() => {
  act(() => {
    vi.runAllTimers();
  });
  cleanup(); // Required when globals: false (RTL auto-cleanup is skipped)
  vi.useRealTimers();
});

test.each(['mouse', 'keyboard', 'touch'] as const)(
  'interacts via %s',
  async (interactionType) => {
    let user = new User({interactionType, advanceTimer: vi.advanceTimersByTime});
    // ...
  }
);
```

- **`jsdom` in Vitest:** Importing `@testing-library/jest-dom/vitest` provides DOM matchers and also polyfills `CSS.escape`, which jsdom lacks (otherwise polyfill `CSS.escape` in `setupFiles`).
- **`happy-dom` in Vitest:** If using `TestContainer`, set `environmentOptions: {happyDOM: {settings: {disableIframePageLoading: false}}}` in `vitest.config.ts`.

#### Real browser tests (`vitest-browser-react`)
- Use real timers — omit `advanceTimer` (or pass `(ms) => new Promise(r => setTimeout(r, ms))`).
- Do **not** call `installPointerEvent()` or `installMouseEvent()` — real browsers provide native `PointerEvent` and `MouseEvent`.
- Pass the underlying DOM `HTMLElement` to `createTester(..., {root})` (e.g. `locator.element() as HTMLElement`).

### Fake-timer mismatch pitfalls

Always keep your timer mode and `advanceTimer` aligned:
- **Fake timers enabled without `advanceTimer` (or bare `vi.useFakeTimers()` in Vitest):** `waitFor`, `userEvent`, and `triggerLongPress` will hang until timeout. In Vitest, always pass `{shouldAdvanceTime: true}` or `vi.stubGlobal('jest', {advanceTimersByTime: vi.advanceTimersByTime.bind(vi)})`.
- **`advanceTimer: jest.advanceTimersByTime` / `vi.advanceTimersByTime` with real timers:** Fails or does not actually wait for async timers. Omit `advanceTimer` when using real timers.
- **Missing timer flush in `afterEach`:** Pending focus/transition timers leak into the next test and cause spurious failures or `act(...)` warnings.

### Test-quality discipline

- **Scope tests to what you own:**
  - On **stock React Aria Components**, test **application wiring and user flows** (filtering, state updates, callbacks, form submission, disabled gates, dialog confirm/cancel) — do not spend tests re-verifying stock RAC internal ARIA roles or arrow-key cycling.
  - On **custom components built with `react-aria/*` hooks** (or custom ARIA widgets), test **full ARIA and keyboard conformance** across `'mouse'`, `'keyboard'`, and `'touch'`: selection/checked state (`aria-selected`/`aria-checked`), disabled items, keyboard navigation, Escape dismissal, and focus restoration.
- **No reward hacking ("break it on purpose" check):**
  - Never write vacuous assertions (`expect(container).toBeTruthy()`, `expect(true).toBe(true)`), mock away the component under test, or weaken assertions just to make a failing test pass.
  - Every test must assert a user-visible state change or callback that would fail if the underlying handler, wiring, or ARIA attribute were broken.

### Tips and Tricks
- The testers work on **any WAI-ARIA APG–compliant component** — stock React Aria Components, custom `react-aria` hook widgets (`useRadioGroup`, `useMenu`, `useSelect`, `useComboBox`, `useTabs`, `useTable`, etc.), or custom ARIA markup. Prefer testers over brittle `querySelector` chains or hand-rolled `fireEvent.click`-only tests.
- You can still simulate interactions manually alongside the testers when a flow isn't covered (e.g. clicking an action button inside a dialog), then use tester queries (`getModal()`, `getSelectedRows()`) to assert state.
- Mouse drag interactions, simulated scrolling, and other mock-reliant interactions are not available in these test utils and should be simulated manually.
- For long-press interactions, call `installPointerEvent()` (or `beforeAll(() => installPointerEvent())` when `globals: false`) and provide `advanceTimer` to `User`.
- Methods that accept a target (`option`, `row`, `column`, `checkbox`, `radio`, `tab`) take a `number` (index), `string` (text content), or `HTMLElement`.
- `find*` methods (`findOption`, `findRow`, `findTab`, `findCheckbox`, `findRadio`, `findCell`) throw actionable errors listing available candidates when no matching element is found. Use plural getters (`getOptions()`, `getRows()`, etc.) when you need nullable lookups.
- Interacting with a disabled option, row, tab, checkbox, or radio throws across all modalities (`mouse`, `touch`, `keyboard`). Calling `open()` on a disabled trigger is a no-op so you can assert the overlay remains closed.
- `RadioGroupTester.getSelectedRadio()` and `CheckboxGroupTester.getSelectedCheckboxes()` support both native `.checked` inputs and custom `aria-checked="true"` ARIA elements.
- In `TableTester`, `getRows()` returns all non-header rows (across multiple bodies and any footer), and `getFooterRows()` auto-detects `<tfoot>` or accepts `{element}` for virtualized/div-based tables whose footers render as `role="rowgroup"`.
- Link navigation assertions must be simulated manually. The testers do not assert navigation side effects.

### When not to use the testers

Skip the testers and write manual interactions for the following cases:

- When testing a Menu or Dialog rendered without a trigger, or when testing interactive elements embedded inside rows or cells (e.g. an ActionMenu inside a TreeView row). The testers assume a trigger exists and do not reach into row/cell content.
- tests that verify exact focus order, arrow key cycling, or specific modifier key behavior. Use `fireEvent.keyDown` or `userEvent.keyboard` directly so the test is actually testing the desired keyboard flow.
- when `isOpen` or `defaultOpen` is set, `open()` will no-op but the tester's `root` must still resolve to the trigger element (for `Modal` and `Popover`, `getModal()` / `getPopover()` and `close()` still work when already open). Use `getByLabelText` or `getByTestId` rather than `getByRole('button')` to avoid ambiguity when multiple buttons are in the DOM.
- testing `isDismissible`, `isKeyboardDismissDisabled`, or outside-click behavior. Use `userEvent.click(document.body)` or `user.keyboard('[Escape]')` directly and assert the expected state afterwards.
- when a Modal or Popover closes via an action button (not the explicit close/dismiss button) you should instead click that button manually, then use `modalTester.getModal()` or `popoverTester.getPopover()` to assert whether it is still present.

### Draggable handle components

Components with draggable handles (Slider, ColorArea, ColorSlider, ColorWheel) need `getBoundingClientRect` mocked so move calculations work:

```ts
import {installMouseEvent} from '@react-aria/test-utils';
installMouseEvent();

beforeAll(() => {
  jest.spyOn(window.HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({top: 0, left: 0, width: 100, height: 10, bottom: 10, right: 100})
  );
});
```

### Available testers

| Pattern name | Component | Key methods |
|---|---|---|
| `'CheckboxGroup'` | CheckboxGroup | `getCheckboxGroup()`, `getCheckboxes()`, `getSelectedCheckboxes()`, `toggleCheckbox({checkbox})` |
| `'ComboBox'` | ComboBox | `getCombobox()`, `getListbox()`, `getOptions()`, `open()`, `toggleOptionSelection({option})` |
| `'GridList'` | GridList | `getGridlist()`, `getRows()`, `getSelectedRows()`, `toggleRowSelection({row})`, `triggerRowAction({row})` |
| `'ListBox'` | ListBox | `getListbox()`, `getOptions()`, `getSelectedOptions()`, `toggleOptionSelection({option})`, `triggerOptionAction({option})` |
| `'Menu'` | Menu | `getTrigger()`, `getMenu()`, `getOptions()`, `open()`, `toggleOptionSelection({option})`, `openSubmenu({submenuTrigger})`, `close()` |
| `'Modal'` | Modal | `getTrigger()`, `getModal()`, `open()`, `close()` |
| `'Popover'` | Popover | `getTrigger()`, `getPopover()`, `open()`, `close()` |
| `'RadioGroup'` | RadioGroup | `getRadioGroup()`, `getRadios()`, `getSelectedRadio()`, `triggerRadio({radio})` |
| `'Select'` | Select | `getTrigger()`, `getListbox()`, `getOptions()`, `toggleOptionSelection({option})` |
| `'Table'` | Table | `getTable()`, `getRows()`, `getFooterRows()`, `getColumns()`, `getSelectedRows()`, `toggleRowSelection({row})`, `toggleSort({column})`, `triggerRowAction({row})` |
| `'Tabs'` | Tabs | `getTablist()`, `getTabs()`, `getTabpanels()`, `getSelectedTab()`, `triggerTab({tab})` |
| `'Tree'` | Tree | `getTree()`, `getRows()`, `getSelectedRows()`, `toggleRowSelection({row})`, `toggleRowExpansion({row})`, `triggerRowAction({row})` |

### Per-component reference

- [CheckboxGroup]({{testingBase}}CheckboxGroup/testing.md)
- [ComboBox]({{testingBase}}ComboBox/testing.md)
- [GridList]({{testingBase}}GridList/testing.md)
- [ListBox]({{testingBase}}ListBox/testing.md)
- [Menu]({{testingBase}}Menu/testing.md)
- [Modal]({{testingBase}}Modal/testing.md)
- [Popover]({{testingBase}}Popover/testing.md)
- [RadioGroup]({{testingBase}}RadioGroup/testing.md)
- [Select]({{testingBase}}Select/testing.md)
- [Table]({{testingBase}}Table/testing.md)
- [Tabs]({{testingBase}}Tabs/testing.md)
- [Tree]({{testingBase}}Tree/testing.md)
