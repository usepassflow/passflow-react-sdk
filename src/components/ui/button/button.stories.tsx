import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { ThemeContext } from '@/context/theme-context';
import { ownParts } from '../../../../.storybook/own-parts';
import { Variants, withProductFont, withSurface } from '../../../../.storybook/variants';
import { Button } from '.';

/**
 * The shared button. Every look and every interactive state is a prop of this
 * component — no screen describes what a button looks like.
 */
const meta = {
  title: 'Components/Button',
  component: Button,
  decorators: [withProductFont],
  args: {
    size: 'big',
    type: 'button',
    onClick: fn(),
  },
  parameters: {
    controls: { disable: true },
  },
  tags: ['autodocs'],
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Primary: Story = {
  args: { variant: 'primary', children: 'Verify' },
};

export const PrimaryDisabled: Story = {
  args: { variant: 'primary', children: 'Verify', disabled: true },
};

export const Secondary: Story = {
  args: { variant: 'secondary', children: 'Use another way' },
};

export const Outlined: Story = {
  args: { variant: 'outlined', children: 'Use another way' },
};

export const Warning: Story = {
  args: { variant: 'warning', children: 'Delete account' },
};

export const Clean: Story = {
  args: { variant: 'clean', children: 'Cancel' },
};

/**
 * Disabled but still focusable (`aria-disabled`): looks disabled and ignores
 * presses, yet keeps keyboard focus. For a control that locks itself right after
 * it is pressed, such as a resend countdown.
 */
export const CleanAriaDisabled: Story = {
  args: { variant: 'clean', children: 'Resend code', 'aria-disabled': true },
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Resend code' });
    await userEvent.click(button);
    await expect(args.onClick).not.toHaveBeenCalled();
    await expect(button).toHaveAttribute('aria-disabled', 'true');
  },
};

/**
 * `link` — an action inside a sentence. The surrounding text is the story's
 * own; the variant owns only the button.
 */
export const Link: Story = {
  args: { variant: 'link', size: 'small', children: 'Use recovery code' },
  render: (args) => (
    <p>
      Lost your device? <Button {...args} />
    </p>
  ),
};

/** A link that cannot be used right now: it keeps the link colour and fades. */
export const LinkDisabled: Story = {
  args: { variant: 'link', size: 'small', children: 'Use recovery code', disabled: true },
  render: (args) => (
    <p>
      Lost your device? <Button {...args} />
    </p>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('button', { name: 'Use recovery code' })).toBeDisabled();
  },
};

/** The disabled link beside an enabled one on the dark theme: the disabled one is the dimmer of the two. */
export const LinkDisabledDark: Story = {
  args: { variant: 'link', size: 'small', children: 'Use recovery code', disabled: true },
  globals: { theme: 'Dark' },
  render: (args) => (
    <p>
      <Button {...args} disabled={false}>
        Resend code
      </Button>{' '}
      <Button {...args} />
    </p>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Resend code' })).toBeEnabled();
    await expect(canvas.getByRole('button', { name: 'Use recovery code' })).toBeDisabled();
  },
};

/** A disabled primary button beside an enabled one on the dark theme: the disabled label still reads, on a muted fill. */
export const PrimaryDisabledDark: Story = {
  args: { variant: 'primary', children: 'Verify', disabled: true },
  globals: { theme: 'Dark' },
  render: (args) => (
    <div className='storybook-surface storybook-stack'>
      <Button {...args} disabled={false}>
        Continue
      </Button>
      <Button {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Continue' })).toBeEnabled();
    await expect(canvas.getByRole('button', { name: 'Verify' })).toBeDisabled();
  },
};

/** Secondary on the dark theme, enabled beside disabled: no fill of their own, and both labels read on the card. */
export const SecondaryDark: Story = {
  args: { variant: 'secondary', children: 'Use another way', disabled: true },
  globals: { theme: 'Dark' },
  render: (args) => (
    <div className='storybook-surface storybook-stack'>
      <Button {...args} disabled={false}>
        Continue
      </Button>
      <Button {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Continue' })).toBeEnabled();
    await expect(canvas.getByRole('button', { name: 'Use another way' })).toBeDisabled();
  },
};

/** Outlined on the dark theme, enabled beside disabled: no fill of their own, and both labels read on the card. */
export const OutlinedDark: Story = {
  args: { variant: 'outlined', children: 'Use another way', disabled: true },
  globals: { theme: 'Dark' },
  render: (args) => (
    <div className='storybook-surface storybook-stack'>
      <Button {...args} disabled={false}>
        Continue
      </Button>
      <Button {...args} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Continue' })).toBeEnabled();
    await expect(canvas.getByRole('button', { name: 'Use another way' })).toBeDisabled();
  },
};

export const Dark: Story = {
  args: { variant: 'dark', children: 'Continue' },
};

/** The action this button started is in flight: the spinner leads the label and further presses are ignored. */
export const PrimaryLoading: Story = {
  args: { variant: 'primary', children: 'Signing in…', loading: true },
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Signing in…' });
    await userEvent.click(button);
    await expect(args.onClick).not.toHaveBeenCalled();
  },
};

export const DarkLoading: Story = {
  args: { variant: 'dark', children: 'Sign In with a Passkey', loading: true, withIcon: true },
};

export const Provider: Story = {
  args: { variant: 'provider', children: 'Continue with Google' },
};

/** Provider on the dark theme: the label reads at rest, under the pointer and with keyboard focus. */
export const ProviderDark: Story = {
  args: { variant: 'provider', children: 'Continue with Google' },
  globals: { theme: 'Dark' },
  decorators: [withSurface],
};

export const Small: Story = {
  args: { variant: 'primary', size: 'small', children: '+' },
};

export const Medium: Story = {
  args: { variant: 'primary', size: 'medium', children: 'Save' },
};

/**
 * `option` — a selectable choice in a list. Single-line form: no `description`,
 * so the row is one line and still full-width and left-aligned.
 */
export const Option: Story = {
  args: { variant: 'option', children: 'Authenticator app' },
};

/**
 * The multi-line state: a label plus its hint. The variant owns the column
 * geometry and the auto height, which is why no call site needs a class to
 * make a button taller.
 */
export const OptionMultiline: Story = {
  args: {
    variant: 'option',
    children: 'Authenticator app',
    description: 'Enter the code from your authenticator app',
  },
};

/** The pressed state: this option is the current choice. `aria-pressed` is set by the variant. */
export const OptionPressed: Story = {
  args: {
    variant: 'option',
    children: 'Recovery code',
    description: 'Enter one of your single-use recovery codes',
    pressed: true,
  },
};

/** The unpressed companion of the state above — the row is selectable but not selected. */
export const OptionUnpressed: Story = {
  args: {
    variant: 'option',
    children: 'Passkey',
    description: 'Confirm with your device',
    pressed: false,
  },
};

/** An option that cannot be chosen right now: the whole row, label and hint included, reads as disabled. */
export const OptionDisabled: Story = {
  args: {
    variant: 'option',
    children: 'SMS code',
    description: 'Enter the code we texted you',
    disabled: true,
  },
};

/** The press of this row is in flight: the spinner is at the end, so the label stays where it was pressed. */
export const OptionLoading: Story = {
  args: { variant: 'option', children: 'Email me a code', loading: true },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Email me a code' }));
    await expect(args.onClick).not.toHaveBeenCalled();
  },
};

