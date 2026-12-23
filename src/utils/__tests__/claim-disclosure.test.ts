import { describe, expect, it } from 'vitest';
import { type ClaimDisclosure, claimsReceived, claimsUnderScope, readClaims, releasedEntries } from '../claim-disclosure';

const email: ClaimDisclosure = { kind: 'scope', scope: 'email', name: 'email', entry: 'claim:email' };
const access: ClaimDisclosure = { kind: 'access_list', name: 'email', entry: email.entry };
const plan: ClaimDisclosure = { kind: 'custom', name: 'plan', entry: 'claim:plan', description: 'Your plan' };

describe('readClaims', () => {
  it.each([null, undefined, 'claims', 1, { length: 1 }])('treats a non-list %o as empty', (value) => {
    expect(readClaims(value)).toEqual([]);
  });

  it('filters invalid fields without reordering claims', () => {
    const future = { ...access, kind: 'future', resource: 'https://api.example', scope: 'email' };
    const claims = readClaims([
      null,
      7,
      {},
      { ...plan, entry: '' },
      { ...plan, entry: 1 },
      future,
      { ...plan, name: [] },
      { ...plan, name: '' },
      { ...access, resource: {}, scope: '', description: 7 },
      email,
      plan,
    ]);
    expect(claims).toEqual([future, access, email, plan]);
  });

  it('keeps a valid disclosure with a non-string kind outside the scope rows', () => {
    const claims = readClaims([{ ...email, kind: 9 }]);
    expect(claimsUnderScope(claims, 'email')).toBeUndefined();
    expect(claimsReceived(claims, ['email'], [])).toEqual([{ entry: email.entry, label: 'email' }]);
  });
});

describe('claim lines', () => {
  it('lists a shared entry once per place in server order', () => {
    const verified = { ...email, entry: 'claim:email_verified', name: 'email_verified' };
    const claims = [verified, plan, email, verified, access, plan, access, { ...email, scope: 'profile' }];
    const line = { entry: email.entry, label: 'email' };
    expect(claimsUnderScope(claims, 'email')).toEqual([{ entry: verified.entry, label: verified.name }, line]);
    expect(claimsUnderScope(claims, 'profile')).toEqual([line]);
    expect(claimsUnderScope(claims, 'unused')).toBeUndefined();
    for (const on of [[], ['email', 'profile']]) {
      expect(claimsReceived(claims, ['email', 'profile'], on)).toEqual([{ entry: plan.entry, label: 'Your plan' }, line]);
    }
  });

  it('keeps the custom label at the shared entry’s position', () => {
    const described = { ...plan, entry: access.entry, name: 'email', description: 'Your contact address' };
    for (const claims of [
      [access, plan, described],
      [described, plan, access],
    ]) {
      expect(claimsReceived(claims, [], [])).toEqual([
        { entry: access.entry, label: 'Your contact address' },
        { entry: plan.entry, label: 'Your plan' },
      ]);
    }
  });

  it('falls back to name and treats future kinds with a scope as unconditional', () => {
    const claims = [
      { ...plan, description: undefined },
      { ...email, kind: 'future', description: 'Not custom' },
    ];
    expect(claimsReceived(claims, ['email'], [])).toEqual([
      { entry: plan.entry, label: 'plan' },
      { entry: email.entry, label: 'email' },
    ]);
    expect(claimsUnderScope(claims, 'email')).toBeUndefined();
    expect(new Set(releasedEntries(claims, []))).toEqual(new Set([plan.entry, email.entry]));
  });

  it('includes a granted scope without a row, but not a drawn or ungranted one', () => {
    expect(claimsReceived([email], [], ['email'])).toEqual([{ entry: email.entry, label: 'email' }]);
    expect(claimsReceived([email], ['email'], ['email'])).toBeUndefined();
    expect(claimsReceived([email], [], [])).toBeUndefined();
    expect(releasedEntries([email, plan], [])).toEqual([plan.entry]);
    expect(new Set(releasedEntries([email, plan], ['email']))).toEqual(new Set([email.entry, plan.entry]));
  });
});

describe('tenants on an access list', () => {
  const tenants = { kind: 'access_list', name: 'tenants', entry: 'claim:tenants' };
  const resource = 'https://api.example';
  const api = { ...tenants, resource, entry: 'resource:https://api.example claim:tenants' };

  it.each<[string[], string]>([
    [['tenant:z', 'tenant', 'tenant:', 'tenant:a'], 'Only these tenants: z, a'],
    [['tenant', 'tenant:', 'tenant:z'], 'Only these tenants: z'],
    [['tenant:all', 'tenant:z'], 'All your tenants'],
    [['tenant', 'tenant:', 'openid'], 'All your tenants'],
    [[], 'All your tenants'],
  ])('words both app and resource access by the scopes on: %j', (on, label) => {
    expect(claimsReceived([tenants, api], on, on)).toEqual([
      { entry: tenants.entry, label },
      { entry: api.entry, label: `${label} (for ${resource})` },
    ]);
  });

  it('overrides a custom description but leaves the scoped copy literal', () => {
    const scoped = { ...tenants, kind: 'scope', scope: 'tenant:z' };
    const custom = { ...tenants, kind: 'custom', description: 'Your workspaces' };
    for (const claims of [
      [custom, scoped, tenants],
      [tenants, scoped, custom],
    ]) {
      expect(claimsReceived(claims, ['tenant:z'], ['tenant:z'])).toEqual([
        { entry: tenants.entry, label: 'Only these tenants: z' },
      ]);
      expect(claimsUnderScope(claims, 'tenant:z')).toEqual([{ entry: tenants.entry, label: 'tenants' }]);
    }
  });
});
