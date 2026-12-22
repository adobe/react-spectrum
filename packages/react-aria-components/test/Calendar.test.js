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

import {act, fireEvent, pointerMap, render, within} from '@react-spectrum/test-utils-internal';
import {Button, ButtonContext} from '../src/Button';

import {
  Calendar,
  CalendarCell,
  CalendarContext,
  CalendarGrid,
  CalendarGridBody,
  CalendarGridHeader,
  CalendarHeaderCell,
  CalendarHeading,
  CalendarMonthPicker,
  CalendarStateContext,
  CalendarYearPicker
} from '../src/Calendar';

import {
  CalendarDate,
  getLocalTimeZone,
  HebrewCalendar,
  JapaneseCalendar,
  startOfMonth,
  startOfWeek,
  today
} from '@internationalized/date';
import {Custom454Calendar} from '/packages/@internationalized/date/tests/customCalendarImpl';
import {I18nProvider} from 'react-aria/I18nProvider';
import {ListBox, ListBoxItem} from '../src/ListBox';
import {Popover} from '../src/Popover';
import React, {useContext, useState} from 'react';
import {Select, SelectValue} from '../src/Select';
import userEvent from '@testing-library/user-event';

let TestCalendar = ({calendarProps, gridProps, cellProps}) => (
  <Calendar aria-label="Appointment date" {...calendarProps}>
    <header>
      <Button slot="previous">◀</Button>
      <CalendarHeading />
      <Button slot="next">▶</Button>
    </header>
    <CalendarGrid {...gridProps}>
      {date => <CalendarCell date={date} {...cellProps} />}
    </CalendarGrid>
  </Calendar>
);

let renderCalendar = (calendarProps, gridProps, cellProps) =>
  render(<TestCalendar {...{calendarProps, gridProps, cellProps}} />);

