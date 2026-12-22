# Check 06 — Testing

Lowest-weight category. Only applies if the project has tests that exercise S2 components or custom React Aria hook components.

## Checks

### Use the ARIA pattern testers (avoid brittle DOM selectors)
- **Rule:** Test S2 collections, overlays, and selection widgets (`TableView`, `ListView`, `TreeView`, `Picker`, `ComboBox`, `Menu`, `Dialog`, `Popover`, `Tabs`, `CheckboxGroup`, `RadioGroup`) with the ARIA pattern testers from `@react-spectrum/test-utils` (`User` + `createTester`) rather than brittle DOM selectors (`container.querySelector('.spectrum-...')`, internal class names, or raw `getByRole` / `getByText` chains).
- **Detect:** Tests rendering S2 collections or overlays that reach into internal markup with `querySelector` / class selectors or hand-rolled role/text queries instead of `@react-spectrum/test-utils` testers.
- **Severity:** Medium.

### Avoid `fireEvent.click`-only tests without keyboard/focus coverage
- **Rule:** Do not rely solely on low-level `fireEvent.click` / `fireEvent.mouseDown` to exercise interactive S2 or custom widgets. Use `@react-spectrum/test-utils` testers (ideally parameterized across `'mouse'`, `'keyboard'`, and `'touch'`) or `@testing-library/user-event` so real pointer, keyboard, and focus sequences are exercised.
- **Detect:** Tests using `fireEvent.click` / `fireEvent.mouseDown` / `fireEvent.mouseUp` as the only interaction on buttons, menus, pickers, tables, or tabs with zero keyboard or focus coverage.
- **Severity:** Medium.

### Verify timer and pointer test setup
- **Rule:** Keep fake timers, `advanceTimer`, timer cleanup, and pointer/mouse polyfills consistent.
  - When `jest.useFakeTimers()` or `vi.useFakeTimers()` is enabled, pass matching `advanceTimer` to `new User(...)`, flush timers in `afterEach` (`act(() => jest.runAllTimers())` / `vi.runAllTimers()`), and in Vitest pass `{shouldAdvanceTime: true}` (or the `jest` timer shim) so `userEvent` / `waitFor` do not deadlock.
  - When testing touch or long-press interactions in `jsdom`, call `installPointerEvent()` (or `beforeAll(() => installPointerEvent())` when `globals: false`) and use `triggerLongPress` / `User` with `advanceTimer` rather than bare `fireEvent.mouseDown`/`mouseUp`.
  - When testing draggable handles (`Slider`, `ColorArea`, `ColorSlider`, `ColorWheel`), call `installMouseEvent()` and mock `getBoundingClientRect`.
- **Detect:** `jest.useFakeTimers()` / `vi.useFakeTimers()` without matching `advanceTimer` or `afterEach` timer flush (or bare `vi.useFakeTimers()` in Vitest); touch/long-press tests missing `installPointerEvent()` or faking long press with bare `mouseDown`/`mouseUp`; Vitest tests referencing `jest.*` globals.
- **Severity:** Medium.

### Require ARIA & keyboard conformance tests on custom hook components
- **Rule:** Stock S2 components only need tests for application wiring and user flows. However, custom components built with low-level `react-aria` hooks (`useTabs`, `useMenu`, `useSelect`, `useComboBox`, `useRadioGroup`, `useTable`, etc.) own their DOM and ARIA wiring and **must** be tested for ARIA attributes, keyboard navigation, focus management, and disabled states (using `@react-aria/test-utils` / `@react-spectrum/test-utils` testers across modalities or explicit keyboard/ARIA assertions).
- **Detect:** Custom components using `react-aria` hooks that are only smoke-tested or clicked with `fireEvent.click` without verifying keyboard navigation, ARIA roles/states (`aria-selected`, `aria-checked`, `aria-controls`, `aria-expanded`), or focus restoration.
- **Severity:** High.

### Reject tautological or reward-hacked assertions
- **Rule:** Every test must verify meaningful user-visible behavior or callback side effects that would fail if the component or wiring broke.
- **Detect:** Vacuous/placeholder assertions such as `expect(true).toBe(true)`, `expect(container).toBeTruthy()` as the sole assertion, empty tests, or tests that mock away the S2/React Aria component under test instead of exercising it.
- **Severity:** Medium.

If the project has no tests touching S2 or React Aria components, score this category **100** and label it "not applicable" in the report.
