import { describe, expect, it } from 'vitest';
import {
  type BankLockRequestScreenInput,
  bankLockRequestScreen,
  bankLockRequestScreenTitle,
} from '@/components/form/bank-lock/request-screen';
import { approvalUrl, closed, requestFixture, requestHash, rights, signHash, signStart } from '@/test/bank-lock-fixtures';

const noop = () => {};
const screen = (overrides: Partial<BankLockRequestScreenInput> = {}) =>
  bankLockRequestScreen({
    request: requestFixture(),
    phase: { kind: 'ready' },
    userId: 'owner',
    signStarting: false,
    formatTime: (value) => `Time: ${value}`,
    onReload: noop,
    onSign: noop,
    onUseKey: noop,
    onAsk: noop,
    onConfirm: noop,
    onBack: noop,
    ...overrides,
  });

describe('bank-lock request screen mapping', () => {
  it('REQ-1 shows the action title only after reading the request', () => {
    expect(bankLockRequestScreenTitle(null)).toBe('Locked change');
    expect(bankLockRequestScreenTitle(requestFixture())).toBe('Delete the tenant');
    expect(screen({ request: null, phase: { kind: 'loading' } })).toMatchObject({ kind: 'loading', message: 'Loading…' });
  });

  it('REQ-1 REQ-6 maps request details and preserves the server hash exactly', () => {
    const request = requestFixture({
      state: 'waiting',
      execute_at: '2026-12-06T11:00:00Z',
      signatures: [
        {
          user_id: 'approver',
          email: 'approver@example.test',
          credential_id: 'cred',
          aaguid: 'test',
          signed_at: '2026-12-06T10:00:00Z',
        },
      ],
      veto_user_ids: ['vetoer'],
      vetoes: [],
    });
    const view = screen({ request });
    expect(view).toMatchObject({
      kind: 'request',
      status: 'Signed, waiting to run',
      hash: { label: 'Hash', value: requestHash },
      change: { text: expect.stringContaining('tenant-1') },
      rows: expect.arrayContaining([
        { label: 'Asked by', value: 'owner@example.test' },
        { label: 'Runs', value: 'Time: 2026-12-06T11:00:00Z' },
        { label: 'Signed by', value: 'approver@example.test' },
        { label: 'Vetoes', value: '0 of 1' },
      ]),
    });
    expect(screen({ request: requestFixture() })).toMatchObject({
      rows: expect.arrayContaining([{ label: 'Expires', value: 'Time: 2026-12-07T10:00:00Z' }]),
    });
    expect(
      screen({ request: requestFixture({ state: 'executed', result: { status: 200, error: '', reason: '' } }) }),
    ).toMatchObject({
      rows: expect.arrayContaining([{ label: 'Result', value: 'The change was made.' }]),
    });
  });

  it.each([
    [undefined, []],
    [rights(), []],
    [rights({ can_sign: true }), ['Sign with security key']],
    [rights({ can_veto: true }), ['Veto']],
    [rights({ can_cancel: true }), ['Withdraw']],
    [rights({ can_sign: true, can_veto: true, can_cancel: true }), ['Sign with security key', 'Veto', 'Withdraw']],
  ] as const)('REQ-3 derives actions from viewer %j', (viewer, labels) => {
    const view = screen({ request: viewer ? requestFixture({ viewer }) : requestFixture() });
    if (view.kind !== 'request') throw new Error(`Expected request view, got ${view.kind}`);

    const offered = [view.sign, view.veto, view.withdraw].flatMap((action) => (action ? [action.label] : []));
    expect(offered.sort()).toEqual([...labels].sort());
  });

  it.each([
    ['another user', 'approver'],
    ['an unknown user', undefined],
  ])('REQ-3 REQ-5 %s rejects the request instead of withdrawing it', (_, userId) => {
    const request = requestFixture({ viewer: rights({ can_cancel: true }) });
    expect(screen({ request, userId })).toMatchObject({ withdraw: { label: 'Reject' } });
    expect(screen({ request, userId, phase: { kind: 'confirm', action: 'withdraw', busy: false } })).toMatchObject({
      message: 'Reject this request? It will never run.',
      confirmLabel: 'Reject',
    });
  });

  it.each([false, true])('REQ-4 REQ-6 the sign view shows the start hash unchanged (busy=%s)', (busy) => {
    expect(screen({ phase: { kind: 'sign', start: signStart(), busy } })).toMatchObject({
      kind: 'sign',
      message: 'Check the hash, then use your security key.',
      hash: { label: 'Hash', value: signHash },
      confirmLabel: 'Use security key',
      cancelLabel: 'Back',
      busy,
      busyMessage: 'Touch your security key.',
    });
  });

  it.each([
    ['veto', 'Veto this change? It will never run.', 'Veto'],
    ['withdraw', 'Withdraw this request? It will never run.', 'Withdraw'],
  ] as const)('REQ-5 maps the busy %s confirmation to its question and controls', (action, message, confirmLabel) => {
    expect(screen({ phase: { kind: 'confirm', action, busy: true } })).toMatchObject({
      kind: 'confirm',
      message,
      confirmLabel,
      busy: true,
      cancelLabel: 'Back',
    });
  });

  it.each([
    ['origin', 'Approve on the Passflow page.'],
    ['step_up', "Confirm it's you on the Passflow page."],
  ] as const)('REQ-11 REQ-18 REQ-19 uses the exact approval link for %s', (kind, message) => {
    expect(screen({ phase: { kind } })).toMatchObject({
      kind: 'origin',
      message,
      link: { label: 'Open the Passflow page', href: approvalUrl },
      backLabel: 'Back',
    });
  });

  it('REQ-12 keeps the request and maps a closed refusal to its alert text', () => {
    expect(screen({ phase: { kind: 'ready', failure: { kind: 'error', status: 409, id: closed } } })).toMatchObject({
      kind: 'request',
      error: 'This request is closed.',
    });
  });
});

