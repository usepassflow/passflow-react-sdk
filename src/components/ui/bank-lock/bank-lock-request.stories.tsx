import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { LoginScreenShell } from '../login-screen/shell';
import { BankLockRequestView } from './bank-lock-request';
import type { BankLockDetailRow, BankLockRequestViewProps, BankLockRequestViewState } from './types';

type RequestState = Extract<BankLockRequestViewState, { kind: 'request' }>;

const onRetry = fn();
const onSign = fn();
const onVeto = fn();
const onWithdraw = fn();
const onConfirm = fn();
const onCancel = fn();
const onBack = fn();

const title = 'Delete the tenant';
/** The heading while the request is not read. */
const UNREAD_TITLE = 'Locked change';
const HASH = 'f98d01e8f3826ca2a6ac491b3d967388a3bab5ed33daa857170efaf5d5d3c958';
const CHANGE = 'tenant.delete\n{\n  "tenant_id": "T"\n}';
const APPROVAL_URL = 'https://auth.example.com/web/bank-lock?appid=D&tenant_id=T&request_id=R';
const VETO_QUESTION = 'Veto this change? It will never run.';
const WITHDRAW_QUESTION = 'Withdraw this request? It will never run.';
const REJECT_QUESTION = 'Reject this request? It will never run.';
const SIGN_LABEL = 'Sign with security key';

const askedBy: BankLockDetailRow = { label: 'Asked by', value: 'owner@x.test' };
const expires: BankLockDetailRow = { label: 'Expires', value: 'Dec 7, 2026, 10:00 AM' };
const runs: BankLockDetailRow = { label: 'Runs', value: 'Dec 6, 2026, 11:00 AM' };
const signedByOne: BankLockDetailRow = { label: 'Signed by', value: 'a@x.test' };
const signedByTwo: BankLockDetailRow = { label: 'Signed by', value: 'a@x.test, b@x.test' };

const sign = { label: SIGN_LABEL, onClick: onSign };
const veto = { label: 'Veto', onClick: onVeto };
const withdraw = { label: 'Withdraw', onClick: onWithdraw };
const reject = { label: 'Reject', onClick: onWithdraw };

const request = (overrides: Partial<RequestState> = {}): BankLockRequestViewProps => ({
  title,
  state: {
    kind: 'request',
    status: 'Waiting for signatures',
    rows: [askedBy, expires],
    change: { label: 'Change', text: CHANGE },
    hash: { label: 'Hash', value: HASH },
    ...overrides,
  },
});

const waiting = (overrides: Partial<RequestState> = {}): BankLockRequestViewProps =>
  request({
    status: 'Signed, waiting to run',
    rows: [askedBy, runs, signedByTwo, { label: 'Vetoes', value: '0 of 1' }],
    ...overrides,
  });

const signStep = (busy = false): BankLockRequestViewProps => ({
  title,
  state: {
    kind: 'sign',
    message: 'Check the hash, then use your security key.',
    hash: { label: 'Hash', value: HASH },
    confirmLabel: 'Use security key',
    cancelLabel: 'Back',
    busy,
    busyMessage: 'Touch your security key.',
    onConfirm,
    onCancel,
  },
});

const confirm = (message: string, confirmLabel: string, busy = false): BankLockRequestViewProps => ({
  title,
  state: { kind: 'confirm', message, confirmLabel, cancelLabel: 'Back', busy, onConfirm, onCancel },
});

/** Every state shows the heading, inside the region it names. */
const expectFrame = async (canvasElement: HTMLElement, kind: BankLockRequestViewState['kind'], name = title) => {
  const canvas = within(canvasElement);
  const region = canvas.getByRole('region', { name });
  await expect(region).toHaveAttribute('data-testid', 'bank-lock-request');
  await expect(region).toHaveAttribute('data-state', kind);
  await expect(within(region).getByRole('heading', { level: 2, name })).toBeVisible();
  return canvas;
};

/** The value under a term of the description list. */
const expectRow = async (canvas: ReturnType<typeof within>, label: string, value: string) => {
  const term = canvas.getByText(label, { selector: 'dt' });
  await expect(term.nextElementSibling).toHaveTextContent(value);
};

const expectHash = async (canvas: ReturnType<typeof within>) => {
  await expect(canvas.getByText('Hash')).toBeVisible();
  await expect(canvas.getByTestId('bank-lock-hash').textContent).toBe(HASH);
};

