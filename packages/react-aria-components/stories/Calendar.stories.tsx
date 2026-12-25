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

import {Button} from '../src/Button';

import {
  Calendar,
  CalendarCell,
  CalendarGrid,
  CalendarHeading,
  CalendarMonthPicker,
  CalendarProps,
  CalendarStateContext,
  CalendarYearPicker,
  RangeCalendar
} from '../src/Calendar';

import {CalendarDate, parseDate} from '@internationalized/date';
import {DateValue} from 'react-stately/useCalendarState';
import {Heading} from '../src/Heading';
import {I18nProvider} from 'react-aria/I18nProvider';
import {ListBox, ListBoxItem} from '../src/ListBox';
import {Meta, StoryObj} from '@storybook/react';
import {Popover} from '../src/Popover';
import React, {useContext} from 'react';
import {Select, SelectValue} from '../src/Select';
import './styles.css';

export default {
  title: 'React Aria Components/Calendar',
  component: Calendar
} as Meta<typeof Calendar>;

export type CalendarStory = StoryObj<typeof Calendar>;
export type RangeCalendarStory = StoryObj<typeof RangeCalendar>;

function Footer() {
  const state = useContext(CalendarStateContext);
  const setValue = state?.setValue;

  return (
    <div>
      <Button
        slot={null}
        className="reset-button"
        onPress={() => {
          // reset value
          setValue?.(null);
        }}>
        Reset value
      </Button>
    </div>
  );
}

export const CalendarExample: CalendarStory = {
  render: args => (
    <Calendar style={{width: 220}} {...args}>
      <div style={{display: 'flex', alignItems: 'center'}}>
        <Button slot="previous">&lt;</Button>
        <Heading style={{flex: 1, textAlign: 'center'}} />
        <Button slot="next">&gt;</Button>
      </div>
      <CalendarGrid style={{width: '100%'}}>
        {date => (
          <CalendarCell
            date={date}
            style={({isSelected, isOutsideMonth}) => ({
              display: isOutsideMonth ? 'none' : '',
              textAlign: 'center',
              cursor: 'default',
              background: isSelected ? 'blue' : ''
            })}
          />
        )}
      </CalendarGrid>
    </Calendar>
  ),
  argTypes: {
    selectionMode: {
      control: 'radio',
      options: ['single', 'multiple']
    }
  }
};

export const CalendarResetValue: CalendarStory = {
  render: () => (
    <Calendar style={{width: 220}}>
      <div style={{display: 'flex', alignItems: 'center'}}>
        <Button slot="previous">&lt;</Button>
        <Heading style={{flex: 1, textAlign: 'center'}} />
        <Button slot="next">&gt;</Button>
      </div>
      <CalendarGrid style={{width: '100%'}}>
        {date => (
          <CalendarCell
            date={date}
            style={({isSelected, isOutsideMonth}) => ({
              display: isOutsideMonth ? 'none' : '',
              textAlign: 'center',
              cursor: 'default',
              background: isSelected ? 'blue' : ''
            })}
          />
        )}
      </CalendarGrid>
      <Footer />
    </Calendar>
  )
};

function CalendarMultiMonthExample(args) {
  let defaultDate = new CalendarDate(2021, 7, 1);
  let [focusedDate, setFocusedDate] = React.useState(defaultDate);

  return (
    <>
      <button style={{marginBottom: 20}} onClick={() => setFocusedDate(defaultDate)}>
        Reset focused date
      </button>
      <Calendar
        style={{width: 500}}
        visibleDuration={{months: 3}}
        focusedValue={focusedDate}
        onFocusChange={setFocusedDate}
        defaultValue={defaultDate}
        {...args}>
        <div style={{display: 'flex', gap: 20, alignItems: 'start'}}>
          <div style={{flex: 1}}>
            <div style={{display: 'flex', alignItems: 'center'}}>
              <Button slot="previous">&lt;</Button>
              <CalendarHeading style={{flex: 1, textAlign: 'center'}} />
            </div>
            <CalendarGrid style={{width: '100%'}}>
              {date => (
                <CalendarCell
                  date={date}
                  style={({isSelected, isOutsideMonth}) => ({
                    opacity: isOutsideMonth ? '0.5' : '',
                    textAlign: 'center',
                    cursor: 'default',
                    background: isSelected && !isOutsideMonth ? 'blue' : ''
                  })}
                />
              )}
            </CalendarGrid>
          </div>
          <div style={{flex: 1}}>
            <CalendarHeading offset={{months: 1}} style={{textAlign: 'center'}} />
            <CalendarGrid offset={{months: 1}} style={{width: '100%'}}>
              {date => (
                <CalendarCell
                  date={date}
                  style={({isSelected, isOutsideMonth}) => ({
                    opacity: isOutsideMonth ? '0.5' : '',
                    textAlign: 'center',
                    cursor: 'default',
                    background: isSelected && !isOutsideMonth ? 'blue' : ''
                  })}
                />
              )}
            </CalendarGrid>
          </div>
          <div style={{flex: 1}}>
            <div style={{display: 'flex', alignItems: 'center'}}>
              <CalendarHeading offset={{months: 2}} style={{flex: 1, textAlign: 'center'}} />
              <Button slot="next">&gt;</Button>
            </div>
            <CalendarGrid offset={{months: 2}} style={{width: '100%'}}>
              {date => (
                <CalendarCell
                  date={date}
                  style={({isSelected, isOutsideMonth}) => ({
                    opacity: isOutsideMonth ? '0.5' : '',
                    textAlign: 'center',
                    cursor: 'default',
                    background: isSelected && !isOutsideMonth ? 'blue' : ''
                  })}
                />
              )}
            </CalendarGrid>
          </div>
        </div>
      </Calendar>
    </>
  );
}

