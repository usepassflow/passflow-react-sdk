import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { Variants } from '../../../../.storybook/variants';
import { LoginAlert } from './shared';

/**
 * A message on a login form. `error` is announced as an alert with a warning
 * icon: a line of text, or with `layout='banner'` a box of its own.
 * `info` is a neutral note announced as a status. Nothing renders without a
 * message, except a `standing` status.
 */
const meta = {
  title: 'Components/LoginAlert',
  component: LoginAlert,
  tags: ['autodocs'],
  parameters: {
    controls: { disable: true },
  },
} satisfies Meta<typeof LoginAlert>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A neutral note, such as why the user landed on this screen. */
export const Info: Story = {
  args: {
    tone: 'info',
    message: 'You must change your password before you can sign in. Reset your password to continue.',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'You must change your password before you can sign in. Reset your password to continue.',
    );
    await expect(canvas.queryByRole('alert')).toBeNull();
  },
};

/** A failure the user must notice. */
export const ErrorTone: Story = {
  name: 'Error',
  args: {
    message: "We couldn't send the reset instructions. Try again later.",
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent("We couldn't send the reset instructions. Try again later.");
    await expect(canvas.queryByRole('status')).toBeNull();
  },
};

/** The second-factor screens show their errors in a box. */
export const ErrorBanner: Story = {
  args: {
    layout: 'banner',
    message: "The passkey wasn't used. Try again or use another way.",
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent("The passkey wasn't used. Try again or use another way.");
    await expect(canvas.queryByRole('status')).toBeNull();
  },
};

/** For a card whose content starts at the left edge. */
export const InfoAtStart: Story = {
  args: { tone: 'info', align: 'start', message: 'Member removed.' },
  play: async ({ canvasElement }) => {
    await expect(getComputedStyle(within(canvasElement).getByRole('status')).textAlign).toBe('start');
  },
};

/** For a card whose content starts at the left edge. */
export const ErrorAtStart: Story = {
  args: { align: 'start', message: "We couldn't load the members." },
  play: async ({ canvasElement }) => {
    await expect(getComputedStyle(within(canvasElement).getByRole('alert')).justifyContent).toBe('flex-start');
  },
};

const variants = { Info, ErrorTone, ErrorBanner, InfoAtStart, ErrorAtStart };

/** An empty status that waits for its text: nothing to see, but screen readers know it. */
export const Standing: Story = {
  args: { tone: 'info', standing: true, message: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toBeEmptyDOMElement();
  },
};

/** Every tone and layout on one page, as the stories above show them one at a time. */
export const AllAlerts: Story = {
  render: () => (
    <Variants
      items={Object.fromEntries(
        Object.entries(variants).map(([name, story]) => [name, <LoginAlert key={name} {...story.args} />]),
      )}
    />
  ),
};