const meta = {
  title: 'Components/BankLockRequest',
  component: BankLockRequestView,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  beforeEach: () => {
    for (const mock of [onRetry, onSign, onVeto, onWithdraw, onConfirm, onCancel, onBack]) mock.mockClear();
  },
} satisfies Meta<typeof BankLockRequestView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The request is being read. */
export const Loading: Story = {
  args: { title: UNREAD_TITLE, state: { kind: 'loading', message: 'Loading…' } },
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'loading', UNREAD_TITLE);
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading…');
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** The request could not be read: the message and a way to try again. */
export const LoadFailed: Story = {
  args: {
    title: UNREAD_TITLE,
    state: {
      kind: 'failed',
      message: "We couldn't load this request.",
      retry: { label: 'Try again', onClick: onRetry },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'failed', UNREAD_TITLE);
    await expect(canvas.getByRole('alert')).toHaveTextContent("We couldn't load this request.");
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledTimes(1);
  },
};

/** No such request: trying again would not help, so no retry is offered. */
export const NotFound: Story = {
  args: { title: UNREAD_TITLE, state: { kind: 'failed', message: 'Request not found.' } },
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'failed', UNREAD_TITLE);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Request not found.');
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** The server has no bank lock. */
export const NotConfigured: Story = {
  args: { title: UNREAD_TITLE, state: { kind: 'failed', message: 'Bank lock is not available on this server.' } },
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'failed', UNREAD_TITLE);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Bank lock is not available on this server.');
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** A new request the viewer asked for: they can sign and withdraw it. Each button reports its press. */
export const Created: Story = {
  args: request({ sign, withdraw }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'request');
    await expect(canvas.getByText('Waiting for signatures')).toBeVisible();
    await expectRow(canvas, 'Asked by', 'owner@x.test');
    await expectRow(canvas, 'Expires', 'Dec 7, 2026, 10:00 AM');
    await expect(canvas.getByTestId('bank-lock-change')).toHaveTextContent('tenant.delete');
    await expectHash(canvas);
    await expect(canvas.queryByRole('button', { name: 'Veto' })).toBeNull();

    await userEvent.click(canvas.getByRole('button', { name: SIGN_LABEL }));
    await expect(onSign).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Withdraw' }));
    await expect(onWithdraw).toHaveBeenCalledTimes(1);
  },
};

/** A new request someone else asked for: the approver can sign or reject it. */
export const CreatedForApprover: Story = {
  args: request({ sign, withdraw: reject }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'request');
    await expect(canvas.queryByRole('button', { name: 'Withdraw' })).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Reject' }));
    await expect(onWithdraw).toHaveBeenCalledTimes(1);
  },
};

/** One signature is in; the viewer can add the second. */
export const Signing: Story = {
  args: request({ status: 'Waiting for the second signature', rows: [askedBy, expires, signedByOne], sign }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'request');
    await expect(canvas.getByText('Waiting for the second signature')).toBeVisible();
    await expectRow(canvas, 'Signed by', 'a@x.test');
    await expect(canvas.getByRole('button', { name: SIGN_LABEL })).toBeEnabled();
    await expect(canvas.getAllByRole('button')).toHaveLength(1);
  },
};

/** Signed and waiting out its delay; the viewer has no action. */
export const Waiting: Story = {
  args: waiting(),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'request');
    await expect(canvas.getByText('Signed, waiting to run')).toBeVisible();
    await expectRow(canvas, 'Runs', 'Dec 6, 2026, 11:00 AM');
    await expectRow(canvas, 'Signed by', 'a@x.test, b@x.test');
    await expectRow(canvas, 'Vetoes', '0 of 1');
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** Waiting out its delay, and the viewer may veto it. */
export const WaitingCanVeto: Story = {
  args: waiting({ veto }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'request');
    await expect(canvas.getByText('Signed, waiting to run')).toBeVisible();
    await expect(canvas.getAllByRole('button')).toHaveLength(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Veto' }));
    await expect(onVeto).toHaveBeenCalledTimes(1);
  },
};

