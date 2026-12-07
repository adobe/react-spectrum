import {Tree, TreeItem} from '../src/Tree';
import type {Meta, StoryFn} from '@storybook/react';

const meta: Meta<typeof Tree> = {
  component: Tree,
  parameters: {
    layout: 'centered'
  },
  tags: ['autodocs']
};

export default meta;
type Story = StoryFn<typeof Tree>;

export const Example: Story = args => (
  <Tree
    aria-label="Project files"
    selectionMode="multiple"
    defaultExpandedKeys={['documents', 'project']}
    {...args}>
    <TreeItem key="documents" title="Documents">
      <TreeItem key="project" title="Project">
        <TreeItem key="report">Weekly Report.md</TreeItem>
        <TreeItem key="budget">Budget.xlsx</TreeItem>
      </TreeItem>
      <TreeItem key="notes">Meeting Notes.txt</TreeItem>
    </TreeItem>
    <TreeItem key="photos" title="Photos">
      <TreeItem key="vacation">Vacation.jpg</TreeItem>
      <TreeItem key="portrait">Portrait.png</TreeItem>
    </TreeItem>
    <TreeItem key="readme">README.md</TreeItem>
  </Tree>
);
