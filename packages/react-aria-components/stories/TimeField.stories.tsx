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

import clsx from 'clsx';
import {DateInput, DateSegment, TimeField} from '../src/DateField';
import {Label} from '../src/Label';
import {Meta, StoryObj} from '@storybook/react';
import React from 'react';
import styles from '../example/index.css';
import './styles.css';

export default {
  title: 'React Aria Components/TimeField',
  component: TimeField,
  argTypes: {
    keyboardNavigationBehavior: {
      control: 'radio',
      options: ['tab', 'arrow']
    }
  }
} as Meta<typeof TimeField>;

export type TimeFieldStory = StoryObj<typeof TimeField>;

export const TimeFieldExample: TimeFieldStory = {
  render: args => (
    <TimeField data-testid="time-field-example" {...args}>
      <Label style={{display: 'block'}}>Time</Label>
      <DateInput className={styles.field}>
        {segment => (
          <DateSegment
            segment={segment}
            className={clsx(styles.segment, {[styles.placeholder]: segment.isPlaceholder})}
          />
        )}
      </DateInput>
    </TimeField>
  )
};
