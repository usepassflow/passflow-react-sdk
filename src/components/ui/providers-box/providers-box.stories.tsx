import { Providers } from '@passflow/core';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, within } from 'storybook/test';
import { withProductFont } from '../../../../.storybook/variants';
import { ProvidersBox } from '.';

/**
 * The social sign-in buttons. Two providers or fewer show the icon and the name; more show icons alone, and each
 * button carries the provider's name. `pending` marks the provider whose sign-in is in flight.
 */
const meta = {
  title: 'Components/ProvidersBox',
  component: ProvidersBox,
  decorators: [withProductFont],
  args: {
    providers: [Providers.google, Providers.facebook],
    onClick: fn(),
  },
  parameters: {
    controls: { disable: true },
  },
  tags: ['autodocs'],
} satisfies Meta<typeof ProvidersBox>;

export default meta;
type Story = StoryObj<typeof meta>;

// Core's enum names two providers, so the rest are named by icon id.
const manyProviders = [Providers.google, Providers.facebook, 'github', 'microsoft'] as Providers[];

const expectGooglePending = async (canvasElement: HTMLElement, others: Providers[]) => {
  const canvas = within(canvasElement);
  const google = canvas.getByRole('button', { name: 'Google' });
  await expect(google).toHaveAttribute('aria-busy', 'true');
  for (const provider of others) {
    await expect(canvas.getByRole('button', { name: new RegExp(`^${provider}$`, 'i') })).toBeDisabled();
  }
};

export const TwoProviders: Story = {};

export const ManyProviders: Story = {
  args: { providers: manyProviders },
};

/** One-colour logos take the text colour, so they show on a dark button too. */
export const SingleColorProviders: Story = {
  args: { providers: ['apple', 'github', 'twitter'] as unknown as Providers[] },
};

/** The server names X `twitter` and its own OpenID Connect provider `oidc`; the buttons use names people know. */
export const NamedForPeople: Story = {
  args: { providers: ['twitter', 'oidc'] as unknown as Providers[] },
};

/** The same two as icons alone. */
export const NamedForPeopleIcons: Story = {
  args: { providers: ['twitter', 'oidc', 'github'] as unknown as Providers[] },
};

export const Disabled: Story = {
  args: { disabled: true },
};

/** The Google sign-in is in flight: its button spins and ignores presses, the others are disabled. */
export const GooglePending: Story = {
  args: { pending: Providers.google },
  play: async ({ canvasElement }) => {
    await expectGooglePending(canvasElement, [Providers.facebook]);
  },
};

/** Icons alone: the spinner takes the icon's place, and the button is still named "Google". */
export const GooglePendingMany: Story = {
  args: { providers: manyProviders, pending: Providers.google },
  play: async ({ canvasElement }) => {
    await expectGooglePending(canvasElement, manyProviders.slice(1));
  },
};