export const CalendarMultiMonth: CalendarStory = {
  render: args => <CalendarMultiMonthExample {...args} />,
  args: {
    selectionAlignment: 'center'
  },
  argTypes: {
    selectionAlignment: {
      control: 'select',
      options: ['start', 'center', 'end']
    }
  }
};

function MonthYearPickersExample(args) {
  return (
    <Calendar style={{width: 'fit'}} {...args}>
      <div style={{display: 'flex', alignItems: 'center'}}>
        <Button slot="previous">&lt;</Button>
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
        <Button slot="next">&gt;</Button>
      </div>
      <CalendarGrid style={{width: '100%'}}>
        {date => (
          <CalendarCell
            date={date}
            style={({isSelected, isOutsideMonth}) => ({
              opacity: isOutsideMonth ? '0.5' : '',
              textAlign: 'center',
              cursor: 'default',
              background: isSelected && !isOutsideMonth ? 'blue' : ''
            })}
          />
        )}
      </CalendarGrid>
    </Calendar>
  );
}

export const MonthYearPickers: CalendarStory = {
  render: args => <MonthYearPickersExample {...args} />
};

function MultiMonthPickerExample(args) {
  let cellStyle = ({isSelected, isOutsideMonth}) => ({
    display: isOutsideMonth ? 'none' : '',
    textAlign: 'center' as const,
    cursor: 'default',
    background: isSelected ? 'blue' : ''
  });

  return (
    <Calendar
      style={{width: 500}}
      visibleDuration={{months: 2}}
      defaultFocusedValue={new CalendarDate(2025, 5, 1)}
      {...args}>
      <div style={{display: 'flex', alignItems: 'center', gap: 8}}>
        <Button slot="previous">&lt;</Button>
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
        <Heading style={{flex: 1, textAlign: 'center'}} />
        <Button slot="next">&gt;</Button>
      </div>
      <div style={{display: 'flex', gap: 20}}>
        <CalendarGrid style={{flex: 1}}>
          {date => <CalendarCell date={date} style={cellStyle} />}
        </CalendarGrid>
        <CalendarGrid style={{flex: 1}} offset={{months: 1}}>
          {date => <CalendarCell date={date} style={cellStyle} />}
        </CalendarGrid>
      </div>
    </Calendar>
  );
}

// https://github.com/adobe/react-spectrum/issues/8223
// With pageBehavior="single", picking a month before the visible range should make
// it the first visible month, matching the behavior when picking a later month.
export const MultiMonthPicker: CalendarStory = {
  render: args => <MultiMonthPickerExample {...args} />,
  args: {
    pageBehavior: 'single'
  },
  argTypes: {
    pageBehavior: {
      control: 'radio',
      options: ['single', 'visible']
    }
  }
};

interface CalendarFirstDayOfWeekExampleProps extends Omit<CalendarProps<DateValue>, 'render'> {
  locale: string;
}

export const CalendarFirstDayOfWeekExample: StoryObj<CalendarFirstDayOfWeekExampleProps> = {
  render: function Example(args) {
    return (
      <div>
        <I18nProvider locale={args.locale}>
          <Calendar style={{width: 220}}>
            <div style={{display: 'flex', alignItems: 'center'}}>
              <Button slot="previous">&lt;</Button>
              <Heading style={{flex: 1, textAlign: 'center'}} />
              <Button slot="next">&gt;</Button>
            </div>
            <CalendarGrid style={{width: '100%'}}>
              {date => (
                <CalendarCell
                  date={date}
                  style={({isSelected, isOutsideMonth}) => ({
                    display: isOutsideMonth ? 'none' : '',
                    textAlign: 'center',
                    cursor: 'default',
                    background: isSelected ? 'blue' : ''
                  })}
                />
              )}
            </CalendarGrid>
          </Calendar>
        </I18nProvider>
      </div>
    );
  },
  args: {
    locale: 'en-US-u-ca-iso8601-fw-tue'
  },
  argTypes: {
    locale: {
      control: 'select',
      options: [
        'en-US-u-ca-iso8601-fw-tue',
        'en-US-u-ca-iso8601',
        'en-US',
        'fr-FR-u-ca-iso8601-fw-tue',
        'fr-FR-u-ca-iso8601',
        'fr-FR',
        'en-US-u-ca-iso8601-fw-tue-nu-thai'
      ]
    }
  }
};

