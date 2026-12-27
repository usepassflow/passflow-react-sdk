import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { LoginScreenShell } from '../login-screen/shell';
import { BankLockKeysView } from './bank-lock-keys';
import type { BankLockKeyRow, BankLockKeysViewProps, BankLockKeysViewState } from './types';

type KeysState = Extract<BankLockKeysViewState, { kind: 'keys' }>;

const onRetry = fn();
const onAdd = fn();
const onRemove = fn();
const onConfirm = fn();
const onCancel = fn();
const onBack = fn();

const title = 'Bank-lock keys';
const NAME_LABEL = 'Key name (optional)';
const ADD_LABEL = 'Add a key';
const REMOVE_QUESTION = 'Remove Desk key? It can no longer sign.';

const keyRows: readonly BankLockKeyRow[] = [
  { id: 'k1', name: 'Desk key', detail: 'Last used Dec 3, 2026, 10:00 AM' },
  { id: 'k2', name: 'Spare key', detail: 'Added Nov 28, 2026, 8:00 AM' },
];

const keys = (overrides: Partial<KeysState> = {}): BankLockKeysViewProps => ({
  title,
  state: {
    kind: 'keys',
    label: 'Bank-lock keys',
    emptyMessage: 'No bank-lock keys yet.',
    keys: keyRows,
    removeLabel: 'Remove',
    nameLabel: NAME_LABEL,
    addLabel: ADD_LABEL,
    onAdd,
    onRemove,
    ...overrides,
  },
});

const confirm = (busy = false): BankLockKeysViewProps => ({
  title,
  state: {
    kind: 'confirm',
    message: REMOVE_QUESTION,
    confirmLabel: 'Remove',
    cancelLabel: 'Back',
    busy,
    onConfirm,
    onCancel,
  },
});

/** Every state shows the heading, inside the region it names. */
const expectFrame = async (canvasElement: HTMLElement, kind: BankLockKeysViewState['kind']) => {
  const canvas = within(canvasElement);
  const region = canvas.getByRole('region', { name: title });
  await expect(region).toHaveAttribute('data-testid', 'bank-lock-keys');
  await expect(region).toHaveAttribute('data-state', kind);
  await expect(within(region).getByRole('heading', { level: 2, name: title })).toBeVisible();
  return canvas;
};

const meta = {
  title: 'Components/BankLockKeys',
  component: BankLockKeysView,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  beforeEach: () => {
    for (const mock of [onRetry, onAdd, onRemove, onConfirm, onCancel, onBack]) mock.mockClear();
  },
} satisfies Meta<typeof BankLockKeysView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The keys are being read. */
export const Loading: Story = {
  args: { title, state: { kind: 'loading', message: 'Loading…' } },
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'loading');
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading…');
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** The keys could not be read: the message and a way to try again. */
export const LoadFailed: Story = {
  args: {
    title,
    state: {
      kind: 'failed',
      message: "We couldn't load your keys.",
      retry: { label: 'Try again', onClick: onRetry },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'failed');
    await expect(canvas.getByRole('alert')).toHaveTextContent("We couldn't load your keys.");
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

/** Opened from a held change, and the keys could not be read: the link back stays. */
export const LoadFailedBackToRequest: Story = {
  args: {
    title,
    state: {
      kind: 'failed',
      message: "We couldn't load your keys.",
      retry: { label: 'Try again', onClick: onRetry },
      link: { label: 'Back to the request', href: '#request' },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'failed');
    await expect(canvas.getByRole('button', { name: 'Try again' })).toBeEnabled();
    await expect(canvas.getByRole('link', { name: 'Back to the request' })).toHaveAttribute('href', '#request');
  },
};

/** The server has no bank lock. */
export const NotConfigured: Story = {
  args: { title, state: { kind: 'failed', message: 'Bank lock is not available on this server.' } },
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'failed');
    await expect(canvas.getByRole('alert')).toHaveTextContent('Bank lock is not available on this server.');
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** No key yet: a line in place of the list, over the field that adds the first one. */
export const Empty: Story = {
  args: keys({ keys: [] }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'keys');
    await expect(canvas.getByRole('status')).toHaveTextContent('No bank-lock keys yet.');
    await expect(canvas.queryByRole('list')).toBeNull();
    await expect(canvas.getByRole('textbox', { name: NAME_LABEL })).toHaveValue('');

    await userEvent.click(canvas.getByRole('button', { name: ADD_LABEL }));
    await expect(onAdd).toHaveBeenCalledTimes(1);
    await expect(onAdd).toHaveBeenLastCalledWith('');
  },
};

/** Two keys, each with a named remove action. The typed name reaches the add handler as typed. */
export const List: Story = {
  args: keys(),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'keys');
    const list = canvas.getByRole('list', { name: 'Bank-lock keys' });
    const items = within(list).getAllByRole('listitem');
    await expect(items).toHaveLength(2);
    await expect(items[0]).toHaveTextContent('Desk key');
    await expect(items[0]).toHaveTextContent('Last used Dec 3, 2026, 10:00 AM');
    await expect(items[1]).toHaveTextContent('Spare key');
    await expect(items[1]).toHaveTextContent('Added Nov 28, 2026, 8:00 AM');

    await userEvent.click(canvas.getByRole('button', { name: 'Remove Spare key' }));
    await expect(onRemove).toHaveBeenCalledTimes(1);
    await expect(onRemove).toHaveBeenLastCalledWith('k2');

    await userEvent.type(canvas.getByRole('textbox', { name: NAME_LABEL }), 'Travel key');
    await userEvent.click(canvas.getByRole('button', { name: ADD_LABEL }));
    await expect(onAdd).toHaveBeenCalledTimes(1);
    await expect(onAdd).toHaveBeenLastCalledWith('Travel key');
  },
};