/** The change is being made. */
export const Executing: Story = {
  args: request({ status: 'Running', rows: [askedBy, signedByTwo] }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'request');
    await expect(canvas.getByText('Running')).toBeVisible();
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** The change was made. */
export const Executed: Story = {
  args: request({ status: 'Done', rows: [askedBy, { label: 'Result', value: 'The change was made.' }] }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'request');
    await expect(canvas.getByText('Done')).toBeVisible();
    await expectRow(canvas, 'Result', 'The change was made.');
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** Enough people vetoed: the change never runs. */
export const Vetoed: Story = {
  args: request({ status: 'Vetoed', rows: [askedBy, { label: 'Vetoes', value: '1 of 1' }] }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'request');
    await expect(canvas.getByText('Vetoed')).toBeVisible();
    await expectRow(canvas, 'Vetoes', '1 of 1');
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** The request was withdrawn. */
export const Cancelled: Story = {
  args: request({
    status: 'Cancelled',
    rows: [askedBy, { label: 'Result', value: 'Withdrawn, Dec 6, 2026, 10:30 AM' }],
  }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'request');
    await expect(canvas.getByText('Cancelled')).toBeVisible();
    await expectRow(canvas, 'Result', 'Withdrawn, Dec 6, 2026, 10:30 AM');
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** Nobody signed in time. */
export const Expired: Story = {
  args: request({ status: 'Expired', rows: [askedBy] }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'request');
    await expect(canvas.getByText('Expired')).toBeVisible();
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** The change was refused when it ran. */
export const Failed: Story = {
  args: request({
    status: 'Failed',
    rows: [askedBy, { label: 'Result', value: 'Too few people could be told, so it did not run.' }],
  }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'request');
    await expect(canvas.getByText('Failed')).toBeVisible();
    await expectRow(canvas, 'Result', 'Too few people could be told, so it did not run.');
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** A new request the viewer can only read. */
export const NoRights: Story = {
  args: request(),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'request');
    await expect(canvas.getByText('Waiting for signatures')).toBeVisible();
    await expectHash(canvas);
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

/** The sign step is being prepared: the sign button spins and the other action is locked. */
export const SignStarting: Story = {
  args: request({ sign: { ...sign, busy: true }, withdraw }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'request');
    const signButton = canvas.getByRole('button', { name: SIGN_LABEL });
    await expect(signButton).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByRole('button', { name: 'Withdraw' })).toBeDisabled();

    await userEvent.click(signButton);
    await expect(onSign).not.toHaveBeenCalled();
  },
};

/** The hash the key will sign, shown before the key is asked for. */
export const SignHash: Story = {
  args: signStep(),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'sign');
    await expect(canvas.getByText('Check the hash, then use your security key.')).toBeVisible();
    await expectHash(canvas);
    await expect(canvas.queryByText('Touch your security key.')).toBeNull();

    await userEvent.click(canvas.getByRole('button', { name: 'Use security key' }));
    await expect(onConfirm).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Back' }));
    await expect(onCancel).toHaveBeenCalledTimes(1);
  },
};

/** The security key is being used: the confirm button spins and back is locked. */
export const SignTouchKey: Story = {
  args: signStep(true),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'sign');
    await expectHash(canvas);
    await expect(canvas.getByRole('status')).toHaveTextContent('Touch your security key.');
    await expect(canvas.getByRole('button', { name: 'Use security key' })).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByRole('button', { name: 'Back' })).toBeDisabled();
  },
};

/** The viewer's signature was taken. */
export const Signed: Story = {
  args: request({
    status: 'Waiting for the second signature',
    rows: [askedBy, expires, signedByOne],
    note: 'Signed.',
  }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'request');
    await expect(canvas.getByRole('status')).toHaveTextContent('Signed.');
  },
};

/** A veto waits for confirmation; focus is on the confirm button. */
export const VetoConfirm: Story = {
  args: confirm(VETO_QUESTION, 'Veto'),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'confirm');
    const group = canvas.getByRole('group', { name: VETO_QUESTION });
    const confirmButton = within(group).getByRole('button', { name: 'Veto' });
    await expect(confirmButton).toHaveFocus();

    await userEvent.click(within(group).getByRole('button', { name: 'Back' }));
    await expect(onCancel).toHaveBeenCalledTimes(1);
    await userEvent.click(confirmButton);
    await expect(onConfirm).toHaveBeenCalledTimes(1);
  },
};

/** The veto is being recorded: the confirm button spins and back is locked. */
export const VetoBusy: Story = {
  args: confirm(VETO_QUESTION, 'Veto', true),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'confirm');
    const group = canvas.getByRole('group', { name: VETO_QUESTION });
    const confirmButton = within(group).getByRole('button', { name: 'Veto' });
    await expect(confirmButton).toHaveAttribute('aria-busy', 'true');
    await expect(within(group).getByRole('button', { name: 'Back' })).toBeDisabled();

    await userEvent.click(confirmButton);
    await expect(onConfirm).not.toHaveBeenCalled();
  },
};

