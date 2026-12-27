import type { Meta, StoryObj } from '@storybook/react-vite';
import { type ComponentProps, useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { withSurface } from '../../../../.storybook/variants';
import { FieldSelect } from './field-select';

/** Owns the value, so each story can be used. */
const Controlled = (props: ComponentProps<typeof FieldSelect>) => {
  const [value, setValue] = useState(props.value);
  return (
    <div className='passflow-field-container'>
      <label htmlFor={props.id} className='passflow-field-label'>
        Role
      </label>
      <FieldSelect
        {...props}
        value={value}
        onChange={(next) => {
          setValue(next);
          props.onChange(next);
        }}
      />
    </div>
  );
};

/** One choice from a short list, such as a member's role. */
const meta = {
  title: 'Components/FieldSelect',
  component: FieldSelect,
  decorators: [withSurface],
  args: {
    id: 'field-select-story',
    options: ['admin', 'editor', 'user'].map((role) => ({ value: role, label: role })),
    value: 'user',
    onChange: fn(),
  },
  render: (args) => <Controlled {...args} />,
} satisfies Meta<typeof FieldSelect>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement, args }) => {
    const select = within(canvasElement).getByRole('combobox', { name: 'Role' });
    await expect(select).toHaveValue('user');
    await userEvent.selectOptions(select, 'admin');
    await expect(select).toHaveValue('admin');
    await expect(args.onChange).toHaveBeenLastCalledWith('admin');
  },
};

/** Keyboard focus draws the field's outline. */
export const Focused: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.tab();
    await expect(within(canvasElement).getByRole('combobox', { name: 'Role' })).toHaveFocus();
  },
};

/** Nothing is chosen yet. The placeholder cannot be chosen again. */
export const Placeholder: Story = {
  args: { value: '', placeholder: 'Choose a role' },
  play: async ({ canvasElement, args }) => {
    const select = within(canvasElement).getByRole('combobox', { name: 'Role' });
    await expect(select).toHaveDisplayValue('Choose a role');
    await userEvent.selectOptions(select, 'editor');
    await expect(args.onChange).toHaveBeenLastCalledWith('editor');
  },
};

export const Disabled: Story = {
  args: { disabled: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('combobox', { name: 'Role' })).toBeDisabled();
  },
};