/** Pressed and disabled at once — the current choice while an answer is in flight. */
export const OptionPressedDisabled: Story = {
  args: {
    variant: 'option',
    children: 'Authenticator app',
    description: 'Enter the code from your authenticator app',
    pressed: true,
    disabled: true,
  },
};

/**
 * The described state of `option`: every visible line is part of the accessible
 * name (WCAG 2.5.3, Label in Name). The button is named from its content, label
 * first, so assistive tech announces "Passkey Confirm with your device" once,
 * and a voice user can say what they see. The two-line geometry is unchanged.
 */
export const OptionDescribed: Story = {
  args: {
    variant: 'option',
    children: 'Passkey',
    description: 'Confirm with your device',
  },
};

/**
 * `option` on the dark theme, single-line form. The row's surface follows the
 * theme, so the label keeps its contrast when the text colour turns light.
 */
export const OptionDark: Story = {
  args: { variant: 'option', children: 'Authenticator app' },
  globals: { theme: 'Dark' },
};

/** The label and its hint on the dark theme: both lines read against the row. */
export const OptionMultilineDark: Story = {
  args: {
    variant: 'option',
    children: 'Authenticator app',
    description: 'Enter the code from your authenticator app',
  },
  globals: { theme: 'Dark' },
};

/** The pressed state on the dark theme: the border marks the current choice. */
export const OptionPressedDark: Story = {
  args: {
    variant: 'option',
    children: 'Recovery code',
    description: 'Enter one of your single-use recovery codes',
    pressed: true,
  },
  globals: { theme: 'Dark' },
};

/** A row that cannot be chosen right now, on the dark theme. */
export const OptionDisabledDark: Story = {
  args: {
    variant: 'option',
    children: 'SMS code',
    description: 'Enter the code we texted you',
    disabled: true,
  },
  globals: { theme: 'Dark' },
};

const variants = {
  Primary,
  PrimaryDisabled,
  Secondary,
  Outlined,
  Warning,
  Clean,
  CleanAriaDisabled,
  Link,
  LinkDisabled,
  Dark,
  PrimaryLoading,
  DarkLoading,
  Provider,
  Small,
  Medium,
  Option,
  OptionMultiline,
  OptionPressed,
  OptionUnpressed,
  OptionDisabled,
  OptionLoading,
  OptionPressedDisabled,
  OptionDescribed,
};

/** With a button of the app in the `theme`: it draws the first five. A provider's, a list's and a quiet button stay ours. */
export const Replaced: Story = {
  render: ({ size, type }) => (
    <ThemeContext.Provider value={ownParts}>
      <Variants
        items={Object.fromEntries(
          Object.entries({ Primary, PrimaryLoading, Outlined, Warning, Link, Provider, Option, Clean }).map(([name, story]) => [
            name,
            <Button key={name} size={size} type={type} {...story.args} />,
          ]),
        )}
      />
    </ThemeContext.Provider>
  ),
};

/** Every variant and state on one page, as the stories above show them one at a time. */
export const AllButtons: Story = {
  render: ({ size, type }) => (
    <Variants
      items={Object.fromEntries(
        Object.entries(variants).map(([name, story]) => {
          const button = <Button key={name} size={size} type={type} {...story.args} />;
          return [name, story.args?.variant === 'link' ? <p key={name}>Lost your device? {button}</p> : button];
        }),
      )}
    />
  ),
};
