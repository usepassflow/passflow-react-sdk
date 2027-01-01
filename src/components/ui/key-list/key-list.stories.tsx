import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, screen, userEvent, within } from 'storybook/test';
import { KeyList, KeyListAction, type KeyListProps, type KeyListRename, type KeyListRow, KeyListStack } from './key-list';

const onAdd = fn();
const onRename = fn();
const onRemove = fn();
const onSave = fn();
const onCancel = fn();
const onAction = fn();

const passkeys: readonly KeyListRow[] = [
  { id: 'p1', name: 'MacBook Touch ID', created: 'Created December 3, 2026', lastUsed: 'Last used December 5, 2026' },
  { id: 'p2', name: 'Passkey', created: 'Created November 28, 2026', lastUsed: 'Not yet used' },
];

const securityKeys: readonly KeyListRow[] = [
  { id: 's1', name: 'YubiKey 5C', created: 'Created October 2, 2026', lastUsed: 'Last used December 1, 2026' },
];

const labels = { actions: 'Actions for', rename: 'Rename', remove: 'Remove' };

const passkeyList = (overrides: Partial<KeyListProps> = {}): KeyListProps => ({
  label: 'Passkeys',
  icon: 'passkey',
  keys: passkeys,
  emptyMessage: 'No passkeys yet.',
  addLabel: 'Create a Passkey',
  labels,
  onAdd,
  onRename,
  onRemove,
  ...overrides,
});

const securityKeyList = (overrides: Partial<KeyListProps> = {}): KeyListProps => ({
  heading: 'Security keys',
  label: 'Security keys',
  icon: 'key',
  keys: securityKeys,
  emptyMessage: 'No security keys yet.',
  addLabel: 'Add a Security Key',
  labels,
  onAdd,
  onRename,
  onRemove,
  ...overrides,
});

const rename = (overrides: Partial<KeyListRename> = {}): KeyListRename => ({
  id: 's1',
  title: 'Rename security key',
  label: 'Name',
  initialName: 'YubiKey 5C',
  saveLabel: 'Save',
  cancelLabel: 'Cancel',
  onSave,
  onCancel,
  ...overrides,
});

