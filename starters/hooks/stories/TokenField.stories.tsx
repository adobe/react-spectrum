import {Token, TokenField, TokenFieldValue} from '../src/TokenField';
import type {Meta, StoryFn} from '@storybook/react';

const meta: Meta<typeof TokenField> = {
  component: TokenField,
  parameters: {
    layout: 'centered'
  },
  tags: ['autodocs']
};

export default meta;
type Story = StoryFn<typeof TokenField>;

const defaultValue = new TokenFieldValue([
  {type: 'text', text: 'Assign '},
  {type: 'token', text: '@maya'},
  {type: 'text', text: ' to review '},
  {type: 'token', text: '#release-notes'},
  {type: 'text', text: ' '}
]);

export const Example: Story = args => (
  <TokenField
    label="Message"
    description="Type text or press Backspace to delete tokens."
    allowsNewlines
    defaultValue={defaultValue}
    {...args}>
    {segment => <Token>{segment.text}</Token>}
  </TokenField>
);
