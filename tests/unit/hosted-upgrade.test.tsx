import { parseUpgradeChallenge, UpgradeSessionChangedError } from '@passflow/core';
import { act, fireEvent, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { describe, expect, it } from 'vitest';
import { PassflowFlow } from '@/components/flow/passflow';
import { useAuth } from '@/hooks/use-auth';
import { usePassflow } from '@/hooks/use-passflow';
import { useUpgrade } from '@/hooks/use-upgrade';
import { challengeError } from '@/test/bank-lock-errors';
import { bankLockFailureFrom, withBankLockStepUp } from '@/utils/bank-lock';
import { calls, infoPath, openPage, person, provider, settings, signedOut } from './support/hosted-page';
import { scenario } from './support/hosted-scenarios';

const methods = '/v2/user/2fa/methods';
const held = {
  data: {
    registered_methods: [{ method: 'passkey', reaches_acr_max: '3', requires_prepare: false, recommended: true }],
    total_count: 1,
  },
};

async function account(form = false) {
  const net = openPage(form ? '/web/signin' : '/web/bank-lock', form ? '?prompt=login' : '');
  net.endpoints.set(methods, held);
  const events: string[] = [];
  const Provider = provider({ upgrade: { onSignInRequired: () => { events.push('sign-in'); }, renderDialog: () => null } });
  const { result } = renderHook(() => ({ core: usePassflow(), auth: useAuth(), upgrade: useUpgrade() }), {
    wrapper: ({ children }: PropsWithChildren) => (
      <Provider>
        {form && <PassflowFlow pathPrefix='/web' />}
        {children}
      </Provider>
    ),
  });
  await net.releaseSettings(settings(net));
  await waitFor(() => expect(result.current.auth.isSignedIn).toBe(true));
  async function prompt() {
    const challenge = parseUpgradeChallenge(403, () => null, {
      error: 'upgrade_required', acr_values: '2', available_factors: ['totp', 'passkey'], sign_in_required: false,
    });
    if (!challenge) throw new Error('Expected a step-up challenge');
    act(() => {
      void result.current.core.upgrade.elevate(challenge, { kind: 'imperative' }).catch(() => undefined);
    });
    await waitFor(() => expect(result.current.upgrade.status).toBe('challenged'));
  }
  async function end() {
    net.endpoints.set(infoPath, signedOut);
    await act(async () => { await result.current.core.hostedSession!.refresh(); });
    await waitFor(() => expect(result.current.auth.isSignedIn).toBe(false));
  }
  return { net, result, events, prompt, end };
}

it(scenario('Held factors only') + ': the challenge offer is intersected with the registered list', async () => {
  const { net, result, prompt } = await account();
  await prompt();
  expect(calls(net, methods)).toHaveLength(1);
  expect(result.current.upgrade.factorTypes).toEqual(['passkey']);
  net.endpoints.set(infoPath, person('reader', '2'));
  await act(async () => { await result.current.core.hostedSession!.refresh(); });
  expect(result.current.upgrade.status).toBe('challenged');
  act(() => result.current.upgrade.cancel());
});

describe(scenario('End notification'), () => {
  it.each([false, true])('requests sign-in once when the account ends, prompt open: %s', async (open) => {
    const { events, result, prompt, end } = await account();
    if (open) await prompt();
    expect(events).toEqual([]);
    await end();
    await waitFor(() => expect(events).toEqual(['sign-in']));
    expect(result.current.upgrade.status).not.toBe('challenged');
    await end();
    expect(events).toEqual(['sign-in']);
  });

  it('does not interrupt a login form', async () => {
    const { events, net, end } = await account(true);
    const email = () => document.querySelector<HTMLInputElement>('#email_or_username');
    await waitFor(() => expect(email()).not.toBeNull());
    const address = window.location.href;
    const typed = 'unfinished@example.test';
    fireEvent.change(email()!, { target: { value: typed } });
    expect(email()?.value).toBe(typed);
    await end();
    expect(events).toEqual([]);
    expect(net.forwards).toEqual([]);
    expect(window.location.href).toBe(address);
    expect(email()?.value).toBe(typed);
  });
});

it(scenario('Bank-lock identity change') + ': a changed person is not an unavailable prompt', async () => {
  const rejection = new UpgradeSessionChangedError();
  const request = withBankLockStepUp(
    async () => { throw challengeError('error.bank_lock.upgrade', 403); },
    async () => { throw rejection; },
  );
  const failure = await request.then(() => null, (error: unknown) => bankLockFailureFrom(error));
  expect(failure).not.toBeNull();
  expect(failure?.kind).not.toBe('step_up_elsewhere');
});
