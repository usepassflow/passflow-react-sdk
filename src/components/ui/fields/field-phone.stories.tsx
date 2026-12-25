import type { Meta, StoryObj } from '@storybook/react-vite';
import { type ComponentProps, useState } from 'react';
import { expect, fn, within } from 'storybook/test';
import { withProductFont } from '../../../../.storybook/variants';
import { FieldPhone } from './field-phone';

/**
 * Owns the value, so each story can be typed into. Below the field it shows what
 * the form last received, how many changes were reported, with what event, and the
 * last pasted text, so a test can check the form agrees with what the field shows.
 */
const Controlled = (props: ComponentProps<typeof FieldPhone>) => {
  const [value, setValue] = useState(props.value);
  const [changes, setChanges] = useState(0);
  const [event, setEvent] = useState('');
  const [pasted, setPasted] = useState('');
  return (
    <div className='passflow-field-container'>
      <label htmlFor={props.id} className='passflow-field-label'>
        Phone
      </label>
      <FieldPhone
        {...props}
        value={value}
        onChange={(change) => {
          setValue(change.target.value);
          setChanges((count) => count + 1);
          const isReal =
            change.nativeEvent instanceof Event &&
            change.currentTarget instanceof HTMLInputElement &&
            change.currentTarget.value === change.target.value;
          setEvent(isReal ? 'change event of the input' : 'not an event of the input');
          props.onChange(change);
        }}
        onPaste={(paste) => {
          setPasted(paste.clipboardData.getData('text'));
          props.onPaste?.(paste);
        }}
      />
      <p data-testid='field-phone-story-value'>{value}</p>
      <p data-testid='field-phone-story-changes'>{changes}</p>
      <p data-testid='field-phone-story-event'>{event}</p>
      <p data-testid='field-phone-story-pasted'>{pasted}</p>
    </div>
  );
};

/**
 * A phone number with a country picker. A starting `value` (an international
 * number) is shown formatted, with its country selected.
 */
const meta = {
  title: 'Components/FieldPhone',
  component: FieldPhone,
  decorators: [withProductFont],
  args: {
    id: 'field-phone-story',
    name: 'phone',
    value: '',
    onChange: fn(),
  },
  render: (args) => <Controlled {...args} />,
  parameters: {
    controls: { disable: true },
  },
} satisfies Meta<typeof FieldPhone>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

/** An app can handle a paste itself: its `onPaste` runs first, and `preventDefault` stops the field's own handling. */
export const RefusesPaste: Story = { args: { onPaste: (event) => event.preventDefault() } };

/** Opened with a number already known, such as one carried over from sign-in. */
export const Prefilled: Story = {
  args: { value: '+447700900123' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByLabelText('Phone') as HTMLInputElement;
    await expect(input.value.replace(/\D/g, '')).toBe('447700900123');
    await expect(canvas.getByRole('button', { name: /current GB/ })).toBeVisible();
  },
};
