import { act, render, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { PassflowFlow } from '@/components/flow/passflow';
import { TwoFactorChallenge } from '@/components/form/two-factor-challenge';
import { PassflowProvider } from '@/components/provider/passflow-provider';
import { installLandingEnvironment, jwt, type Network } from '../../../provider/__tests__/support/federated-harness';

// React 18 has no Activity: there the screen simply stays shown.
const Shown = React.Activity ?? (({ children }: React.ActivityProps) => <>{children}</>);

describe('REQ-13 TwoFactorChallenge HTTP lifecycle under StrictMode', () => {
  let network: Network | undefined;

  afterEach(() => {
    network?.restore();
    network = undefined;
  });

  it('posts exactly once on mount and once more when firstFactorMethod changes', async () => {
    const http = installLandingEnvironment({ pathname: '/web/two-factor-verify', search: '' });
    network = http;
    window.history.replaceState(
      null,
      '',
      '/web/two-factor-verify#tfa_token=' + jwt({ type: 'tfa', challenge_id: 'strict-mode-contract-factor' }),
    );

    const challengePath = '/v2/auth/2fa/challenge';
    // A completed HTTP error avoids depending on an undocumented challenge success
    // payload. The contract being checked is request budgeting, not visual state.
    http.endpoints.set(challengePath, {
      status: 501,
      data: { error: { id: 'error.not.implemented', status: 501, message: 'Not supported' } },
    });

    function tree(firstFactorMethod: string) {
      return (
        <React.StrictMode>
          <PassflowProvider
            appId='challenge-contract-app'
            url='https://auth.example.com'
            navigate={() => {}}
            signInRequired={false}
          >
            <TwoFactorChallenge firstFactorMethod={firstFactorMethod} />
          </PassflowProvider>
        </React.StrictMode>
      );
    }

    const posts = () =>
      http.requests.filter((request) => request.path === challengePath && request.method.toUpperCase() === 'POST');

    const { rerender } = render(tree('password'));
    await http.releaseSettings();
    await waitFor(() => expect(posts()).toHaveLength(1));
    await act(async () => {});
    expect(posts()).toHaveLength(1);

    rerender(tree('email'));
    await waitFor(() => expect(posts()).toHaveLength(2));
    await act(async () => {});
    expect(posts()).toHaveLength(2);
  });
});

describe('sign-in verify challenge HTTP lifecycle under StrictMode', () => {
  let network: Network | undefined;

  afterEach(() => {
    network?.restore();
    network = undefined;
  });

  it('posts one challenge per mount after enrollment directs the sign-in to verify', async () => {
    const pathname = '/web/two-factor-verify';
    const enrollment = '/auth/2fa/enrollment';
    const challenge = '/v2/auth/2fa/challenge';
    const http = installLandingEnvironment({ pathname, search: '' });
    network = http;
    window.history.replaceState(null, '', `${pathname}#tfa_token=${jwt({ type: 'tfa', challenge_id: 'pending-factor' })}`);
    http.endpoints.set(enrollment, { status: 200, data: { enrollment: 'verify', totp_digits: 6 } });
    http.endpoints.set(challenge, {
      status: 200,
      data: {
        challenge_id: 'authenticator-challenge',
        method: 'totp',
        suggested_method: 'totp',
        expires_at: new Date(Date.now() + 300_000).toISOString(),
        totp_digits: 6,
      },
    });

    const tree = (mode: 'visible' | 'hidden') => (
      <React.StrictMode>
        <PassflowProvider
          appId='challenge-contract-app'
          url='https://auth.example.com'
          navigate={() => {}}
          signInRequired={false}
        >
          <Shown mode={mode}>
            <PassflowFlow pathPrefix='/web' location={{ pathname, search: '' }} navigate={() => {}} />
          </Shown>
        </PassflowProvider>
      </React.StrictMode>
    );
    const { rerender } = render(tree('visible'));
    await http.releaseSettings();
    const seen = () =>
      http.requests
        .filter((request) => request.path === enrollment || request.path === challenge)
        .map((request) => `${request.method.toUpperCase()} ${request.path}`);
    await waitFor(() => expect(seen()).toContain(`POST ${challenge}`));
    await act(async () => {});
    // Shown again after being hidden: React runs the effects of a screen that kept its state once more.
    rerender(tree('hidden'));
    rerender(tree('visible'));
    await act(async () => {});

    expect(seen()[0]).toBe(`GET ${enrollment}`);
    expect(seen().filter((request) => request === `POST ${challenge}`)).toHaveLength(1);
  });
});
