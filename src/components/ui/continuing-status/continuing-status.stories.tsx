import type { Meta, StoryObj } from '@storybook/react-vite';
import { type FC, type ReactNode, useState } from 'react';
import { fn } from 'storybook/test';
import { installFakeAntiBotVendors } from '../anti-bot/fake-vendors';
import { ContinuingStatus } from './index';

const meta = {
  title: 'Components/ContinuingStatus',
  component: ContinuingStatus,
  tags: ['autodocs'],
} satisfies Meta<typeof ContinuingStatus>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Installs fake vendor globals once, before the check below it mounts its widget: the catalog makes no vendor request. */
const FakeAntiBotVendors: FC<{ children: ReactNode }> = ({ children }) => {
  useState(() => installFakeAntiBotVendors());
  return children;
};

/** The parent challenge named the app the user came from. */
export const WithAppName: Story = {
  args: { appName: 'Acme Portal' },
};

/** The app name is not known yet, or the parent has none. */
export const Generic: Story = {
  args: {},
};

/** A name of only spaces counts as no name. */
export const BlankAppName: Story = {
  args: { appName: '   ' },
};

/** The server asked the hand-over for the built-in check, and core is solving it. */
export const CheckingBrowser: Story = {
  args: { appName: 'Acme Portal', antiBot: { provider: 'builtin', solving: true } },
};

/** The server asked the hand-over for a Turnstile check: its widget draws under the line (a fake Turnstile here). */
export const Turnstile: Story = {
  args: {
    appName: 'Acme Portal',
    antiBot: { provider: 'turnstile', siteKey: 'turnstile-site-key', onReady: fn() },
  },
  decorators: [
    (Story) => (
      <FakeAntiBotVendors>
        <Story />
      </FakeAntiBotVendors>
    ),
  ],
};