describe('Calendar', () => {
  let user;
  beforeAll(() => {
    user = userEvent.setup({delay: null, pointerMap});
  });
  it('should render with default classes', () => {
    let {getByRole} = renderCalendar();
    let group = getByRole('application');
    expect(group).toHaveAttribute('class', 'react-aria-Calendar');

    let grid = getByRole('grid');
    expect(grid).toHaveAttribute('class', 'react-aria-CalendarGrid');

    let rowgroups = within(grid).getAllByRole('rowgroup', {hidden: true});
    expect(rowgroups[0]).toHaveAttribute('class', 'react-aria-CalendarGridHeader');
    expect(rowgroups[1]).toHaveAttribute('class', 'react-aria-CalendarGridBody');

    for (let cell of within(rowgroups[0]).getAllByRole('columnheader', {hidden: true})) {
      expect(cell).toHaveAttribute('class', 'react-aria-CalendarHeaderCell');
    }

    for (let cell of within(grid).getAllByRole('button')) {
      expect(cell).toHaveAttribute('class', 'react-aria-CalendarCell');
    }
  });

  it('should render with custom classes', () => {
    let {getByRole} = renderCalendar(
      {className: 'calendar'},
      {className: 'grid'},
      {className: 'cell'}
    );
    let group = getByRole('application');
    expect(group).toHaveAttribute('class', 'calendar');

    let grid = getByRole('grid');
    expect(grid).toHaveAttribute('class', 'grid');

    for (let cell of within(grid).getAllByRole('button')) {
      expect(cell).toHaveAttribute('class', 'cell');
    }
  });

  it('should support DOM props', () => {
    let {getByRole} = renderCalendar({'data-foo': 'bar'}, {'data-bar': 'baz'}, {'data-baz': 'foo'});
    let group = getByRole('application');
    expect(group).toHaveAttribute('data-foo', 'bar');

    let grid = getByRole('grid');
    expect(grid).toHaveAttribute('data-bar', 'baz');

    for (let cell of within(grid).getAllByRole('button')) {
      expect(cell).toHaveAttribute('data-baz', 'foo');
    }
  });

  it('should support custom render function', () => {
    let {getByRole} = renderCalendar(
      {render: props => <div {...props} data-custom="true" />},
      {render: props => <table {...props} data-custom="true" />},
      {render: props => <div {...props} data-custom="true" />}
    );
    let group = getByRole('application');
    expect(group).toHaveAttribute('data-custom', 'true');

    let grid = getByRole('grid');
    expect(grid).toHaveAttribute('data-custom', 'true');

    for (let cell of within(grid).getAllByRole('button')) {
      expect(cell).toHaveAttribute('data-custom', 'true');
    }
  });

  it('should support aria props on the Calendar', () => {
    let {getByRole} = renderCalendar({
      'aria-label': 'label',
      'aria-labelledby': 'labelledby',
      'aria-describedby': 'describedby',
      'aria-details': 'details'
    });

    let group = getByRole('application');
    expect(group).toHaveAttribute('aria-label', expect.stringContaining('label'));
    expect(group).toHaveAttribute('aria-labelledby', expect.stringContaining('labelledby'));
    expect(group).toHaveAttribute('aria-describedby', 'describedby');
    expect(group).toHaveAttribute('aria-details', 'details');
  });

  it('should support custom CalendarGridHeader', () => {
    let {getByRole} = render(
      <Calendar aria-label="Appointment date">
        <header>
          <Button slot="previous">◀</Button>
          <CalendarHeading />
          <Button slot="next">▶</Button>
        </header>
        <CalendarGrid>
          <CalendarGridHeader className="grid-header">
            {day => <CalendarHeaderCell className="header-cell">{day}</CalendarHeaderCell>}
          </CalendarGridHeader>
          <CalendarGridBody className="grid-body">
            {date => <CalendarCell date={date} />}
          </CalendarGridBody>
        </CalendarGrid>
      </Calendar>
    );

    let grid = getByRole('grid');
    expect(grid).toHaveAttribute('class', 'react-aria-CalendarGrid');

    let rowgroups = within(grid).getAllByRole('rowgroup', {hidden: true});
    expect(rowgroups[0]).toHaveAttribute('class', 'grid-header');
    expect(rowgroups[1]).toHaveAttribute('class', 'grid-body');

    for (let cell of within(rowgroups[0]).getAllByRole('columnheader', {hidden: true})) {
      expect(cell).toHaveAttribute('class', 'header-cell');
    }
  });

  it('should support slot', () => {
    let {getByRole} = render(
      <CalendarContext.Provider value={{slots: {test: {'aria-label': 'test'}}}}>
        <TestCalendar calendarProps={{slot: 'test', 'aria-label': undefined}} />
      </CalendarContext.Provider>
    );

    let group = getByRole('application');
    expect(group).toHaveAttribute('slot', 'test');
    expect(group).toHaveAttribute('aria-label', expect.stringContaining('test'));
  });

  it('should support multi-month calendars', () => {
    let {getAllByRole, container} = render(
      <Calendar
        aria-label="Appointment date"
        defaultFocusedValue={new CalendarDate(2026, 4, 1)}
        visibleDuration={{months: 2}}>
        <header>
          <Button slot="previous">◀</Button>
          <Button slot="next">▶</Button>
        </header>
        <div style={{display: 'flex', gap: 30}}>
          <CalendarHeading />
          <CalendarGrid>{date => <CalendarCell date={date} />}</CalendarGrid>
          <CalendarHeading offset={{months: 1}} />
          <CalendarGrid offset={{months: 1}}>{date => <CalendarCell date={date} />}</CalendarGrid>
        </div>
      </Calendar>
    );

    let grids = getAllByRole('grid');
    expect(grids).toHaveLength(2);

    let formatter = new Intl.DateTimeFormat('en-US', {month: 'long', year: 'numeric'});
    let firstMonth = new CalendarDate(2026, 4, 1);
    let tz = getLocalTimeZone();
    expect(grids[0]).toHaveAttribute(
      'aria-label',
      'Appointment date, ' + formatter.format(firstMonth.toDate(tz))
    );
    expect(grids[1]).toHaveAttribute(
      'aria-label',
      'Appointment date, ' + formatter.format(firstMonth.add({months: 1}).toDate(tz))
    );

    let headings = container.querySelectorAll('.react-aria-CalendarHeading');
    expect(headings).toHaveLength(2);
    expect(headings[0]).toHaveTextContent('April 2026');
    expect(headings[1]).toHaveTextContent('May 2026');
  });

  it.each([
    {
      name: 'at the start',
      alignment: 'start',
      expected: ['February 2020', 'March 2020', 'April 2020']
    },
    {
      name: 'in the center',
      alignment: 'center',
      expected: ['January 2020', 'February 2020', 'March 2020']
    },
    {
      name: 'at the end',
      alignment: 'end',
      expected: ['December 2019', 'January 2020', 'February 2020']
    }
  ])('should align the initial value $name', async ({alignment, expected}) => {
    const {getAllByRole} = render(
      <Calendar
        visibleDuration={{months: 3}}
        defaultValue={new CalendarDate(2020, 2, 3)}
        selectionAlignment={alignment}>
        <header>
          <Button slot="previous">◀</Button>
          <CalendarHeading />
          <Button slot="next">▶</Button>
        </header>
        <div style={{display: 'flex', gap: 30}}>
          <CalendarGrid>{date => <CalendarCell date={date} />}</CalendarGrid>
          <CalendarGrid offset={{months: 1}}>{date => <CalendarCell date={date} />}</CalendarGrid>
          <CalendarGrid offset={{months: 2}}>{date => <CalendarCell date={date} />}</CalendarGrid>
        </div>
      </Calendar>
    );

    let grids = getAllByRole('grid');
    expect(grids).toHaveLength(3);

    expect(grids[0]).toHaveAttribute('aria-label', expected[0]);
    expect(grids[1]).toHaveAttribute('aria-label', expected[1]);
    expect(grids[2]).toHaveAttribute('aria-label', expected[2]);
  });

  it('should support hover', async () => {
    let hoverStartSpy = jest.fn();
    let hoverChangeSpy = jest.fn();
    let hoverEndSpy = jest.fn();
    let {getByRole} = renderCalendar(
      {},
      {},
      {
        className: ({isHovered}) => (isHovered ? 'hover' : ''),
        onHoverStart: hoverStartSpy,
        onHoverChange: hoverChangeSpy,
        onHoverEnd: hoverEndSpy
      }
    );
    let grid = getByRole('grid');
    let cell = within(grid).getAllByRole('button')[7];

    expect(cell).not.toHaveAttribute('data-hovered');
    expect(cell).not.toHaveClass('hover');

    await user.hover(cell);
    expect(cell).toHaveAttribute('data-hovered', 'true');
    expect(cell).toHaveClass('hover');
    expect(hoverStartSpy).toHaveBeenCalledTimes(1);
    expect(hoverChangeSpy).toHaveBeenCalledTimes(1);

    await user.unhover(cell);
    expect(cell).not.toHaveAttribute('data-hovered');
    expect(cell).not.toHaveClass('hover');
    expect(hoverEndSpy).toHaveBeenCalledTimes(1);
    expect(hoverChangeSpy).toHaveBeenCalledTimes(2);
  });

  it('should support focus ring', async () => {
    let {getByRole} = renderCalendar(
      {},
      {},
      {className: ({isFocusVisible}) => (isFocusVisible ? 'focus' : '')}
    );
    let grid = getByRole('grid');
    let cell = within(grid).getAllByRole('button')[7];

    expect(cell).not.toHaveAttribute('data-focus-visible');
    expect(cell).not.toHaveClass('focus');

    await user.tab();
    act(() => cell.focus());
    expect(document.activeElement).toBe(cell);
    expect(cell).toHaveAttribute('data-focus-visible', 'true');
    expect(cell).toHaveClass('focus');

    await user.tab();
    expect(cell).not.toHaveAttribute('data-focus-visible');
    expect(cell).not.toHaveClass('focus');
  });

  it('should support press state', async () => {
    let {getByRole} = renderCalendar(
      {},
      {},
      {className: ({isPressed}) => (isPressed ? 'pressed' : '')}
    );
    let grid = getByRole('grid');
    let cell = within(grid).getAllByRole('button')[7];

    expect(cell).not.toHaveAttribute('data-pressed');
    expect(cell).not.toHaveClass('pressed');

    await user.pointer({target: cell, keys: '[MouseLeft>]'});
    expect(cell).toHaveAttribute('data-pressed', 'true');
    expect(cell).toHaveClass('pressed');

    await user.pointer({target: cell, keys: '[/MouseLeft]'});
    expect(cell).not.toHaveAttribute('data-pressed');
    expect(cell).not.toHaveClass('pressed');
  });

  it('should support selected state', async () => {
    let {getByRole} = renderCalendar(
      {},
      {},
      {className: ({isSelected}) => (isSelected ? 'selected' : '')}
    );
    let grid = getByRole('grid');
    let cell = within(grid).getAllByRole('button')[7];

    expect(cell).not.toHaveAttribute('data-selected');
    expect(cell).not.toHaveClass('selected');

    await user.click(cell);
    expect(cell).toHaveAttribute('data-selected', 'true');
    expect(cell).toHaveClass('selected');
  });

  it('should support unavailable state', () => {
    let {getByRole} = renderCalendar(
      {isDateUnavailable: () => true},
      {},
      {className: ({isUnavailable}) => (isUnavailable ? 'unavailable' : '')}
    );
    let grid = getByRole('grid');
    let cell = within(grid).getAllByRole('button')[7];

    expect(cell).toHaveAttribute('data-unavailable', 'true');
    expect(cell).toHaveClass('unavailable');
  });

  it('should support disabled state', () => {
    let {getByRole} = renderCalendar(
      {isDisabled: true},
      {},
      {className: ({isDisabled}) => (isDisabled ? 'disabled' : '')}
    );
    let grid = getByRole('grid');
    let cell = within(grid).getAllByRole('button')[7];

    expect(cell).toHaveAttribute('data-disabled', 'true');
    expect(cell).toHaveClass('disabled');
  });

  it('should support invalid state', () => {
    let {getByRole} = renderCalendar(
      {
        isInvalid: true,
        value: startOfWeek(startOfMonth(today(getLocalTimeZone())), 'en-US').add({days: 7})
      },
      {},
      {className: ({isInvalid}) => (isInvalid ? 'invalid' : '')}
    );
    let grid = getByRole('grid');
    let cell = within(grid).getAllByRole('button')[7];

    expect(cell).toHaveAttribute('aria-invalid', 'true');
    expect(cell).toHaveClass('invalid');
  });

  it('should support render props', () => {
    let {getByRole} = render(
      <Calendar minValue={new CalendarDate(2023, 1, 1)} defaultValue={new CalendarDate(2020, 2, 3)}>
        {({isInvalid}) => (
          <>
            <header>
              <Button slot="previous">◀</Button>
              <CalendarHeading />
              <Button slot="next">▶</Button>
            </header>
            <CalendarGrid data-validation-state={isInvalid ? 'invalid' : null}>
              {date => <CalendarCell date={date} />}
            </CalendarGrid>
          </>
        )}
      </Calendar>
    );

    let grid = getByRole('grid');
    expect(grid).toHaveAttribute('data-validation-state', 'invalid');
  });

  it('should support weekdayStyle', () => {
    let {getAllByRole} = renderCalendar({}, {weekdayStyle: 'short'});
    let headers = getAllByRole('columnheader', {hidden: true});
    expect(headers.map(h => h.textContent)).toEqual([
      'Sun',
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat'
    ]);
  });

  it('should support setting "null" for method setValue', async () => {
    const Footer = () => {
      const state = useContext(CalendarStateContext);
      const {setValue} = state;

      return (
        <div>
          <Button slot={null} className="reset-button" onPress={() => setValue(null)}>
            Reset value
          </Button>
        </div>
      );
    };

    let {getByRole} = render(
      <Calendar
        aria-label="Appointment date"
        className="grid"
        defaultValue={new CalendarDate(2020, 3, 3)}>
        <header>
          <Button slot="previous">◀</Button>
          <CalendarHeading />
          <Button slot="next">▶</Button>
        </header>
        <CalendarGrid>
          <CalendarGridHeader className="grid-header">
            {day => <CalendarHeaderCell className="header-cell">{day}</CalendarHeaderCell>}
          </CalendarGridHeader>
          <CalendarGridBody className="grid-body">
            {date => (
              <CalendarCell
                date={date}
                className={({isSelected}) => (isSelected ? 'selected' : '')}
              />
            )}
          </CalendarGridBody>
        </CalendarGrid>
        <Footer />
      </Calendar>
    );
    let grid = getByRole('application');
    expect(grid).toHaveAttribute('class', 'grid');

    let cell = within(grid).getAllByRole('button')[7];
    expect(cell).toBeInTheDocument();

    await user.click(cell);
    expect(cell).toHaveAttribute('data-selected', 'true');
    expect(cell).toHaveClass('selected');

    const resetButton = grid.querySelector('.reset-button');
    expect(resetButton).toBeInTheDocument();

    await user.click(resetButton);
    expect(cell).not.toHaveAttribute('data-selected');
    expect(cell).not.toHaveClass('selected');
  });

  describe('selectDate', () => {
    // Use a fixed date so the tests are deterministic regardless of the current date.
    let focusedDate = new CalendarDate(2026, 4, 15);

    let SelectDateExample = () => {
      let state = useContext(CalendarStateContext);
      return (
        <ButtonContext.Provider value={null}>
          <Button onPress={() => state.selectDate(focusedDate)}>Select focused</Button>
          <Button onPress={() => state.selectDate(focusedDate.subtract({months: 1}))}>
            Select one month before
          </Button>
          <Button onPress={() => state.selectDate(focusedDate.add({months: 1}))}>
            Select one month after
          </Button>
          <span data-testid="selected-value">{state.value ? state.value.toString() : 'none'}</span>
        </ButtonContext.Provider>
      );
    };

    it('selects a date before the visible range when isDateUnavailable is provided', async () => {
      let {getByRole, getAllByRole, getByTestId} = render(
        <Calendar
          aria-label="Appointment date"
          defaultFocusedValue={focusedDate}
          isDateUnavailable={() => false}>
          <header>
            <Button slot="previous">◀</Button>
            <CalendarHeading />
            <Button slot="next">▶</Button>
          </header>
          <CalendarGrid>{date => <CalendarCell date={date} />}</CalendarGrid>
          <SelectDateExample />
        </Calendar>
      );

      // Navigate to the next month so the focused date is before the visible range.
      await user.click(getAllByRole('button', {name: 'Next'})[0]);

      // Selecting a date before the visible range should still work.
      await user.click(getByRole('button', {name: 'Select focused'}));
      expect(getByTestId('selected-value')).toHaveTextContent(focusedDate.toString());

      await user.click(getByRole('button', {name: 'Select one month before'}));
      expect(getByTestId('selected-value')).toHaveTextContent(
        focusedDate.subtract({months: 1}).toString()
      );
    });

    it('selects a date after the visible range when isDateUnavailable is provided', async () => {
      let {getByRole, getByTestId} = render(
        <Calendar
          aria-label="Appointment date"
          defaultFocusedValue={focusedDate}
          isDateUnavailable={() => false}>
          <header>
            <Button slot="previous">◀</Button>
            <CalendarHeading />
            <Button slot="next">▶</Button>
          </header>
          <CalendarGrid>{date => <CalendarCell date={date} />}</CalendarGrid>
          <SelectDateExample />
        </Calendar>
      );

      // Navigate to the previous month so the focused date is after the visible range.
      await user.click(getByRole('button', {name: 'Previous'}));

      await user.click(getByRole('button', {name: 'Select focused'}));
      expect(getByTestId('selected-value')).toHaveTextContent(focusedDate.toString());

      await user.click(getByRole('button', {name: 'Select one month after'}));
      expect(getByTestId('selected-value')).toHaveTextContent(
        focusedDate.add({months: 1}).toString()
      );
    });

    it('selects the nearest earlier available date when the focused date is unavailable', async () => {
      let {getByRole, getByTestId} = render(
        <Calendar
          aria-label="Appointment date"
          defaultFocusedValue={focusedDate}
          isDateUnavailable={d => d.day === focusedDate.day}>
          <header>
            <Button slot="previous">◀</Button>
            <CalendarHeading />
            <Button slot="next">▶</Button>
          </header>
          <CalendarGrid>{date => <CalendarCell date={date} />}</CalendarGrid>
          <SelectDateExample />
        </Calendar>
      );

      // The focused date is unavailable, but the day before it is available.
      await user.click(getByRole('button', {name: 'Select focused'}));
      expect(getByTestId('selected-value')).toHaveTextContent(
        focusedDate.subtract({days: 1}).toString()
      );
    });

    it('does not select anything when the focused date is unavailable and no earlier date in the visible range is available', async () => {
      let {getByRole, getByTestId} = render(
        <Calendar
          aria-label="Appointment date"
          defaultFocusedValue={focusedDate}
          isDateUnavailable={d => d.day <= focusedDate.day}>
          <header>
            <Button slot="previous">◀</Button>
            <CalendarHeading />
            <Button slot="next">▶</Button>
          </header>
          <CalendarGrid>{date => <CalendarCell date={date} />}</CalendarGrid>
          <SelectDateExample />
        </Calendar>
      );

      // Every day from the start of the visible month through the focused date is unavailable.
      await user.click(getByRole('button', {name: 'Select focused'}));
      expect(getByTestId('selected-value')).toHaveTextContent('none');
    });
  });

  it('should not modify selection when trying to select an unavailable date by keyboard', async () => {
    let calendar = renderCalendar({isDateUnavailable: d => d.day === 15});
    let day16 = calendar.getByText('16');
    fireEvent.click(day16);
    await user.keyboard('[ArrowLeft][Enter]');
    expect(calendar.getByLabelText(/selected/)).toBe(day16);
  });

  if (parseInt(React.version, 10) >= 18) {
    it('should support repeat keydown events when holding an arrow key', async () => {
      let {getByRole} = renderCalendar({defaultFocusedValue: new CalendarDate(2020, 3, 3)});
      let cell = getByRole('button', {name: 'Tuesday, March 3, 2020'});

      await user.click(cell);
      await user.keyboard('{ArrowRight>2/}');

      expect(document.activeElement).toHaveAttribute('aria-label', 'Thursday, March 5, 2020');
    });
  }

  it('should not become focused just by setting the focused date', async () => {
    let DatePicker = () => {
      let state = useContext(CalendarStateContext);
      return (
        <Button onPress={() => state.setFocusedDate(new CalendarDate(2020, 3, 3))}>
          Set focused date
        </Button>
      );
    };

    let MyCalendar = () => {
      return (
        <Calendar aria-label="Appointment date">
          <header>
            <Button slot="previous">◀</Button>
            <CalendarHeading />
            <ButtonContext.Provider value={null}>
              <DatePicker />
            </ButtonContext.Provider>
            <Button slot="next">▶</Button>
          </header>
          <CalendarGrid>
            <CalendarGridHeader className="grid-header">
              {day => <CalendarHeaderCell className="header-cell">{day}</CalendarHeaderCell>}
            </CalendarGridHeader>
            <CalendarGridBody className="grid-body">
              {date => (
                <CalendarCell
                  date={date}
                  className={({isSelected}) => (isSelected ? 'selected' : '')}
                />
              )}
            </CalendarGridBody>
          </CalendarGrid>
        </Calendar>
      );
    };
    let {getByRole} = render(<MyCalendar />);
    let setFocusedDateButton = getByRole('button', {name: 'Set focused date'});
    await user.click(setFocusedDateButton);
    expect(setFocusedDateButton).toHaveFocus();
  });

  it('should support multiple selection', async () => {
    let onChange = jest.fn();
    function Example() {
      let [value, setValue] = useState([]);
      return (
        <TestCalendar
          calendarProps={{
            defaultFocusedValue: new CalendarDate(2026, 4, 1),
            selectionMode: 'multiple',
            value,
            onChange: v => (onChange(v), setValue(v))
          }}
        />
      );
    }

    let {getByRole} = render(<Example />);
    let grid = getByRole('grid');
    expect(grid).toHaveAttribute('aria-multiselectable');

    let cells = within(grid).getAllByRole('button');

    expect(cells[10]).not.toHaveAttribute('data-selected');
    await user.click(cells[10]);
    expect(cells[10]).toHaveAttribute('data-selected');
    expect(onChange).toHaveBeenLastCalledWith([new CalendarDate(2026, 4, 8)]);

    expect(cells[14]).not.toHaveAttribute('data-selected');
    await user.click(cells[14]);
    expect(cells[14]).toHaveAttribute('data-selected');
    expect(onChange).toHaveBeenLastCalledWith([
      new CalendarDate(2026, 4, 8),
      new CalendarDate(2026, 4, 12)
    ]);

    await user.click(cells[14]);
    expect(cells[14]).not.toHaveAttribute('data-selected');
    expect(onChange).toHaveBeenLastCalledWith([new CalendarDate(2026, 4, 8)]);
  });

  it('should support month and year dropdowns', async () => {
    let tree = render(
      <Calendar aria-label="Appointment date" defaultFocusedValue={new CalendarDate(2026, 4, 1)}>
        <header>
          <Button slot="previous">◀</Button>
          <CalendarMonthPicker>
            {({items, value, onChange, 'aria-label': ariaLabel}) => (
              <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
                {items.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.formatted}
                  </option>
                ))}
              </select>
            )}
          </CalendarMonthPicker>
          <CalendarYearPicker>
            {({items, value, onChange, 'aria-label': ariaLabel}) => (
              <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
                {items.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.formatted}
                  </option>
                ))}
              </select>
            )}
          </CalendarYearPicker>
          <Button slot="next">▶</Button>
        </header>
        <CalendarGrid>{date => <CalendarCell date={date} />}</CalendarGrid>
      </Calendar>
    );

    let monthPicker = tree.getByLabelText('month');
    let yearPicker = tree.getByLabelText('year');
    let grid = tree.getByRole('grid');
    expect(grid).toHaveAttribute('aria-label', 'Appointment date, April 2026');

    expect(monthPicker).toHaveValue('4');
    expect(
      within(monthPicker)
        .getAllByRole('option')
        .map(o => o.textContent)
    ).toEqual(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);

    await user.selectOptions(monthPicker, 'Jun');
    expect(monthPicker).toHaveValue('6');
    expect(grid).toHaveAttribute('aria-label', 'Appointment date, June 2026');

    expect(yearPicker).toHaveValue('10');
    expect(
      within(yearPicker)
        .getAllByRole('option')
        .map(o => o.textContent)
    ).toEqual(Array.from({length: 20}, (_, i) => String(i + 2016)));

    await user.selectOptions(yearPicker, '2030');
    expect(yearPicker).toHaveValue('10');
    expect(
      within(yearPicker)
        .getAllByRole('option')
        .map(o => o.textContent)
    ).toEqual(Array.from({length: 20}, (_, i) => String(i + 2020)));
    expect(grid).toHaveAttribute('aria-label', 'Appointment date, June 2030');
  });

  describe('year changes', () => {
    function YearPickerExample({visibleYears, ...calendarProps}) {
      return (
        <Calendar aria-label="Appointment date" {...calendarProps}>
          <header>
            <CalendarMonthPicker>
              {({items, value, onChange, 'aria-label': ariaLabel}) => (
                <select
                  aria-label={ariaLabel}
                  value={value}
                  onChange={e => onChange(e.target.value)}>
                  {items.map(item => (
                    <option key={item.id} value={item.id}>
                      {item.formatted}
                    </option>
                  ))}
                </select>
              )}
            </CalendarMonthPicker>
            <CalendarYearPicker visibleYears={visibleYears}>
              {({items, value, onChange, 'aria-label': ariaLabel}) => (
                <select
                  aria-label={ariaLabel}
                  value={value}
                  onChange={e => onChange(e.target.value)}>
                  {items.map(item => (
                    <option
                      key={item.id}
                      value={item.id}
                      data-date={item.date.toString()}
                      data-year={item.date.year}
                      data-era={item.date.era}>
                      {item.formatted}
                    </option>
                  ))}
                </select>
              )}
            </CalendarYearPicker>
          </header>
          <CalendarGrid>{date => <CalendarCell date={date} />}</CalendarGrid>
        </Calendar>
      );
    }

    it.each([
      {
        name: 'a bounded full-range list',
        focusedDate: new CalendarDate(2026, 6, 15),
        minValue: new CalendarDate(2000, 1, 1),
        maxValue: new CalendarDate(2100, 12, 31),
        visibleYears: 101,
        targetYear: '2028',
        expectedDate: new CalendarDate(2028, 6, 15),
        expectedHeading: 'June 2028',
        itemDate: '2028-01-01'
      },
      {
        name: 'the default year window',
        focusedDate: new CalendarDate(2026, 6, 15),
        minValue: new CalendarDate(2000, 1, 1),
        maxValue: new CalendarDate(2100, 12, 31),
        targetYear: '2028',
        expectedDate: new CalendarDate(2028, 6, 15),
        expectedHeading: 'June 2028',
        itemDate: '2028-06-15'
      },
      {
        name: 'an unbounded full-range list',
        focusedDate: new CalendarDate(2026, 6, 15),
        visibleYears: 101,
        targetYear: '2028',
        expectedDate: new CalendarDate(2028, 6, 15),
        expectedHeading: 'June 2028',
        itemDate: '2028-06-15'
      },
      {
        name: 'a leap day changing to a non-leap year',
        focusedDate: new CalendarDate(2024, 2, 29),
        minValue: new CalendarDate(2000, 1, 1),
        maxValue: new CalendarDate(2100, 12, 31),
        visibleYears: 101,
        targetYear: '2025',
        expectedDate: new CalendarDate(2025, 2, 28),
        expectedHeading: 'February 2025',
        itemDate: '2025-01-01'
      },
      {
        name: 'a target year constrained by the minimum date',
        focusedDate: new CalendarDate(2026, 2, 15),
        minValue: new CalendarDate(2025, 8, 3),
        maxValue: new CalendarDate(2100, 12, 31),
        visibleYears: 101,
        targetYear: '2025',
        expectedDate: new CalendarDate(2025, 8, 3),
        expectedHeading: 'August 2025',
        itemDate: '2025-08-03'
      },
      {
        name: 'a target year constrained by the maximum date',
        focusedDate: new CalendarDate(2026, 10, 15),
        minValue: new CalendarDate(2000, 1, 1),
        maxValue: new CalendarDate(2028, 2, 3),
        visibleYears: 101,
        targetYear: '2028',
        expectedDate: new CalendarDate(2028, 2, 3),
        expectedHeading: 'February 2028',
        itemDate: '2028-01-01'
      }
    ])(
      'preserves valid month/day and date bounds with $name',
      async ({
        focusedDate,
        minValue,
        maxValue,
        visibleYears,
        targetYear,
        expectedDate,
        expectedHeading,
        itemDate
      }) => {
        let onFocusChange = jest.fn();
        let tree = render(
          <YearPickerExample
            defaultFocusedValue={focusedDate}
            minValue={minValue}
            maxValue={maxValue}
            visibleYears={visibleYears}
            onFocusChange={onFocusChange}
          />
        );
        let yearPicker = tree.getByLabelText('year');
        let option = within(yearPicker).getByRole('option', {name: targetYear});
        expect(option).toHaveAttribute('data-date', itemDate);
        await user.selectOptions(yearPicker, option);
        expect(tree.getByLabelText('month')).toHaveValue(String(expectedDate.month));
        expect(tree.getByRole('grid')).toHaveAttribute(
          'aria-label',
          `Appointment date, ${expectedHeading}`
        );
        expect(onFocusChange).toHaveBeenLastCalledWith(expectedDate);
      }
    );

    it.each([
      {
        name: 'a Hebrew leap year to a non-leap year',
        locale: 'en-US-u-ca-hebrew',
        focusedDate: new CalendarDate(new HebrewCalendar(), 5784, 8, 15),
        expectedDate: new CalendarDate(new HebrewCalendar(), 5785, 7, 15)
      },
      {
        name: 'a Hebrew non-leap year to a leap year',
        locale: 'en-US-u-ca-hebrew',
        focusedDate: new CalendarDate(new HebrewCalendar(), 5785, 7, 15),
        expectedDate: new CalendarDate(new HebrewCalendar(), 5784, 8, 15)
      },
      {
        name: 'a BC year with inverse year numbering',
        locale: 'en-US',
        focusedDate: new CalendarDate('BC', 2, 6, 15),
        expectedDate: new CalendarDate('BC', 1, 6, 15)
      },
      {
        name: 'the end of a Japanese era',
        locale: 'en-US-u-ca-japanese',
        focusedDate: new CalendarDate(new JapaneseCalendar(), 'heisei', 30, 6, 30),
        expectedDate: new CalendarDate(new JapaneseCalendar(), 'heisei', 31, 4, 30),
        minValue: new CalendarDate(new JapaneseCalendar(), 'heisei', 20, 1, 1),
        maxValue: new CalendarDate(new JapaneseCalendar(), 'reiwa', 10, 12, 31),
        visibleYears: 101
      },
      {
        name: 'a different Japanese era',
        locale: 'en-US-u-ca-japanese',
        focusedDate: new CalendarDate(new JapaneseCalendar(), 'reiwa', 7, 6, 15),
        expectedDate: new CalendarDate(new JapaneseCalendar(), 'heisei', 30, 6, 15),
        minValue: new CalendarDate(new JapaneseCalendar(), 'heisei', 20, 1, 1),
        maxValue: new CalendarDate(new JapaneseCalendar(), 'reiwa', 10, 12, 31),
        visibleYears: 101
      }
    ])(
      'preserves the calendar month and selected era with $name',
      async ({locale, focusedDate, expectedDate, minValue, maxValue, visibleYears}) => {
        let onFocusChange = jest.fn();
        let tree = render(
          <I18nProvider locale={locale}>
            <YearPickerExample
              defaultFocusedValue={focusedDate}
              minValue={minValue}
              maxValue={maxValue}
              visibleYears={visibleYears}
              onFocusChange={onFocusChange}
            />
          </I18nProvider>
        );
        let yearPicker = tree.getByLabelText('year');
        let option = within(yearPicker)
          .getAllByRole('option')
          .find(
            option =>
              option.getAttribute('data-year') === String(expectedDate.year) &&
              option.getAttribute('data-era') === expectedDate.era
          );
        expect(option).toBeDefined();
        await user.selectOptions(yearPicker, option);
        expect(onFocusChange).toHaveBeenLastCalledWith(expectedDate);
        expect(tree.getByLabelText('month')).toHaveValue(String(expectedDate.month));
      }
    );
  });

  it('should support weeksInMonth prop', async () => {
    let tree = render(
      <TestCalendar
        calendarProps={{weeksInMonth: 6, defaultFocusedValue: new CalendarDate(2026, 4, 1)}}
      />
    );
    let rows = tree.getAllByRole('row');
    expect(rows).toHaveLength(6);
  });

  it('should support week view', async () => {
    let tree = render(
      <TestCalendar
        calendarProps={{
          visibleDuration: {weeks: 1},
          defaultFocusedValue: new CalendarDate(2026, 4, 1)
        }}
      />
    );
    let rows = tree.getAllByRole('row');
    expect(rows).toHaveLength(1);
    let heading = tree.container.querySelector('.react-aria-CalendarHeading');
    expect(heading).toHaveTextContent('March 29 – April 4, 2026');
  });

  it('should support day view', async () => {
    let tree = render(
      <TestCalendar
        calendarProps={{
          visibleDuration: {days: 2},
          defaultFocusedValue: new CalendarDate(2026, 4, 1)
        }}
      />
    );
    let rows = tree.getAllByRole('row');
    expect(rows).toHaveLength(1);
    expect(tree.getAllByRole('gridcell')).toHaveLength(2);
    let heading = tree.container.querySelector('.react-aria-CalendarHeading');
    expect(heading).toHaveTextContent('April 1 – 2, 2026');
  });

  it('should handle changing the visible duration', async () => {
    let tree = render(
      <TestCalendar
        calendarProps={{
          visibleDuration: {weeks: 1},
          defaultFocusedValue: new CalendarDate(2026, 4, 7)
        }}
      />
    );
    let heading = tree.container.querySelector('.react-aria-CalendarHeading');
    expect(heading).toHaveTextContent('April 5 – 11, 2026');

    tree.rerender(
      <TestCalendar
        calendarProps={{
          visibleDuration: {months: 1},
          defaultFocusedValue: new CalendarDate(2026, 4, 7)
        }}
      />
    );
    expect(heading).toHaveTextContent('April 2026');
  });

  it('should use getFormattableMonth for CalendarHeading with a custom calendar', () => {
    let tree = render(
      <TestCalendar
        calendarProps={{
          defaultFocusedValue: new CalendarDate(2022, 2, 3),
          createCalendar: () => new Custom454Calendar()
        }}
      />
    );
    let heading = tree.container.querySelector('.react-aria-CalendarHeading');
    expect(heading).toHaveTextContent('February 2022');
  });

  it('should use getFormattableMonth for CalendarMonthPicker with a custom calendar', async () => {
    // Jan 30, 2022 (Gregorian) is the first day of fiscal year 2022 in Custom454,
    // so the focused date is month 1, day 1
    let tree = render(
      <Calendar
        aria-label="Appointment date"
        defaultFocusedValue={new CalendarDate(2022, 1, 30)}
        createCalendar={() => new Custom454Calendar()}>
        <header>
          <Button slot="previous">◀</Button>
          <CalendarMonthPicker>
            {({items, value, onChange, 'aria-label': ariaLabel}) => (
              <Select aria-label={ariaLabel} selectedKey={value} onSelectionChange={onChange}>
                <Button>
                  <SelectValue />
                </Button>
                <Popover>
                  <ListBox items={items}>
                    {item => <ListBoxItem id={item.id}>{item.formatted}</ListBoxItem>}
                  </ListBox>
                </Popover>
              </Select>
            )}
          </CalendarMonthPicker>
          <Button slot="next">▶</Button>
        </header>
        <CalendarGrid>{date => <CalendarCell date={date} />}</CalendarGrid>
      </Calendar>
    );

    let monthPicker = tree.getByLabelText('month');
    expect(monthPicker).toHaveTextContent('Feb');
    await user.click(monthPicker);
    // The Custom454Calendar's fiscal year starts in February, so month 1 should
    // display as "Feb" (Gregorian February), not "Jan".
    expect(
      within(tree.getByRole('listbox'))
        .getAllByRole('option')
        .map(o => o.textContent)
    ).toEqual(['Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan']);
  });

  it('supports minValue and maxValue', async () => {
    function YearPickerExample({calendarProps, yearPickerProps}) {
      return (
        <Calendar {...calendarProps} aria-label="Appointment date">
          <header>
            <Button slot="previous">◀</Button>
            <CalendarYearPicker {...yearPickerProps}>
              {({items, value, onChange, 'aria-label': ariaLabel}) => (
                <select
                  aria-label={ariaLabel}
                  value={value}
                  onChange={e => onChange(e.target.value)}>
                  {items.map(item => (
                    <option key={item.id} value={item.id} data-date={item.date.toString()}>
                      {item.formatted}
                    </option>
                  ))}
                </select>
              )}
            </CalendarYearPicker>
            <Button slot="next">▶</Button>
          </header>
          <CalendarGrid>{date => <CalendarCell date={date} />}</CalendarGrid>
        </Calendar>
      );
    }

    let tree = render(
      <YearPickerExample calendarProps={{maxValue: new CalendarDate(2026, 6, 30)}} />
    );
    expect(
      within(tree.getByLabelText('year'))
        .getAllByRole('option')
        .map(o => o.textContent)
    ).toEqual(Array.from({length: 20}, (_, i) => String(2026 - i)).reverse());

    tree.rerender(<YearPickerExample calendarProps={{minValue: new CalendarDate(2020, 6, 30)}} />);
    expect(
      within(tree.getByLabelText('year'))
        .getAllByRole('option')
        .map(o => o.textContent)
    ).toEqual(Array.from({length: 20}, (_, i) => String(i + 2020)));

    tree.rerender(
      <YearPickerExample
        calendarProps={{
          minValue: new CalendarDate(2020, 6, 30),
          maxValue: new CalendarDate(2026, 6, 30)
        }}
      />
    );
    expect(
      within(tree.getByLabelText('year'))
        .getAllByRole('option')
        .map(o => o.textContent)
    ).toEqual(Array.from({length: 7}, (_, i) => String(i + 2020)));

    tree.rerender(
      <YearPickerExample
        key="cross-year-range"
        calendarProps={{
          minValue: new CalendarDate(2024, 8, 3),
          maxValue: new CalendarDate(2025, 2, 3),
          focusedValue: new CalendarDate(2025, 2, 1)
        }}
      />
    );
    let yearPicker = tree.getByLabelText('year');
    let options = within(yearPicker).getAllByRole('option');
    expect(options.map(o => o.textContent)).toEqual(['2024', '2025']);
    expect(yearPicker).toHaveValue('1');
    expect(options[1]).toHaveAttribute('data-date', '2025-02-03');

    tree.rerender(
      <YearPickerExample
        calendarProps={{defaultFocusedValue: new CalendarDate(2026, 6, 30)}}
        yearPickerProps={{visibleYears: 1}}
      />
    );
    expect(
      within(tree.getByLabelText('year'))
        .getAllByRole('option')
        .map(o => o.textContent)
    ).toEqual(['2026']);
  });

  it('should render the final supported year once', () => {
    function YearPickerExample({calendarProps}) {
      return (
        <Calendar {...calendarProps} aria-label="Date">
          <CalendarYearPicker>
            {({items, value, onChange, 'aria-label': ariaLabel}) => (
              <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
                {items.map(item => (
                  <option key={item.id} value={item.id} data-date={item.date.toString()}>
                    {item.formatted}
                  </option>
                ))}
              </select>
            )}
          </CalendarYearPicker>
          <CalendarGrid>{date => <CalendarCell date={date} />}</CalendarGrid>
        </Calendar>
      );
    }

    let tree = render(
      <YearPickerExample calendarProps={{defaultFocusedValue: new CalendarDate(9999, 12, 1)}} />
    );
    let options = within(tree.getByLabelText('year')).getAllByRole('option');
    expect(options.map(o => o.textContent)).toEqual(
      Array.from({length: 11}, (_, i) => String(9989 + i))
    );
    expect(tree.getByLabelText('year')).toHaveValue('10');
    expect(options[options.length - 1]).toHaveAttribute('data-date', '9999-12-01');

    tree.rerender(
      <YearPickerExample
        key="max-day"
        calendarProps={{defaultFocusedValue: new CalendarDate(9999, 12, 31)}}
      />
    );
    options = within(tree.getByLabelText('year')).getAllByRole('option');
    expect(options.map(o => o.textContent)).toEqual(
      Array.from({length: 11}, (_, i) => String(9989 + i))
    );
    expect(options[options.length - 1]).toHaveAttribute('data-date', '9999-12-31');

    tree.rerender(
      <YearPickerExample
        key="max-value"
        calendarProps={{
          maxValue: new CalendarDate(9999, 6, 1),
          focusedValue: new CalendarDate(9999, 12, 1)
        }}
      />
    );
    options = within(tree.getByLabelText('year')).getAllByRole('option');
    expect(options.map(o => o.textContent)).toEqual(
      Array.from({length: 20}, (_, i) => String(9980 + i))
    );
    expect(tree.getByLabelText('year')).toHaveValue('19');
    expect(options[options.length - 1]).toHaveAttribute('data-date', '9999-06-01');

    tree.rerender(
      <YearPickerExample
        key="cross-year-max"
        calendarProps={{
          minValue: new CalendarDate(9998, 8, 3),
          maxValue: new CalendarDate(9999, 2, 3),
          focusedValue: new CalendarDate(9999, 2, 1)
        }}
      />
    );
    options = within(tree.getByLabelText('year')).getAllByRole('option');
    expect(options.map(o => o.textContent)).toEqual(['9998', '9999']);
    expect(tree.getByLabelText('year')).toHaveValue('1');
    expect(options[1]).toHaveAttribute('data-date', '9999-02-03');
  });

  describe('timeZone', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-12-10T23:30:00Z'));
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it.each([
      ['Europe/Berlin', 'Today, Friday, December 11, 2026'],
      ['America/New_York', 'Today, Thursday, December 10, 2026']
    ])('should mark the current date in %s as today', (timeZone, name) => {
      let {getByRole} = renderCalendar({timeZone});
      let todayCells = within(getByRole('grid'))
        .getAllByRole('button')
        .filter(cell => cell.hasAttribute('data-today'));
      expect(todayCells).toHaveLength(1);
      expect(todayCells[0]).toHaveAccessibleName(expect.stringContaining(name));
    });
  });
});
