/*
 * Copyright 2022 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

import {act, pointerMap, render, within} from '@react-spectrum/test-utils-internal';
import {Button} from '../src/Button';
import {CalendarCell, CalendarGrid, RangeCalendar} from '../src/Calendar';
import {CalendarDate} from '@internationalized/date';
import {DateInput, DateSegment} from '../src/DateField';
import {DateRangePicker, DateRangePickerContext} from '../src/DatePicker';
import {Dialog} from '../src/Dialog';
import {FieldError} from '../src/FieldError';
import {Group} from '../src/Group';
import {Heading} from '../src/Heading';
import {I18nProvider} from 'react-aria/I18nProvider';
import {Label} from '../src/Label';
import {Popover} from '../src/Popover';
import React from 'react';
import {Text} from '../src/Text';
import userEvent from '@testing-library/user-event';

let TestDateRangePicker = props => (
  <DateRangePicker data-foo="bar" {...props}>
    <Label>Trip dates</Label>
    <Group>
      <DateInput slot="start">{segment => <DateSegment segment={segment} />}</DateInput>
      <span aria-hidden="true">–</span>
      <DateInput slot="end">{segment => <DateSegment segment={segment} />}</DateInput>
      <Button>▼</Button>
    </Group>
    <Text slot="description">Description</Text>
    <Text slot="errorMessage">Error</Text>
    <Popover>
      <Dialog>
        <RangeCalendar focusedValue={props.focusedValue}>
          <header>
            <Button slot="previous">◀</Button>
            <Heading />
            <Button slot="next">▶</Button>
          </header>
          <CalendarGrid>{date => <CalendarCell date={date} />}</CalendarGrid>
        </RangeCalendar>
      </Dialog>
    </Popover>
  </DateRangePicker>
);

describe('DateRangePicker', () => {
  let user;
  beforeAll(() => {
    user = userEvent.setup({delay: null, pointerMap});
  });

  it('provides slots', async () => {
    let {getByRole, getAllByRole} = render(<TestDateRangePicker />);

    let group = getByRole('group');
    let inputs = group.querySelectorAll('.react-aria-DateInput');
    let button = getByRole('button');
    expect(inputs[0]).toHaveTextContent('mm/dd/yyyy');
    expect(inputs[0]).toHaveTextContent('mm/dd/yyyy');
    expect(button).toHaveAttribute('aria-label', 'Calendar');

    expect(group.closest('.react-aria-DateRangePicker')).toHaveAttribute('data-foo', 'bar');

    expect(group).toHaveAttribute('aria-labelledby');
    let label = document.getElementById(group.getAttribute('aria-labelledby'));
    expect(label).toHaveAttribute('class', 'react-aria-Label');
    expect(label).toHaveTextContent('Trip dates');

    expect(group).toHaveAttribute('aria-describedby');
    expect(
      group
        .getAttribute('aria-describedby')
        .split(' ')
        .map(id => document.getElementById(id).textContent)
        .join(' ')
    ).toBe('Description Error');

    for (let segment of getAllByRole('spinbutton')) {
      expect(segment).toHaveAttribute('class', 'react-aria-DateSegment');
      expect(segment).toHaveAttribute('data-placeholder', 'true');
      expect(segment).toHaveAttribute('data-type');
    }

    await user.click(button);

    let dialog = getByRole('dialog');
    expect(dialog).toHaveAttribute('class', 'react-aria-Dialog');
    expect(dialog).toHaveAttribute('aria-labelledby');
    expect(dialog.getAttribute('aria-labelledby')).toContain(label.id);
    expect(dialog.closest('.react-aria-Popover')).toBeInTheDocument();
    expect(dialog.closest('.react-aria-Popover')).toHaveAttribute(
      'data-trigger',
      'DateRangePicker'
    );

    expect(getByRole('grid')).toHaveClass('react-aria-CalendarGrid');
  });

  it('should support the slot prop', () => {
    let {getByRole} = render(
      <DateRangePickerContext.Provider value={{slots: {test: {'aria-label': 'test'}}}}>
        <TestDateRangePicker slot="test" />
      </DateRangePickerContext.Provider>
    );

    let group = getByRole('group');
    expect(group.closest('.react-aria-DateRangePicker')).toHaveAttribute('slot', 'test');
    expect(group).toHaveAttribute('aria-label', 'test');
  });

  it('should support custom render function', () => {
    let {getByRole} = render(
      <TestDateRangePicker render={props => <div {...props} data-custom="true" />} />
    );
    let group = getByRole('group').closest('.react-aria-DateRangePicker');
    expect(group).toHaveAttribute('data-custom', 'true');
  });

  it('should apply isPressed state to button when expanded', async () => {
    let {getByRole} = render(<TestDateRangePicker />);
    let button = getByRole('button');

    expect(button).not.toHaveAttribute('data-pressed');
    await user.click(button);
    expect(button).toHaveAttribute('data-pressed');
  });

  it('should support data-open state', async () => {
    let {getByRole} = render(<TestDateRangePicker />);
    let datePicker = document.querySelector('.react-aria-DateRangePicker');
    let button = getByRole('button');

    expect(datePicker).not.toHaveAttribute('data-open');
    await user.click(button);
    expect(datePicker).toHaveAttribute('data-open');
  });

  it('should support render props', () => {
    let {getByRole} = render(
      <DateRangePicker
        defaultValue={{start: new CalendarDate(2023, 1, 10), end: new CalendarDate(2023, 1, 1)}}
        validationBehavior="aria">
        {({isInvalid}) => (
          <>
            <Label>Trip dates</Label>
            <Group data-validation-state={isInvalid ? 'invalid' : null}>
              <DateInput slot="start">{segment => <DateSegment segment={segment} />}</DateInput>
              <span aria-hidden="true">–</span>
              <DateInput slot="end">{segment => <DateSegment segment={segment} />}</DateInput>
              <Button>▼</Button>
            </Group>
            <Popover>
              <Dialog>
                <RangeCalendar>
                  <header>
                    <Button slot="previous">◀</Button>
                    <Heading />
                    <Button slot="next">▶</Button>
                  </header>
                  <CalendarGrid>{date => <CalendarCell date={date} />}</CalendarGrid>
                </RangeCalendar>
              </Dialog>
            </Popover>
          </>
        )}
      </DateRangePicker>
    );

    let group = getByRole('group');
    expect(group).toHaveAttribute('data-validation-state', 'invalid');
  });

  it('should support required render prop', () => {
    let {getByRole} = render(
      <DateRangePicker isRequired>
        {({isRequired}) => (
          <>
            <Label>Trip dates</Label>
            <Group data-required-state={isRequired ? 'required' : null}>
              <DateInput slot="start">{segment => <DateSegment segment={segment} />}</DateInput>
              <span aria-hidden="true">–</span>
              <DateInput slot="end">{segment => <DateSegment segment={segment} />}</DateInput>
              <Button>▼</Button>
            </Group>
            <Popover>
              <Dialog>
                <RangeCalendar>
                  <header>
                    <Button slot="previous">◀</Button>
                    <Heading />
                    <Button slot="next">▶</Button>
                  </header>
                  <CalendarGrid>{date => <CalendarCell date={date} />}</CalendarGrid>
                </RangeCalendar>
              </Dialog>
            </Popover>
          </>
        )}
      </DateRangePicker>
    );

    let group = getByRole('group');
    expect(group).toHaveAttribute('data-required-state', 'required');
  });

  it('should support required state', () => {
    let {getByRole, rerender} = render(<TestDateRangePicker />);
    let group = getByRole('group');
    expect(group.closest('.react-aria-DateRangePicker')).not.toHaveAttribute('data-required');
    rerender(<TestDateRangePicker isRequired />);
    expect(group.closest('.react-aria-DateRangePicker')).toHaveAttribute('data-required');
  });

  it('should support form value', () => {
    render(
      <TestDateRangePicker
        startName="start"
        endName="end"
        form="test"
        value={{start: new CalendarDate(2023, 1, 10), end: new CalendarDate(2023, 1, 20)}}
      />
    );
    let start = document.querySelector('input[name=start]');
    expect(start).toHaveValue('2023-01-10');
    expect(start).toHaveAttribute('form', 'test');
    let end = document.querySelector('input[name=end]');
    expect(end).toHaveValue('2023-01-20');
    expect(end).toHaveAttribute('form', 'test');
  });

  it('should render data- attributes only on the outer element', () => {
    let {getAllByTestId} = render(<TestDateRangePicker data-testid="date-picker" />);
    let outerEl = getAllByTestId('date-picker');
    expect(outerEl).toHaveLength(1);
    expect(outerEl[0]).toHaveClass('react-aria-DateRangePicker');
  });

  it('supports validation errors', async () => {
    let {getByRole, getByTestId} = render(
      <form data-testid="form">
        <DateRangePicker startName="start" endName="end" isRequired>
          <Label>Trip dates</Label>
          <Group>
            <DateInput slot="start">{segment => <DateSegment segment={segment} />}</DateInput>
            <span aria-hidden="true">–</span>
            <DateInput slot="end">{segment => <DateSegment segment={segment} />}</DateInput>
            <Button>▼</Button>
          </Group>
          <FieldError />
          <Popover>
            <Dialog>
              <RangeCalendar>
                <header>
                  <Button slot="previous">◀</Button>
                  <Heading />
                  <Button slot="next">▶</Button>
                </header>
                <CalendarGrid>{date => <CalendarCell date={date} />}</CalendarGrid>
              </RangeCalendar>
            </Dialog>
          </Popover>
        </DateRangePicker>
      </form>
    );

    let group = getByRole('group');
    let datepicker = group.closest('.react-aria-DateRangePicker');
    let startInput = document.querySelector('input[name=start]');
    let endInput = document.querySelector('input[name=end]');
    expect(startInput).toHaveAttribute('required');
    expect(startInput.validity.valid).toBe(false);
    expect(endInput).toHaveAttribute('required');
    expect(endInput.validity.valid).toBe(false);
    expect(group).not.toHaveAttribute('aria-describedby');
    expect(datepicker).not.toHaveAttribute('data-invalid');

    act(() => {
      getByTestId('form').checkValidity();
    });

    expect(group).toHaveAttribute('aria-describedby');
    let getDescription = () =>
      group
        .getAttribute('aria-describedby')
        .split(' ')
        .map(d => document.getElementById(d).textContent)
        .join(' ');
    expect(getDescription()).toContain('Constraints not satisfied');
    expect(datepicker).toHaveAttribute('data-invalid');
    expect(document.activeElement).toBe(within(group).getAllByRole('spinbutton')[0]);

    await user.keyboard('[ArrowUp][Tab][ArrowUp][Tab][ArrowUp]');
    await user.keyboard('[Tab][ArrowUp][Tab][ArrowUp][Tab][ArrowUp]');

    expect(getDescription()).toContain('Constraints not satisfied');
    expect(startInput.validity.valid).toBe(true);
    expect(endInput.validity.valid).toBe(true);

    await user.tab();
    expect(getDescription()).not.toContain('Constraints not satisfied');
    expect(datepicker).not.toHaveAttribute('data-invalid');
  });

  it('should support close on select = true', async () => {
    let {getByRole, getAllByRole} = render(
      <TestDateRangePicker
        value={{start: new CalendarDate(2023, 1, 10), end: new CalendarDate(2023, 1, 20)}}
      />
    );

    let button = getByRole('button');

    await user.click(button);

    let dialog = getByRole('dialog');

    let cells = getAllByRole('gridcell');
    let selected = cells.find(cell => cell.getAttribute('aria-selected') === 'true');
    expect(selected.children[0]).toHaveAttribute(
      'aria-label',
      'Selected Range: Tuesday, January 10 to Friday, January 20, 2023, Tuesday, January 10, 2023 selected'
    );

    await user.click(selected.nextSibling.children[0]);
    await user.click(selected.nextSibling.children[1]);
    expect(dialog).not.toBeInTheDocument();
  });

  it('should support close on select = false', async () => {
    let {getByRole, getAllByRole} = render(
      <TestDateRangePicker
        value={{start: new CalendarDate(2023, 1, 10), end: new CalendarDate(2023, 1, 20)}}
        shouldCloseOnSelect={false}
      />
    );

    let button = getByRole('button');

    await user.click(button);

    let dialog = getByRole('dialog');

    let cells = getAllByRole('gridcell');
    let selected = cells.find(cell => cell.getAttribute('aria-selected') === 'true');
    expect(selected.children[0]).toHaveAttribute(
      'aria-label',
      'Selected Range: Tuesday, January 10 to Friday, January 20, 2023, Tuesday, January 10, 2023 selected'
    );

    await user.click(selected.nextSibling.children[0]);
    await user.click(selected.nextSibling.children[1]);
    expect(dialog).toBeInTheDocument();
  });

  it('should set a placeholder time when closing', async () => {
    let {getByRole, getAllByRole} = render(
      <TestDateRangePicker granularity="second" focusedValue={new CalendarDate(2023, 1, 10)} />
    );

    let button = getByRole('button');
    await user.click(button);

    let dialog = getByRole('dialog');
    let cells = getAllByRole('gridcell');

    await user.click(cells[5].children[0]);
    await user.click(cells[10].children[0]);
    expect(dialog).not.toBeInTheDocument();

    let group = getByRole('group');
    let inputs = group.querySelectorAll('.react-aria-DateInput');
    let normalize = s => s.replace(/\s/g, ' ').replace(/[\u2066\u2069]/g, '');
    expect(normalize(inputs[0].textContent)).toBe(
      normalize(new Date(2023, 0, 6).toLocaleString('en-US'))
    );
    expect(normalize(inputs[1].textContent)).toBe(
      normalize(new Date(2023, 0, 11).toLocaleString('en-US'))
    );
  });

  it('should disable button and date input when DatePicker is disabled', () => {
    let {getByRole} = render(<TestDateRangePicker isDisabled />);

    let button = getByRole('button');
    expect(button).toBeDisabled();

    let group = getByRole('group');
    expect(group).toHaveAttribute('aria-disabled', 'true');

    let spinbuttons = within(group).getAllByRole('spinbutton');
    for (let spinbutton of spinbuttons) {
      expect(spinbutton).toHaveAttribute('aria-disabled', 'true');
    }
  });

  it('should clear contexts inside popover', async () => {
    let {getByRole, getByTestId} = render(
      <DateRangePicker data-foo="bar">
        <Label>Birth date</Label>
        <Group>
          <DateInput slot="start">{segment => <DateSegment segment={segment} />}</DateInput>
          <span aria-hidden="true">–</span>
          <DateInput slot="end">{segment => <DateSegment segment={segment} />}</DateInput>
          <Button>▼</Button>
        </Group>
        <Text slot="description">Description</Text>
        <Text slot="errorMessage">Error</Text>
        <Popover data-testid="popover">
          <Dialog>
            <Label>Hi</Label>
            <Group>Yo</Group>
            <Button>Hi</Button>
            <Text>test</Text>
            <RangeCalendar>
              <header>
                <Button slot="previous">◀</Button>
                <Heading />
                <Button slot="next">▶</Button>
              </header>
              <CalendarGrid>{date => <CalendarCell date={date} />}</CalendarGrid>
            </RangeCalendar>
          </Dialog>
        </Popover>
      </DateRangePicker>
    );

    await user.click(getByRole('button'));

    let popover = await getByTestId('popover');
    let label = popover.querySelector('.react-aria-Label');
    expect(label).not.toHaveAttribute('id');

    let button = popover.querySelector('.react-aria-Button');
    expect(button).not.toHaveAttribute('aria-expanded');

    let group = popover.querySelector('.react-aria-Group');
    expect(group).not.toHaveAttribute('id');

    let text = popover.querySelector('.react-aria-Text');
    expect(text).not.toHaveAttribute('id');
  });

  it('does not crash for locales whose 12-hour time has no day period', async () => {
    let {getByRole, getAllByRole} = render(
      <I18nProvider locale="fr-CM">
        <DateRangePicker>
          <Label>Trip dates</Label>
          <Group>
            <DateInput slot="start">{segment => <DateSegment segment={segment} />}</DateInput>
            <span aria-hidden="true">–</span>
            <DateInput slot="end">{segment => <DateSegment segment={segment} />}</DateInput>
          </Group>
        </DateRangePicker>
      </I18nProvider>
    );

    expect(getByRole('group').textContent.replace(/[\u2066-\u2069]/g, '')).toBe(
      'jj/mm/aaaa–jj/mm/aaaa'
    );

    let segments = getAllByRole('spinbutton');
    expect(segments).toHaveLength(6);
    await user.click(segments[0]);
    await user.keyboard('15');
    expect(segments[0]).toHaveTextContent('15');
  });

  describe('keyboardNavigationBehavior', () => {
    let renderDateRangePicker = props => {
      let {getByRole, getAllByRole, getByText} = render(
        <>
          <button>Before</button>
          <TestDateRangePicker {...props} />
          <button>After</button>
        </>
      );

      return {
        before: getByRole('button', {name: 'Before'}),
        after: getByRole('button', {name: 'After'}),
        button: within(getByRole('group')).getByRole('button'),
        separator: getByText('–'),
        segments: getAllByRole('spinbutton')
      };
    };

    it('should move between segments with the tab key by default', async () => {
      let {before, after, button, segments} = renderDateRangePicker();

      for (let element of [before, ...segments, button, after]) {
        await user.tab();
        expect(element).toHaveFocus();
      }
    });

    it('should have a single tab stop for each date field when set to "arrow"', async () => {
      let {before, after, button, segments} = renderDateRangePicker({
        keyboardNavigationBehavior: 'arrow'
      });

      for (let element of [before, segments[0], segments[3], button, after]) {
        await user.tab();
        expect(element).toHaveFocus();
      }

      for (let element of [button, segments[3]]) {
        await user.tab({shift: true});
        expect(element).toHaveFocus();
      }

      // Shift + Tab moves to the start field from any segment in the end field.
      await user.keyboard('{ArrowRight}');
      expect(segments[4]).toHaveFocus();
      await user.tab({shift: true});
      expect(segments[0]).toHaveFocus();

      // The arrow keys move through the segments of both fields, and the button.
      for (let element of [...segments.slice(1), button]) {
        await user.keyboard('{ArrowRight}');
        expect(element).toHaveFocus();
      }
    });

    it('should move from the start field to the end field while editing when set to "arrow"', async () => {
      let {segments} = renderDateRangePicker({keyboardNavigationBehavior: 'arrow'});

      await user.click(segments[0]);
      await user.keyboard('12312024');
      expect(segments[3]).toHaveFocus();
    });

    it.each(['tab', 'arrow'])(
      'should focus the closest segment when clicking between the fields when set to "%s"',
      async keyboardNavigationBehavior => {
        let {segments, separator} = renderDateRangePicker({
          keyboardNavigationBehavior,
          defaultValue: {start: new CalendarDate(2024, 12, 30), end: new CalendarDate(2024, 12, 31)}
        });

        await user.click(separator);
        expect(segments[2]).toHaveFocus();
      }
    );
  });
});
