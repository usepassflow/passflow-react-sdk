import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PassflowContext, type PassflowContextType } from '@/context';
import { InvitationJoin } from '..';

const passflow = vi.hoisted(() => ({
  hostedSession: { state: {} as unknown },
  getParsedTokens: () => undefined,
  getDeliveryMode: () => 'json_body',
}));

vi.mock('@/hooks', async (importActual) => ({
  ...(await importActual<typeof import('@/hooks')>()),
  useAppSettings: () => ({}),
  useAuth: () => ({ isSessionLoading: false }),
  useEmailCodeStep: () => ({ step: { kind: 'none' } }),
  useJoinInvite: () => ({ isLoading: false, isError: false }),
  useNavigation: () => ({ navigate: vi.fn() }),
  usePassflow: () => passflow,
  useSignInEnding: () => ({ ending: 'none' }),
}));
vi.mock('@/hooks/use-leave-step', () => ({ useLeaveStep: () => vi.fn() }));

const segment = (value: unknown) => btoa(JSON.stringify(value));
const inviteToken = `${segment({ alg: 'none' })}.${segment({ type: 'invite', tenant_name: 'Acme' })}.signature`;

const renderFor = (account: unknown) => {
  passflow.hostedSession.state = { status: 'signed-in', session: { sub: 'user-1', account } };
  // The part of the context that says this page judges the hosted session.
  const context = { state: { appId: 'app' }, hosted: { pageSession: {} } } as unknown as PassflowContextType;
  render(
    <PassflowContext.Provider value={context}>
      <InvitationJoin />
    </PassflowContext.Provider>,
  );
};

describe('the account on the hosted invitation page', () => {
  beforeEach(() => window.history.replaceState(null, '', `/web/invitation?invite_token=${inviteToken}`));
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('is named as the server sent it', () => {
    renderFor('maria@example.com');

    expect(screen.getByTestId('invitation-join')).toHaveTextContent("You're signed in as maria@example.com.");
  });

  it.each([[undefined], [''], [null], [7], [{}], [['maria@example.com']]])('is not named for %j', (account) => {
    renderFor(account);

    expect(screen.getByTestId('invitation-accept')).toBeEnabled();
    expect(screen.getByTestId('invitation-join')).not.toHaveTextContent(/signed in/);
  });
});
