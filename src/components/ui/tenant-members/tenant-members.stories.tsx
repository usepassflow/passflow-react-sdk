import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { LoginScreenShell } from '../login-screen/shell';
import { TenantMembersView } from './tenant-members';
import type { TenantMembersRow, TenantMembersViewProps, TenantMembersViewState } from './types';

type MembersState = Extract<TenantMembersViewState, { kind: 'members' }>;

const onRetry = fn();
const onInvite = fn();
const onChangeRole = fn();
const onRemove = fn();
const onResend = fn();
const onGetLink = fn();
const onCancelInvitation = fn();
const onCopy = fn();
const onConfirm = fn();
const onCancel = fn();

const title = 'Members';
const REMOVE_QUESTION = 'Remove Grace Hopper from Acme? They lose access at once. You can invite them again.';
const CANCEL_QUESTION = 'Cancel the invitation for new@example.com? Its link stops working.';
const LINK = 'https://app.example.com/invitation?invite_token=eyJhbGciOiJSUzI1NiJ9.eyJpbnZpdGUiOiJpbnZpdGUtMyJ9.c2lnbmF0dXJl';

const memberActions = [
  { label: 'Change role', onClick: onChangeRole },
  { label: 'Remove', onClick: onRemove },
];
const members: readonly TenantMembersRow[] = [
  { id: 'm1', name: 'Olga Owner', detail: 'olga@example.com · owner · You', actions: [] },
  { id: 'm2', name: 'Grace Hopper', detail: 'grace@example.com · admin', actions: memberActions },
  { id: 'm3', name: 'sam@example.com', detail: 'user, editor', actions: memberActions },
];

const invitationActions = (busy: 'resend' | 'link' | null = null) => [
  { label: 'Resend', onClick: onResend, busy: busy === 'resend' },
  { label: 'Get link', onClick: onGetLink, busy: busy === 'link' },
  { label: 'Cancel', onClick: onCancelInvitation },
];
const invitations = (busy: 'resend' | 'link' | null = null): readonly TenantMembersRow[] => [
  { id: 'i1', name: 'new@example.com', detail: 'user · Expires Dec 31, 2026', actions: invitationActions(busy) },
  {
    id: 'i2',
    name: 'Invitation link',
    detail: 'admin · Expires Jan 2, 2027',
    actions: [
      { label: 'Get link', onClick: onGetLink },
      { label: 'Cancel', onClick: onCancelInvitation },
    ],
  },
];

const NEWEST_ONLY =
  'Only the newest invitation for each email and the newest link are shown. Older ones work until they expire.';

const invite: MembersState['invite'] = {
  title: 'Invite someone',
  emailLabel: 'Email (optional)',
  emailHint: 'Leave the email empty to get a link you can share.',
  roleLabel: 'Role',
  roles: ['owner', 'admin', 'user'],
  role: 'user',
  rolePlaceholder: 'Choose a role',
  submitLabel: 'Invite',
  busy: false,
  onSubmit: onInvite,
};

const lists = (overrides: Partial<MembersState> = {}): TenantMembersViewProps => ({
  title,
  state: {
    kind: 'members',
    busy: false,
    membersTitle: 'Members (3)',
    members,
    invitationsTitle: 'Open invitations',
    invitations: invitations(),
    invitationsNote: NEWEST_ONLY,
    invite,
    note: null,
    error: null,
    link: null,
    ...overrides,
  },
});

const link = (status: string | null = null, failed = false): MembersState['link'] => ({
  message: 'Copy this link and send it to the person.',
  url: LINK,
  copyLabel: 'Copy link',
  status,
  failed,
  onCopy,
});

const role = (overrides: Partial<Extract<TenantMembersViewState, { kind: 'role' }>> = {}): TenantMembersViewProps => ({
  title,
  state: {
    kind: 'role',
    title: 'Change the role of Grace Hopper',
    message: 'The new role replaces: admin. They will have to sign in again.',
    roleLabel: 'Role',
    roles: ['owner', 'admin', 'user'],
    role: 'admin',
    rolePlaceholder: 'Choose a role',
    confirmLabel: 'Change role',
    cancelLabel: 'Back',
    busy: false,
    onConfirm,
    onCancel,
    ...overrides,
  },
});

const confirm = (message: string, confirmLabel: string, busy = false): TenantMembersViewProps => ({
  title,
  state: { kind: 'confirm', message, confirmLabel, cancelLabel: 'Back', busy, onConfirm, onCancel },
});

/** Every state shows the heading, inside the region it names. */
const expectFrame = async (canvasElement: HTMLElement, kind: TenantMembersViewState['kind']) => {
  const canvas = within(canvasElement);
  const region = canvas.getByRole('region', { name: title });
  await expect(region).toHaveAttribute('data-state', kind);
  await expect(within(region).getByRole('heading', { level: 2, name: title })).toBeVisible();
  return canvas;
};