export const RangeCalendarExample: RangeCalendarStory = {
  render: () => (
    <RangeCalendar style={{width: 220}}>
      <div style={{display: 'flex', alignItems: 'center'}}>
        <Button slot="previous">&lt;</Button>
        <Heading style={{flex: 1, textAlign: 'center'}} />
        <Button slot="next">&gt;</Button>
      </div>
      <CalendarGrid style={{width: '100%'}}>
        {date => (
          <CalendarCell
            date={date}
            style={({isSelected, isOutsideMonth}) => ({
              display: isOutsideMonth ? 'none' : '',
              textAlign: 'center',
              cursor: 'default',
              background: isSelected ? 'blue' : ''
            })}
          />
        )}
      </CalendarGrid>
    </RangeCalendar>
  )
};

export const RangeCalendarMultiMonthExample: RangeCalendarStory = {
  render: args => (
    <RangeCalendar
      style={{width: 500}}
      visibleDuration={{months: 3}}
      defaultValue={{start: parseDate('2025-08-04'), end: parseDate('2025-08-10')}}
      {...args}>
      <div style={{display: 'flex', alignItems: 'center'}}>
        <Button slot="previous">&lt;</Button>
        <Heading style={{flex: 1, textAlign: 'center'}} />
        <Button slot="next">&gt;</Button>
      </div>
      <div style={{display: 'flex', gap: 20}}>
        <CalendarGrid style={{flex: 1}}>
          {date => (
            <CalendarCell
              date={date}
              style={({isSelected, isOutsideMonth}) => ({
                display: isOutsideMonth ? 'none' : '',
                textAlign: 'center',
                cursor: 'default',
                background: isSelected ? 'blue' : ''
              })}
            />
          )}
        </CalendarGrid>
        <CalendarGrid style={{flex: 1}} offset={{months: 1}}>
          {date => (
            <CalendarCell
              date={date}
              style={({isSelected, isOutsideMonth}) => ({
                display: isOutsideMonth ? 'none' : '',
                textAlign: 'center',
                cursor: 'default',
                background: isSelected ? 'blue' : ''
              })}
            />
          )}
        </CalendarGrid>
        <CalendarGrid style={{flex: 1}} offset={{months: 2}}>
          {date => (
            <CalendarCell
              date={date}
              style={({isSelected, isOutsideMonth}) => ({
                display: isOutsideMonth ? 'none' : '',
                textAlign: 'center',
                cursor: 'default',
                background: isSelected ? 'blue' : ''
              })}
            />
          )}
        </CalendarGrid>
      </div>
    </RangeCalendar>
  ),
  args: {
    selectionAlignment: 'center'
  },
  argTypes: {
    selectionAlignment: {
      control: 'select',
      options: ['start', 'center', 'end']
    }
  }
};

export const RangeCalendarMonthYearPickerPopovers: RangeCalendarStory = {
  name: 'RangeCalendar: pick a start date, change month or year in the picker, then pick an end date',
  render: args => (
    <RangeCalendar style={{width: 300}} defaultFocusedValue={parseDate('2026-04-01')} {...args}>
      {({state}) => (
        <>
          <div style={{display: 'flex', alignItems: 'center', gap: 4}}>
            <Button slot="previous">&lt;</Button>
            <CalendarMonthPicker>
              {props => (
                <Select {...props}>
                  <Button>
                    <SelectValue />
                  </Button>
                  <Popover style={{background: 'white', border: '1px solid gray'}}>
                    <ListBox items={props.items}>
                      {item => <ListBoxItem>{item.formatted}</ListBoxItem>}
                    </ListBox>
                  </Popover>
                </Select>
              )}
            </CalendarMonthPicker>
            <CalendarYearPicker>
              {props => (
                <Select {...props}>
                  <Button>
                    <SelectValue />
                  </Button>
                  <Popover style={{background: 'white', border: '1px solid gray'}}>
                    <ListBox items={props.items}>
                      {item => <ListBoxItem>{item.formatted}</ListBoxItem>}
                    </ListBox>
                  </Popover>
                </Select>
              )}
            </CalendarYearPicker>
            <Button slot="next">&gt;</Button>
          </div>
          <CalendarGrid style={{width: '100%'}}>
            {date => (
              <CalendarCell
                date={date}
                style={({isSelected, isOutsideMonth}) => ({
                  display: isOutsideMonth ? 'none' : '',
                  textAlign: 'center',
                  cursor: 'default',
                  background: isSelected ? 'blue' : ''
                })}
              />
            )}
          </CalendarGrid>
          <p>
            {state.anchorDate
              ? `In progress: ${state.anchorDate.toString()} to ...`
              : state.value
                ? `Selected: ${state.value.start.toString()} to ${state.value.end.toString()}`
                : 'Selected: none'}
          </p>
        </>
      )}
    </RangeCalendar>
  )
};
