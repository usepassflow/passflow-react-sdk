import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { PassflowFlow } from '@/components/flow/passflow';
import { PassflowProvider } from '../passflow-provider';
import { appId, installLandingEnvironment, jwt, type Network, sendAxiosThroughXhr } from './support/federated-harness';

let network: Network;
afterEach(() => network.restore());

it('the answer of a setup under an OIDC parent is followed only after the recovery codes', async () => {
  const callback = 'https://rp.example.com/callback?code=one&state=s';
  network = installLandingEnvironment({ pathname: '/signin', search: '' });
  const token = jwt({ type: 'tfa', aud: [appId], challenge_id: 'first-setup' });
  window.history.replaceState(null, '', `/two-factor-verify?parent_challenge_id=parent-1#tfa_token=${token}`);
  sendAxiosThroughXhr();
  const { endpoints } = network;
  endpoints.set('/oidc/requests/parent-1', { data: { request_id: 'parent-1' } });
  endpoints.set('/auth/session/exchange', { status: 401, data: { error: 'login_required' } });
  endpoints.set('/auth/2fa/enrollment', { data: { enrollment: 'direct' } });
  endpoints.set('/auth/2fa/setup/begin', { data: { secret: 'JBSWY3DPEHPK3PXP', qr_code: '', totp_digits: 6 } });
  endpoints.set('/auth/2fa/setup/confirm', {
    data: { enabled: true, recovery_codes: ['A1B2-C3D4'], login_completed: true, redirect_url: callback },
  });
  render(
    <PassflowProvider appId={appId} url='https://auth.example.com' signInRequired={false}>
      <PassflowFlow redirectUrl='/home' />
    </PassflowProvider>,
  );
  await network.releaseSettings();
  fireEvent.click(await screen.findByRole('button', { name: 'Get Started' }));
  fireEvent.change(await screen.findByRole('textbox'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm & Enable' }));
  await screen.findByText('A1B2-C3D4');
  expect(network.forwards).toEqual([]);

  fireEvent.click(screen.getByRole('button', { name: /continue/i }));
  await waitFor(() => expect(network.forwards).toEqual([callback]));
});
