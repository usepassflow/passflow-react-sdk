import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { LoginScreenShell } from '../login-screen/shell';
import { BankLockKeysView } from './bank-lock-keys';
import type { BankLockKeyRow, BankLockKeysViewProps, BankLockKeysViewState } from './types';

type StateOf<Kind extends BankLockKeysViewState['kind']> = Extract<BankLockKeysViewState, { kind: Kind }>;

const onRetry = fn();
const onAdd = fn();
const onRemove = fn();
const onContinue = fn();
const onCancelName = fn();
const onDone = fn();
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

const keys = (overrides: Partial<StateOf<'keys'>> = {}): BankLockKeysViewProps => ({
  title,
  state: {
    kind: 'keys',
    label: 'Bank-lock keys',
    emptyMessage: 'No bank-lock keys yet.',
    keys: keyRows,
    removeLabel: 'Remove',
    addLabel: ADD_LABEL,
    onAdd,
    onRemove,
    ...overrides,
  },
});

const name = (overrides: Partial<StateOf<'name'>> = {}): BankLockKeysViewProps => ({
  title,
  state: {
    kind: 'name',
    nameLabel: NAME_LABEL,
    name: '',
    continueLabel: 'Continue',
    cancelLabel: 'Cancel',
    onContinue,
    onCancel: onCancelName,
    ...overrides,
  },
});

const added = (overrides: Partial<StateOf<'added'>> = {}): BankLockKeysViewProps => ({
  title,
  state: { kind: 'added', message: 'Travel key was added.', doneLabel: 'Done', onDone, ...overrides },
});

const confirm = (overrides: Partial<StateOf<'confirm'>> = {}): BankLockKeysViewProps => ({
  title,
  state: {
    kind: 'confirm',
    message: REMOVE_QUESTION,
    confirmLabel: 'Remove',
    cancelLabel: 'Back',
    onConfirm,
    onCancel,
    ...overrides,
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
    for (const mock of [onRetry, onAdd, onRemove, onContinue, onCancelName, onDone, onConfirm, onCancel, onBack])
      mock.mockClear();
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

/** No key yet: a line in place of the list, over the button that adds the first one. */
export const Empty: Story = {
  args: keys({ keys: [] }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'keys');
    await expect(canvas.getByRole('status')).toHaveTextContent('No bank-lock keys yet.');
    await expect(canvas.queryByRole('list')).toBeNull();
    await expect(canvas.queryByRole('textbox')).toBeNull();

    await userEvent.click(canvas.getByRole('button', { name: ADD_LABEL }));
    await expect(onAdd).toHaveBeenCalledTimes(1);
  },
};

/** Two keys, each with a named remove action, over the button that adds one. */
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

    await userEvent.click(canvas.getByRole('button', { name: ADD_LABEL }));
    await expect(onAdd).toHaveBeenCalledTimes(1);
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

/** The name of a new key: focus is in the field, and Enter continues as the button does. */
export const Name: Story = {
  args: name(),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'name');
    const field = canvas.getByRole('textbox', { name: NAME_LABEL });
    await expect(field).toHaveFocus();
    await expect(field).toHaveValue('');
    await expect(canvas.queryByRole('list')).toBeNull();

    await userEvent.type(field, ' Travel key {Enter}');
    await expect(onContinue).toHaveBeenCalledTimes(1);
    await expect(onContinue).toHaveBeenLastCalledWith(' Travel key ');
    await userEvent.click(canvas.getByRole('button', { name: 'Continue' }));
    await expect(onContinue).toHaveBeenCalledTimes(2);
    await userEvent.click(canvas.getByRole('button', { name: 'Cancel' }));
    await expect(onCancelName).toHaveBeenCalledTimes(1);

    await userEvent.clear(field);
  },
};

/** The add failed: the typed name is still there, over the reason. */
export const NameError: Story = {
  args: name({ name: 'Travel key', error: 'This key model is not accepted.' }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'name');
    await expect(canvas.getByRole('alert')).toHaveTextContent('This key model is not accepted.');
    await expect(canvas.getByRole('textbox', { name: NAME_LABEL })).toHaveValue('Travel key');
    await expect(canvas.getByRole('button', { name: 'Continue' })).toBeEnabled();
  },
};

/** A key was added: its name and one way on. Focus is on the button. */
export const Added: Story = {
  args: added(),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'added');
    await expect(canvas.getByRole('status')).toHaveTextContent('Travel key was added.');
    await expect(canvas.queryByRole('list')).toBeNull();
    await expect(canvas.queryByRole('textbox')).toBeNull();

    const done = canvas.getByRole('button', { name: 'Done' });
    await expect(done).toHaveFocus();
    await userEvent.click(done);
    await expect(onDone).toHaveBeenCalledTimes(1);
  },
};

/** A long name with no space wraps inside the card. */
export const AddedLongName: Story = {
  args: added({ message: `${'k'.repeat(90)} was added.` }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'added');
    const region = canvas.getByRole('region', { name: title });
    await expect(region.scrollWidth).toBeLessThanOrEqual(region.clientWidth);
  },
};

/** Opened from a held change, and a key was added: a link leads back to the change. */
export const AddedBackToRequest: Story = {
  args: added({ link: { label: 'Back to the request', href: '#request' } }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'added');
    await expect(canvas.getByRole('link', { name: 'Back to the request' })).toHaveAttribute('href', '#request');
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
  args: confirm({ busy: true }),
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

/** The removal failed: the question stays, with the reason. */
export const RemoveError: Story = {
  args: confirm({ error: 'Something went wrong. Try again.' }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'confirm');
    const group = canvas.getByRole('group', { name: REMOVE_QUESTION });
    await expect(within(group).getByRole('alert')).toHaveTextContent('Something went wrong. Try again.');
    await expect(within(group).getByRole('button', { name: 'Remove' })).toHaveFocus();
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