/** A key this server does not accept for signing says so in place of its dates. */
export const UnusableKey: Story = {
  args: keys({ keys: [keyRows[0], { id: 'k3', name: 'Old key', detail: "Can't sign on this server" }] }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'keys');
    const items = within(canvas.getByRole('list', { name: 'Bank-lock keys' })).getAllByRole('listitem');
    await expect(items[1]).toHaveTextContent('Old key');
    await expect(items[1]).toHaveTextContent("Can't sign on this server");
    await expect(canvas.getByRole('button', { name: 'Remove Old key' })).toBeEnabled();
  },
};

/** The security key is being registered. */
export const Adding: Story = {
  args: { title, state: { kind: 'loading', message: 'Touch your security key.' } },
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'loading');
    await expect(canvas.getByRole('status')).toHaveTextContent('Touch your security key.');
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** A key was added: it is in the list, under a note. */
export const Added: Story = {
  args: keys({
    keys: [...keyRows, { id: 'k4', name: 'Travel key', detail: 'Added Dec 6, 2026, 10:00 AM' }],
    note: 'Key added.',
    added: true,
  }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'keys');
    await expect(canvas.getByRole('status')).toHaveTextContent('Key added.');
    await expect(canvas.getAllByRole('listitem')).toHaveLength(3);
  },
};

/** The add was refused: the list stays and the reason sits under the add button. */
export const AddError: Story = {
  args: keys({ error: 'This key model is not accepted.' }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'keys');
    await expect(canvas.getByRole('alert')).toHaveTextContent('This key model is not accepted.');
    await expect(canvas.getAllByRole('listitem')).toHaveLength(2);
    await expect(canvas.getByRole('button', { name: ADD_LABEL })).toBeEnabled();
  },
};

/** Removing a key waits for confirmation; focus is on the confirm button. */
export const RemoveConfirm: Story = {
  args: confirm(),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'confirm');
    const group = canvas.getByRole('group', { name: REMOVE_QUESTION });
    const confirmButton = within(group).getByRole('button', { name: 'Remove' });
    await expect(confirmButton).toHaveFocus();

    await userEvent.click(within(group).getByRole('button', { name: 'Back' }));
    await expect(onCancel).toHaveBeenCalledTimes(1);
    await userEvent.click(confirmButton);
    await expect(onConfirm).toHaveBeenCalledTimes(1);
  },
};

/** The key is being removed: the confirm button spins and back is locked. */
export const Removing: Story = {
  args: confirm(true),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'confirm');
    const group = canvas.getByRole('group', { name: REMOVE_QUESTION });
    const confirmButton = within(group).getByRole('button', { name: 'Remove' });
    await expect(confirmButton).toHaveAttribute('aria-busy', 'true');
    await expect(within(group).getByRole('button', { name: 'Back' })).toBeDisabled();

    await userEvent.click(confirmButton);
    await expect(onConfirm).not.toHaveBeenCalled();
  },
};

/** A key was removed: its row is gone, and a note says so. */
export const Removed: Story = {
  args: keys({ keys: keyRows.slice(1), note: 'Key removed.' }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'keys');
    await expect(canvas.getByRole('status')).toHaveTextContent('Key removed.');
    await expect(canvas.getAllByRole('listitem')).toHaveLength(1);
  },
};

/** Adding a key is not allowed from this origin, and no address for the page where it is was given. */
export const OriginNotAllowed: Story = {
  args: {
    title,
    state: { kind: 'origin', message: 'Add the key on the Passflow page.', backLabel: 'Back', onBack },
  },
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'origin');
    await expect(canvas.getByText('Add the key on the Passflow page.')).toBeVisible();
    await expect(canvas.queryByRole('link')).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Back' }));
    await expect(onBack).toHaveBeenCalledTimes(1);
  },
};

/** Opened from a held change: a link leads back to it. */
export const BackToRequest: Story = {
  args: keys({ link: { label: 'Back to the request', href: '#request' } }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'keys');
    await expect(canvas.getByRole('link', { name: 'Back to the request' })).toHaveAttribute('href', '#request');
  },
};

/** The card of `BankLockKeysPage`, which draws the whole page: the page's title is the heading. */
export const Framed: Story = {
  args: { ...keys(), framed: true },
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <LoginScreenShell title={title}>
        <Story />
      </LoginScreenShell>
    ),
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('heading')).toHaveLength(1);
    await expect(canvas.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(canvas.getByRole('region', { name: title })).toBeVisible();
  },
};