/** The viewer's veto was recorded. */
export const VetoRecorded: Story = {
  args: request({ status: 'Vetoed', rows: [askedBy, { label: 'Vetoes', value: '1 of 1' }], note: 'Vetoed.' }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'request');
    await expect(canvas.getByRole('status')).toHaveTextContent('Vetoed.');
  },
};

/** A withdraw waits for confirmation; focus is on the confirm button. */
export const WithdrawConfirm: Story = {
  args: confirm(WITHDRAW_QUESTION, 'Withdraw'),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'confirm');
    const group = canvas.getByRole('group', { name: WITHDRAW_QUESTION });
    const confirmButton = within(group).getByRole('button', { name: 'Withdraw' });
    await expect(confirmButton).toHaveFocus();

    await userEvent.click(within(group).getByRole('button', { name: 'Back' }));
    await expect(onCancel).toHaveBeenCalledTimes(1);
    await userEvent.click(confirmButton);
    await expect(onConfirm).toHaveBeenCalledTimes(1);
  },
};

/** The request is being withdrawn: the confirm button spins and back is locked. */
export const WithdrawBusy: Story = {
  args: confirm(WITHDRAW_QUESTION, 'Withdraw', true),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'confirm');
    const group = canvas.getByRole('group', { name: WITHDRAW_QUESTION });
    await expect(within(group).getByRole('button', { name: 'Withdraw' })).toHaveAttribute('aria-busy', 'true');
    await expect(within(group).getByRole('button', { name: 'Back' })).toBeDisabled();
  },
};

/** An approver's rejection waits for confirmation. */
export const RejectConfirm: Story = {
  args: confirm(REJECT_QUESTION, 'Reject'),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'confirm');
    const group = canvas.getByRole('group', { name: REJECT_QUESTION });
    await expect(within(group).getByRole('button', { name: 'Reject' })).toHaveFocus();
  },
};

/** An action was refused: the request stays as it was and the reason sits under it. */
export const ActionError: Story = {
  args: request({ sign, withdraw, error: 'This request is closed.' }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'request');
    await expect(canvas.getByRole('alert')).toHaveTextContent('This request is closed.');
    await expect(canvas.getByText('Waiting for signatures')).toBeVisible();
    await expect(canvas.getByRole('button', { name: SIGN_LABEL })).toBeEnabled();
  },
};

/** Signing is not allowed from this origin: a link opens the page where it is. */
export const OriginNotAllowed: Story = {
  args: {
    title,
    state: {
      kind: 'origin',
      message: 'Approve on the Passflow page.',
      link: { label: 'Open the Passflow page', href: APPROVAL_URL },
      backLabel: 'Back',
      onBack,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'origin');
    await expect(canvas.getByText('Approve on the Passflow page.')).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Open the Passflow page' })).toHaveAttribute('href', APPROVAL_URL);
    await userEvent.click(canvas.getByRole('button', { name: 'Back' }));
    await expect(onBack).toHaveBeenCalledTimes(1);
  },
};

/** The viewer signs without a bank-lock key: a link leads to the page that adds one. */
export const NoKey: Story = {
  args: request({
    sign,
    error: 'Add a bank-lock key first.',
    link: { label: 'Add a bank-lock key', href: '#keys' },
  }),
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'request');
    await expect(canvas.getByRole('alert')).toHaveTextContent('Add a bank-lock key first.');
    await expect(canvas.getByRole('link', { name: 'Add a bank-lock key' })).toHaveAttribute('href', '#keys');
  },
};

/** A held invitation says who is invited and with which role. */
export const Invitation: Story = {
  args: {
    ...request({
      rows: [askedBy, { label: 'Invitation', value: 'new@x.test as admin' }, expires],
      change: { label: 'Change', text: 'invite.create\n{\n  "email": "new@x.test",\n  "role": "admin"\n}' },
    }),
    title: 'Invite someone',
  },
  play: async ({ canvasElement }) => {
    const canvas = await expectFrame(canvasElement, 'request', 'Invite someone');
    await expectRow(canvas, 'Invitation', 'new@x.test as admin');
  },
};

/** The card of `BankLockRequestPage`, which draws the whole page: the page's title is the heading. */
export const Framed: Story = {
  args: { ...request({ sign, withdraw }), framed: true },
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
