import type { BankLockKey, BankLockRequest, BankLockSignStart, BankLockViewer } from '@passflow/core';

export const tenantId = 'tenant-1';
export const requestId = 'request-1';
export const approvalUrl = 'https://auth.example.test/web/bank-lock?tenant_id=tenant-1&request_id=request-1';
export const owner = { kind: 'user', user_id: 'owner', email: 'owner@example.test' } as const;
export const requestHash = '00' + 'a'.repeat(62);
export const signHash = 'b'.repeat(64);
export const keyBlocked = 'error.banklock.key.step_up_required';
export const closed = 'error.banklock.request.closed';
export const origin = 'error.banklock.origin.not_allowed';
export const notConfigured = 'error.banklock.not_configured';

export const rights = (overrides: Partial<BankLockViewer> = {}): BankLockViewer => ({
  can_sign: false,
  can_cancel: false,
  can_veto: false,
  vetoed: false,
  signed: false,
  ...overrides,
});

export const requestFixture = (overrides: Partial<BankLockRequest> = {}): BankLockRequest => ({
  id: requestId,
  tenant_id: tenantId,
  action: 'tenant.delete',
  kind: 'tenant.delete',
  entry: 'app',
  state: 'created',
  requested_by: owner,
  created_at: '2026-12-06T10:00:00Z',
  expires_at: '2026-12-07T10:00:00Z',
  payload: {
    kind: 'tenant.delete',
    entry: 'app',
    tenant_id: tenantId,
    version: 1,
    args: { tenant_id: tenantId },
    requested_by: { kind: 'user', user_id: owner.user_id, app_id: 'app', key_id: 'key-1', login_id: 'login-1' },
  },
  payload_hash: requestHash,
  signatures: [],
  wait_seconds: 3600,
  execute_at: null,
  notices: [],
  veto_user_ids: [],
  veto_threshold: 1,
  veto_eligible: null,
  vetoes: [],
  cancelled: null,
  result: null,
  finished_at: null,
  approval_url: approvalUrl,
  ...overrides,
});

export const signStart = (): BankLockSignStart => ({
  public_key: { challenge: 'Y2hhbGxlbmdl', rpId: 'localhost' },
  nonce: 'server-nonce',
  payload_hash: signHash,
});

export const keyFixture = (overrides: Partial<BankLockKey> = {}): BankLockKey => ({
  id: 'desk-key',
  name: 'Desk key',
  aaguid: '00000000-0000-0000-0000-000000000000',
  description: 'A security key',
  usable: true,
  created_at: '2026-11-28T08:00:00Z',
  last_used_at: null,
  ...overrides,
});

export const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
