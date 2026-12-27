import { describe, expect, it } from 'vitest';
import { type BankLockKeysScreenInput, bankLockKeysScreen } from '@/components/form/bank-lock/keys-screen';
import { keyFixture } from '@/test/bank-lock-fixtures';

const desk = keyFixture({ last_used_at: '2026-12-03T10:00:00Z' });
const spare = keyFixture({ id: 'spare', name: 'Spare key' });
const old = keyFixture({ id: 'old', name: 'Old key', usable: false });
const noop = () => {};
const screen = (overrides: Partial<BankLockKeysScreenInput> = {}) =>
  bankLockKeysScreen({
    keys: [desk, spare, old],
    phase: { kind: 'ready' },
    formatTime: (value) => `Time: ${value}`,
    onReload: noop,
    onAdd: noop,
    onAskRemove: noop,
    onConfirmRemove: noop,
    onBack: noop,
    ...overrides,
  });

describe('bank-lock keys screen mapping', () => {
  it('REQ-8 maps listed keys to names and the correct details', () => {
    expect(screen()).toMatchObject({
      kind: 'keys',
      label: 'Bank-lock keys',
      nameLabel: 'Key name (optional)',
      addLabel: 'Add a key',
      keys: expect.arrayContaining([
        { id: desk.id, name: 'Desk key', detail: 'Last used Time: 2026-12-03T10:00:00Z' },
        { id: spare.id, name: 'Spare key', detail: 'Added Time: 2026-11-28T08:00:00Z' },
        { id: old.id, name: 'Old key', detail: "Can't sign on this server" },
      ]),
    });
  });

  it('REQ-8 supplies the empty message and no rows for an empty list', () => {
    expect(screen({ keys: [] })).toMatchObject({ kind: 'keys', keys: [], emptyMessage: 'No bank-lock keys yet.' });
  });

  it.each([false, true])('REQ-8 asks about the selected key before removing (busy=%s)', (busy) => {
    expect(screen({ phase: { kind: 'confirm_remove', keyId: spare.id, busy } })).toMatchObject({
      kind: 'confirm',
      message: 'Remove Spare key? It can no longer sign.',
      confirmLabel: 'Remove',
      cancelLabel: 'Back',
      busy,
    });
  });

  it.each([
    ['loading', 'Loading…'],
    ['adding', 'Touch your security key.'],
  ] as const)('REQ-8 announces %s without presenting the list controls', (kind, message) => {
    expect(screen({ phase: { kind } })).toEqual({ kind: 'loading', message });
  });

  it.each([
    ['added', 'Key added.'],
    ['removed', 'Key removed.'],
  ] as const)('REQ-9 maps %s to the success note under the list', (done, note) => {
    expect(screen({ phase: { kind: 'ready', done } })).toMatchObject({ kind: 'keys', note, added: done === 'added' });
  });

  it('links back to the held change only when the address is given', () => {
    expect(screen({ backHref: '/request' })).toMatchObject({ link: { label: 'Back to the request', href: '/request' } });
    expect(screen()).toMatchObject({ kind: 'keys', link: undefined });
  });

  it('keeps the link back when the keys could not be read', () => {
    const phase = { kind: 'load_failed', failure: { kind: 'not_configured' } } as const;
    expect(screen({ phase, backHref: '/request' })).toMatchObject({
      kind: 'failed',
      link: { label: 'Back to the request', href: '/request' },
    });
    expect(screen({ phase })).toMatchObject({ kind: 'failed', link: undefined });
  });

  it('REQ-11 supplies the origin copy and Back, without a link', () => {
    const view = screen({ phase: { kind: 'origin' } });
    expect(view).toMatchObject({ kind: 'origin', message: 'Add the key on the Passflow page.', backLabel: 'Back' });
    if (view.kind !== 'origin') throw new Error(`Expected origin view, got ${view.kind}`);
    expect(view.link).toBeUndefined();
  });

  it('REQ-18 REQ-19 when no dialog can run, keeps the list with one error and no note', () => {
    const view = screen({ phase: { kind: 'ready', failure: { kind: 'step_up' } } });
    expect(view).toMatchObject({
      kind: 'keys',
      error: "This service can't confirm it's you. (error.banklock.key.step_up_required)",
    });
    if (view.kind !== 'keys') throw new Error(`Expected keys view, got ${view.kind}`);
    expect(view.keys).toHaveLength(3);
    expect(view.note ?? null).toBeNull();
  });

  it('REQ-10 an unconfigured server takes the page out of the keys view', () => {
    const view = screen({ phase: { kind: 'load_failed', failure: { kind: 'not_configured' } } });
    expect(view).toMatchObject({ kind: 'failed', message: 'Bank lock is not available on this server.' });
    if (view.kind !== 'failed') throw new Error(`Expected failed view, got ${view.kind}`);
    expect(view.retry).toBeUndefined();
  });
});
