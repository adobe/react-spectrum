import {Button} from '../src/Button';
import {Link} from '../src/Link';
import {PreviewPopover, PreviewTrigger} from '../src/PreviewTrigger';
import type {Meta, StoryFn} from '@storybook/react';

const meta: Meta<typeof PreviewTrigger> = {
  component: PreviewTrigger,
  parameters: {
    layout: 'centered'
  },
  tags: ['autodocs']
};

export default meta;
type Story = StoryFn<typeof PreviewTrigger>;

export const Example: Story = args => (
  <PreviewTrigger {...args}>
    <Link href="#mayachen">@mayachen</Link>
    <PreviewPopover style={{width: 280}}>
      <div style={{display: 'flex', gap: 8, alignItems: 'center'}}>
        <div style={{minWidth: 0}}>
          <div style={{fontWeight: 600, fontSize: 'var(--font-size)'}}>Maya Chen</div>
          <div style={{fontSize: 'var(--font-size-sm)'}}>@mayachen</div>
        </div>
        <Button variant="secondary">Follow</Button>
      </div>
      <div style={{fontSize: 'var(--font-size)', marginTop: 12}}>
        UI engineer, accessibility advocate, and component library enthusiast.
      </div>
    </PreviewPopover>
  </PreviewTrigger>
);