const meta = {
  title: 'Components/TenantMembers',
  component: TenantMembersView,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  beforeEach: () => {
    for (const mock of [
      onRetry,
      onInvite,
      onChangeRole,
      onRemove,
      onResend,
      onGetLink,
      onCancelInvitation,
      onCopy,
      onConfirm,
      onCancel,
    ]) {
      mock.mockClear();
    }
  },
} satisfies Meta<typeof TenantMembersView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The lists are being read. */
export const Loading: Story = {
  args: { title, state: { kind: 'loading', message: 'Loading…' } },
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'loading');
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading…');
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** The viewer may not manage this tenant's members: no list and no controls. */
export const Refused: Story = {
  args: { title, state: { kind: 'failed', message: "You can't manage the members here." } },
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'failed');
    await expect(canvas.getByRole('alert')).toHaveTextContent("You can't manage the members here.");
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** The lists could not be read: the message and a way to try again. */
export const LoadFailed: Story = {
  args: {
    title,
    state: {
      kind: 'failed',
      message: "We couldn't load the members.",
      retry: { label: 'Try again', onClick: onRetry },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'failed');
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

/** Members and open invitations. Your own row has no actions; an invitation without an email cannot be resent. */
export const List: Story = {
  args: lists(),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'members');
    const rows = within(canvas.getByRole('list', { name: 'Members (3)' })).getAllByRole('listitem');
    await expect(rows).toHaveLength(3);
    await expect(within(rows[0] as HTMLElement).queryByRole('button')).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: /^Change role Grace Hopper/ }));
    await expect(onChangeRole).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: /^Remove sam@example.com/ }));
    await expect(onRemove).toHaveBeenCalledTimes(1);

    const open = within(canvas.getByRole('list', { name: 'Open invitations' }));
    await expect(open.getAllByRole('button', { name: /^Resend/ })).toHaveLength(1);
    await expect(open.getAllByRole('button', { name: /^Get link/ })).toHaveLength(2);

    await userEvent.type(canvas.getByRole('textbox', { name: 'Email (optional)' }), 'ada@example.com');
    await userEvent.selectOptions(canvas.getByRole('combobox', { name: 'Role' }), 'admin');
    await userEvent.click(canvas.getByRole('button', { name: 'Invite' }));
    await expect(onInvite).toHaveBeenCalledTimes(1);
    await expect(onInvite).toHaveBeenLastCalledWith('ada@example.com', 'admin');
  },
};

/** Nobody is invited at the moment. */
export const NoInvitations: Story = {
  args: lists({ invitationsTitle: 'No open invitations', invitations: [], invitationsNote: null }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'members');
    await expect(canvas.getByRole('heading', { level: 3, name: 'No open invitations' })).toBeVisible();
    await expect(canvas.getAllByRole('list')).toHaveLength(1);
  },
};

/** More invitations are open than the list shows. */
export const MoreInvitations: Story = {
  args: lists({ invitationsNote: `${NEWEST_ONLY} There are more than this list shows.` }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'members');
    await expect(canvas.getByText(/There are more than this list shows\.$/)).toBeVisible();
  },
};

/** The tenant has no role that is safe to preselect: inviting waits for a choice. */
export const InviteWithoutRole: Story = {
  args: lists({ invite: { ...invite, roles: ['owner', 'admin'], role: '' } }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'members');
    await expect(canvas.getByRole('combobox', { name: 'Role' })).toHaveDisplayValue('Choose a role');
    await expect(canvas.getByRole('button', { name: 'Invite' })).toBeDisabled();
  },
};

/** An invitation is being sent: its button spins and every other control is locked. */
export const Inviting: Story = {
  args: lists({ busy: true, invite: { ...invite, busy: true } }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'members');
    await expect(canvas.getByRole('button', { name: 'Invite' })).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByRole('button', { name: /^Remove Grace Hopper/ })).toBeDisabled();
    await expect(canvas.getByRole('combobox', { name: 'Role' })).toBeDisabled();
    await userEvent.click(canvas.getByRole('button', { name: 'Invite' }));
    await expect(onInvite).not.toHaveBeenCalled();
  },
};

/** An open invitation is being sent again. */
export const Resending: Story = {
  args: lists({ busy: true, invitations: invitations('resend') }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'members');
    await expect(canvas.getByRole('button', { name: /^Resend/ })).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByRole('button', { name: 'Invite' })).toBeDisabled();
  },
};

/** The invitation went out by email. */
export const Invited: Story = {
  args: lists({ note: 'Invitation sent to new@example.com.' }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'members');
    await expect(canvas.getByRole('status')).toHaveTextContent('Invitation sent to new@example.com.');
  },
};

