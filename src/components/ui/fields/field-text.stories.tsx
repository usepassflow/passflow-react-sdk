import type { Meta, StoryObj } from '@storybook/react-vite';
import { type ComponentProps, useEffect, useState } from 'react';
import { ThemeContext } from '@/context/theme-context';
import { ownParts } from '../../../../.storybook/own-parts';
import { withSurface } from '../../../../.storybook/variants';
import { LoginScreen } from '../login-screen/login-screen';
import { FieldText } from './field-text';

const Labelled = (props: ComponentProps<typeof FieldText>) => (
  <div className='passflow-field-container'>
    <label htmlFor={props.id} className='passflow-field-label'>
      Name
    </label>
    <FieldText {...props} />
  </div>
);

/** One line of text. */
const meta = {
  title: 'Components/FieldText',
  component: FieldText,
  decorators: [withSurface],
  args: { id: 'field-text-story', defaultValue: 'Grace Hopper' },
  render: (args) => <Labelled {...args} />,
} satisfies Meta<typeof FieldText>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Invalid: Story = { args: { isError: true, 'aria-invalid': true } };

export const Disabled: Story = { args: { disabled: true } };

/** With a text field of the app in the `theme`. */
export const Replaced: Story = {
  render: (args) => (
    <ThemeContext.Provider value={ownParts}>
      <Labelled {...args} isError />
    </ThemeContext.Provider>
  ),
};

/** Refuses every address, as a server would, after a moment. */
const Form = () => {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => {
      setBusy(false);
      setError('No company sign-in for this address.');
    }, 300);
    return () => clearTimeout(timer);
  }, [busy]);
  return (
    <LoginScreen
      chrome={{ title: 'Company sign-in' }}
      state={{
        kind: 'two-factor-code',
        factor: { type: 'recovery' },
        label: 'Work email',
        submitLabel: 'Continue',
        busyLabel: 'Continue',
        code: value,
        canSubmit: value !== '',
        busy,
        alert: error ? { tone: 'error', message: error } : undefined,
        autoFocus: true,
        secondaryAction: { label: 'Back to sign in', onClick: () => undefined },
        onCodeChange: setValue,
        onSubmit: () => setBusy(true),
      }}
    />
  );
};

/** A whole form with the button and the text field of the app: it sends, shows the error and takes the focus back. */
export const ReplacedInForm: Story = {
  render: () => (
    <ThemeContext.Provider value={ownParts}>
      <Form />
    </ThemeContext.Provider>
  ),
};