describe('the link to the keys page', () => {
  const refused = (id: string) => ({ kind: 'ready', failure: { kind: 'error', status: 403, id } }) as const;
  const noKey = 'error.banklock.no_key';

  it('shows under the refusal for a missing key', () => {
    expect(screen({ phase: refused(noKey), keysHref: '/keys' })).toMatchObject({
      error: 'Add a bank-lock key first.',
      link: { label: 'Add a bank-lock key', href: '/keys' },
    });
  });

  it.each([
    ['no refusal', { keysHref: '/keys' }],
    ['another refusal', { keysHref: '/keys', phase: refused(closed) }],
    ['no address', { phase: refused(noKey) }],
  ])('is absent with %s', (_, input) => {
    expect(screen(input)).toMatchObject({ kind: 'request', link: undefined });
  });
});

describe('the invitation row', () => {
  const { payload } = requestFixture();
  const rowOf = (args: unknown, kind = 'invite.create') => {
    const view = screen({ request: requestFixture({ kind, payload: { ...payload, kind, args } as typeof payload }) });
    return view.kind === 'request' ? view.rows.find((row) => row.label === 'Invitation')?.value : undefined;
  };

  it.each([
    ['email and role', { email: 'new@example.test', role: 'admin' }, 'new@example.test as admin'],
    ['no role', { email: 'new@example.test' }, 'new@example.test'],
    ['a role that is no text', { email: 'new@example.test', role: 1 }, 'new@example.test'],
    ['no email', { role: 'admin' }, undefined],
    ['no args', null, undefined],
  ])('with %s', (_, args, value) => {
    expect(rowOf(args)).toBe(value);
  });

  it('is absent for any other change', () => {
    expect(rowOf({ email: 'new@example.test', role: 'admin' }, 'tenant.member.remove')).toBeUndefined();
  });
});

describe('bank-lock request rows from the review of the approver view', () => {
  const rowsOf = (state: 'created' | 'signing' | 'waiting') => {
    const view = screen({ request: requestFixture({ state, tenant_id: 'tenant-from-server', wait_seconds: 90_000 }) });
    return view.kind === 'request' ? view.rows : [];
  };

  it('shows the tenant the server sent as the first row in every state', () => {
    for (const state of ['created', 'signing', 'waiting'] as const) {
      expect(rowsOf(state)[0]).toEqual({ label: 'Tenant', value: 'tenant-from-server' });
    }
  });

  it('shows the wait before the run while the request is created or signing, not once it waits', () => {
    const wait = { label: 'Wait before it runs', value: '1 day 1 hour' };
    expect(rowsOf('created')).toContainEqual(wait);
    expect(rowsOf('signing')).toContainEqual(wait);
    expect(rowsOf('waiting').map((row) => row.label)).not.toContain('Wait before it runs');
  });
});
