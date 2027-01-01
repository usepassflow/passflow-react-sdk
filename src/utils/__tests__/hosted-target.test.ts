import { describe, expect, it } from 'vitest';
import { answeredInvitationEnd } from '../hosted-target';

describe('answeredInvitationEnd', () => {
  it('reads the address and the tenant', () => {
    const answer = { hosted_session: true, invitation: { redirect_url: 'https://app.example/in', tenant_id: 'team' } };
    expect(answeredInvitationEnd(answer)).toEqual({ address: 'https://app.example/in', tenantId: 'team' });
  });

  it('names no address when the invitation has none', () => {
    expect(answeredInvitationEnd({ invitation: { tenant_id: 'team' } })).toEqual({ address: undefined, tenantId: 'team' });
  });

  it('is empty for a server that sends no invitation', () => {
    expect(answeredInvitationEnd({ hosted_session: true })).toBeUndefined();
  });
});
