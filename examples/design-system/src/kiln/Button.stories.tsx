// Plain CSF 3 stories, as a Storybook project would have them. The gallery
// test turns them into cases with fromStories(composeStories(...)).
import type { Meta, StoryObj } from '@storybook/react';
import { Button } from './Button';

const meta = {
  title: 'Kiln UI/Button',
  component: Button,
  parameters: { chaos: { gallery: { width: 240, skip: ['empty'] } } },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Primary: Story = {
  args: { children: 'Save draft', variant: 'primary' },
};

export const Secondary: Story = {
  args: { children: 'Cancel', variant: 'secondary' },
};