/** An invitation without an email: the link to send by hand. Focus is on its copy button. */
export const InvitationLink: Story = {
  args: lists({ link: link() }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'members');
    await expect(canvas.getByText(LINK)).toBeVisible();
    const copy = canvas.getByRole('button', { name: 'Copy link' });
    await waitFor(() => expect(copy).toHaveFocus());
    await userEvent.click(copy);
    await expect(onCopy).toHaveBeenCalledTimes(1);
  },
};

/** The link is on the clipboard. */
export const LinkCopied: Story = {
  args: lists({ link: link('Copied.') }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'members');
    await expect(canvas.getByText('Copied.')).toHaveRole('status');
  },
};

/** The browser refused the clipboard: the link is still there to select. */
export const LinkCopyFailed: Story = {
  args: lists({ link: link("We couldn't copy the link. Select it and copy it.", true) }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'members');
    await expect(canvas.getByText("We couldn't copy the link. Select it and copy it.")).toHaveRole('status');
  },
};

/** The server refused an action: its text, over lists that stay. */
export const ActionRefused: Story = {
  args: lists({ error: 'The tenant must keep at least one owner.' }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'members');
    await expect(canvas.getByRole('alert')).toHaveTextContent('The tenant must keep at least one owner.');
    await expect(canvas.getAllByRole('listitem')).toHaveLength(5);
  },
};

/** The tenant's bank lock holds the change until approvers sign it. */
export const Held: Story = {
  args: lists({ note: 'This change waits for approval.' }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'members');
    await expect(canvas.getByRole('status')).toHaveTextContent('This change waits for approval.');
  },
};

/** Choosing a member's new role. Focus is on the role field. The button waits for a role the member does not have. */
export const ChangeRole: Story = {
  args: role(),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'role');
    const form = within(canvas.getByRole('form', { name: 'Change the role of Grace Hopper' }));
    const field = form.getByRole('combobox', { name: 'Role' });
    await waitFor(() => expect(field).toHaveFocus());
    await expect(field).toHaveValue('admin');
    const change = form.getByRole('button', { name: 'Change role' });
    await expect(change).toBeDisabled();
    await userEvent.selectOptions(field, 'user');
    await userEvent.click(change);
    await expect(onConfirm).toHaveBeenLastCalledWith('user');
    await userEvent.click(form.getByRole('button', { name: 'Back' }));
    await expect(onCancel).toHaveBeenCalledTimes(1);
  },
};

/** A member with several roles has no single one to start from, so any role is a change. */
export const ChangeSeveralRoles: Story = {
  args: role({ message: 'The new role replaces: user, admin. They will have to sign in again.', role: '' }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'role');
    await expect(canvas.getByRole('combobox', { name: 'Role' })).toHaveDisplayValue('Choose a role');
    await expect(canvas.getByRole('button', { name: 'Change role' })).toBeDisabled();
  },
};

/** The role is being changed. */
export const ChangingRole: Story = {
  args: role({ busy: true }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'role');
    await expect(canvas.getByRole('button', { name: 'Change role' })).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByRole('button', { name: 'Back' })).toBeDisabled();
  },
};

/** Removing a member waits for confirmation. Focus is on the confirm button. */
export const RemoveConfirm: Story = {
  args: confirm(REMOVE_QUESTION, 'Remove'),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'confirm');
    const group = within(canvas.getByRole('group', { name: REMOVE_QUESTION }));
    await waitFor(() => expect(group.getByRole('button', { name: 'Remove' })).toHaveFocus());
    await userEvent.click(group.getByRole('button', { name: 'Remove' }));
    await expect(onConfirm).toHaveBeenCalledTimes(1);
  },
};

/** The member is being removed. */
export const Removing: Story = {
  args: confirm(REMOVE_QUESTION, 'Remove', true),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'confirm');
    await expect(canvas.getByRole('button', { name: 'Remove' })).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByRole('button', { name: 'Back' })).toBeDisabled();
  },
};

/** Cancelling an invitation waits for confirmation too. */
export const CancelConfirm: Story = {
  args: confirm(CANCEL_QUESTION, 'Cancel invitation'),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'confirm');
    await expect(canvas.getByRole('group', { name: CANCEL_QUESTION })).toBeVisible();
  },
};

/** The card of `TenantMembersPage`, which draws the whole page: the page's title is the heading. */
export const Framed: Story = {
  args: { ...lists(), framed: true },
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
    await expect(canvas.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(canvas.getByRole('heading', { level: 2, name: 'Invite someone' })).toBeVisible();
    await expect(canvas.queryByRole('heading', { level: 3 })).toBeNull();
  },
};

/** On the page of its own the answers fill the card. */
export const FramedChangeRole: Story = {
  ...Framed,
  args: { ...role(), framed: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Change role' })).toBeDisabled();
  },
};