const meta = {
  title: 'Components/KeyList',
  component: KeyList,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  beforeEach: () => {
    for (const mock of [onAdd, onRename, onRemove, onSave, onCancel, onAction]) mock.mockClear();
  },
} satisfies Meta<typeof KeyList>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Two passkeys, no heading: the page title names the list. The row menu opens Rename and Remove. */
export const Passkeys: Story = {
  args: passkeyList(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const list = canvas.getByRole('list', { name: 'Passkeys' });
    await expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    await expect(canvas.queryByRole('heading')).toBeNull();

    await userEvent.click(canvas.getByRole('button', { name: 'Actions for MacBook Touch ID' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Rename MacBook Touch ID' }));
    await expect(onRename).toHaveBeenLastCalledWith('p1');

    await userEvent.click(canvas.getByRole('button', { name: 'Actions for Passkey' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Remove Passkey' }));
    await expect(onRemove).toHaveBeenLastCalledWith('p2');

    await userEvent.click(canvas.getByRole('button', { name: 'Create a Passkey' }));
    await expect(onAdd).toHaveBeenCalledTimes(1);
  },
};

/** The security-key section, under its heading. */
export const SecurityKeys: Story = {
  args: securityKeyList(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { level: 3, name: 'Security keys' })).toBeVisible();
    await expect(canvas.getByRole('region', { name: 'Security keys' })).toBeVisible();
    await expect(canvas.getAllByRole('listitem')).toHaveLength(1);
    await expect(canvas.getByRole('button', { name: 'Add a Security Key' })).toBeEnabled();
  },
};

/** Both sections on one page, as the management screen shows them. */
export const Both: Story = {
  args: passkeyList({ heading: 'Passkeys' }),
  render: (args) => (
    <KeyListStack>
      <KeyList {...args} />
      <KeyList {...securityKeyList()} />
    </KeyListStack>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { level: 3, name: 'Passkeys' })).toBeVisible();
    await expect(canvas.getByRole('heading', { level: 3, name: 'Security keys' })).toBeVisible();
  },
};

/** No key yet: one line and the add button. */
export const Empty: Story = {
  args: securityKeyList({ keys: [] }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('No security keys yet.');
    await expect(canvas.queryByRole('list')).toBeNull();
    await expect(canvas.getByRole('button', { name: 'Add a Security Key' })).toBeEnabled();
  },
};

/** The list is being read: a spinner and nothing else. */
export const Loading: Story = {
  args: securityKeyList({ loading: true }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status', { name: 'Security keys' })).toBeVisible();
    await expect(canvas.queryByRole('list')).toBeNull();
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** An action is in flight: the list stays and every action is disabled. */
export const Busy: Story = {
  args: passkeyList({ busy: true }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('listitem')).toHaveLength(2);
    for (const row of passkeys) {
      await expect(canvas.getByRole('button', { name: `Actions for ${row.name}` })).toBeDisabled();
    }
    await expect(canvas.getByRole('button', { name: 'Create a Passkey' })).toBeDisabled();
  },
};

/** An action failed: the list stays and the reason sits under it. */
// biome-ignore lint/suspicious/noShadowRestrictedNames: the export name is the story id `--error`.
export const Error: Story = {
  args: securityKeyList({ error: 'Could not add the key.' }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Could not add the key.');
    await expect(canvas.getAllByRole('listitem')).toHaveLength(1);
    await expect(canvas.getByRole('button', { name: 'Add a Security Key' })).toBeEnabled();
  },
};

/** The list could not be read: the reason in place of the empty line. */
export const LoadError: Story = {
  args: securityKeyList({ keys: [], error: 'Could not load your keys. Try again later.' }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Could not load your keys. Try again later.');
    await expect(canvas.queryByText('No security keys yet.')).toBeNull();
  },
};

/** The person's recovery codes under their passkeys. */
export const WithRecoveryCodes: Story = {
  args: passkeyList(),
  render: (args) => (
    <KeyListStack>
      <KeyList {...args} />
      <KeyListAction
        heading='Recovery codes'
        text='You have 3 recovery codes left.'
        actionLabel='Replace recovery codes'
        onAction={onAction}
      />
    </KeyListStack>
  ),
  play: async ({ canvasElement }) => {
    const section = within(within(canvasElement).getByRole('region', { name: 'Recovery codes' }));
    await expect(section.getByText('You have 3 recovery codes left.')).toBeVisible();
    await userEvent.click(section.getByRole('button', { name: 'Replace recovery codes' }));
    await expect(onAction).toHaveBeenCalledTimes(1);
  },
};

/** New codes need a login that the app cannot open: the text says what to do, and there is no button. */
export const RecoveryCodesWithoutButton: Story = {
  args: passkeyList(),
  render: (args) => (
    <KeyListStack>
      <KeyList {...args} />
      <KeyListAction
        heading='Recovery codes'
        text='You have 3 recovery codes left. To get new ones, log out and log in again with your passkey. Then come back to this page within 10 minutes.'
      />
    </KeyListStack>
  ),
  play: async ({ canvasElement }) => {
    const section = within(within(canvasElement).getByRole('region', { name: 'Recovery codes' }));
    await expect(section.queryByRole('button')).toBeNull();
  },
};

/** The rename dialog: the field starts with the current name. */
export const Renaming: Story = {
  args: securityKeyList({ rename: rename() }),
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: 'Rename security key' });
    const field = within(dialog).getByRole('textbox', { name: 'Name' });
    await expect(field).toHaveValue('YubiKey 5C');

    await userEvent.clear(field);
    await userEvent.type(field, '  Backup key ');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await expect(onSave).toHaveBeenLastCalledWith('Backup key');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await expect(onCancel).toHaveBeenCalled();
  },
};

/** The rename dialog with an empty name: Save is disabled. */
export const RenamingEmpty: Story = {
  args: securityKeyList({ rename: rename({ initialName: '' }) }),
  play: async () => {
    const dialog = await screen.findByRole('dialog', { name: 'Rename security key' });
    await expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();
  },
};
