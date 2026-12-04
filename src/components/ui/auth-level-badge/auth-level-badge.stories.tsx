import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { Variants, withSurface } from '../../../../.storybook/variants';
import { TwoFactorPreferredMethodView } from '../two-factor-preferred-method';
import { AuthLevelBadge } from './index';

const meta = {
  title: 'Components/AuthLevelBadge',
  component: AuthLevelBadge,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  decorators: [withSurface],
} satisfies Meta<typeof AuthLevelBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

/** No usable sign-in on the session: every bar hollow. */
export const NoneSmall: Story = { args: { level: 0, size: 'small' } };

/** No usable sign-in, at the size that heads a security page. */
export const NoneLarge: Story = { args: { level: 0, size: 'large' } };

/** One factor, inline beside text. */
export const SingleFactorSmall: Story = { args: { level: 1, size: 'small' } };

/** One factor, at page size. */
export const SingleFactorLarge: Story = { args: { level: 1, size: 'large' } };

/** Two factors, inline beside text. */
export const MultiFactorSmall: Story = { args: { level: 2, size: 'small' } };

/** Two factors, at page size. */
export const MultiFactorLarge: Story = { args: { level: 2, size: 'large' } };

/** A hardware-bound factor, inline beside text: every bar filled. */
export const HardwareBoundSmall: Story = { args: { level: 3, size: 'small' } };

/** A hardware-bound factor, at page size. */
export const HardwareBoundLarge: Story = { args: { level: 3, size: 'large' } };

/** Bars only; the accessible name still says the level. */
export const NameHiddenSmall: Story = { args: { level: 2, size: 'small', showName: false } };

/** Bars only at page size; the accessible name still says the level. */
export const NameHiddenLarge: Story = { args: { level: 2, size: 'large', showName: false } };

/** Given the raw token claim instead of a level: `"2"` reads as Multi-factor. */
export const FromAcr: Story = { args: { acr: '2', size: 'large' } };

const allLevels = () => (
  <Variants
    items={{
      'None small': <AuthLevelBadge level={0} size='small' />,
      'Single-factor small': <AuthLevelBadge level={1} size='small' />,
      'Multi-factor small': <AuthLevelBadge level={2} size='small' />,
      'Hardware-bound small': <AuthLevelBadge level={3} size='small' />,
      'None large': <AuthLevelBadge level={0} size='large' />,
      'Single-factor large': <AuthLevelBadge level={1} size='large' />,
      'Multi-factor large': <AuthLevelBadge level={2} size='large' />,
      'Hardware-bound large': <AuthLevelBadge level={3} size='large' />,
      'Name hidden small': <AuthLevelBadge level={2} size='small' showName={false} />,
      'Name hidden large': <AuthLevelBadge level={2} size='large' showName={false} />,
    }}
  />
);

/** Every level at both sizes, plus the name hidden, on one page. */
export const AllLevels: Story = {
  args: { level: 0 },
  render: allLevels,
};

/** The same page on the dark theme. */
export const AllLevelsDark: Story = {
  args: { level: 0 },
  render: allLevels,
  globals: { theme: 'Dark' },
};

/** The large badge heading a security settings section, above the preferred sign-in method list. */
export const InSecuritySettings: Story = {
  args: { level: 3, size: 'large' },
  render: (args) => (
    <div className='storybook-stack'>
      <AuthLevelBadge {...args} />
      <TwoFactorPreferredMethodView
        state={{
          kind: 'ready',
          label: 'Preferred sign-in method',
          none: { label: 'No preference', description: 'Sign-in picks the method.' },
          options: [
            { method: 'totp', label: 'Authenticator app' },
            { method: 'email_otp', label: 'Email code' },
            { method: 'passkey', label: 'Passkey' },
          ],
          preferred: 'totp',
          onSelect: fn(),
        }}
      />
    </div>
  ),
};
